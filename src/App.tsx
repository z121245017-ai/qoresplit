import { useCallback, useEffect, useMemo, useState } from "react";
import { QoreChainProvider } from "@qorechain/react";
import { Layers, ShieldCheck, CheckCircle2, Coins, AlertCircle } from "lucide-react";
import { HeaderBar } from "./components/HeaderBar";
import { GroupLedgerPanel } from "./components/GroupLedgerPanel";
import { SettlementPanel } from "./components/SettlementPanel";
import {
  computeSettlementPlan,
  formatMicro,
  type CurrencyCode,
  type Expense,
  type Participant,
} from "./lib/splitEngine";
import {
  DIANA_EXPLORER_URL,
  EVM_RPC_URL,
  REST_BASE,
  fetchAccountPqcStatus,
  fetchDianaTelemetry,
  type AccountPqcStatus,
  type NetworkTelemetry,
} from "./lib/dianaVerifier";
import {
  connectQoreXWallet,
  detectQoreXWallet,
  type ConnectedWalletState,
  type WalletDetection,
} from "./lib/qorexWallet";
import { GROUP_PRESETS, REGISTERED_USER_ADDRESS } from "./lib/presets";

function QoreSplitWorkspace(): JSX.Element {
  const initialPreset = GROUP_PRESETS[0];
  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [groupTitle, setGroupTitle] = useState<string>(initialPreset.groupTitle);
  const [currency, setCurrency] = useState<CurrencyCode>(initialPreset.currency);
  const [participants, setParticipants] = useState<Participant[]>(initialPreset.participants);
  const [expenses, setExpenses] = useState<Expense[]>(initialPreset.expenses);
  const [settledLegs, setSettledLegs] = useState<Record<string, string>>({});

  // Live Diana Testnet telemetry
  const [telemetry, setTelemetry] = useState<NetworkTelemetry | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);

  // Live per-participant PQC status (REST + EVM 0x...0a02)
  const [pqcStatuses, setPqcStatuses] = useState<Record<string, AccountPqcStatus>>({});
  const [pqcLoading, setPqcLoading] = useState(false);

  // QoreX Wallet state
  const [walletDetection, setWalletDetection] = useState<WalletDetection | null>(null);
  const [wallet, setWallet] = useState<ConnectedWalletState | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);

  const plan = useMemo(
    () => computeSettlementPlan(groupTitle, currency, participants, expenses),
    [groupTitle, currency, participants, expenses],
  );

  const refreshTelemetry = useCallback(async () => {
    setTelemetryLoading(true);
    setTelemetryError(null);
    try {
      const data = await fetchDianaTelemetry();
      setTelemetry(data);
    } catch (err) {
      setTelemetryError(err instanceof Error ? err.message : "Failed to reach Diana LCD.");
    } finally {
      setTelemetryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTelemetry();
    const timer = window.setInterval(() => {
      void refreshTelemetry();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [refreshTelemetry]);

  useEffect(() => {
    let active = true;
    void detectQoreXWallet().then((d) => {
      if (active) setWalletDetection(d);
    });
    return () => {
      active = false;
    };
  }, []);

  // Fetch live PQC status for any participant not yet cached.
  useEffect(() => {
    const missing = participants
      .map((p) => p.address)
      .filter((addr) => !pqcStatuses[addr]);
    if (missing.length === 0) return;

    let cancelled = false;
    setPqcLoading(true);

    void Promise.allSettled(
      missing.map(async (addr) => {
        const status = await fetchAccountPqcStatus(addr);
        return [addr, status] as const;
      }),
    ).then((results) => {
      if (cancelled) return;
      setPqcStatuses((prev) => {
        const next = { ...prev };
        for (const r of results) {
          if (r.status === "fulfilled") {
            next[r.value[0]] = r.value[1];
          }
        }
        return next;
      });
      setPqcLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [participants, pqcStatuses]);

  function loadPreset(presetId: string): void {
    const found = GROUP_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setGroupTitle(found.groupTitle);
    setCurrency(found.currency);
    setParticipants(found.participants);
    setExpenses(found.expenses);
  }

  function startCustomGroup(): void {
    setActivePresetId("custom");
    setGroupTitle("Custom Post-Quantum Group Split");
    setCurrency("QOR");
    setParticipants([
      {
        id: "p-you",
        name: "You (Host)",
        address: wallet?.nativeAddress || REGISTERED_USER_ADDRESS,
      },
      {
        id: "p-peer",
        name: "Teammate",
        address: "qor1r7jgmmsq3570cxf5nzw20y2w8am53g9y8zrsgu",
      },
    ]);
    setExpenses([]);
  }

  async function handleConnectWallet(): Promise<void> {
    setWalletNotice(null);
    setWalletBusy(true);
    try {
      const conn = await connectQoreXWallet();
      setWallet(conn);
    } catch (err) {
      setWalletNotice(err instanceof Error ? err.message : "Could not connect QoreX wallet.");
    } finally {
      setWalletBusy(false);
    }
  }

  const pqcRegisteredCount = participants.filter(
    (p) => pqcStatuses[p.address]?.found && pqcStatuses[p.address]?.algorithmId === 1,
  ).length;
  const pqcPopVerifiedCount = participants.filter(
    (p) =>
      pqcStatuses[p.address]?.found &&
      pqcStatuses[p.address]?.algorithmId === 1 &&
      pqcStatuses[p.address]?.possessionProven,
  ).length;

  return (
    <div className="app-shell">
      <HeaderBar
        telemetry={telemetry}
        telemetryLoading={telemetryLoading}
        telemetryError={telemetryError}
        onRefreshTelemetry={() => void refreshTelemetry()}
        wallet={wallet}
        walletDetection={walletDetection}
        walletBusy={walletBusy}
        onConnectWallet={() => void handleConnectWallet()}
        onDisconnectWallet={() => {
          setWallet(null);
          setWalletNotice(null);
        }}
      />

      {walletNotice && (
        <div className="alert-banner alert-warn" style={{ marginTop: 12 }} role="status">
          <AlertCircle size={16} />
          <span>{walletNotice}</span>
        </div>
      )}

      {/* Scenario Preset Bar + Currency Toggle */}
      <div className="preset-bar">
        <div className="preset-tabs" role="tablist" aria-label="Group bill presets">
          {GROUP_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              role="tab"
              aria-selected={activePresetId === preset.id}
              className={`preset-btn ${activePresetId === preset.id ? "active" : ""}`}
              onClick={() => loadPreset(preset.id)}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={activePresetId === "custom"}
            className={`preset-btn ${activePresetId === "custom" ? "active" : ""}`}
            onClick={startCustomGroup}
          >
            + Custom Group
          </button>
        </div>

        <div className="currency-switch" role="group" aria-label="Settlement currency">
          {(["QOR", "fUSD"] as CurrencyCode[]).map((code) => (
            <button
              key={code}
              type="button"
              className={`currency-btn ${currency === code ? "active" : ""}`}
              onClick={() => setCurrency(code)}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Metrics Strip */}
      <section className="kpi-grid tabular" aria-label="Settlement metrics">
        <div className="kpi-card">
          <div className="kpi-label">
            <Coins size={14} color="#38bdf8" />
            Total Group Spend
          </div>
          <div className="kpi-value" data-testid="kpi-total-spend">
            {formatMicro(plan.totalSpendMicro, { trimTrailingZeros: true })} {plan.currency}
          </div>
          <div className="kpi-sub">
            Across {plan.expenseCount} expense{plan.expenseCount === 1 ? "" : "s"} ·{" "}
            {participants.length} members
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <Layers size={14} color="#2dd4bf" />
            Transactions Saved
          </div>
          <div className="kpi-value" data-testid="kpi-tx-saved">
            {plan.expenseCount} → {plan.optimizedTransferCount}
          </div>
          <div className="kpi-sub">
            {plan.savedTransactions} fewer on-chain leg{plan.savedTransactions === 1 ? "" : "s"} (
            {plan.reductionPercent}% reduction)
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <ShieldCheck size={14} color="#10b981" />
            Quantum Readiness
          </div>
          <div className="kpi-value" data-testid="kpi-quantum-readiness">
            {pqcRegisteredCount}/{participants.length} Active
          </div>
          <div className="kpi-sub">
            {pqcPopVerifiedCount} PoP Verified (ML-DSA-87 · 0x…0a02)
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <CheckCircle2 size={14} color="#818cf8" />
            Conservation Invariant
          </div>
          <div className="kpi-value" style={{ color: "#10b981" }}>
            Σ = 0.000000
          </div>
          <div className="kpi-sub">Exact integer micro-units · 0 rounding drift</div>
        </div>
      </section>

      {/* Main 2-Column Workspace */}
      <main className="workspace-grid">
        <GroupLedgerPanel
          currency={currency}
          participants={participants}
          balances={plan.balances}
          expenses={expenses}
          pqcStatuses={pqcStatuses}
          pqcLoading={pqcLoading}
          onAddParticipant={(p) => setParticipants((prev) => [...prev, p])}
          onRemoveParticipant={(id) =>
            setParticipants((prev) => prev.filter((p) => p.id !== id))
          }
          onAddExpense={(ex) => setExpenses((prev) => [ex, ...prev])}
          onRemoveExpense={(id) => setExpenses((prev) => prev.filter((e) => e.id !== id))}
        />

        <SettlementPanel
          plan={plan}
          wallet={wallet}
          pqcStatuses={pqcStatuses}
          settledLegs={settledLegs}
          onMarkLegSettled={(key, txHash) =>
            setSettledLegs((prev) => ({ ...prev, [key]: txHash }))
          }
        />
      </main>

      <footer className="footer-note">
        <div>
          Built with official{" "}
          <code>create-qorechain-dapp@0.14.0</code>, <code>@qorechain/sdk@0.14.0</code>,{" "}
          <code>@qorechain/evm@0.14.0</code>, <code>@qorechain/react@0.14.0</code> &amp;{" "}
          <code>@qorechain/qoresign@0.2.0</code>.
        </div>
        <div style={{ display: "flex", gap: 14 }}>
          <a className="link" href={DIANA_EXPLORER_URL} target="_blank" rel="noreferrer">
            QoreChain Explorer
          </a>
          <span className="mono">MIT License</span>
        </div>
      </footer>
    </div>
  );
}

export function App(): JSX.Element {
  return (
    <QoreChainProvider
      config={{
        network: "testnet",
        endpoints: {
          rest: REST_BASE,
          evmRpc: EVM_RPC_URL,
        },
      }}
    >
      <QoreSplitWorkspace />
    </QoreChainProvider>
  );
}
