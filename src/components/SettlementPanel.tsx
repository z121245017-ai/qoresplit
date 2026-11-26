import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FileCheck2,
  Fingerprint,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  AlertCircle,
} from "lucide-react";
import {
  CURRENCIES,
  formatMicro,
  type SettlementPlan,
  type SettlementTransfer,
} from "../lib/splitEngine";
import {
  DIANA_EXPLORER_URL,
  fetchDianaTx,
  fetchLatestDianaHybridMsgSendHash,
  type AccountPqcStatus,
  type VerifiedDianaTx,
} from "../lib/dianaVerifier";
import {
  broadcastHybridSettlement,
  buildMsgSendSettlement,
  runOfflineMlDsa87Proof,
  type ConnectedWalletState,
  type OfflinePqcAttestation,
} from "../lib/qorexWallet";
import { SAMPLE_LIVE_DIANA_HYBRID_TX } from "../lib/presets";
import { encodeCommitBillCalldata } from "../lib/splitLedgerAbi";

interface SettlementPanelProps {
  plan: SettlementPlan;
  wallet: ConnectedWalletState | null;
  pqcStatuses: Record<string, AccountPqcStatus>;
  settledLegs: Record<string, string>; // key: `${billHash}:${legIndex}` -> txHash
  onMarkLegSettled: (legKey: string, txHash: string) => void;
}

export function SettlementPanel({
  plan,
  wallet,
  pqcStatuses,
  settledLegs,
  onMarkLegSettled,
}: SettlementPanelProps): JSX.Element {
  const [expandedPreview, setExpandedPreview] = useState<number | null>(null);
  const [offlineProofs, setOfflineProofs] = useState<Record<string, OfflinePqcAttestation>>({});
  const [legBusy, setLegBusy] = useState<number | null>(null);
  const [legMessage, setLegMessage] = useState<{
    legIndex: number;
    kind: "info" | "error" | "success";
    text: string;
  } | null>(null);
  const [attachLegIndex, setAttachLegIndex] = useState<number | null>(null);
  const [attachHashInput, setAttachHashInput] = useState("");

  // Live Diana Testnet TX Hash Verifier state
  const [txInput, setTxInput] = useState("");
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [verifiedTx, setVerifiedTx] = useState<VerifiedDianaTx | null>(null);

  // Copy feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showEvmCalldata, setShowEvmCalldata] = useState(false);

  const currencyCfg = CURRENCIES[plan.currency];
  const evmCalldata = plan.balances.length > 0 ? encodeCommitBillCalldata(plan) : "0x";

  function copyText(key: string, text: string): void {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  }

  async function handleSettleLeg(transfer: SettlementTransfer): Promise<void> {
    setLegMessage(null);
    setLegBusy(transfer.legIndex);
    try {
      const { txHash } = await broadcastHybridSettlement(
        transfer,
        plan.currency,
        wallet?.nativeAddress,
      );
      const legKey = `${plan.billHash}:${transfer.legIndex}`;
      onMarkLegSettled(legKey, txHash);
      setLegMessage({
        legIndex: transfer.legIndex,
        kind: "success",
        text: `Hybrid ML-DSA-87 settlement broadcast on Diana! TX ${txHash.slice(0, 14)}…`,
      });
      setTxInput(txHash);
    } catch (err) {
      setExpandedPreview(transfer.legIndex);
      setLegMessage({
        legIndex: transfer.legIndex,
        kind: "info",
        text:
          err instanceof Error
            ? err.message
            : "QoreX extension not available; opened Signed-TX preview instead.",
      });
    } finally {
      setLegBusy(null);
    }
  }

  function handleRunOfflineProof(transfer: SettlementTransfer): void {
    const key = `${plan.billHash}:${transfer.legIndex}`;
    const attestation = runOfflineMlDsa87Proof(transfer, plan.currency);
    setOfflineProofs((prev) => ({ ...prev, [key]: attestation }));
    setExpandedPreview(transfer.legIndex);
  }

  async function handleVerifyTxHash(hashToVerify: string): Promise<void> {
    setTxError(null);
    setTxLoading(true);
    try {
      const result = await fetchDianaTx(hashToVerify);
      setVerifiedTx(result);
    } catch (err) {
      setVerifiedTx(null);
      setTxError(err instanceof Error ? err.message : "Failed to inspect transaction.");
    } finally {
      setTxLoading(false);
    }
  }

  async function handleVerifierSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!txInput.trim()) {
      setTxError("Paste a 64-char Diana Testnet transaction hash.");
      return;
    }
    await handleVerifyTxHash(txInput);
  }

  async function handleLoadSampleTx(): Promise<void> {
    setTxError(null);
    setTxLoading(true);
    try {
      const latest = await fetchLatestDianaHybridMsgSendHash();
      const targetHash = latest || SAMPLE_LIVE_DIANA_HYBRID_TX;
      setTxInput(targetHash);
      const result = await fetchDianaTx(targetHash);
      setVerifiedTx(result);
    } catch {
      try {
        setTxInput(SAMPLE_LIVE_DIANA_HYBRID_TX);
        const result = await fetchDianaTx(SAMPLE_LIVE_DIANA_HYBRID_TX);
        setVerifiedTx(result);
      } catch (err) {
        setTxError(err instanceof Error ? err.message : "Could not load sample Diana tx.");
      }
    } finally {
      setTxLoading(false);
    }
  }

  function handleAttachTxSubmit(e: FormEvent, legIndex: number): void {
    e.preventDefault();
    const clean = attachHashInput.trim().replace(/^0x/i, "").toUpperCase();
    if (!/^[A-F0-9]{64}$/.test(clean)) {
      setLegMessage({
        legIndex,
        kind: "error",
        text: "Enter a valid 64-character hex Diana transaction hash.",
      });
      return;
    }
    onMarkLegSettled(`${plan.billHash}:${legIndex}`, clean);
    setAttachLegIndex(null);
    setAttachHashInput("");
    setTxInput(clean);
    void handleVerifyTxHash(clean);
  }

  function buildMarkdownReceipt(): string {
    const lines = [
      `# QoreSplit Post-Quantum Settlement Receipt`,
      ``,
      `- **Group**: ${plan.groupTitle}`,
      `- **Network**: QoreChain Diana Testnet (\`qorechain-diana\` / EVM \`9800\`)`,
      `- **Currency**: ${plan.currency} (\`${currencyCfg.nativeDenom}\`)`,
      `- **Total Spend**: ${formatMicro(plan.totalSpendMicro, { trimTrailingZeros: true })} ${plan.currency}`,
      `- **Deterministic Bill Hash (SHA-256)**: \`${plan.billHash}\``,
      `- **Optimization**: ${plan.expenseCount} expenses → ${plan.optimizedTransferCount} hybrid transfers (saved ${plan.savedTransactions})`,
      ``,
      `## Settlement Legs`,
      ...plan.transfers.map((t) => {
        const tx = settledLegs[`${plan.billHash}:${t.legIndex}`];
        const status = tx ? `Settled ([${tx.slice(0, 12)}…](${DIANA_EXPLORER_URL}/tx/${tx}))` : "Pending QoreX Hybrid Broadcast";
        return `${t.legIndex + 1}. **${t.from.name}** (\`${t.from.address}\`) → **${t.to.name}** (\`${t.to.address}\`): **${formatMicro(t.amountMicro, { trimTrailingZeros: true })} ${plan.currency}** · Memo \`${t.memo}\` · ${status}`;
      }),
      ``,
      `## Participant ML-DSA-87 Status`,
      ...plan.balances.map(({ participant, netMicro }) => {
        const st = pqcStatuses[participant.address];
        const badge =
          st?.found && st.algorithmId === 1 && st.possessionProven
            ? "ML-DSA-87 Verified (PoP)"
            : st?.found && st.algorithmId === 1
              ? "ML-DSA-87 Registered"
              : "Unregistered";
        return `- ${participant.name} (\`${participant.address}\`): ${formatMicro(netMicro, { signed: true, trimTrailingZeros: true })} ${plan.currency} · ${badge}`;
      }),
    ];
    return lines.join("\n");
  }

  function buildJsonReceipt(): string {
    return JSON.stringify(
      {
        schema: "qoresplit:receipt:v1",
        chainId: "qorechain-diana",
        evmChainId: 9800,
        pqcPrecompile: "0x0000000000000000000000000000000000000a02",
        groupTitle: plan.groupTitle,
        currency: plan.currency,
        nativeDenom: currencyCfg.nativeDenom,
        billHash: plan.billHash,
        totalSpendMicro: plan.totalSpendMicro,
        netSumMicro: plan.netSumMicro,
        transactionsSaved: `${plan.expenseCount} -> ${plan.optimizedTransferCount}`,
        transfers: plan.transfers.map((t) => ({
          legIndex: t.legIndex,
          from: t.from.address,
          to: t.to.address,
          amountMicro: t.amountMicro,
          memo: t.memo,
          txHash: settledLegs[`${plan.billHash}:${t.legIndex}`] || null,
        })),
      },
      null,
      2,
    );
  }

  return (
    <div className="column-stack">
      {/* Minimum Cash-Flow Settlement Plan */}
      <section className="card" aria-label="Optimal settlement plan">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Sparkles size={17} color="#2dd4bf" />
              Minimum Cash-Flow Settlement Plan
            </h2>
            <p className="card-desc">
              Broadcast via <code>window.qorex.native.signAndBroadcast</code> (ML-DSA-87 + secp256k1 ·
              fee 40,000 uqor / 400k gas)
            </p>
          </div>
          <span className="badge badge-cyan tabular" data-testid="tx-saved-badge">
            {plan.expenseCount} expenses → {plan.optimizedTransferCount} transfers
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            padding: "8px 11px",
            borderRadius: 10,
            background: "rgba(7, 11, 20, 0.55)",
            border: "1px solid var(--border)",
            marginBottom: 12,
            fontSize: "0.76rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <Fingerprint size={14} color="#2dd4bf" />
            <span style={{ color: "#94a3b8" }}>Bill Hash (SHA-256):</span>
            <code className="mono" style={{ color: "#e2e8f0" }} data-testid="bill-hash-display">
              {plan.billHash.slice(0, 20)}…{plan.billHash.slice(-8)}
            </code>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => copyText("billHash", plan.billHash)}
          >
            <Copy size={12} />
            {copiedKey === "billHash" ? "Copied" : "Copy Hash"}
          </button>
        </div>

        <div className="transfer-list" data-testid="transfer-list">
          {plan.transfers.length === 0 ? (
            <div className="alert-banner alert-success">
              <CheckCircle2 size={16} />
              <span>All participant balances are perfectly even — zero transfers required!</span>
            </div>
          ) : (
            plan.transfers.map((transfer) => {
              const legKey = `${plan.billHash}:${transfer.legIndex}`;
              const settledHash = settledLegs[legKey];
              const isPreviewOpen = expandedPreview === transfer.legIndex;
              const proof = offlineProofs[legKey];
              const msgPayload = buildMsgSendSettlement(
                transfer,
                plan.currency,
                wallet?.nativeAddress,
              );

              return (
                <div
                  key={legKey}
                  className={`transfer-card ${settledHash ? "settled" : ""}`}
                  data-testid="transfer-card"
                >
                  <div className="transfer-top">
                    <div className="transfer-route">
                      <span>{transfer.from.name}</span>
                      <ArrowRight size={15} color="#38bdf8" />
                      <span>{transfer.to.name}</span>
                    </div>
                    <div className="transfer-amount tabular">
                      {formatMicro(transfer.amountMicro, { trimTrailingZeros: true })}{" "}
                      {plan.currency}
                    </div>
                  </div>

                  <div className="transfer-meta mono">
                    <span>Leg #{transfer.legIndex}</span>
                    <span>Memo: {transfer.memo}</span>
                    <span>Fee: 40,000 uqor (0.10/gas)</span>
                  </div>

                  <div className="transfer-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={legBusy === transfer.legIndex}
                      onClick={() => void handleSettleLeg(transfer)}
                      data-testid={`settle-leg-${transfer.legIndex}`}
                    >
                      <Send size={13} />
                      {legBusy === transfer.legIndex
                        ? "Signing Hybrid…"
                        : "Settle with QoreX (Hybrid ML-DSA-87)"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        setExpandedPreview(isPreviewOpen ? null : transfer.legIndex)
                      }
                      data-testid={`preview-leg-${transfer.legIndex}`}
                    >
                      <Code2 size={13} />
                      {isPreviewOpen ? "Hide Payload" : "Preview Signed TX"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleRunOfflineProof(transfer)}
                      data-testid={`offline-proof-leg-${transfer.legIndex}`}
                    >
                      <ShieldCheck size={13} />
                      {proof?.verified ? "ML-DSA-87 Verified ✓" : "Sign Offline Proof"}
                    </button>

                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        setAttachLegIndex(
                          attachLegIndex === transfer.legIndex ? null : transfer.legIndex,
                        )
                      }
                    >
                      Attach TX Hash
                    </button>
                  </div>

                  {settledHash && (
                    <div className="alert-banner alert-success">
                      <CheckCircle2 size={15} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        Settled on Diana:{" "}
                        <a
                          className="link mono"
                          href={`${DIANA_EXPLORER_URL}/tx/${settledHash}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {settledHash.slice(0, 18)}… <ExternalLink size={11} />
                        </a>
                      </div>
                    </div>
                  )}

                  {legMessage && legMessage.legIndex === transfer.legIndex && (
                    <div
                      className={`alert-banner ${
                        legMessage.kind === "error"
                          ? "alert-error"
                          : legMessage.kind === "success"
                            ? "alert-success"
                            : "alert-info"
                      }`}
                    >
                      <AlertCircle size={15} />
                      <span>{legMessage.text}</span>
                    </div>
                  )}

                  {attachLegIndex === transfer.legIndex && (
                    <form
                      onSubmit={(e) => handleAttachTxSubmit(e, transfer.legIndex)}
                      style={{ marginTop: 10, display: "flex", gap: 8 }}
                    >
                      <input
                        className="input mono"
                        value={attachHashInput}
                        onChange={(e) => setAttachHashInput(e.target.value)}
                        placeholder="Paste 64-char Diana TX hash…"
                      />
                      <button type="submit" className="btn btn-primary btn-sm">
                        Verify &amp; Attach
                      </button>
                    </form>
                  )}

                  {isPreviewOpen && (
                    <div>
                      <pre className="code-block">{JSON.stringify(msgPayload, null, 2)}</pre>
                      {proof && (
                        <div className="alert-banner alert-success" style={{ marginTop: 8 }}>
                          <ShieldCheck size={16} />
                          <div style={{ fontSize: "0.75rem", lineHeight: 1.45 }}>
                            <strong>
                              Real In-Browser @qorechain/qoresign {proof.algorithm} Proof
                            </strong>
                            <div>
                              Verified: <strong>{String(proof.verified).toUpperCase()}</strong> ·
                              Pubkey: <code>{proof.publicKeyBytes} B</code> (
                              <code>{proof.publicKeyHexPreview}</code>) · Signature:{" "}
                              <code>{proof.signatureBytes} B</code> (
                              <code>{proof.signatureHexPreview}</code>)
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Live Diana Testnet TX Hash Verifier */}
      <section className="card" aria-label="Diana testnet transaction verifier">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Search size={17} color="#38bdf8" />
              Live Diana Testnet Hybrid-TX Proof Verifier
            </h2>
            <p className="card-desc">
              Inspect any live Diana TX via <code>/lcd/cosmos/tx/v1beta1/txs/&#123;hash&#125;</code>{" "}
              for <code>PQCHybridSignature</code> &amp; <code>pqc_hybrid_verify</code> events
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleLoadSampleTx()}
            disabled={txLoading}
            data-testid="load-sample-tx-btn"
          >
            Load Live Sample TX
          </button>
        </div>

        <form onSubmit={(e) => void handleVerifierSubmit(e)} style={{ display: "flex", gap: 8 }}>
          <input
            className="input mono"
            value={txInput}
            onChange={(e) => setTxInput(e.target.value)}
            placeholder="Paste 64-hex Diana Testnet TX hash…"
            aria-label="Diana testnet transaction hash"
            data-testid="tx-verifier-input"
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={txLoading}
            data-testid="tx-verifier-submit"
          >
            {txLoading ? "Checking…" : "Verify TX"}
          </button>
        </form>

        {txError && (
          <div className="alert-banner alert-error" role="alert">
            <AlertCircle size={15} />
            <span>{txError}</span>
          </div>
        )}

        {verifiedTx && (
          <div style={{ marginTop: 12 }} data-testid="verified-tx-result">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <span className={`badge ${verifiedTx.succeeded ? "badge-emerald" : "badge-rose"}`}>
                {verifiedTx.succeeded ? "On-Chain Success (code 0)" : `Failed (code ${verifiedTx.code})`}
              </span>
              <span
                className={`badge ${verifiedTx.hasHybridExtension ? "badge-emerald" : "badge-amber"}`}
              >
                {verifiedTx.hasHybridExtension
                  ? `PQCHybridSignature · algo ${verifiedTx.hybridAlgorithmId} · ${verifiedTx.hybridSignatureBytes} B`
                  : "No PQCHybridSignature Extension"}
              </span>
              {verifiedTx.pqcHybridVerifyEvent && (
                <span className="badge badge-cyan">
                  pqc_hybrid_verify: {verifiedTx.pqcHybridVerifyEvent.status} (
                  {verifiedTx.pqcHybridVerifyEvent.algorithmId})
                </span>
              )}
              {verifiedTx.parsedMemo && (
                <span
                  className={`badge ${
                    plan.billHash.startsWith(verifiedTx.parsedMemo.billHashPrefix)
                      ? "badge-emerald"
                      : "badge-cyan"
                  }`}
                >
                  QoreSplit Memo Leg #{verifiedTx.parsedMemo.legIndex}
                </span>
              )}
            </div>

            <div className="verifier-grid tabular">
              <div className="kv-box">
                <div className="kv-k">Block Height &amp; Gas</div>
                <div className="kv-v">
                  #{Number(verifiedTx.height).toLocaleString("en-US")} · Gas{" "}
                  {Number(verifiedTx.gasUsed).toLocaleString("en-US")} /{" "}
                  {Number(verifiedTx.gasWanted).toLocaleString("en-US")}
                </div>
              </div>
              <div className="kv-box">
                <div className="kv-k">Fee Paid</div>
                <div className="kv-v mono">{verifiedTx.feeSummary}</div>
              </div>
              <div className="kv-box">
                <div className="kv-k">Memo</div>
                <div className="kv-v mono">{verifiedTx.memo || "(empty)"}</div>
              </div>
              <div className="kv-box">
                <div className="kv-k">Explorer Receipt</div>
                <div className="kv-v">
                  <a
                    className="link mono"
                    href={verifiedTx.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {verifiedTx.txhash.slice(0, 18)}… <ExternalLink size={12} />
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Shareable Settlement Receipt & SplitLedger EVM Commitment */}
      <section className="card" aria-label="Shareable settlement receipt">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <FileCheck2 size={17} color="#818cf8" />
              Shareable Settlement Receipt &amp; SplitLedger EVM Anchor
            </h2>
            <p className="card-desc">
              Export verifiable group receipts or commit <code>billHash</code> to{" "}
              <code>SplitLedger.sol</code> (Diana EVM 9800 · reads <code>0x…0a02</code>)
            </p>
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => copyText("mdReceipt", buildMarkdownReceipt())}
          >
            <Copy size={13} />
            {copiedKey === "mdReceipt" ? "Copied Markdown ✓" : "Copy Markdown Receipt"}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => copyText("jsonReceipt", buildJsonReceipt())}
          >
            <Copy size={13} />
            {copiedKey === "jsonReceipt" ? "Copied JSON ✓" : "Copy JSON Proof"}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowEvmCalldata((v) => !v)}
          >
            <Code2 size={13} />
            {showEvmCalldata ? "Hide SplitLedger Calldata" : "Show SplitLedger EVM Calldata"}
          </button>
        </div>

        {showEvmCalldata && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: "0.75rem", color: "#94a3b8", marginBottom: 4 }}>
              <code>SplitLedger.commitBill(bytes32,address[],int256[],uint8,uint32)</code> encoded
              for Diana EVM (chainId 9800):
            </div>
            <pre className="code-block" style={{ maxHeight: 130 }}>
              {evmCalldata}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
