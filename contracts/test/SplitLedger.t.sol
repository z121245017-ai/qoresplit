// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SplitLedger} from "../src/SplitLedger.sol";

/// @notice Mock replicating QoreChain Diana's 0x...0a02 static precompile 4-tuple return format.
contract MockPqcPrecompile {
    struct Entry {
        bool registered;
        uint8 algorithmId;
        bytes pubkey;
        bool possessionProven;
    }

    mapping(address => Entry) private _entries;

    function setEntry(
        address account,
        bool registered,
        uint8 algorithmId,
        bytes calldata pubkey,
        bool possessionProven
    ) external {
        _entries[account] = Entry({
            registered: registered,
            algorithmId: algorithmId,
            pubkey: pubkey,
            possessionProven: possessionProven
        });
    }

    function pqcKeyStatus(address account)
        external
        view
        returns (
            bool registered,
            uint8 algorithmId,
            bytes memory pubkey,
            bool possessionProven
        )
    {
        Entry storage e = _entries[account];
        return (e.registered, e.algorithmId, e.pubkey, e.possessionProven);
    }
}

/// @notice Legacy 3-tuple mock to verify backwards compatibility with older ABI shapes.
contract MockLegacyPqcPrecompile {
    function pqcKeyStatus(address)
        external
        pure
        returns (bool registered, uint8 algorithmId, bytes memory pubkey)
    {
        return (true, 1, hex"abcd");
    }
}

contract SplitLedgerTest is Test {
    SplitLedger internal ledger;
    MockPqcPrecompile internal mockPqc;

    address internal constant PRECOMPILE_ADDR = 0x0000000000000000000000000000000000000a02;
    address internal constant ALICE = address(0xA11CE);
    address internal constant BOB = address(0xB0B);
    address internal constant CHARLIE = address(0xCA11);
    address internal constant DAVE = address(0xDA7E);

    function setUp() public {
        ledger = new SplitLedger();
        MockPqcPrecompile impl = new MockPqcPrecompile();
        vm.etch(PRECOMPILE_ADDR, address(impl).code);
        mockPqc = MockPqcPrecompile(PRECOMPILE_ADDR);

        // Alice: ML-DSA-87 registered + possessionProven (fully verified)
        mockPqc.setEntry(ALICE, true, 1, hex"01020304", true);
        // Bob: ML-DSA-87 registered, possessionProven = false (legacy v1 registration)
        mockPqc.setEntry(BOB, true, 1, hex"05060708", false);
        // Charlie: non-ML-DSA-87 algorithmId = 2 with possessionProven = true
        mockPqc.setEntry(CHARLIE, true, 2, hex"090a0b0c", true);
        // Dave: unregistered classical account
        mockPqc.setEntry(DAVE, false, 0, hex"", false);
    }

    function test_QueryPqcKeyStatusDistinguishesVerificationStates() public view {
        (bool regA, uint8 algoA, bool popA, bool verA) = ledger.queryPqcKeyStatus(ALICE);
        assertTrue(regA);
        assertEq(algoA, 1);
        assertTrue(popA);
        assertTrue(verA);

        (bool regB, uint8 algoB, bool popB, bool verB) = ledger.queryPqcKeyStatus(BOB);
        assertTrue(regB);
        assertEq(algoB, 1);
        assertFalse(popB);
        assertFalse(verB);

        (bool regC, uint8 algoC, bool popC, bool verC) = ledger.queryPqcKeyStatus(CHARLIE);
        assertTrue(regC);
        assertEq(algoC, 2);
        assertTrue(popC);
        assertFalse(verC);

        (bool regD, uint8 algoD, bool popD, bool verD) = ledger.queryPqcKeyStatus(DAVE);
        assertFalse(regD);
        assertEq(algoD, 0);
        assertFalse(popD);
        assertFalse(verD);
    }

    function test_QueryPqcKeyStatusHandlesLegacyThreeTuple() public {
        MockLegacyPqcPrecompile legacy = new MockLegacyPqcPrecompile();
        vm.etch(PRECOMPILE_ADDR, address(legacy).code);

        (bool reg, uint8 algo, bool pop, bool ver) = ledger.queryPqcKeyStatus(ALICE);
        assertTrue(reg);
        assertEq(algo, 1);
        assertFalse(pop);
        assertFalse(ver);
    }

    function test_CommitBillAndRecordAllSettlementLegs() public {
        bytes32 billHash = keccak256("qoresplit:hackathon-dinner:v1");
        address[] memory participants = new address[](4);
        participants[0] = ALICE;
        participants[1] = BOB;
        participants[2] = CHARLIE;
        participants[3] = DAVE;

        int256[] memory deltas = new int256[](4);
        deltas[0] = 45_000_000;
        deltas[1] = -15_000_000;
        deltas[2] = -20_000_000;
        deltas[3] = -10_000_000;

        ledger.commitBill(billHash, participants, deltas, ledger.CURRENCY_QOR(), 3);

        SplitLedger.BillRecord memory rec = ledger.getBill(billHash);
        assertEq(rec.billHash, billHash);
        assertEq(rec.creator, address(this));
        assertGt(rec.createdAt, 0);
        assertEq(rec.currencyCode, 0);
        assertEq(rec.participantCount, 4);
        assertEq(rec.transferCount, 3);
        assertEq(rec.settledCount, 0);
        assertEq(rec.quantumVerifiedCount, 1);
        assertFalse(rec.finalized);
        assertEq(ledger.getBillCount(), 1);
        assertEq(ledger.getBillHashAt(0), billHash);

        SplitLedger.ParticipantTag[] memory tags = ledger.getParticipants(billHash);
        assertEq(tags.length, 4);
        assertTrue(tags[0].quantumVerified);
        assertFalse(tags[1].quantumVerified);
        assertTrue(tags[1].pqcRegistered);

        // Upgrade Bob to possessionProven before settlement to confirm live precompile re-check.
        mockPqc.setEntry(BOB, true, 1, hex"05060708", true);

        ledger.recordLegSettlement(billHash, 0, BOB, ALICE, 15_000_000, bytes32(uint256(0x111)));
        ledger.recordLegSettlement(billHash, 1, CHARLIE, ALICE, 20_000_000, bytes32(uint256(0x222)));
        ledger.recordLegSettlement(billHash, 2, DAVE, ALICE, 10_000_000, bytes32(uint256(0x333)));

        SplitLedger.BillRecord memory doneRec = ledger.getBill(billHash);
        assertEq(doneRec.settledCount, 3);
        assertTrue(doneRec.finalized);

        (, , , , , bool bobVerifiedAtSettle, bool aliceVerifiedAtSettle, bool exists) =
            ledger.legSettlements(billHash, 0);
        assertTrue(exists);
        assertTrue(bobVerifiedAtSettle);
        assertTrue(aliceVerifiedAtSettle);
    }

    function test_RevertWhenNetDeltasDoNotSumToZero() public {
        bytes32 billHash = keccak256("qoresplit:unbalanced");
        address[] memory participants = new address[](2);
        participants[0] = ALICE;
        participants[1] = BOB;

        int256[] memory deltas = new int256[](2);
        deltas[0] = 10_000_000;
        deltas[1] = -9_999_999;

        uint8 qor = ledger.CURRENCY_QOR();
        vm.expectRevert(abi.encodeWithSelector(SplitLedger.NonZeroNetSum.selector, int256(1)));
        ledger.commitBill(billHash, participants, deltas, qor, 1);
    }

    function test_RevertOnDuplicateBillOrDuplicateLeg() public {
        bytes32 billHash = keccak256("qoresplit:dup-check");
        address[] memory participants = new address[](2);
        participants[0] = ALICE;
        participants[1] = BOB;

        int256[] memory deltas = new int256[](2);
        deltas[0] = 5_000_000;
        deltas[1] = -5_000_000;

        uint8 fusd = ledger.CURRENCY_FUSD();
        ledger.commitBill(billHash, participants, deltas, fusd, 1);

        vm.expectRevert(SplitLedger.BillAlreadyCommitted.selector);
        ledger.commitBill(billHash, participants, deltas, fusd, 1);

        ledger.recordLegSettlement(billHash, 0, BOB, ALICE, 5_000_000, bytes32(uint256(0xabc)));

        vm.expectRevert(abi.encodeWithSelector(SplitLedger.LegAlreadySettled.selector, billHash, 0));
        ledger.recordLegSettlement(billHash, 0, BOB, ALICE, 5_000_000, bytes32(uint256(0xdef)));
    }

    function test_RevertOnDuplicateParticipant() public {
        bytes32 billHash = keccak256("qoresplit:dup-participant");
        address[] memory participants = new address[](2);
        participants[0] = ALICE;
        participants[1] = ALICE;

        int256[] memory deltas = new int256[](2);
        deltas[0] = 1_000_000;
        deltas[1] = -1_000_000;

        uint8 qor = ledger.CURRENCY_QOR();
        vm.expectRevert(abi.encodeWithSelector(SplitLedger.DuplicateParticipant.selector, ALICE));
        ledger.commitBill(billHash, participants, deltas, qor, 1);
    }

    function testFuzz_BalancedThreePartyBillAlwaysCommits(int96 d1, int96 d2) public {
        int256 delta1 = int256(d1);
        int256 delta2 = int256(d2);
        int256 delta3 = -(delta1 + delta2);

        bytes32 billHash = keccak256(abi.encode(delta1, delta2, delta3));
        address[] memory participants = new address[](3);
        participants[0] = ALICE;
        participants[1] = BOB;
        participants[2] = DAVE;

        int256[] memory deltas = new int256[](3);
        deltas[0] = delta1;
        deltas[1] = delta2;
        deltas[2] = delta3;

        ledger.commitBill(billHash, participants, deltas, ledger.CURRENCY_QOR(), 2);
        (, , , , uint32 pCount, , , uint32 qCount, ) = ledger.bills(billHash);
        assertEq(pCount, 3);
        assertEq(qCount, 1);
    }
}
