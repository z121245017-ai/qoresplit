import { describe, expect, it } from "vitest";
import {
  computeBillHash,
  computeSettlementPlan,
  encodeSettlementMemo,
  formatMicro,
  parseAmountToMicro,
  parseSettlementMemo,
  sha256Hex,
  splitMicroExact,
  type Expense,
  type Participant,
} from "./splitEngine";
import {
  parseDianaTxResponse,
  parseEvmPqcKeyStatusHex,
  parsePqcAccountResponse,
} from "./dianaVerifier";
import {
  buildMsgSendSettlement,
  HYBRID_SETTLEMENT_FEE,
  runOfflineMlDsa87Proof,
  validateQoreAddress,
} from "./qorexWallet";
import { GROUP_PRESETS, REGISTERED_USER_ADDRESS } from "./presets";
import { encodeCommitBillCalldata } from "./splitLedgerAbi";

const MEMBERS: Participant[] = [
  { id: "a", name: "Alice", address: REGISTERED_USER_ADDRESS },
  { id: "b", name: "Bob", address: "qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu" },
  { id: "c", name: "Charlie", address: "qor12k54uyuewqjus6pvjzpc2z4c6kw5m7m4ukr95a" },
  { id: "d", name: "Dave", address: "qor178nscfyp0cq2ac5x7un4u98xrj4ayp6pt0kw08" },
];

describe("splitEngine — exact micro-unit conservation & optimization", () => {
  it("computes standard RFC 6234 SHA-256 test vectors", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("parses decimal strings into exact integer micro-units without float drift", () => {
    expect(parseAmountToMicro("0.1")).toBe(100_000);
    expect(parseAmountToMicro("0.2")).toBe(200_000);
    expect(parseAmountToMicro("0.1") + parseAmountToMicro("0.2")).toBe(parseAmountToMicro("0.3"));
    expect(parseAmountToMicro("1,234.567891")).toBe(1_234_567_891);
    expect(parseAmountToMicro("42")).toBe(42_000_000);
    expect(() => parseAmountToMicro("-5")).toThrow();
    expect(() => parseAmountToMicro("1.1234567")).toThrow();
    expect(() => parseAmountToMicro("abc")).toThrow();
  });

  it("formats micro-units cleanly with optional sign and trimming", () => {
    expect(formatMicro(12_500_000, { trimTrailingZeros: true })).toBe("12.50");
    expect(formatMicro(-3_333_334, { signed: true })).toBe("-3.333334");
    expect(formatMicro(1_000_000, { signed: true, trimTrailingZeros: true })).toBe("+1.00");
  });

  it("distributes indivisible rounding dust deterministically and conserves every uqor", () => {
    const shares = splitMicroExact(10_000_000, ["c", "a", "b"]);
    const total = Array.from(shares.values()).reduce((s, v) => s + v, 0);
    expect(total).toBe(10_000_000);
    expect(shares.get("a")).toBe(3_333_334);
    expect(shares.get("b")).toBe(3_333_333);
    expect(shares.get("c")).toBe(3_333_333);

    // Order-independent determinism
    const sharesReordered = splitMicroExact(10_000_000, ["b", "c", "a"]);
    expect(sharesReordered.get("a")).toBe(shares.get("a"));
    expect(sharesReordered.get("b")).toBe(shares.get("b"));
    expect(sharesReordered.get("c")).toBe(shares.get("c"));

    // Extreme dust: 1 micro-unit split among 4 members
    const tiny = splitMicroExact(1, ["d", "b", "c", "a"]);
    expect(Array.from(tiny.values()).reduce((s, v) => s + v, 0)).toBe(1);
    expect(tiny.get("a")).toBe(1);
    expect(tiny.get("b")).toBe(0);
  });

  it("collapses Hackathon Team Dinner preset from 6 expenses into <=3 minimal transfers with netSum === 0", () => {
    const preset = GROUP_PRESETS[0];
    const plan = computeSettlementPlan(
      preset.groupTitle,
      preset.currency,
      preset.participants,
      preset.expenses,
    );

    expect(plan.netSumMicro).toBe(0);
    expect(plan.expenseCount).toBe(6);
    expect(plan.optimizedTransferCount).toBeLessThanOrEqual(3);
    expect(plan.savedTransactions).toBeGreaterThan(0);

    // Verify applying transfers zeros out every single participant's balance!
    const residual = new Map(plan.balances.map((b) => [b.participant.id, b.netMicro]));
    for (const t of plan.transfers) {
      residual.set(t.from.id, (residual.get(t.from.id) ?? 0) + t.amountMicro);
      residual.set(t.to.id, (residual.get(t.to.id) ?? 0) - t.amountMicro);
    }
    for (const val of residual.values()) {
      expect(val).toBe(0);
    }
  });

  it("eliminates perfectly cancelling circular debts into 0 transfers", () => {
    const expenses: Expense[] = [
      { id: "e1", title: "Coffee", amountMicro: 10_000_000, paidById: "a", splitAmongIds: ["a", "b"] },
      { id: "e2", title: "Lunch", amountMicro: 10_000_000, paidById: "b", splitAmongIds: ["a", "b"] },
    ];
    const plan = computeSettlementPlan("Cycle Test", "QOR", MEMBERS.slice(0, 2), expenses);
    expect(plan.netSumMicro).toBe(0);
    expect(plan.transfers).toHaveLength(0);
  });

  it("produces deterministic billHash regardless of array ordering and changes on 1 uqor mutation", () => {
    const expenses: Expense[] = [
      { id: "e1", title: "Dinner", amountMicro: 33_333_333, paidById: "a", splitAmongIds: ["a", "b", "c"] },
      { id: "e2", title: "Taxi", amountMicro: 12_000_000, paidById: "b", splitAmongIds: ["a", "b", "c"] },
    ];
    const h1 = computeBillHash("Demo", "QOR", MEMBERS.slice(0, 3), expenses);
    const h2 = computeBillHash("Demo", "QOR", [...MEMBERS.slice(0, 3)].reverse(), [...expenses].reverse());
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[a-f0-9]{64}$/);

    const mutated = expenses.map((e, i) => (i === 0 ? { ...e, amountMicro: e.amountMicro + 1 } : e));
    const h3 = computeBillHash("Demo", "QOR", MEMBERS.slice(0, 3), mutated);
    expect(h3).not.toBe(h1);
  });

  it("encodes and decodes qoresplit settlement memos cleanly", () => {
    const hash = "ab12cd34ef567890" + "0".repeat(48);
    const memo = encodeSettlementMemo(hash, 2);
    expect(memo).toBe("qoresplit:v1:ab12cd34ef567890:2");

    const parsed = parseSettlementMemo(memo);
    expect(parsed).toEqual({
      valid: true,
      version: "v1",
      billHashPrefix: "ab12cd34ef567890",
      legIndex: 2,
    });
    expect(parseSettlementMemo("random faucet memo")).toBeNull();
  });
});

describe("dianaVerifier — live Diana REST & EVM 0x...0a02 response parsing", () => {
  it("parses registered PoP=true, legacy PoP=false, and unregistered PQC accounts", () => {
    const verified = parsePqcAccountResponse("qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu", {
      found: true,
      account: {
        address: "qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu",
        public_key: "A".repeat(3456),
        algorithm_id: 1,
        algorithm_name: "dilithium5",
        key_type: "hybrid",
        possession_proven: true,
        created_at_height: "10783768",
      },
    });
    expect(verified.found).toBe(true);
    expect(verified.algorithmId).toBe(1);
    expect(verified.possessionProven).toBe(true);
    expect(verified.publicKeyBytes).toBe(2592);
    expect(verified.evmAddress).toMatch(/^0x[a-f0-9]{40}$/);

    const unreg = parsePqcAccountResponse(REGISTERED_USER_ADDRESS, { found: false, account: null });
    expect(unreg.found).toBe(false);
    expect(unreg.possessionProven).toBe(false);
    expect(unreg.evmAddress).toBe("0x96db14a18c146b5e5f7d38eb3eaea147d8144133");
  });

  it("parses Diana EVM 0x...0a02 4-word and legacy 3-word ABI responses", () => {
    const w = (n: number) => n.toString(16).padStart(64, "0");
    // 4-word response: registered=1, algo=1, offset=0x80 (128), possessionProven=1
    const hex4 = "0x" + w(1) + w(1) + w(128) + w(1) + w(0);
    expect(parseEvmPqcKeyStatusHex(hex4)).toEqual({
      registered: true,
      algorithmId: 1,
      possessionProven: true,
      quantumVerified: true,
    });

    // 4-word response with possessionProven=0
    const hex4NoPop = "0x" + w(1) + w(1) + w(128) + w(0) + w(0);
    expect(parseEvmPqcKeyStatusHex(hex4NoPop).quantumVerified).toBe(false);

    // 3-word legacy response: offset=0x60 (96)
    const hex3 = "0x" + w(1) + w(1) + w(96) + w(0);
    expect(parseEvmPqcKeyStatusHex(hex3)).toEqual({
      registered: true,
      algorithmId: 1,
      possessionProven: false,
      quantumVerified: false,
    });
  });

  it("decodes real Diana Testnet hybrid MsgSend tx with PQCHybridSignature & pqc_hybrid_verify", () => {
    const sample = {
      tx: {
        body: {
          messages: [
            {
              "@type": "/cosmos.bank.v1beta1.MsgSend",
              from_address: "qor178nscfyp0cq2ac5x7un4u98xrj4ayp6pt0kw08",
              to_address: "qor1gmvm2r6landeyh6hq4cdzhhx0jnl37cepec8j0",
              amount: [{ denom: "uqor", amount: "15000000" }],
            },
          ],
          memo: "qoresplit:v1:deadbeef12345678:0",
          extension_options: [
            {
              "@type": "/qorechain.pqc.v1.PQCHybridSignature",
              algorithm_id: 1,
              pqc_signature: "A".repeat(6170) + "==",
            },
          ],
        },
        auth_info: {
          fee: {
            amount: [{ denom: "uqor", amount: "40000" }],
            gas_limit: "400000",
          },
        },
      },
      tx_response: {
        txhash: "9947675B44D965C741AD3315A5BA98991243BA77A19B15079BBF1CB19BDC7939",
        height: "10784579",
        code: 0,
        gas_wanted: "400000",
        gas_used: "217275",
        timestamp: "2026-11-26T10:59:56Z",
        events: [
          {
            type: "pqc_verify",
            attributes: [
              { key: "address", value: "qor178nscfyp0cq2ac5x7un4u98xrj4ayp6pt0kw08" },
              { key: "algorithm_id", value: "dilithium5" },
              { key: "hybrid_mode", value: "required" },
              { key: "status", value: "algorithm_active" },
            ],
          },
          {
            type: "pqc_hybrid_verify",
            attributes: [
              { key: "address", value: "qor178nscfyp0cq2ac5x7un4u98xrj4ayp6pt0kw08" },
              { key: "algorithm_id", value: "dilithium5" },
              { key: "status", value: "verified" },
            ],
          },
        ],
      },
    };

    const parsed = parseDianaTxResponse(sample);
    expect(parsed.succeeded).toBe(true);
    expect(parsed.hasHybridExtension).toBe(true);
    expect(parsed.hybridAlgorithmId).toBe(1);
    expect(parsed.hybridSignatureBytes).toBe(4627);
    expect(parsed.pqcHybridVerifyEvent?.status).toBe("verified");
    expect(parsed.parsedMemo?.legIndex).toBe(0);
    expect(parsed.msgSends).toHaveLength(1);
  });
});

describe("qorexWallet & SplitLedger ABI — ML-DSA-87 signing & calldata", () => {
  it("enforces Diana minimum gas price >= 0.1 uqor/gas and builds valid MsgSend payloads", () => {
    const preset = GROUP_PRESETS[0];
    const plan = computeSettlementPlan(
      preset.groupTitle,
      preset.currency,
      preset.participants,
      preset.expenses,
    );
    const payload = buildMsgSendSettlement(plan.transfers[0], "QOR");
    const feeUqor = Number(HYBRID_SETTLEMENT_FEE.amount[0].amount);
    const gasLimit = Number(HYBRID_SETTLEMENT_FEE.gas);
    expect(feeUqor / gasLimit).toBeGreaterThanOrEqual(0.1);
    expect(payload.typeUrl).toBe("/cosmos.bank.v1beta1.MsgSend");
    expect(payload.value.amount[0].denom).toBe("uqor");
    expect(payload.expectedExtension.algorithm_id).toBe(1);
    expect(payload.expectedExtension.signature_bytes).toBe(4627);

    // Encode EVM SplitLedger commitBill calldata
    const calldata = encodeCommitBillCalldata(plan);
    expect(calldata).toMatch(/^0x[a-f0-9]+$/i);
    expect(calldata.length).toBeGreaterThan(200);
  });

  it("signs and verifies a real FIPS 204 ML-DSA-87 proof via @qorechain/qoresign", () => {
    const preset = GROUP_PRESETS[0];
    const plan = computeSettlementPlan(
      preset.groupTitle,
      preset.currency,
      preset.participants,
      preset.expenses,
    );
    const proof = runOfflineMlDsa87Proof(plan.transfers[0], "QOR");
    expect(proof.verified).toBe(true);
    expect(proof.algorithmId).toBe(1);
    expect(proof.publicKeyBytes).toBe(2592);
    expect(proof.signatureBytes).toBe(4627);

    // Validate unified qor1 / 0x address normalization
    const check = validateQoreAddress("0x96db14a18c146b5e5f7d38eb3eaea147d8144133");
    expect(check.valid).toBe(true);
    expect(check.bech32).toBe(REGISTERED_USER_ADDRESS);
  });
});
