/**
 * QoreChain Diana Testnet Live Reader & Hybrid-TX Proof Verifier
 *
 * Reads live chain height, PQC params, account ML-DSA-87 status (REST + EVM 0x...0a02),
 * and full on-chain PQCHybridSignature + pqc_hybrid_verify receipts via Vite's `/lcd` proxy.
 */

import { toEvmAddress, IQORE_PQC_ABI } from "@qorechain/evm";
import { createClient, type QoreChainClient } from "@qorechain/sdk";
import { encodeFunctionData } from "viem";
import { parseSettlementMemo, type ParsedSettlementMemo } from "./splitEngine";

export const DIANA_CHAIN_ID = "qorechain-diana";
export const DIANA_EVM_CHAIN_ID = 9800;
export const DIANA_EXPLORER_URL = "https://explore.qore.network";
export const PQC_KEY_STATUS_PRECOMPILE = "0x0000000000000000000000000000000000000a02" as const;

export const REST_BASE = import.meta.env?.VITE_QORE_REST_URL || "/lcd";
export const EVM_RPC_URL = import.meta.env?.VITE_QORE_EVM_RPC_URL || "https://evm-testnet.qore.host";

export function createDianaClient(): QoreChainClient {
  return createClient({
    network: "testnet",
    endpoints: {
      rest: REST_BASE,
      evmRpc: EVM_RPC_URL,
    },
  });
}

export interface NetworkTelemetry {
  chainId: string;
  blockHeight: number;
  blockTime: string;
  pqcPrimary: boolean;
  hybridMode: string;
  defaultAlgorithm: string;
  minSecurityLevel: number;
}

export interface AccountPqcStatus {
  address: string;
  evmAddress: string;
  found: boolean;
  algorithmId: number;
  algorithmName: string;
  keyType: string;
  possessionProven: boolean;
  publicKeyPreview: string;
  publicKeyBytes: number;
  createdAtHeight?: string;
  evmPrecompileVerified?: boolean;
  evmPrecompileChecked?: boolean;
  source: "rest+evm" | "rest" | "error";
}

export interface DecodedMsgSend {
  fromAddress: string;
  toAddress: string;
  amounts: Array<{ denom: string; amount: string }>;
}

export interface VerifiedDianaTx {
  txhash: string;
  height: string;
  timestamp: string;
  code: number;
  succeeded: boolean;
  gasWanted: string;
  gasUsed: string;
  feeSummary: string;
  memo: string;
  parsedMemo: ParsedSettlementMemo | null;
  msgSends: DecodedMsgSend[];
  hasHybridExtension: boolean;
  hybridAlgorithmId: number | null;
  hybridSignatureBytes: number;
  pqcVerifyEvent: {
    status: string;
    algorithmId: string;
    hybridMode: string;
    address: string;
  } | null;
  pqcHybridVerifyEvent: {
    status: string;
    algorithmId: string;
    address: string;
  } | null;
  explorerUrl: string;
}

export function safeToEvmAddress(qorAddress: string): string {
  try {
    return toEvmAddress(qorAddress).toLowerCase();
  } catch {
    return "0x0000000000000000000000000000000000000000";
  }
}

export function parseEvmPqcKeyStatusHex(hexResult: string): {
  registered: boolean;
  algorithmId: number;
  possessionProven: boolean;
  quantumVerified: boolean;
} {
  const clean = hexResult.replace(/^0x/, "");
  if (clean.length < 192) {
    return { registered: false, algorithmId: 0, possessionProven: false, quantumVerified: false };
  }
  const word0 = BigInt("0x" + clean.slice(0, 64));
  const word1 = BigInt("0x" + clean.slice(64, 128));
  const word2 = BigInt("0x" + clean.slice(128, 192));
  const registered = word0 === 1n;
  const algorithmId = Number(word1);
  let possessionProven = false;
  if (word2 === 128n && clean.length >= 256) {
    const word3 = BigInt("0x" + clean.slice(192, 256));
    possessionProven = word3 === 1n;
  }
  return {
    registered,
    algorithmId,
    possessionProven,
    quantumVerified: registered && possessionProven && algorithmId === 1,
  };
}

export function parsePqcAccountResponse(
  address: string,
  payload: {
    found?: boolean;
    account?: {
      address?: string;
      public_key?: string;
      algorithm_id?: number;
      algorithm_name?: string;
      key_type?: string;
      created_at_height?: string;
      possession_proven?: boolean;
    } | null;
  },
): AccountPqcStatus {
  const evmAddress = safeToEvmAddress(address);
  const acc = payload.account;
  if (!payload.found || !acc) {
    return {
      address,
      evmAddress,
      found: false,
      algorithmId: 0,
      algorithmName: "none",
      keyType: "classical",
      possessionProven: false,
      publicKeyPreview: "",
      publicKeyBytes: 0,
      source: "rest",
    };
  }

  const pk = acc.public_key ?? "";
  const estimatedBytes = pk ? Math.floor((pk.replace(/=+$/, "").length * 3) / 4) : 0;

  return {
    address: acc.address || address,
    evmAddress,
    found: true,
    algorithmId: acc.algorithm_id ?? 0,
    algorithmName: acc.algorithm_name || (acc.algorithm_id === 1 ? "dilithium5" : "unknown"),
    keyType: acc.key_type || "hybrid",
    possessionProven: Boolean(acc.possession_proven),
    publicKeyPreview: pk ? `${pk.slice(0, 14)}…${pk.slice(-10)}` : "",
    publicKeyBytes: estimatedBytes,
    createdAtHeight: acc.created_at_height,
    source: "rest",
  };
}

export function parseDianaTxResponse(raw: {
  tx?: {
    body?: {
      messages?: Array<Record<string, unknown>>;
      memo?: string;
      extension_options?: Array<Record<string, unknown>>;
    };
    auth_info?: {
      fee?: {
        amount?: Array<{ denom: string; amount: string }>;
        gas_limit?: string;
      };
    };
  };
  tx_response?: {
    txhash?: string;
    height?: string;
    code?: number;
    gas_wanted?: string;
    gas_used?: string;
    timestamp?: string;
    events?: Array<{
      type: string;
      attributes?: Array<{ key: string; value: string }>;
    }>;
  };
}): VerifiedDianaTx {
  const tx = raw.tx;
  const resp = raw.tx_response;
  if (!tx || !resp || !resp.txhash) {
    throw new Error("Transaction not found on QoreChain Diana Testnet.");
  }

  const memo = tx.body?.memo ?? "";
  const parsedMemo = parseSettlementMemo(memo);

  const msgSends: DecodedMsgSend[] = (tx.body?.messages ?? [])
    .filter((m) => m["@type"] === "/cosmos.bank.v1beta1.MsgSend")
    .map((m) => ({
      fromAddress: String(m.from_address ?? ""),
      toAddress: String(m.to_address ?? ""),
      amounts: Array.isArray(m.amount)
        ? (m.amount as Array<{ denom: string; amount: string }>)
        : [],
    }));

  const extList = tx.body?.extension_options ?? [];
  const hybridExt = extList.find((e) => e["@type"] === "/qorechain.pqc.v1.PQCHybridSignature");
  const sigB64 = typeof hybridExt?.pqc_signature === "string" ? hybridExt.pqc_signature : "";
  const hybridSignatureBytes = sigB64 ? Math.floor((sigB64.replace(/=+$/, "").length * 3) / 4) : 0;

  const events = resp.events ?? [];
  const attrMap = (evType: string): Record<string, string> | null => {
    const ev = events.find((e) => e.type === evType);
    if (!ev?.attributes) return null;
    const out: Record<string, string> = {};
    for (const a of ev.attributes) {
      out[a.key] = a.value;
    }
    return out;
  };

  const pqcVerify = attrMap("pqc_verify");
  const pqcHybridVerify = attrMap("pqc_hybrid_verify");

  const feeCoins = tx.auth_info?.fee?.amount ?? [];
  const feeSummary =
    feeCoins.length > 0
      ? feeCoins.map((c) => `${c.amount} ${c.denom}`).join(" + ")
      : "0 uqor";

  const code = Number(resp.code ?? 0);

  return {
    txhash: resp.txhash,
    height: String(resp.height ?? "0"),
    timestamp: resp.timestamp ?? "",
    code,
    succeeded: code === 0,
    gasWanted: String(resp.gas_wanted ?? "0"),
    gasUsed: String(resp.gas_used ?? "0"),
    feeSummary,
    memo,
    parsedMemo,
    msgSends,
    hasHybridExtension: Boolean(hybridExt),
    hybridAlgorithmId: hybridExt ? Number(hybridExt.algorithm_id ?? 0) : null,
    hybridSignatureBytes,
    pqcVerifyEvent: pqcVerify
      ? {
          status: pqcVerify.status ?? "",
          algorithmId: pqcVerify.algorithm_id ?? "",
          hybridMode: pqcVerify.hybrid_mode ?? "",
          address: pqcVerify.address ?? "",
        }
      : null,
    pqcHybridVerifyEvent: pqcHybridVerify
      ? {
          status: pqcHybridVerify.status ?? "",
          algorithmId: pqcHybridVerify.algorithm_id ?? "",
          address: pqcHybridVerify.address ?? "",
        }
      : null,
    explorerUrl: `${DIANA_EXPLORER_URL}/tx/${resp.txhash}`,
  };
}

export async function fetchDianaTelemetry(restBase = REST_BASE): Promise<NetworkTelemetry> {
  const [blockRes, paramsRes] = await Promise.all([
    fetch(`${restBase}/cosmos/base/tendermint/v1beta1/blocks/latest`),
    fetch(`${restBase}/qorechain/pqc/v1/params`),
  ]);

  if (!blockRes.ok) {
    throw new Error(`Diana LCD latest block request failed (${blockRes.status})`);
  }

  const blockData = (await blockRes.json()) as {
    block?: { header?: { chain_id?: string; height?: string; time?: string } };
  };
  const paramsData = paramsRes.ok
    ? ((await paramsRes.json()) as {
        params?: {
          pqc_primary?: boolean;
          hybrid_signature_mode_name?: string;
          default_signature_algo_name?: string;
          min_security_level?: number;
        };
      })
    : {};

  return {
    chainId: blockData.block?.header?.chain_id || DIANA_CHAIN_ID,
    blockHeight: Number(blockData.block?.header?.height || 0),
    blockTime: blockData.block?.header?.time || "",
    pqcPrimary: Boolean(paramsData.params?.pqc_primary ?? true),
    hybridMode: paramsData.params?.hybrid_signature_mode_name || "required",
    defaultAlgorithm: paramsData.params?.default_signature_algo_name || "dilithium5",
    minSecurityLevel: Number(paramsData.params?.min_security_level ?? 5),
  };
}

export async function fetchEvmPqcPrecompileStatus(
  evmAddress: string,
  evmRpcUrl = EVM_RPC_URL,
): Promise<{ registered: boolean; algorithmId: number; possessionProven: boolean; quantumVerified: boolean } | null> {
  try {
    const calldata = encodeFunctionData({
      abi: IQORE_PQC_ABI,
      functionName: "pqcKeyStatus",
      args: [evmAddress.toLowerCase() as `0x${string}`],
    });
    const res = await fetch(evmRpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_call",
        params: [{ to: PQC_KEY_STATUS_PRECOMPILE, data: calldata }, "latest"],
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: string };
    if (!json.result) return null;
    return parseEvmPqcKeyStatusHex(json.result);
  } catch {
    return null;
  }
}

export async function fetchAccountPqcStatus(
  address: string,
  restBase = REST_BASE,
  evmRpcUrl = EVM_RPC_URL,
): Promise<AccountPqcStatus> {
  const res = await fetch(`${restBase}/qorechain/pqc/v1/account/${encodeURIComponent(address)}`);
  if (!res.ok) {
    throw new Error(`PQC status query failed (${res.status}) for ${address}`);
  }
  const restJson = (await res.json()) as Parameters<typeof parsePqcAccountResponse>[1];
  const parsed = parsePqcAccountResponse(address, restJson);

  // Cross-verify against Diana EVM static precompile 0x...0a02 (strictly lowercase).
  const evmCheck = await fetchEvmPqcPrecompileStatus(parsed.evmAddress, evmRpcUrl);
  if (evmCheck) {
    parsed.evmPrecompileChecked = true;
    parsed.evmPrecompileVerified = evmCheck.quantumVerified;
    parsed.source = "rest+evm";
  }
  return parsed;
}

export async function fetchDianaTx(txHash: string, restBase = REST_BASE): Promise<VerifiedDianaTx> {
  const cleanHash = txHash.trim().replace(/^0x/i, "").toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(cleanHash)) {
    throw new Error("Expected a 64-character hexadecimal QoreChain native transaction hash.");
  }
  const res = await fetch(`${restBase}/cosmos/tx/v1beta1/txs/${cleanHash}`);
  if (!res.ok) {
    throw new Error(`Transaction ${cleanHash.slice(0, 12)}… not found on Diana Testnet (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as Parameters<typeof parseDianaTxResponse>[0];
  return parseDianaTxResponse(data);
}

export async function fetchLatestDianaHybridMsgSendHash(restBase = REST_BASE): Promise<string | null> {
  const url = `${restBase}/cosmos/tx/v1beta1/txs?query=message.action%3D%27%2Fcosmos.bank.v1beta1.MsgSend%27&pagination.limit=1&order_by=ORDER_BY_DESC`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = (await res.json()) as { tx_responses?: Array<{ txhash?: string }> };
  return data.tx_responses?.[0]?.txhash ?? null;
}

export async function fetchAccountNativeBalances(
  address: string,
  restBase = REST_BASE,
): Promise<Array<{ denom: string; amount: string }>> {
  const res = await fetch(`${restBase}/cosmos/bank/v1beta1/balances/${encodeURIComponent(address)}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { balances?: Array<{ denom: string; amount: string }> };
  return data.balances ?? [];
}
