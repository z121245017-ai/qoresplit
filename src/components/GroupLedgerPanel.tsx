import { useState, type FormEvent } from "react";
import {
  Users,
  Receipt,
  Plus,
  Trash2,
  ShieldCheck,
  ShieldAlert,
  Shield,
  AlertCircle,
} from "lucide-react";
import { PqcStatusBadge } from "@qorechain/react";
import {
  type CurrencyCode,
  type Expense,
  type Participant,
  type ParticipantBalance,
  formatMicro,
  parseAmountToMicro,
} from "../lib/splitEngine";
import type { AccountPqcStatus } from "../lib/dianaVerifier";
import { validateQoreAddress } from "../lib/qorexWallet";

interface GroupLedgerPanelProps {
  currency: CurrencyCode;
  participants: Participant[];
  balances: ParticipantBalance[];
  expenses: Expense[];
  pqcStatuses: Record<string, AccountPqcStatus>;
  pqcLoading: boolean;
  onAddParticipant: (participant: Participant) => void;
  onRemoveParticipant: (participantId: string) => void;
  onAddExpense: (expense: Expense) => void;
  onRemoveExpense: (expenseId: string) => void;
}

function shortAddr(addr: string): string {
  if (addr.length <= 18) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-6)}`;
}

export function GroupLedgerPanel({
  currency,
  participants,
  balances,
  expenses,
  pqcStatuses,
  pqcLoading,
  onAddParticipant,
  onRemoveParticipant,
  onAddExpense,
  onRemoveExpense,
}: GroupLedgerPanelProps): JSX.Element {
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberName, setMemberName] = useState("");
  const [memberAddr, setMemberAddr] = useState("");
  const [memberErr, setMemberErr] = useState<string | null>(null);

  const [expTitle, setExpTitle] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expPaidBy, setExpPaidBy] = useState<string>(participants[0]?.id ?? "");
  const [expSplitIds, setExpSplitIds] = useState<string[]>(participants.map((p) => p.id));
  const [expCategory, setExpCategory] = useState("Dining");
  const [expErr, setExpErr] = useState<string | null>(null);

  const effectivePaidBy = participants.some((p) => p.id === expPaidBy)
    ? expPaidBy
    : (participants[0]?.id ?? "");

  const effectiveSplitIds = expSplitIds.filter((id) => participants.some((p) => p.id === id));
  const splitTargetIds =
    effectiveSplitIds.length > 0 ? effectiveSplitIds : participants.map((p) => p.id);

  const participantById = new Map(participants.map((p) => [p.id, p]));

  function handleMemberSubmit(e: FormEvent): void {
    e.preventDefault();
    setMemberErr(null);
    const cleanName = memberName.trim();
    if (!cleanName) {
      setMemberErr("Enter a participant name.");
      return;
    }
    const check = validateQoreAddress(memberAddr);
    if (!check.valid || !check.bech32) {
      setMemberErr(check.error || "Invalid qor1… or 0x… address.");
      return;
    }
    if (participants.some((p) => p.address.toLowerCase() === check.bech32!.toLowerCase())) {
      setMemberErr("That QoreChain address is already in this group.");
      return;
    }
    const newId = `p-${Date.now().toString(36)}`;
    onAddParticipant({ id: newId, name: cleanName, address: check.bech32 });
    setExpSplitIds((prev) => [...prev, newId]);
    setMemberName("");
    setMemberAddr("");
    setShowAddMember(false);
  }

  function handleExpenseSubmit(e: FormEvent): void {
    e.preventDefault();
    setExpErr(null);
    const cleanTitle = expTitle.trim();
    if (!cleanTitle) {
      setExpErr("Describe the expense (e.g. 'Team Dinner').");
      return;
    }
    if (!effectivePaidBy) {
      setExpErr("Add at least one participant first.");
      return;
    }
    let amountMicro = 0;
    try {
      amountMicro = parseAmountToMicro(expAmount);
    } catch (err) {
      setExpErr(err instanceof Error ? err.message : "Invalid amount.");
      return;
    }
    if (amountMicro <= 0) {
      setExpErr("Amount must be greater than zero.");
      return;
    }
    if (splitTargetIds.length === 0) {
      setExpErr("Select at least one participant to split this expense.");
      return;
    }

    onAddExpense({
      id: `e-${Date.now().toString(36)}`,
      title: cleanTitle,
      amountMicro,
      paidById: effectivePaidBy,
      splitAmongIds: splitTargetIds,
      category: expCategory,
    });
    setExpTitle("");
    setExpAmount("");
  }

  function toggleSplitMember(id: string): void {
    setExpSplitIds((prev) => {
      const base = prev.length > 0 ? prev : participants.map((p) => p.id);
      if (base.includes(id)) {
        return base.length > 1 ? base.filter((x) => x !== id) : base;
      }
      return [...base, id];
    });
  }

  function renderPqcBadge(addr: string): JSX.Element {
    const st = pqcStatuses[addr];
    if (!st) {
      return (
        <PqcStatusBadge address={addr}>
          {({ isRegistered, isLoading }) => (
            <span className={`badge ${isRegistered ? "badge-emerald" : "badge-neutral"}`}>
              <Shield size={11} />
              {isLoading || pqcLoading ? "Checking PQC…" : isRegistered ? "ML-DSA-87" : "Pending"}
            </span>
          )}
        </PqcStatusBadge>
      );
    }

    if (st.found && st.algorithmId === 1 && st.possessionProven) {
      return (
        <span
          className="badge badge-emerald"
          title={`ML-DSA-87 (Dilithium5) verified on Diana REST${st.evmPrecompileChecked ? " + EVM 0x...0a02" : ""} · possession_proven=true`}
        >
          <ShieldCheck size={12} />
          ML-DSA-87 Verified{st.evmPrecompileVerified ? " · 0x0a02" : ""}
        </span>
      );
    }

    if (st.found && st.algorithmId === 1) {
      return (
        <span
          className="badge badge-cyan"
          title="ML-DSA-87 key registered on Diana (v1 registration; possession_proven=false)"
        >
          <Shield size={12} />
          ML-DSA-87 Registered
        </span>
      );
    }

    return (
      <span
        className="badge badge-amber"
        title="No ML-DSA-87 key registered on Diana yet — register via QoreX before native hybrid broadcast"
      >
        <ShieldAlert size={12} />
        Unregistered
      </span>
    );
  }

  return (
    <div className="column-stack">
      {/* Participants Card */}
      <section className="card" aria-label="Group participants">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Users size={17} color="#2dd4bf" />
              Participants &amp; Live Post-Quantum Status
            </h2>
            <p className="card-desc">
              Live checks via Diana LCD <code>/qorechain/pqc/v1/account</code> &amp; EVM precompile{" "}
              <code>0x…0a02</code>
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowAddMember((v) => !v)}
            data-testid="toggle-add-member-btn"
          >
            <Plus size={14} />
            {showAddMember ? "Close" : "Add Member"}
          </button>
        </div>

        {showAddMember && (
          <form className="form-box" onSubmit={handleMemberSubmit}>
            <div className="form-grid-2">
              <div>
                <label className="field-label" htmlFor="member-name">
                  Display Name
                </label>
                <input
                  id="member-name"
                  className="input"
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="e.g. Alex (ZK Eng)"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="member-addr">
                  QoreChain Address (qor1… or 0x…)
                </label>
                <input
                  id="member-addr"
                  className="input mono"
                  value={memberAddr}
                  onChange={(e) => setMemberAddr(e.target.value)}
                  placeholder="qor1…"
                />
              </div>
            </div>
            {memberErr && (
              <div className="alert-banner alert-error" role="alert">
                <AlertCircle size={14} />
                <span>{memberErr}</span>
              </div>
            )}
            <div style={{ marginTop: 10, display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" className="btn btn-primary btn-sm">
                Add Participant
              </button>
            </div>
          </form>
        )}

        <div className="member-list" data-testid="participant-list">
          {balances.map(({ participant, paidMicro, owedMicro, netMicro }) => {
            const pqc = pqcStatuses[participant.address];
            const isReferenced = expenses.some(
              (ex) =>
                ex.paidById === participant.id || ex.splitAmongIds.includes(participant.id),
            );
            return (
              <div key={participant.id} className="member-row" data-testid="participant-row">
                <div className="member-main">
                  <div className="member-name-row">
                    <span className="member-name">{participant.name}</span>
                    {renderPqcBadge(participant.address)}
                  </div>
                  <div className="member-addr mono">
                    <span title={participant.address}>{shortAddr(participant.address)}</span>
                    {pqc?.evmAddress && (
                      <span style={{ color: "#64748b" }} title={pqc.evmAddress}>
                        EVM {shortAddr(pqc.evmAddress)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="member-balance tabular">
                  <div
                    className={
                      netMicro > 0
                        ? "balance-pos"
                        : netMicro < 0
                          ? "balance-neg"
                          : "balance-zero"
                    }
                  >
                    {formatMicro(netMicro, { signed: true, trimTrailingZeros: true })} {currency}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                    Paid {formatMicro(paidMicro, { trimTrailingZeros: true })} · Share{" "}
                    {formatMicro(owedMicro, { trimTrailingZeros: true })}
                  </div>
                </div>
                {!isReferenced && participants.length > 2 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onRemoveParticipant(participant.id)}
                    aria-label={`Remove ${participant.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Itemized Expenses Card */}
      <section className="card" aria-label="Itemized expenses">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Receipt size={17} color="#38bdf8" />
              Itemized Expenses ({expenses.length})
            </h2>
            <p className="card-desc">
              Exact integer micro-unit accounting (10⁶ precision) — zero floating-point drift
            </p>
          </div>
        </div>

        <form className="form-box" onSubmit={handleExpenseSubmit} data-testid="add-expense-form">
          <div className="form-grid-3">
            <div>
              <label className="field-label" htmlFor="exp-title">
                Expense Description
              </label>
              <input
                id="exp-title"
                className="input"
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="e.g. Post-Demo Drinks"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="exp-amount">
                Amount ({currency})
              </label>
              <input
                id="exp-amount"
                className="input tabular"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="20.00"
                inputMode="decimal"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="exp-paid-by">
                Paid By
              </label>
              <select
                id="exp-paid-by"
                className="select"
                value={effectivePaidBy}
                onChange={(e) => setExpPaidBy(e.target.value)}
              >
                {participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <div>
              <span className="field-label" style={{ marginBottom: 0 }}>
                Split Equally Among ({splitTargetIds.length}/{participants.length})
              </span>
              <div className="chip-row">
                {participants.map((p) => {
                  const selected = splitTargetIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`split-chip ${selected ? "selected" : ""}`}
                      onClick={() => toggleSplitMember(p.id)}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <select
                className="select"
                style={{ width: "auto", padding: "6px 10px", fontSize: "0.78rem" }}
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                aria-label="Expense category"
              >
                <option value="Dining">Dining</option>
                <option value="Drinks">Drinks</option>
                <option value="Transport">Transport</option>
                <option value="Lodging">Lodging</option>
                <option value="Infra">Infra</option>
                <option value="Hardware">Hardware</option>
              </select>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                data-testid="add-expense-submit"
              >
                <Plus size={14} />
                Add Expense
              </button>
            </div>
          </div>

          {expErr && (
            <div className="alert-banner alert-error" role="alert">
              <AlertCircle size={14} />
              <span>{expErr}</span>
            </div>
          )}
        </form>

        <div className="expense-list" data-testid="expense-list">
          {expenses.length === 0 ? (
            <div style={{ textAlign: "center", padding: "18px 8px", color: "#64748b", fontSize: "0.86rem" }}>
              No expenses yet. Add your first shared expense above to compute optimal settlements.
            </div>
          ) : (
            expenses.map((exp) => {
              const payer = participantById.get(exp.paidById);
              return (
                <div key={exp.id} className="expense-row" data-testid="expense-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: "0.9rem" }}>{exp.title}</strong>
                      {exp.category && <span className="badge badge-neutral">{exp.category}</span>}
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "#94a3b8", marginTop: 2 }}>
                      Paid by <span style={{ color: "#e2e8f0" }}>{payer?.name ?? "Unknown"}</span> ·
                      Split among {exp.splitAmongIds.length} member
                      {exp.splitAmongIds.length === 1 ? "" : "s"}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="tabular" style={{ fontWeight: 700, fontSize: "0.92rem" }}>
                      {formatMicro(exp.amountMicro, { trimTrailingZeros: true })} {currency}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onRemoveExpense(exp.id)}
                      aria-label={`Delete expense ${exp.title}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
