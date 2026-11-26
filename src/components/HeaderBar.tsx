import { RefreshCw, ShieldCheck, Wallet, LogOut } from "lucide-react";
import { PqcStatusBadge } from "@qorechain/react";
import type { NetworkTelemetry } from "../lib/dianaVerifier";
import type { ConnectedWalletState, WalletDetection } from "../lib/qorexWallet";

interface HeaderBarProps {
  telemetry: NetworkTelemetry | null;
  telemetryLoading: boolean;
  telemetryError: string | null;
  onRefreshTelemetry: () => void;
  wallet: ConnectedWalletState | null;
  walletDetection: WalletDetection | null;
  walletBusy: boolean;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
}

function truncateAddr(addr: string): string {
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-6)}`;
}

export function HeaderBar({
  telemetry,
  telemetryLoading,
  telemetryError,
  onRefreshTelemetry,
  wallet,
  walletDetection,
  walletBusy,
  onConnectWallet,
  onDisconnectWallet,
}: HeaderBarProps): JSX.Element {
  return (
    <header className="top-header">
      <div className="brand-group">
        <div className="brand-mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path
              d="M4 6h16l-6.5 6L20 18H4l6.5-6L4 6z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              fill="rgba(45,212,191,0.18)"
            />
          </svg>
        </div>
        <div>
          <h1 className="brand-title">
            QoreSplit
            <span className="badge badge-emerald">ML-DSA-87 Hybrid</span>
          </h1>
          <p className="brand-sub">
            Post-Quantum Group Bill Split &amp; Minimum Cash-Flow Settlement · QoreChain Diana
          </p>
        </div>
      </div>

      <div className="header-controls">
        <div className="telemetry-pill tabular" data-testid="diana-telemetry">
          <span className={`live-dot ${telemetryError ? "warn" : ""}`} />
          {telemetry ? (
            <>
              <strong style={{ color: "#f1f5f9" }}>{telemetry.chainId}</strong>
              <span>·</span>
              <span data-testid="diana-block-height">
                #{telemetry.blockHeight.toLocaleString("en-US")}
              </span>
              <span>·</span>
              <span style={{ color: "#2dd4bf" }}>
                {telemetry.defaultAlgorithm.toUpperCase()} ({telemetry.hybridMode})
              </span>
            </>
          ) : telemetryError ? (
            <span>Diana LCD unreachable</span>
          ) : (
            <span>Syncing Diana Testnet…</span>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onRefreshTelemetry}
            disabled={telemetryLoading}
            aria-label="Refresh Diana Testnet telemetry"
            title="Refresh live block height"
          >
            <RefreshCw size={13} />
          </button>
        </div>

        {wallet?.connected ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="telemetry-pill" style={{ borderColor: "rgba(45, 212, 191, 0.4)" }}>
              <ShieldCheck size={14} color="#2dd4bf" />
              <span className="mono" style={{ color: "#f1f5f9" }}>
                {truncateAddr(wallet.nativeAddress)}
              </span>
              <PqcStatusBadge address={wallet.nativeAddress}>
                {({ isRegistered, isLoading }) => (
                  <span className={`badge ${isRegistered ? "badge-emerald" : "badge-amber"}`}>
                    {isLoading ? "Checking…" : isRegistered ? "PQC Active" : "No PQC Key"}
                  </span>
                )}
              </PqcStatusBadge>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onDisconnectWallet}
              title="Disconnect wallet"
            >
              <LogOut size={14} />
              Disconnect
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onConnectWallet}
            disabled={walletBusy}
            data-testid="connect-qorex-btn"
          >
            <Wallet size={15} />
            {walletBusy
              ? "Connecting…"
              : walletDetection?.hasQoreXNative || walletDetection?.hasQoreXEvm
                ? "Connect QoreX Wallet"
                : "Connect QoreX (Hybrid)"}
          </button>
        )}
      </div>
    </header>
  );
}
