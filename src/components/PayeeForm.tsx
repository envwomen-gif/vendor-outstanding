"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPayeeBatchAction, savePayeesAction } from "@/app/actions";
import { parseRupeesToPaise, payeeFileName } from "@/lib/bank-csv";
import { formatDisplayDate, formatInr } from "@/lib/format";
import type { PayeeKind } from "@/lib/payees";
import type { InstantParty } from "@/lib/queries";
import { DateField } from "./DateField";
import { defaultFileName, FileNameField, isFileNameValid } from "./FileNameField";

export interface PayeeFormRow {
  softwareName: string;
  bankKey: string | undefined;
  amount: string;
  reference: string;
  enabled: boolean;
}

interface Row extends PayeeFormRow {
  id: number;
}

const MAX_ROWS = 100;

function paiseOf(text: string): number | undefined {
  if (text.trim() === "") return undefined;
  try {
    const p = parseRupeesToPaise(text.trim());
    return p > 0 ? p : undefined;
  } catch {
    return undefined;
  }
}

export function PayeeForm({
  kind,
  parties,
  initialRows,
  today,
}: {
  kind: PayeeKind;
  parties: InstantParty[];
  initialRows: PayeeFormRow[];
  today: string;
}) {
  const nextId = useRef(initialRows.length + 1);
  const [rows, setRows] = useState<Row[]>(() => initialRows.map((r, i) => ({ ...r, id: i + 1 })));
  const [paidDate, setPaidDate] = useState(today);
  const [review, setReview] = useState(false);
  // The name follows the paid date until the person types a name of their own.
  const [typedName, setTypedName] = useState<string | null>(null);
  const standardName = payeeFileName(kind, paidDate) || defaultFileName(today);
  const fileName = typedName ?? standardName;
  const setFileName = (value: string) => setTypedName(value === standardName ? null : value);
  const [error, setError] = useState<{ message: string; details?: string[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const listId = `${kind}-parties`;

  const byName = useMemo(() => new Map(parties.map((p) => [p.name.toLowerCase(), p])), [parties]);
  const partyOf = (row: Row) => byName.get(row.softwareName.trim().toLowerCase());

  function touch() {
    setReview(false);
    setError(null);
    setNotice(null);
  }

  function update(id: number, patch: Partial<Row>) {
    touch();
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function setName(id: number, text: string) {
    const found = byName.get(text.trim().toLowerCase());
    update(id, { softwareName: found ? found.name : text, bankKey: found?.defaultKey });
  }

  function addRow() {
    if (rows.length >= MAX_ROWS) return;
    touch();
    setRows((prev) => [...prev, { id: nextId.current++, softwareName: "", bankKey: undefined, amount: "", reference: "", enabled: true }]);
  }

  function removeRow(id: number) {
    touch();
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  /** What is wrong with a line that is on, in words. Undefined when the line is ready. */
  function problemOf(row: Row): string | undefined {
    const p = partyOf(row);
    if (row.softwareName.trim() === "") return "Choose a name.";
    if (!p) return "This name is not in Bene Master.";
    const option = p.options.find((o) => o.key === row.bankKey);
    if (!option) return p.options.length > 1 ? "Choose the bank account." : "No bank account.";
    if (option.problems.length > 0) return `Bank details are not valid (${option.problems.join(", ")}). Fix Bene Master.`;
    if (paiseOf(row.amount) === undefined) return "Type an amount more than zero, with 2 decimals at most.";
    return undefined;
  }

  const active = rows.filter((r) => r.enabled);
  const problems = active.map((r) => problemOf(r));
  const ready = active.length > 0 && problems.every((p) => p === undefined) && paidDate !== "";
  const totalPaise = active.reduce((sum, r) => sum + (paiseOf(r.amount) ?? 0), 0);

  useEffect(() => {
    if (review && !pending) confirmRef.current?.focus();
  }, [review, pending]);

  /** Lines that are off may have no amount. They keep 0 in the saved list. */
  function payload() {
    return rows.map((r) => {
      const p = partyOf(r);
      const option = p?.options.find((o) => o.key === r.bankKey);
      return {
        softwareName: p?.name ?? r.softwareName.trim(),
        accountName: option?.accountName ?? "",
        bankKey: r.bankKey,
        reference: r.reference,
        amountPaise: paiseOf(r.amount) ?? 0,
        enabled: r.enabled,
      };
    });
  }

  function save() {
    setError(null);
    setNotice(null);
    start(async () => {
      const result = await savePayeesAction(kind, payload());
      if (result.ok) setNotice(`List saved (${result.data.saved} lines).`);
      else setError(result);
    });
  }

  function confirm() {
    setError(null);
    start(async () => {
      const result = await createPayeeBatchAction(kind, payload(), paidDate, fileName);
      if (result.ok) {
        // The batch page starts the download of the CSV file.
        window.location.href = `/batches/${result.data.batchId}?download=1`;
      } else {
        setReview(false);
        setError(result);
      }
    });
  }

  return (
    <div className="instant">
      <datalist id={listId}>
        {parties.map((p) => (
          <option key={p.name} value={p.name} />
        ))}
      </datalist>

      <div className="toolbar">
        <label className="field">
          <span className="muted">Paid date (all lines)</span>
          <DateField label="Paid date" value={paidDate} onChange={(iso) => { touch(); setPaidDate(iso); }} />
        </label>
      </div>

      <div className="instant-rows">
        {rows.length === 0 ? <p className="muted">The list is empty. Add a line.</p> : null}
        {rows.map((row, index) => {
          const p = partyOf(row);
          const option = p?.options.find((o) => o.key === row.bankKey);
          const problem = row.enabled ? problemOf(row) : undefined;
          return (
            <div key={row.id} className={`payee-row${problem ? " has-problem" : ""}${row.enabled ? "" : " is-off"}`}>
              <label className="field on">
                <span className="muted">Pay</span>
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => update(row.id, { enabled: e.target.checked })}
                  aria-label={`Pay line ${index + 1}`}
                />
              </label>
              <label className="field party">
                <span className="muted">Name (Bene Master)</span>
                <input
                  list={listId}
                  value={row.softwareName}
                  placeholder="Type to search"
                  onChange={(e) => setName(row.id, e.target.value)}
                  aria-label={`Name, line ${index + 1}`}
                />
              </label>
              <label className="field bank">
                <span className="muted">Account name as per bene</span>
                {!p ? (
                  <span className="muted">Choose a name first</span>
                ) : p.options.length === 1 ? (
                  <span>
                    {p.options[0]?.accountName} <span className="muted small">{p.options[0]?.ifsc} ····{p.options[0]?.last4}</span>
                  </span>
                ) : (
                  <select
                    value={row.bankKey ?? ""}
                    onChange={(e) => update(row.id, { bankKey: e.target.value === "" ? undefined : e.target.value })}
                    aria-label={`Bank account, line ${index + 1}`}
                  >
                    <option value="">Choose one of {p.options.length} accounts</option>
                    {p.options.map((o) => (
                      <option key={o.key} value={o.key} disabled={o.problems.length > 0}>
                        {o.accountName} · {o.ifsc} · ····{o.last4}{o.problems.length > 0 ? " (not valid)" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </label>
              <label className="field ref">
                <span className="muted">Invoice no</span>
                <input
                  value={row.reference}
                  maxLength={60}
                  onChange={(e) => update(row.id, { reference: e.target.value })}
                  aria-label={`Invoice no, line ${index + 1}`}
                />
              </label>
              <label className="field amount">
                <span className="muted">Amount (₹)</span>
                <input
                  className="amount"
                  inputMode="decimal"
                  value={row.amount}
                  onChange={(e) => update(row.id, { amount: e.target.value })}
                  aria-label={`Amount, line ${index + 1}`}
                />
              </label>
              <button type="button" onClick={() => removeRow(row.id)} aria-label={`Remove line ${index + 1}`}>Remove</button>
              {option && p && option.accountName !== p.name && row.enabled ? (
                <div className="muted small note">Bank file name: {option.accountName}</div>
              ) : null}
              {problem ? <div className="bad small problem">{problem}</div> : null}
            </div>
          );
        })}
      </div>

      <div className="row">
        <button type="button" onClick={addRow} disabled={rows.length >= MAX_ROWS}>+ Add a line</button>
        <button type="button" onClick={save} disabled={pending}>Save list</button>
      </div>

      {notice ? <p className="muted" role="status">{notice}</p> : null}
      {error ? (
        <div className="issue block" role="alert">
          <strong>{error.message}</strong>
          {error.details?.map((d) => <div key={d}>{d}</div>)}
        </div>
      ) : null}

      {review ? (
        <div className="card" role="status">
          <strong>Check before you make the file</strong>
          <table>
            <thead><tr><th>Paid date</th><th>Name</th><th>Account name</th><th>Invoice no</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {active.map((r) => {
                const p = partyOf(r);
                const o = p?.options.find((x) => x.key === r.bankKey);
                return (
                  <tr key={r.id}>
                    <td>{formatDisplayDate(paidDate)}</td>
                    <td>{p?.name}</td>
                    <td>{o?.accountName} <span className="muted small">{o?.ifsc} ····{o?.last4}</span></td>
                    <td>{r.reference.trim() === "" ? <span className="muted">none</span> : `BN ${r.reference.trim()}`}</td>
                    <td className="num">{formatInr(paiseOf(r.amount) ?? 0)}</td>
                  </tr>
                );
              })}
              <tr><td colSpan={4}><strong>Total</strong></td><td className="num"><strong>{formatInr(totalPaise)}</strong></td></tr>
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="card">
        <FileNameField value={fileName} onChange={setFileName} today={today} standardName={standardName} disabled={pending} />
      </div>

      <div className="bar" role="region" aria-label="Payments of this list">
        <div className="bar-row">
          <div className="bar-sum" aria-live="polite">
            <strong>{active.length}</strong> {active.length === 1 ? "payment" : "payments"} · <strong>{formatInr(totalPaise)}</strong>
          </div>
          <div className="bar-actions">
            {review ? (
              <>
                <button type="button" onClick={() => setReview(false)} disabled={pending}>Back</button>
                <button ref={confirmRef} type="button" className="primary" onClick={confirm} disabled={pending || !ready || !isFileNameValid(fileName)}>
                  {pending ? "Making the file…" : "Confirm and download"}
                </button>
              </>
            ) : (
              <button type="button" className="primary" disabled={!ready} onClick={() => { setError(null); setNotice(null); setReview(true); }}>
                Make bank CSV
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
