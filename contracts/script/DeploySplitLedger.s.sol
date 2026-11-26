// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {SplitLedger} from "../src/SplitLedger.sol";

/**
 * @notice Deploy SplitLedger to QoreChain Diana EVM (chainId 9800).
 * @dev Open a QoreChain EVM authorization window first (via @qorechain/evm), then run:
 *      DEPLOYER_PRIVATE_KEY=0x... forge script script/DeploySplitLedger.s.sol \
 *        --rpc-url https://evm-testnet.qore.host --broadcast
 */
contract DeploySplitLedger is Script {
    function run() external returns (SplitLedger deployed) {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        vm.startBroadcast(deployerKey);
        deployed = new SplitLedger();
        vm.stopBroadcast();

        console2.log("SplitLedger deployed at:", address(deployed));
        console2.log("PQC_KEY_STATUS_PRECOMPILE:", deployed.PQC_KEY_STATUS_PRECOMPILE());
    }
}
