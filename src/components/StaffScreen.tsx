"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createStaffBatchAction, readSalarySheetAction } from "@/app/actions";
import { payeeFileName } from "@/lib/bank-csv";
import { formatDisplayDate, formatInr } from "@/lib/format";
import { normalizePersonName } from "@/lib/staff/match";
import type { MatchedSalaryRow, SalaryPreview, StaffOption } from "@/lib/staff/types";
import { DateField } from "./DateField";
import { defaultFileName, FileNameField, isFileNameValid } from "./FileNameField";

interface Row extends Omit<MatchedSalaryRow, "staffKey"> {
  staffKey: string;
  enabled: boolean;
}

function optionLabel(option: StaffOption): string {
  const name = option.nickname && option.nickname !== option.accountName ? `${option.nickname} — ${option.accountName}` : option.accountName;
  return `${name} ····${option.last4}${option.problems.length > 0 ? " (not valid)" : ""}`;
}

export function StaffScreen({ today }: { today: string }) {
  const [preview, setPreview] = useState<SalaryPreview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [paidDate, setPaidDate] = useState(today);
  const [reference, setReference] = useState("");
  const [onlyReview, setOnlyReview] = useState(false);
  const [review, setReview] = useState(false);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; details?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const confirmRef = useRef<HTMLButtonElement>(null);

  const standardName = payeeFileName("staff", paidDate) || defaultFileName(today);
  const fileName = typedName ?? standardName;
  const setFileName = (value: string) => setTypedName(value === standardName ? null : value);

  const byKey = useMemo(() => new Map((preview?.staff ?? []).map((option) => [option.key, option])), [preview]);
  const optionOf = (row: Row): StaffOption | undefined => byKey.get(row.staffKey);

  useEffect(() => {
    if (review && !pending) confirmRef.current?.focus();
  }, [review, pending]);

  function touch() {
    setReview(false);
    setError(null);
  }

  function update(rowNumber: number, patch: Partial<Row>) {
    touch();
    setRows((prev) => prev.map((row) => (row.rowNumber === rowNumber ? { ...row, ...patch } : row)));
  }

  function chooseStaff(row: Row, key: string) {
    const option = preview?.staff.find((staffOption) => staffOption.key === key);
    const exact = option !== undefined && (normalizePersonName(row.name) === normalizePersonName(option.nickname) || normalizePersonName(row.name) === normalizePersonName(option.accountName));
    if (key === "") update(row.rowNumber, { staffKey: "", status: "missing", confirmed: false });
    else update(row.rowNumber, { staffKey: key, status: exact ? "exact" : "fuzzy", confirmed: true });
  }

  function applyPreview(data: SalaryPreview) {
    setPreview(data);
    setRows(data.rows.map((row) => ({ ...row, staffKey: row.staffKey ?? "", enabled: true })));
    setReview(false);
    setOnlyReview(false);
    setError(null);
    setTypedName(null);
  }

  /** What is wrong with a row that is on, in words. Undefined when the row is ready. */
  function problemOf(row: Row): string | undefined {
    if (!row.enabled) return undefined;
    if (row.staffKey === "") return "Choose the STAFF row.";
    const option = byKey.get(row.staffKey);
    if (!option) return "This STAFF row is not in the sheet any more. Read the sheet again.";
    if (option.problems.length > 0) return `Bank details are not valid (${option.problems.join(", ")}). Fix the STAFF tab.`;
    if (row.status !== "exact" && !row.confirmed) return "Confirm the suggested STAFF match.";
    if (!Number.isSafeInteger(row.amountPaise) || row.amountPaise <= 0) return "The net amount is not valid.";
    return undefined;
  }

  const active = rows.filter((row) => row.enabled);
  const problems = active.map((row) => problemOf(row));
  const ready = active.length > 0 && problems.every((problem) => problem === undefined) && paidDate !== "" && isFileNameValid(fileName);
  const totalPaise = active.reduce((sum, row) => sum + row.amountPaise, 0);
  const exactCount = active.filter((row) => row.status === "exact").length;
  const suggested = active.filter((row) => row.status === "fuzzy").length;
  const missing = active.filter((row) => row.staffKey === "").length;
  const invalid = active.filter((row) => {
    const option = byKey.get(row.staffKey);
    return row.staffKey !== "" && option !== undefined && option.problems.length > 0;
  }).length;
  const unconfirmed = active.filter((row) => row.status === "fuzzy" && !row.confirmed).length;
  const checkSummary = [
    unconfirmed > 0 ? `${unconfirmed} unticked` : "all ticked by default",
    missing > 0 ? `${missing} to choose` : "",
    invalid > 0 ? `${invalid} bank problems` : "",
  ].filter((part) => part !== "").join(" · ");
  const confirmedRows = active.filter((row) => row.status !== "exact");
  const visibleRows = onlyReview ? rows.filter((row) => row.enabled && (row.status !== "exact" || problemOf(row) !== undefined)) : rows;

  function badgeOf(row: Row) {
    if (!row.enabled) return <span className="badge">Not paid</span>;
    if (row.staffKey === "") return <span className="badge bad">Choose</span>;
    const option = byKey.get(row.staffKey);
    if (!option || option.problems.length > 0) return <span className="badge bad">Fix</span>;
    if (row.status === "exact") return <span className="badge ok">Exact</span>;
    return <span className="badge warn">Suggested</span>;
  }

  function readSheet(formData: FormData) {
    setError(null);
    setPreview(null);
    setRows([]);
    setReview(false);
    start(async () => {
      const result = await readSalarySheetAction(formData);
      if (result.ok) applyPreview(result.data);
      else setError(result);
    });
  }

  function confirm() {
    setError(null);
    const lines = active.map((row) => ({
      salaryName: row.name,
      employeeCode: row.employeeCode,
      staffKey: row.staffKey,
      amountPaise: row.amountPaise,
      confirmed: row.confirmed,
    }));
    start(async () => {
      const result = await createStaffBatchAction(lines, paidDate, reference, fileName);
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
    <div className="staff">
      <h1>Staff salary payments</h1>
      <p className="muted">
        Upload the monthly salary sheet. The app reads the <strong>Name</strong> and <strong>Net Amt</strong> columns, matches each person to the{" "}
        <strong>STAFF</strong> tab of Bene Master, and makes a bank file with payment type <strong>PAY</strong>.
      </p>

      <form className="card" action={readSheet}>
        <h2>Upload the salary sheet</h2>
        <p className="muted">Use the .xlsx, .xls or .csv salary sheet (5 MB at most). Nothing is saved until you confirm.</p>
        <div className="row">
          <input type="file" name="file" accept=".xlsx,.xls,.csv" required disabled={pending} aria-label="Salary sheet file" />
          <button className="primary" disabled={pending}>{pending ? "Reading…" : "Read salary sheet"}</button>
        </div>
      </form>

      {error ? (
        <div className="issue block" role="alert">
          <strong>{error.message}</strong>
          {error.details?.map((detail) => <div key={detail}>{detail}</div>)}
        </div>
      ) : null}

      {preview ? (
        <>
          <p className="muted">
            {preview.fileName} · sheet {preview.sheetName} · {preview.rows.length} salary rows
            {preview.skipped > 0 ? ` · ${preview.skipped} rows skipped (not payable)` : ""}.
          </p>

          <div className="summary">
            <div className="stat tone-info">
              <span className="muted">Salary rows</span>
              <strong>{preview.rows.length}</strong>
              <span className="muted">{preview.fileName}</span>
            </div>
            <div className="stat">
              <span className="muted">Total to pay</span>
              <strong>{formatInr(totalPaise)}</strong>
              <span className="muted">{active.length} of {preview.rows.length} ticked</span>
            </div>
            <div className={`stat ${missing > 0 || invalid > 0 ? "tone-bad" : suggested > 0 ? "tone-warn" : "tone-ok"}`}>
              <span className="muted">Suggested matches</span>
              <strong>{suggested}</strong>
              <span className="muted">{checkSummary}</span>
            </div>
          </div>

          <div className="toolbar">
            <label className="field">
              <span className="muted">Paid date (all lines)</span>
              <DateField label="Paid date" value={paidDate} onChange={(iso) => { touch(); setPaidDate(iso); }} />
            </label>
            <label className="field">
              <span className="muted">Reference (all lines, optional)</span>
              <input
                value={reference}
                maxLength={60}
                placeholder="For example: SALARY OCT 26"
                onChange={(event) => { touch(); setReference(event.target.value); }}
                aria-label="Reference for all lines"
              />
            </label>
          </div>

          <p className="issue warning">
            <strong>Exact</strong> rows use the same name in the salary sheet and the STAFF tab. <strong>Suggested</strong> rows are a close match and
            are ticked by default. Untick any match that is wrong. The file cannot be made while a suggestion is unticked.
          </p>
          <label className="staff-filter">
            <input type="checkbox" checked={onlyReview} onChange={(event) => setOnlyReview(event.target.checked)} />
            <span>Show only rows that need a check</span>
          </label>

          <div className="staff-scroll">
            <table className="staff-table">
              <colgroup>
                <col className="c-pay" />
                <col className="c-code" />
                <col className="c-name" />
                <col className="c-amount" />
                <col className="c-staff" />
                <col className="c-account" />
                <col className="c-ifsc" />
                <col className="c-status" />
              </colgroup>
              <thead>
                <tr>
                  <th>Pay</th><th>Code</th><th>Salary name</th><th className="num">Net amount</th>
                  <th>Bene staff</th><th>Account name</th><th>IFSC</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? <tr><td colSpan={8} className="empty">No row needs a check.</td></tr> : null}
                {visibleRows.map((row) => {
                  const option = optionOf(row);
                  const problem = problemOf(row);
                  return (
                    <tr key={row.rowNumber} className={row.enabled ? "" : "is-off"}>
                      <td>
                        <input
                          type="checkbox"
                          checked={row.enabled}
                          onChange={(event) => update(row.rowNumber, { enabled: event.target.checked })}
                          aria-label={`Pay ${row.name}`}
                        />
                      </td>
                      <td className="muted">{row.employeeCode}</td>
                      <td>{row.name}</td>
                      <td className="num">{formatInr(row.amountPaise)}</td>
                      <td>
                        <select
                          value={row.staffKey}
                          onChange={(event) => chooseStaff(row, event.target.value)}
                          disabled={!row.enabled}
                          aria-label={`Bene staff row for ${row.name}`}
                        >
                          <option value="">Choose the STAFF row</option>
                          {preview.staff.map((staffOption) => (
                            <option key={staffOption.key} value={staffOption.key} disabled={staffOption.problems.length > 0}>
                              {optionLabel(staffOption)}
                            </option>
                          ))}
                        </select>
                        {row.status !== "exact" ? (
                          <label className="confirm">
                            <input
                              type="checkbox"
                              checked={row.confirmed}
                              disabled={!row.enabled || row.staffKey === ""}
                              onChange={(event) => update(row.rowNumber, { confirmed: event.target.checked })}
                              aria-label={`Confirm the STAFF match for ${row.name}`}
                            />
                            <span>Confirm match</span>
                          </label>
                        ) : null}
                      </td>
                      <td>{option?.accountName ?? <span className="muted">—</span>}</td>
                      <td>{option ? option.ifsc : <span className="muted">—</span>}</td>
                      <td>
                        {badgeOf(row)}
                        {problem ? <div className="bad small note">{problem}</div> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="card">
            <FileNameField value={fileName} onChange={setFileName} today={today} standardName={standardName} disabled={pending} />
          </div>

          {review ? (
            <div className="card" role="status">
              <strong>Check before you make the file</strong>
              <p className="muted">
                {active.length} payments · {formatInr(totalPaise)} · paid {paidDate === "" ? "—" : formatDisplayDate(paidDate)} · file {fileName}.csv
                · reference {reference.trim() === "" ? "none" : `BN ${reference.trim()}`}
              </p>
              <p className="muted">The bank file uses payment type PAY. Each employee is its own bank line.</p>
              <p className="muted">{exactCount} exact name matches · {active.length - exactCount} suggested matches.</p>
              {confirmedRows.length > 0 ? (
                <div className="review-matches">
                  <strong>Suggested matches in this file</strong>
                  <p className="muted small">All are ticked by default. Use Back to untick a wrong match.</p>
                  <ul className="small">
                    {confirmedRows.map((row) => {
                      const option = byKey.get(row.staffKey);
                      return <li key={row.rowNumber}>{row.name} → {option?.accountName} ····{option?.last4}</li>;
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="bar" role="region" aria-label="Staff salary payments">
            <div className="bar-row">
              <div className="bar-sum" aria-live="polite">
                <strong>{active.length}</strong> {active.length === 1 ? "payment" : "payments"} · <strong>{formatInr(totalPaise)}</strong>
              </div>
              <div className="bar-actions">
                {review ? (
                  <>
                    <button type="button" onClick={() => setReview(false)} disabled={pending}>Back</button>
                    <button ref={confirmRef} type="button" className="primary" onClick={confirm} disabled={pending || !ready}>
                      {pending ? "Making the file…" : "Confirm and download"}
                    </button>
                  </>
                ) : (
                  <button type="button" className="primary" disabled={!ready} onClick={() => { setError(null); setReview(true); }}>
                    Make bank CSV
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
