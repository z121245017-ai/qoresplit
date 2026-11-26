/**
 * QoreX Native Hybrid Wallet Adapter + Offline @qorechain/qoresign ML-DSA-87 Attestation
 *
 * IMPORTANT: Deliberately avoids @qorechain/react's `useTx` for writes due to the
 * 0.9.0-0.14.0 missing ML-DSA keypair bug. All live native settlements use
 * `window.qorex.native.signAndBroadcast` with hybrid ML-DSA-87 + secp256k1 signing
 * and gas fee >= 0.1 uqor/gas (40000 uqor for 400000 gas).
 */

import { discoverEvmProviders, type Eip6963ProviderDetail, toEvmAddress } from "@qorechain/evm";
import {
  ALGORITHM_ML_DSA_87,
  ML_DSA_87_PUBLIC_KEY_LENGTH,
  ML_DSA_87_SIGNATURE_LENGTH,
  PQC_HYBRID_TYPE_URL,
  parseAddress,
  pqKeyFromSeed,
  pqSign,
  pqVerify,
  toHex,
} from "@qorechain/qoresign";
import { CURRENCIES, type CurrencyCode, type SettlementTransfer, sha256Hex } from "./splitEngine";
import { DIANA_CHAIN_ID } from "./dianaVerifier";

export const QOREX_EIP6963_RDNS = "network.qore.qorex";

/** Guaranteed >= 0.1 uqor/gas on QoreChain Diana (40,000 / 400,000 = 0.10 uqor/gas). */
export const HYBRID_SETTLEMENT_FEE = {
  amount: [{ denom: "uqor", amount: "40000" }],
  gas: "400000",
} as const;

export interface QoreXNativeProvider {
  enable?: (chainId: string) => Promise<void>;
  getKey?: (chainId: string) => Promise<{ bech32Address?: string; address?: string; name?: string }>;
  getAccounts?: () => Promise<Array<{ address: string }>>;
  signAndBroadcast: (
    chainId: string,
    messages: Array<{ typeUrl: string; value: Record<string, unknown> }>,
    fee: { amount: Array<{ denom: string; amount: string }>; gas: string },
    memo?: string,
  ) => Promise<{
    transactionHash?: string;
    txhash?: string;
    hash?: string;
    code?: number;
    rawLog?: string;
  }>;
}

declare global {
  interface Window {
    qorex?: {
      native?: QoreXNativeProvider;
      ethereum?: {
        request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
      };
    };
  }
}

export interface WalletDetection {
  hasQoreXNative: boolean;
  hasQoreXEvm: boolean;
  eip6963Provider: Eip6963ProviderDetail | null;
  allEip6963Names: string[];
}

export interface ConnectedWalletState {
  connected: boolean;
  providerLabel: string;
  nativeAddress: string;
  evmAddress: string;
  canSignNativeHybrid: boolean;
}

export interface BuiltMsgSendPayload {
  chainId: string;
  typeUrl: "/cosmos.bank.v1beta1.MsgSend";
  value: {
    fromAddress: string;
    toAddress: string;
    amount: Array<{ denom: string; amount: string }>;
  };
  fee: {
    amount: Array<{ denom: string; amount: string }>;
    gas: string;
  };
  memo: string;
  expectedExtension: {
    "@type": typeof PQC_HYBRID_TYPE_URL;
    algorithm_id: typeof ALGORITHM_ML_DSA_87;
    signature_bytes: typeof ML_DSA_87_SIGNATURE_LENGTH;
    pubkey_bytes: typeof ML_DSA_87_PUBLIC_KEY_LENGTH;
  };
}

export interface OfflinePqcAttestation {
  algorithm: "ML-DSA-87 (FIPS 204 / Dilithium5)";
  algorithmId: number;
  message: string;
  publicKeyHexPreview: string;
  publicKeyBytes: number;
  signatureHexPreview: string;
  signatureBytes: number;
  verified: boolean;
}

export function validateQoreAddress(raw: string): { valid: boolean; bech32?: string; evm?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, error: "Address is required." };
  try {
    const parsed = parseAddress(trimmed);
    return {
      valid: true,
      bech32: parsed.bech32,
      evm: parsed.hex.toLowerCase(),
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : "Invalid QoreChain address (expected qor1… or 0x…).",
    };
  }
}

export async function detectQoreXWallet(): Promise<WalletDetection> {
  const hasQoreXNative = typeof window !== "undefined" && Boolean(window.qorex?.native?.signAndBroadcast);
  let providers: Eip6963ProviderDetail[] = [];
  if (typeof window !== "undefined") {
    try {
      providers = await discoverEvmProviders(250);
    } catch {
      providers = [];
    }
  }
  const qorexEvm = providers.find((p) => p.info.rdns === QOREX_EIP6963_RDNS) ?? null;
  return {
    hasQoreXNative,
    hasQoreXEvm: Boolean(qorexEvm || (typeof window !== "undefined" && window.qorex?.ethereum)),
    eip6963Provider: qorexEvm,
    allEip6963Names: providers.map((p) => `${p.info.name} (${p.info.rdns})`),
  };
}

export async function connectQoreXWallet(): Promise<ConnectedWalletState> {
  const detection = await detectQoreXWallet();

  // Preferred path: QoreX Native Hybrid lane (`window.qorex.native`)
  if (detection.hasQoreXNative && window.qorex?.native) {
    const native = window.qorex.native;
    if (native.enable) {
      await native.enable(DIANA_CHAIN_ID);
    }
    let nativeAddress = "";
    if (native.getKey) {
      const key = await native.getKey(DIANA_CHAIN_ID);
      nativeAddress = key.bech32Address || key.address || "";
    } else if (native.getAccounts) {
      const accounts = await native.getAccounts();
      nativeAddress = accounts[0]?.address || "";
    }
    if (!nativeAddress) {
      throw new Error("QoreX wallet enabled, but no Diana Testnet account was returned.");
    }
    return {
      connected: true,
      providerLabel: "QoreX Native (Hybrid ML-DSA-87)",
      nativeAddress,
      evmAddress: toEvmAddress(nativeAddress).toLowerCase(),
      canSignNativeHybrid: true,
    };
  }

  // Secondary path: EIP-6963 QoreX EVM provider (rdns === "network.qore.qorex")
  const evmProvider = detection.eip6963Provider?.provider ?? window.qorex?.ethereum;
  if (evmProvider) {
    const accounts = (await evmProvider.request({ method: "eth_requestAccounts" })) as string[];
    const evmAddress = (accounts?.[0] ?? "").toLowerCase();
    if (!evmAddress) {
      throw new Error("No EVM account authorized in QoreX.");
    }
    const parsed = parseAddress(evmAddress);
    return {
      connected: true,
      providerLabel: detection.eip6963Provider?.info.name || "QoreX EVM (EIP-6963)",
      nativeAddress: parsed.bech32,
      evmAddress: parsed.hex.toLowerCase(),
      canSignNativeHybrid: Boolean(window.qorex?.native?.signAndBroadcast),
    };
  }

  throw new Error(
    "QoreX extension not detected in this browser. Install QoreX for live ML-DSA-87 signing, or use Offline ML-DSA-87 Proof & Live Diana TX Verifier below.",
  );
}

export function buildMsgSendSettlement(
  transfer: SettlementTransfer,
  currency: CurrencyCode,
  overrideFromAddress?: string,
): BuiltMsgSendPayload {
  const cfg = CURRENCIES[currency];
  return {
    chainId: DIANA_CHAIN_ID,
    typeUrl: "/cosmos.bank.v1beta1.MsgSend",
    value: {
      fromAddress: overrideFromAddress || transfer.from.address,
      toAddress: transfer.to.address,
      amount: [
        {
          denom: cfg.nativeDenom,
          amount: String(transfer.amountMicro),
        },
      ],
    },
    fee: {
      amount: HYBRID_SETTLEMENT_FEE.amount.map((c) => ({ ...c })),
      gas: HYBRID_SETTLEMENT_FEE.gas,
    },
    memo: transfer.memo,
    expectedExtension: {
      "@type": PQC_HYBRID_TYPE_URL,
      algorithm_id: ALGORITHM_ML_DSA_87,
      signature_bytes: ML_DSA_87_SIGNATURE_LENGTH,
      pubkey_bytes: ML_DSA_87_PUBLIC_KEY_LENGTH,
    },
  };
}

/**
 * Broadcasts a real hybrid-signed (secp256k1 + ML-DSA-87) settlement leg through QoreX.
 */
export async function broadcastHybridSettlement(
  transfer: SettlementTransfer,
  currency: CurrencyCode,
  senderAddress?: string,
): Promise<{ txHash: string; payload: BuiltMsgSendPayload }> {
  const payload = buildMsgSendSettlement(transfer, currency, senderAddress);

  if (typeof window === "undefined" || !window.qorex?.native?.signAndBroadcast) {
    throw new Error(
      "QoreX native hybrid signer (window.qorex.native.signAndBroadcast) is unavailable in this browser. Preview the signed payload or verify an existing Diana TX hash instead.",
    );
  }

  const res = await window.qorex.native.signAndBroadcast(
    payload.chainId,
    [{ typeUrl: payload.typeUrl, value: payload.value }],
    payload.fee,
    payload.memo,
  );

  if (typeof res.code === "number" && res.code !== 0) {
    throw new Error(`Diana broadcast failed (code ${res.code}): ${res.rawLog || "unknown error"}`);
  }

  const txHash = (res.transactionHash || res.txhash || res.hash || "").trim().toUpperCase();
  if (!txHash) {
    throw new Error("QoreX broadcast completed without returning a transaction hash.");
  }

  return { txHash, payload };
}

/**
 * Generates and independently verifies a genuine FIPS 204 ML-DSA-87 signature
 * using @qorechain/qoresign over the settlement leg's canonical intent string.
 * Uses an ephemeral deterministic demo seed derived from the leg memo (never any user secret!).
 */
export function runOfflineMlDsa87Proof(
  transfer: SettlementTransfer,
  currency: CurrencyCode,
): OfflinePqcAttestation {
  const canonicalMessage = `${transfer.memo}|${transfer.from.address}|${transfer.to.address}|${transfer.amountMicro}|${CURRENCIES[currency].nativeDenom}|${DIANA_CHAIN_ID}`;

  // Ephemeral non-spendable demonstration seed derived strictly from public bill metadata.
  const seedHex = sha256Hex(`qoresplit-demo-ephemeral-seed:${canonicalMessage}`);
  const seed = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    seed[i] = parseInt(seedHex.slice(i * 2, i * 2 + 2), 16);
  }

  const keypair = pqKeyFromSeed(seed);
  const messageBytes = new TextEncoder().encode(canonicalMessage);
  const signature = pqSign(keypair.secretKey, messageBytes);
  const verified = pqVerify(keypair.publicKey, messageBytes, signature);

  const pubHex = toHex(keypair.publicKey);
  const sigHex = toHex(signature);

  return {
    algorithm: "ML-DSA-87 (FIPS 204 / Dilithium5)",
    algorithmId: ALGORITHM_ML_DSA_87,
    message: canonicalMessage,
    publicKeyHexPreview: `0x${pubHex.slice(0, 16)}…${pubHex.slice(-12)}`,
    publicKeyBytes: keypair.publicKey.length,
    signatureHexPreview: `0x${sigHex.slice(0, 16)}…${sigHex.slice(-12)}`,
    signatureBytes: signature.length,
    verified,
  };
}
