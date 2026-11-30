import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { payee } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { cleanName } from "@/lib/bene/clean";
import { InstantPaymentError, createInstantBatch, type CreatedInstantBatch } from "@/lib/batch/instant";

export type PayeeKind = "personal" | "karigar";

/** Most payees in one list. */
export const PAYEE_MAX_ROWS = 100;
/** Same limit as the Instant screen: one bank reference has little space. */
export const PAYEE_MAX_REFERENCE = 60;

export interface PayeeInput {
  readonly softwareName: string;
  readonly bankKey?: string | undefined;
  readonly accountName: string;
  readonly reference: string;
  readonly amountPaise: number;
  readonly enabled: boolean;
}

export interface PayeeRow extends PayeeInput {
  readonly id: string;
}

export function isPayeeKind(value: unknown): value is PayeeKind {
  return value === "personal" || value === "karigar";
}

export async function listPayees(db: Db, kind: PayeeKind): Promise<PayeeRow[]> {
  const rows = await db.select().from(payee).where(eq(payee.kind, kind)).orderBy(asc(payee.position));
  return rows.map((r) => ({
    id: r.id,
    softwareName: r.softwareName,
    accountName: r.accountName,
    bankKey: r.bankKey ?? undefined,
    reference: r.reference,
    amountPaise: r.amountPaise,
    enabled: r.enabled,
  }));
}

function checkRows(rows: readonly PayeeInput[]): void {
  if (rows.length > PAYEE_MAX_ROWS) {
    throw new InstantPaymentError(`Too many lines. A list can have ${PAYEE_MAX_ROWS} lines at most.`);
  }
  const problems: string[] = [];
  rows.forEach((r, i) => {
    if (cleanName(r.softwareName) === "") problems.push(`Line ${i + 1}: choose a name.`);
    if (!Number.isSafeInteger(r.amountPaise) || r.amountPaise < 0) problems.push(`Line ${i + 1}: the amount is not valid.`);
    if (cleanName(r.reference).length > PAYEE_MAX_REFERENCE) {
      problems.push(`Line ${i + 1}: the invoice no is too long. Use ${PAYEE_MAX_REFERENCE} characters at most.`);
    }
  });
  if (problems.length > 0) throw new InstantPaymentError("The list has problems. Nothing was saved.", problems);
}

/** Replace the saved list of one tab. One transaction: a problem saves nothing. */
export async function savePayees(db: Db, kind: PayeeKind, rows: readonly PayeeInput[]): Promise<void> {
  checkRows(rows);
  await db.transaction(async (tx) => {
    await tx.delete(payee).where(eq(payee.kind, kind));
    if (rows.length > 0) {
      await tx.insert(payee).values(
        rows.map((r, position) => ({
          kind,
          position,
          softwareName: cleanName(r.softwareName),
          accountName: cleanName(r.accountName),
          bankKey: r.bankKey ?? null,
          reference: cleanName(r.reference),
          amountPaise: r.amountPaise,
          enabled: r.enabled,
        })),
      );
    }
  });
}

/**
 * Save the list, then make the bank CSV for the lines that are on.
 * Each line is its own bank line, even when the same person is paid two times.
 */
export async function createPayeeBatch(
  db: Db,
  kind: PayeeKind,
  rows: readonly PayeeInput[],
  paidDate: string,
  now = new Date(),
  requestedFileName?: string,
): Promise<CreatedInstantBatch> {
  checkRows(rows);
  const active = rows.filter((r) => r.enabled);
  if (active.length === 0) throw new InstantPaymentError("Turn on at least one line.");
  const created = await createInstantBatch(
    db,
    active.map((r) => ({
      softwareName: r.softwareName,
      bankKey: r.bankKey,
      amountPaise: r.amountPaise,
      paidDate,
      reference: r.reference,
    })),
    now,
    requestedFileName,
    { kind, separateLines: true },
  );
  // The batch is made. Keep the list for next month.
  await savePayees(db, kind, rows);
  await writeAudit(db, "batch.instant", "payee_list", kind, { kind, saved: rows.length, batchId: created.batchId });
  return created;
}
