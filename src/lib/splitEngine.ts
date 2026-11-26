/**
 * QoreSplit Exact Micro-Unit Settlement Engine
 *
 * Uses integer micro-units (10^6 per QOR or fUSD) throughout to eliminate
 * IEEE-754 floating-point drift and guarantee strict zero-sum conservation:
 *   sum(participant.netMicro) === 0
 */

export type CurrencyCode = "QOR" | "fUSD";

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  label: string;
  nativeDenom: string;
  decimals: number;
  contractCurrencyId: 0 | 1;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  QOR: {
    code: "QOR",
    symbol: "QOR",
    label: "QoreChain Native (QOR)",
    nativeDenom: "uqor",
    decimals: 6,
    contractCurrencyId: 0,
  },
  fUSD: {
    code: "fUSD",
    symbol: "fUSD",
    label: "Fest USD (Diana Testnet)",
    nativeDenom: "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA",
    decimals: 6,
    contractCurrencyId: 1,
  },
};

export const MICRO_UNIT = 1_000_000;
export const SETTLEMENT_MEMO_PREFIX = "qoresplit:v1";

export interface Participant {
  id: string;
  name: string;
  address: string; // qor1...
}

export interface Expense {
  id: string;
  title: string;
  amountMicro: number; // positive integer micro-units (10^6)
  paidById: string;
  splitAmongIds: string[];
  category?: string;
  createdAt?: string;
}

export interface ParticipantBalance {
  participant: Participant;
  paidMicro: number;
  owedMicro: number;
  netMicro: number; // positive => creditor (to receive), negative => debtor (to pay)
}

export interface SettlementTransfer {
  legIndex: number;
  from: Participant;
  to: Participant;
  amountMicro: number;
  memo: string;
}

export interface SettlementPlan {
  groupTitle: string;
  currency: CurrencyCode;
  billHash: string; // 64-char lowercase hex SHA-256
  billHashShort: string; // first 16 hex chars used in memo
  totalSpendMicro: number;
  balances: ParticipantBalance[];
  netSumMicro: number; // strictly 0
  transfers: SettlementTransfer[];
  expenseCount: number;
  naiveTransferCount: number;
  optimizedTransferCount: number;
  savedTransactions: number;
  reductionPercent: number;
}

export interface ParsedSettlementMemo {
  valid: boolean;
  version: string;
  billHashPrefix: string;
  legIndex: number;
}

/**
 * Pure RFC 6234 synchronous SHA-256 returning 64-char lowercase hex.
 * Avoids async WebCrypto races and works identically in browsers and Node/Vitest.
 */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Exact decimal string -> integer micro-units (10^6) with zero floating-point error.
 * Example: "12.345" -> 12345000, "0.000001" -> 1.
 */
export function parseAmountToMicro(raw: string): number {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid amount "${raw}": expected a non-negative decimal number.`);
  }
  const [wholePart, fracPart = ""] = cleaned.split(".");
  if (fracPart.length > 6) {
    throw new Error(`Amount "${raw}" exceeds 6 decimal places (micro-unit precision).`);
  }
  const paddedFrac = fracPart.padEnd(6, "0");
  const combined = Number(wholePart) * MICRO_UNIT + Number(paddedFrac);
  if (!Number.isSafeInteger(combined) || combined < 0) {
    throw new Error(`Amount "${raw}" overflows safe integer micro-units.`);
  }
  return combined;
}

/**
 * Formats integer micro-units back to human-readable currency text.
 */
export function formatMicro(amountMicro: number, opts?: { signed?: boolean; trimTrailingZeros?: boolean; maxDecimals?: number }): string {
  const sign = amountMicro < 0 ? "-" : opts?.signed && amountMicro > 0 ? "+" : "";
  const abs = Math.abs(Math.trunc(amountMicro));
  const whole = Math.floor(abs / MICRO_UNIT);
  const frac = String(abs % MICRO_UNIT).padStart(6, "0");
  const maxDecimals = opts?.maxDecimals ?? 6;
  const sliced = frac.slice(0, maxDecimals);
  const formattedFrac = opts?.trimTrailingZeros
    ? sliced.replace(/0+$/, "").padEnd(Math.min(2, maxDecimals), "0")
    : sliced;
  const wholeFormatted = whole.toLocaleString("en-US");
  return formattedFrac.length > 0 ? `${sign}${wholeFormatted}.${formattedFrac}` : `${sign}${wholeFormatted}`;
}

/**
 * Splits an integer micro-unit amount across N participants with deterministic
 * remainder ("dust") allocation so sum(shares) === amountMicro ALWAYS.
 */
export function splitMicroExact(amountMicro: number, participantIds: string[]): Map<string, number> {
  if (!Number.isSafeInteger(amountMicro) || amountMicro < 0) {
    throw new Error(`Invalid micro-unit amount: ${amountMicro}`);
  }
  const uniqueIds = Array.from(new Set(participantIds));
  if (uniqueIds.length === 0) {
    throw new Error("Expense must be split among at least one participant.");
  }

  // Sort participant IDs deterministically so remainder allocation never depends on array order.
  const sortedIds = [...uniqueIds].sort((a, b) => a.localeCompare(b));
  const baseShare = Math.floor(amountMicro / sortedIds.length);
  const remainder = amountMicro - baseShare * sortedIds.length;

  const shares = new Map<string, number>();
  sortedIds.forEach((id, idx) => {
    shares.set(id, baseShare + (idx < remainder ? 1 : 0));
  });
  return shares;
}

/**
 * Computes deterministic SHA-256 commitment over canonical bill fields.
 */
export function computeBillHash(
  groupTitle: string,
  currency: CurrencyCode,
  participants: Participant[],
  expenses: Expense[],
): string {
  const canonical = {
    schema: SETTLEMENT_MEMO_PREFIX,
    groupTitle: groupTitle.trim(),
    currency,
    participants: [...participants]
      .map((p) => ({ id: p.id, address: p.address.trim().toLowerCase() }))
      .sort((a, b) => a.address.localeCompare(b.address) || a.id.localeCompare(b.id)),
    expenses: [...expenses]
      .map((e) => ({
        id: e.id,
        title: e.title.trim(),
        amountMicro: e.amountMicro,
        paidById: e.paidById,
        splitAmongIds: [...new Set(e.splitAmongIds)].sort(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
  return sha256Hex(JSON.stringify(canonical));
}

export function encodeSettlementMemo(billHash: string, legIndex: number): string {
  const shortHash = billHash.toLowerCase().replace(/^0x/, "").slice(0, 16);
  return `${SETTLEMENT_MEMO_PREFIX}:${shortHash}:${legIndex}`;
}

export function parseSettlementMemo(memo: string): ParsedSettlementMemo | null {
  const trimmed = memo.trim();
  const match = /^qoresplit:(v\d+):([a-f0-9]{12,64}):(\d+)$/i.exec(trimmed);
  if (!match) return null;
  return {
    valid: true,
    version: match[1].toLowerCase(),
    billHashPrefix: match[2].toLowerCase(),
    legIndex: Number(match[3]),
  };
}

/**
 * Runs the exact micro-unit accounting and greedy minimum cash-flow transfer optimizer.
 */
export function computeSettlementPlan(
  groupTitle: string,
  currency: CurrencyCode,
  participants: Participant[],
  expenses: Expense[],
): SettlementPlan {
  const byId = new Map<string, Participant>();
  const paidMap = new Map<string, number>();
  const owedMap = new Map<string, number>();

  for (const p of participants) {
    byId.set(p.id, p);
    paidMap.set(p.id, 0);
    owedMap.set(p.id, 0);
  }

  let totalSpendMicro = 0;
  let naiveTransferCount = 0;

  for (const exp of expenses) {
    if (!byId.has(exp.paidById)) continue;
    const validSplitIds = exp.splitAmongIds.filter((id) => byId.has(id));
    if (validSplitIds.length === 0 || exp.amountMicro <= 0) continue;

    totalSpendMicro += exp.amountMicro;
    paidMap.set(exp.paidById, (paidMap.get(exp.paidById) ?? 0) + exp.amountMicro);

    const shares = splitMicroExact(exp.amountMicro, validSplitIds);
    for (const [id, share] of shares.entries()) {
      owedMap.set(id, (owedMap.get(id) ?? 0) + share);
      if (id !== exp.paidById && share > 0) {
        naiveTransferCount += 1;
      }
    }
  }

  const balances: ParticipantBalance[] = participants.map((p) => {
    const paidMicro = paidMap.get(p.id) ?? 0;
    const owedMicro = owedMap.get(p.id) ?? 0;
    return {
      participant: p,
      paidMicro,
      owedMicro,
      netMicro: paidMicro - owedMicro,
    };
  });

  const netSumMicro = balances.reduce((acc, b) => acc + b.netMicro, 0);
  if (netSumMicro !== 0) {
    throw new Error(`Micro-unit conservation invariant violated: netSumMicro=${netSumMicro}`);
  }

  const billHash = computeBillHash(groupTitle, currency, participants, expenses);
  const billHashShort = billHash.slice(0, 16);

  // Greedy minimum cash-flow settlement:
  // Repeatedly match largest debtor with largest creditor, tie-breaking deterministically by address.
  const debtors = balances
    .filter((b) => b.netMicro < 0)
    .map((b) => ({ participant: b.participant, remaining: -b.netMicro }));
  const creditors = balances
    .filter((b) => b.netMicro > 0)
    .map((b) => ({ participant: b.participant, remaining: b.netMicro }));

  const transfers: SettlementTransfer[] = [];

  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort((a, b) => b.remaining - a.remaining || a.participant.address.localeCompare(b.participant.address));
    creditors.sort((a, b) => b.remaining - a.remaining || a.participant.address.localeCompare(b.participant.address));

    const debtor = debtors[0];
    const creditor = creditors[0];
    const amountMicro = Math.min(debtor.remaining, creditor.remaining);

    if (amountMicro > 0) {
      const legIndex = transfers.length;
      transfers.push({
        legIndex,
        from: debtor.participant,
        to: creditor.participant,
        amountMicro,
        memo: encodeSettlementMemo(billHash, legIndex),
      });
    }

    debtor.remaining -= amountMicro;
    creditor.remaining -= amountMicro;

    if (debtor.remaining === 0) debtors.shift();
    if (creditor.remaining === 0) creditors.shift();
  }

  const expenseCount = expenses.length;
  const optimizedTransferCount = transfers.length;
  const baseline = Math.max(expenseCount, naiveTransferCount);
  const savedTransactions = Math.max(0, baseline - optimizedTransferCount);
  const reductionPercent = baseline > 0 ? Math.round((savedTransactions / baseline) * 100) : 0;

  return {
    groupTitle,
    currency,
    billHash,
    billHashShort,
    totalSpendMicro,
    balances,
    netSumMicro,
    transfers,
    expenseCount,
    naiveTransferCount,
    optimizedTransferCount,
    savedTransactions,
    reductionPercent,
  };
}
