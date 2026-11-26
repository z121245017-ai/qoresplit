import { encodeFunctionData } from "viem";
import { CURRENCIES, type SettlementPlan } from "./splitEngine";
import { safeToEvmAddress } from "./dianaVerifier";

export const SPLIT_LEDGER_ABI = [
  {
    type: "function",
    name: "commitBill",
    stateMutability: "nonpayable",
    inputs: [
      { name: "billHash", type: "bytes32" },
      { name: "participants", type: "address[]" },
      { name: "netDeltasMicro", type: "int256[]" },
      { name: "currencyCode", type: "uint8" },
      { name: "transferCount", type: "uint32" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "recordLegSettlement",
    stateMutability: "nonpayable",
    inputs: [
      { name: "billHash", type: "bytes32" },
      { name: "legIndex", type: "uint256" },
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "amountMicro", type: "uint256" },
      { name: "nativeTxHash", type: "bytes32" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "queryPqcKeyStatus",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "possessionProven", type: "bool" },
      { name: "quantumVerified", type: "bool" },
    ],
  },
] as const;

export function encodeCommitBillCalldata(plan: SettlementPlan): `0x${string}` {
  const billHashBytes32 = `0x${plan.billHash}` as `0x${string}`;
  const participants = plan.balances.map(
    (b) => safeToEvmAddress(b.participant.address) as `0x${string}`,
  );
  const netDeltasMicro = plan.balances.map((b) => BigInt(b.netMicro));
  const currencyCode = CURRENCIES[plan.currency].contractCurrencyId;
  return encodeFunctionData({
    abi: SPLIT_LEDGER_ABI,
    functionName: "commitBill",
    args: [billHashBytes32, participants, netDeltasMicro, currencyCode, plan.optimizedTransferCount],
  });
}
