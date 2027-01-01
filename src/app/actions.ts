"use server";

import { headers } from "next/headers";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { writeAudit } from "@/lib/audit";
import { verifyPassword } from "@/lib/auth/password";
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS, createSessionToken, getSessionSecret } from "@/lib/auth/session";
import { clearLoginFailures, isLoginBlocked, recordLoginFailure } from "@/lib/auth/throttle";
import { BatchBlockedError, createBatch, previewBatch, voidBatch } from "@/lib/batch/service";
import type { Evaluation, Selection } from "@/lib/batch/evaluate";
import { BankCsvError } from "@/lib/bank-csv";
import { createInstantBatch, type InstantLine, InstantPaymentError, isPaymentMode } from "@/lib/batch/instant";
import { cleanName } from "@/lib/bene/clean";
import { createPayeeBatch, isPayeeKind, type PayeeInput, savePayees } from "@/lib/payees";
import { refreshBene } from "@/lib/bene/service";
import { ImportError, type ImportSummary, importOutstandings } from "@/lib/import/service";
import { parseOutstandingUpload, UploadError } from "@/lib/import/upload";
import { createStaffBatch, type StaffLine } from "@/lib/staff/batch";
import { StaffError } from "@/lib/staff/errors";
import { matchSalaryRows, staffOptions } from "@/lib/staff/match";
import { parseSalaryUpload } from "@/lib/staff/parse";
import { loadStaffEntries } from "@/lib/staff/service";
import type { SalaryPreview } from "@/lib/staff/types";
import { beneSheet, outstandingSheet } from "@/lib/server/config";
import { readRange, SheetsError } from "@/lib/sheets/google";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; message: string; details?: string[] };

function fail(error: unknown): { ok: false; message: string; details?: string[] } {
  if (error instanceof ImportError) {
    return { ok: false, message: error.message, details: error.rejected.slice(0, 20).map((r) => `${r.account} ${r.docNo}: ${r.reason}`) };
  }
  if (error instanceof UploadError || error instanceof SheetsError) return { ok: false, message: error.message };
  if (error instanceof StaffError) return { ok: false, message: error.message, details: error.details };
  if (error instanceof BankCsvError && error.code === "INVALID_FILE_NAME") return { ok: false, message: error.message };
  if (error instanceof InstantPaymentError) return { ok: false, message: error.message, details: error.details };
  console.error(error);
  return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
}

// ---------- sign in ----------

export async function loginAction(_prev: { message: string } | undefined, formData: FormData): Promise<{ message: string }> {
  const password = String(formData.get("password") ?? "");
  const hash = process.env.APP_PASSWORD_HASH;
  if (!hash) redirect("/"); // sign in is off

  const db = getDb();
  const forwarded = (await headers()).get("x-forwarded-for") ?? "unknown";
  const key = forwarded.split(",")[0]?.trim() || "unknown";

  if (await isLoginBlocked(db, key)) return { message: "Too many wrong passwords. Wait 15 minutes." };
  if (!(await verifyPassword(password, hash))) {
    await recordLoginFailure(db, key);
    await writeAudit(db, "auth.login_failed", "session", "", { key });
    return { message: "The password is not correct." };
  }
  await clearLoginFailures(db, key);
  await writeAudit(db, "auth.login", "session", "", {});
  (await cookies()).set(SESSION_COOKIE, createSessionToken(getSessionSecret()), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

// ---------- Bene Master ----------

export async function refreshBeneAction(): Promise<ActionResult<{ rows: number; withProblems: number }>> {
  try {
    const { id, range } = beneSheet();
    const rows = await readRange(id, range);
    return { ok: true, data: await refreshBene(getDb(), rows) };
  } catch (error) {
    return fail(error);
  }
}

// ---------- import ----------

export async function importFromSheetAction(): Promise<ActionResult<ImportSummary>> {
  try {
    const { id, range } = outstandingSheet();
    const rows = await readRange(id, range);
    return { ok: true, data: await importOutstandings(getDb(), { source: "sheet", rows }) };
  } catch (error) {
    return fail(error);
  }
}

export async function importFromUploadAction(formData: FormData): Promise<ActionResult<ImportSummary>> {
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a file first." };
    const parsed = await parseOutstandingUpload(file.name, new Uint8Array(await file.arrayBuffer()));
    return {
      ok: true,
      data: await importOutstandings(getDb(), { source: "upload", rows: parsed.rows, fileName: file.name, fileSha256: parsed.sha256 }),
    };
  } catch (error) {
    return fail(error);
  }
}

// ---------- batches ----------

function cleanSelections(input: readonly Selection[]): Selection[] {
  return input.map((s) => ({
    billId: String(s.billId),
    amountPaise: Number(s.amountPaise),
    paidDate: String(s.paidDate),
    ...(s.bankKey ? { bankKey: String(s.bankKey) } : {}),
    ...(typeof s.manualRef === "string" && cleanName(s.manualRef) !== "" ? { manualRef: cleanName(s.manualRef) } : {}),
  }));
}

export async function previewBatchAction(selections: Selection[]): Promise<ActionResult<Evaluation>> {
  try {
    return { ok: true, data: await previewBatch(getDb(), cleanSelections(selections)) };
  } catch (error) {
    return fail(error);
  }
}

export async function createBatchAction(selections: Selection[], fileName?: string): Promise<ActionResult<{ batchId: string }>> {
  try {
    const created = await createBatch(getDb(), cleanSelections(selections), new Date(), typeof fileName === "string" ? fileName : undefined);
    return { ok: true, data: { batchId: created.batchId } };
  } catch (error) {
    if (error instanceof BatchBlockedError) {
      return {
        ok: false,
        message: "The batch has problems. Nothing was saved.",
        details: error.evaluation.issues.filter((i) => i.severity === "block").map((i) => i.message),
      };
    }
    // A second request for the same bill hits the database lock.
    if (error instanceof Error && /payment_active_bill_uq|duplicate key/.test(error.message)) {
      return { ok: false, message: "A bill in this batch is already paid. Reload the page." };
    }
    return fail(error);
  }
}

export async function voidBatchAction(batchId: string, reason: string): Promise<ActionResult<null>> {
  try {
    await voidBatch(getDb(), batchId, reason);
    return { ok: true, data: null };
  } catch (error) {
    if (error instanceof Error && /voided|not found/i.test(error.message)) return { ok: false, message: error.message };
    return fail(error);
  }
}

// ---------- instant payments ----------

/** Make the bank CSV for payments with no bill. The browser input is checked again on the server. */
export async function createInstantBatchAction(input: unknown, fileName?: string, paymentMode?: unknown): Promise<ActionResult<{ batchId: string }>> {
  if (!Array.isArray(input)) return { ok: false, message: "The payments are not valid. Reload the page." };
  const lines: InstantLine[] = [];
  for (const raw of input as unknown[]) {
    if (typeof raw !== "object" || raw === null) return { ok: false, message: "The payments are not valid. Reload the page." };
    const r = raw as Record<string, unknown>;
    lines.push({
      softwareName: typeof r.softwareName === "string" ? r.softwareName : "",
      bankKey: typeof r.bankKey === "string" && r.bankKey !== "" ? r.bankKey : undefined,
      amountPaise: typeof r.amountPaise === "number" ? r.amountPaise : Number.NaN,
      paidDate: typeof r.paidDate === "string" ? r.paidDate : "",
      reference: typeof r.reference === "string" ? r.reference : "",
    });
  }
  if (paymentMode !== undefined && !isPaymentMode(paymentMode)) {
    return { ok: false, message: "The payment mode is not valid. Choose ACH or PAY." };
  }
  try {
    const created = await createInstantBatch(getDb(), lines, new Date(), typeof fileName === "string" ? fileName : undefined, {
      ...(paymentMode !== undefined ? { paymentMode } : {}),
    });
    return { ok: true, data: { batchId: created.batchId } };
  } catch (error) {
    return fail(error);
  }
}

// ---------- personal and karigar lists ----------

function readPayees(input: unknown): PayeeInput[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const rows: PayeeInput[] = [];
  for (const raw of input as unknown[]) {
    if (typeof raw !== "object" || raw === null) return undefined;
    const r = raw as Record<string, unknown>;
    rows.push({
      softwareName: typeof r.softwareName === "string" ? r.softwareName : "",
      accountName: typeof r.accountName === "string" ? r.accountName : "",
      bankKey: typeof r.bankKey === "string" && r.bankKey !== "" ? r.bankKey : undefined,
      reference: typeof r.reference === "string" ? r.reference : "",
      amountPaise: typeof r.amountPaise === "number" ? r.amountPaise : Number.NaN,
      enabled: r.enabled !== false,
    });
  }
  return rows;
}

const BAD_LIST = { ok: false, message: "The list is not valid. Reload the page." } as const;

/** Save the list of the Personal or Karigar tab. */
export async function savePayeesAction(kind: unknown, input: unknown): Promise<ActionResult<{ saved: number }>> {
  const rows = readPayees(input);
  if (!isPayeeKind(kind) || !rows) return BAD_LIST;
  try {
    await savePayees(getDb(), kind, rows);
    return { ok: true, data: { saved: rows.length } };
  } catch (error) {
    return fail(error);
  }
}

/** Save the list and make the bank CSV for the lines that are on. One date for all lines. */
export async function createPayeeBatchAction(
  kind: unknown,
  input: unknown,
  paidDate: unknown,
  fileName?: string,
): Promise<ActionResult<{ batchId: string }>> {
  const rows = readPayees(input);
  if (!isPayeeKind(kind) || !rows || typeof paidDate !== "string") return BAD_LIST;
  try {
    const created = await createPayeeBatch(getDb(), kind, rows, paidDate, new Date(), typeof fileName === "string" ? fileName : undefined);
    return { ok: true, data: { batchId: created.batchId } };
  } catch (error) {
    return fail(error);
  }
}

// ---------- staff salary files ----------

/** Read a salary sheet and match each name to the bank rows of the STAFF tab. It saves nothing. */
export async function readSalarySheetAction(formData: FormData): Promise<ActionResult<SalaryPreview>> {
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a salary sheet first." };
    const parsed = await parseSalaryUpload(file.name, new Uint8Array(await file.arrayBuffer()));
    const staff = await loadStaffEntries();
    const rows = matchSalaryRows(parsed.sheet.rows, staff);
    const totalPaise = rows.reduce((sum, row) => sum + row.amountPaise, 0);
    return {
      ok: true,
      data: {
        fileName: file.name,
        sheetName: parsed.sheet.sheetName,
        rows,
        staff: staffOptions(staff),
        skipped: parsed.sheet.skipped,
        totalPaise,
      },
    };
  } catch (error) {
    return fail(error);
  }
}

/** Make the staff bank CSV for the checked rows. The server checks the STAFF keys again. */
export async function createStaffBatchAction(
  input: unknown,
  paidDate: unknown,
  reference: unknown,
  fileName?: string,
): Promise<ActionResult<{ batchId: string }>> {
  if (!Array.isArray(input) || typeof paidDate !== "string") {
    return { ok: false, message: "The salary rows are not valid. Read the sheet again." };
  }
  const lines: StaffLine[] = [];
  for (const raw of input as unknown[]) {
    if (typeof raw !== "object" || raw === null) return { ok: false, message: "The salary rows are not valid. Read the sheet again." };
    const row = raw as Record<string, unknown>;
    lines.push({
      salaryName: typeof row.salaryName === "string" ? row.salaryName : "",
      employeeCode: typeof row.employeeCode === "string" ? row.employeeCode : "",
      staffKey: typeof row.staffKey === "string" ? row.staffKey : "",
      amountPaise: typeof row.amountPaise === "number" ? row.amountPaise : Number.NaN,
      paidDate,
      reference: typeof reference === "string" ? reference : "",
      confirmed: row.confirmed === true,
    });
  }
  try {
    const staff = await loadStaffEntries();
    const created = await createStaffBatch(getDb(), lines, staff, new Date(), typeof fileName === "string" ? fileName : undefined);
    return { ok: true, data: { batchId: created.batchId } };
  } catch (error) {
    return fail(error);
  }
}
