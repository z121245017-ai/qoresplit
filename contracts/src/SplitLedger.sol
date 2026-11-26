// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SplitLedger
 * @notice Lightweight companion EVM ledger for QoreSplit on QoreChain Diana (chainId 9800).
 *         Commits deterministic group bill hashes, enforces zero-sum micro-unit conservation,
 *         and queries QoreChain's PQC key-status precompile (0x...0a02) on-chain to attest
 *         each participant's ML-DSA-87 post-quantum registration & possession proof.
 */
contract SplitLedger {
    /// @notice QoreChain Diana PQC key-status static precompile (strictly lowercase address).
    address public constant PQC_KEY_STATUS_PRECOMPILE = 0x0000000000000000000000000000000000000a02;

    /// @notice Algorithm ID 1 corresponds to ML-DSA-87 (FIPS 204 / Dilithium5).
    uint8 public constant ML_DSA_87_ALGORITHM_ID = 1;

    /// @notice Supported settlement currency codes.
    uint8 public constant CURRENCY_QOR = 0;
    uint8 public constant CURRENCY_FUSD = 1;

    struct ParticipantTag {
        address account;
        int256 netDeltaMicro;
        bool pqcRegistered;
        uint8 algorithmId;
        bool possessionProven;
        bool quantumVerified;
    }

    struct BillRecord {
        bytes32 billHash;
        address creator;
        uint64 createdAt;
        uint8 currencyCode;
        uint32 participantCount;
        uint32 transferCount;
        uint32 settledCount;
        uint32 quantumVerifiedCount;
        bool finalized;
    }

    struct LegSettlement {
        address from;
        address to;
        uint256 amountMicro;
        bytes32 nativeTxHash;
        uint64 settledAt;
        bool fromQuantumVerified;
        bool toQuantumVerified;
        bool exists;
    }

    mapping(bytes32 => BillRecord) public bills;
    mapping(bytes32 => ParticipantTag[]) private _participants;
    mapping(bytes32 => mapping(uint256 => LegSettlement)) public legSettlements;
    bytes32[] private _billHashes;

    event BillCommitted(
        bytes32 indexed billHash,
        address indexed creator,
        uint8 currencyCode,
        uint32 participantCount,
        uint32 transferCount,
        uint32 quantumVerifiedCount
    );

    event ParticipantPqcTagged(
        bytes32 indexed billHash,
        address indexed account,
        int256 netDeltaMicro,
        bool pqcRegistered,
        uint8 algorithmId,
        bool possessionProven,
        bool quantumVerified
    );

    event LegSettled(
        bytes32 indexed billHash,
        uint256 indexed legIndex,
        address indexed from,
        address to,
        uint256 amountMicro,
        bytes32 nativeTxHash,
        bool fromQuantumVerified,
        bool toQuantumVerified
    );

    event BillFinalized(bytes32 indexed billHash, uint32 settledCount);

    error InvalidBillHash();
    error BillAlreadyCommitted();
    error BillNotFound();
    error LengthMismatch();
    error EmptyParticipants();
    error InvalidParticipant(address account);
    error DuplicateParticipant(address account);
    error NonZeroNetSum(int256 netSum);
    error UnsupportedCurrency(uint8 currencyCode);
    error InvalidLegIndex(uint256 legIndex);
    error LegAlreadySettled(bytes32 billHash, uint256 legIndex);
    error InvalidSettlementAmount();
    error InvalidNativeTxHash();

    /**
     * @notice Queries QoreChain's PQC key-status precompile (0x...0a02) for an EVM account.
     * @dev Handles both Diana's live 4-word response `(bool, uint8, bytes, bool)` and
     *      the 3-word legacy ABI `(bool, uint8, bytes)`. Returns all-false gracefully if
     *      the precompile is inactive on the executing chain.
     */
    function queryPqcKeyStatus(address account)
        public
        view
        returns (
            bool registered,
            uint8 algorithmId,
            bool possessionProven,
            bool quantumVerified
        )
    {
        (bool ok, bytes memory ret) = PQC_KEY_STATUS_PRECOMPILE.staticcall(
            abi.encodeWithSignature("pqcKeyStatus(address)", account)
        );
        if (!ok || ret.length < 96) {
            return (false, 0, false, false);
        }

        // Inspect word 2 (dynamic offset for `bytes pubkey`):
        //   0x80 (128) => 4 static head words: (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)
        //   0x60 (96)  => 3 static head words: (bool registered, uint8 algorithmId, bytes pubkey)
        uint256 pubkeyOffset;
        assembly {
            pubkeyOffset := mload(add(ret, 96))
        }

        if (pubkeyOffset == 128 && ret.length >= 128) {
            (registered, algorithmId, , possessionProven) = abi.decode(
                ret,
                (bool, uint8, bytes, bool)
            );
        } else {
            (registered, algorithmId, ) = abi.decode(ret, (bool, uint8, bytes));
            possessionProven = false;
        }

        quantumVerified = registered && possessionProven && algorithmId == ML_DSA_87_ALGORITHM_ID;
    }

    /**
     * @notice Commits a finalized group bill digest on-chain and tags each member's PQC status.
     * @param billHash Deterministic SHA-256 commitment of the bill's participants and expenses.
     * @param participants Unique EVM addresses for each group participant.
     * @param netDeltasMicro Signed net balances in micro-units (10^6); must sum strictly to 0.
     * @param currencyCode 0 for QOR (`uqor`), 1 for fUSD (`erc20:0x9714...63CA`).
     * @param transferCount Minimum number of settlement legs computed by the split engine.
     */
    function commitBill(
        bytes32 billHash,
        address[] calldata participants,
        int256[] calldata netDeltasMicro,
        uint8 currencyCode,
        uint32 transferCount
    ) external {
        if (billHash == bytes32(0)) revert InvalidBillHash();
        if (bills[billHash].createdAt != 0) revert BillAlreadyCommitted();
        if (participants.length == 0) revert EmptyParticipants();
        if (participants.length != netDeltasMicro.length) revert LengthMismatch();
        if (currencyCode > CURRENCY_FUSD) revert UnsupportedCurrency(currencyCode);

        int256 runningSum = 0;
        uint32 verifiedCount = 0;
        uint256 count = participants.length;

        for (uint256 i = 0; i < count; ++i) {
            address account = participants[i];
            if (account == address(0)) revert InvalidParticipant(account);

            for (uint256 j = 0; j < i; ++j) {
                if (participants[j] == account) revert DuplicateParticipant(account);
            }

            int256 delta = netDeltasMicro[i];
            runningSum += delta;

            if (_tagParticipant(billHash, account, delta)) {
                unchecked {
                    ++verifiedCount;
                }
            }
        }

        if (runningSum != 0) revert NonZeroNetSum(runningSum);

        bool alreadyFinalized = transferCount == 0;
        bills[billHash] = BillRecord({
            billHash: billHash,
            creator: msg.sender,
            createdAt: uint64(block.timestamp),
            currencyCode: currencyCode,
            participantCount: uint32(count),
            transferCount: transferCount,
            settledCount: 0,
            quantumVerifiedCount: verifiedCount,
            finalized: alreadyFinalized
        });
        _billHashes.push(billHash);

        emit BillCommitted(
            billHash,
            msg.sender,
            currencyCode,
            uint32(count),
            transferCount,
            verifiedCount
        );

        if (alreadyFinalized) {
            emit BillFinalized(billHash, 0);
        }
    }

    /**
     * @notice Records a settled native-lane hybrid-signed leg against a committed bill.
     * @dev Re-queries 0x...0a02 at settlement time so PQC key upgrades are captured on-chain.
     */
    function recordLegSettlement(
        bytes32 billHash,
        uint256 legIndex,
        address from,
        address to,
        uint256 amountMicro,
        bytes32 nativeTxHash
    ) external {
        BillRecord storage record = bills[billHash];
        if (record.createdAt == 0) revert BillNotFound();
        if (legIndex >= record.transferCount) revert InvalidLegIndex(legIndex);
        if (legSettlements[billHash][legIndex].exists) {
            revert LegAlreadySettled(billHash, legIndex);
        }
        if (from == address(0) || to == address(0) || from == to) {
            revert InvalidParticipant(from == address(0) ? from : to);
        }
        if (amountMicro == 0) revert InvalidSettlementAmount();
        if (nativeTxHash == bytes32(0)) revert InvalidNativeTxHash();

        (, , , bool fromQuantumVerified) = queryPqcKeyStatus(from);
        (, , , bool toQuantumVerified) = queryPqcKeyStatus(to);

        legSettlements[billHash][legIndex] = LegSettlement({
            from: from,
            to: to,
            amountMicro: amountMicro,
            nativeTxHash: nativeTxHash,
            settledAt: uint64(block.timestamp),
            fromQuantumVerified: fromQuantumVerified,
            toQuantumVerified: toQuantumVerified,
            exists: true
        });

        unchecked {
            record.settledCount += 1;
        }

        emit LegSettled(
            billHash,
            legIndex,
            from,
            to,
            amountMicro,
            nativeTxHash,
            fromQuantumVerified,
            toQuantumVerified
        );

        if (!record.finalized && record.settledCount >= record.transferCount) {
            record.finalized = true;
            emit BillFinalized(billHash, record.settledCount);
        }
    }

    function getBill(bytes32 billHash) external view returns (BillRecord memory) {
        return bills[billHash];
    }

    function getParticipants(bytes32 billHash) external view returns (ParticipantTag[] memory) {
        return _participants[billHash];
    }

    function getBillCount() external view returns (uint256) {
        return _billHashes.length;
    }

    function getBillHashAt(uint256 index) external view returns (bytes32) {
        return _billHashes[index];
    }

    function _tagParticipant(
        bytes32 billHash,
        address account,
        int256 delta
    ) internal returns (bool quantumVerified) {
        bool registered;
        uint8 algorithmId;
        bool possessionProven;
        (registered, algorithmId, possessionProven, quantumVerified) = queryPqcKeyStatus(account);

        _participants[billHash].push(
            ParticipantTag({
                account: account,
                netDeltaMicro: delta,
                pqcRegistered: registered,
                algorithmId: algorithmId,
                possessionProven: possessionProven,
                quantumVerified: quantumVerified
            })
        );

        emit ParticipantPqcTagged(
            billHash,
            account,
            delta,
            registered,
            algorithmId,
            possessionProven,
            quantumVerified
        );
    }
}
