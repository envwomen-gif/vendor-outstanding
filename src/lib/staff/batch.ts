import { createHash } from "node:crypto";
import type { Db } from "@/db";
import { batch, payment } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { INSTANT_MAX_PAISE, INSTANT_MAX_REFERENCE, PAY_PRODUCT_CODE, isRealDate } from "@/lib/batch/instant";
import { BankCsvError, buildBankCsv, type PaidBill, resolveCsvFileName } from "@/lib/bank-csv";
import { cleanName } from "@/lib/bene/clean";
import { formatInr } from "@/lib/format";
import { StaffError } from "./errors";
import { isExactStaffMatch } from "./match";
import type { StaffEntry } from "./master";

/** Most salary lines in one file. The monthly sheet has far fewer. */
export const STAFF_MAX_LINES = 500;

export interface StaffLine {
  /** Name in the salary sheet. It is saved with the payment. */
  readonly salaryName: string;
  readonly employeeCode: string;
  /** The chosen row of the STAFF tab. */
  readonly staffKey: string;
  readonly amountPaise: number;
  /** YYYY-MM-DD. One date for the file. */
  readonly paidDate: string;
  /** Text for the bank reference column. It is the same for each line. */
  readonly reference: string;
  /** True after the person confirms a fuzzy STAFF match. An exact match does not need it. */
  readonly confirmed: boolean;
}

export interface CreatedStaffBatch {
  readonly batchId: string;
  readonly fileName: string;
  readonly lineCount: number;
  readonly totalPaise: number;
}

/**
 * Check the salary lines and find the bank details of each STAFF row.
 * It throws StaffError with one detail for each bad line.
 */
export function resolveStaffLines(lines: readonly StaffLine[], staff: readonly StaffEntry[]): PaidBill[] {
  if (lines.length === 0) throw new StaffError("Add at least one salary payment.");
  if (lines.length > STAFF_MAX_LINES) {
    throw new StaffError(`Too many salary lines. One file can have ${STAFF_MAX_LINES} lines at most.`);
  }
  const byKey = new Map(staff.map((entry) => [entry.key, entry]));
  const problems: string[] = [];
  const paid: PaidBill[] = [];

  lines.forEach((line, index) => {
    const n = `Line ${index + 1}`;
    const name = cleanName(line.salaryName);
    const reference = cleanName(line.reference);
    if (name === "") {
      problems.push(`${n}: the salary name is empty.`);
      return;
    }
    if (!Number.isSafeInteger(line.amountPaise) || line.amountPaise <= 0) {
      problems.push(`${n} (${name}): the amount must be more than zero.`);
      return;
    }
    if (line.amountPaise > INSTANT_MAX_PAISE) {
      problems.push(`${n} (${name}): ${formatInr(line.amountPaise)} is more than the limit of ${formatInr(INSTANT_MAX_PAISE)}. Check the amount.`);
      return;
    }
    if (!isRealDate(line.paidDate)) {
      problems.push(`${n} (${name}): the paid date is not valid.`);
      return;
    }
    if (reference.length > INSTANT_MAX_REFERENCE) {
      problems.push(`${n} (${name}): the reference is too long. Use ${INSTANT_MAX_REFERENCE} characters at most.`);
      return;
    }
    const entry = byKey.get(line.staffKey);
    if (!entry) {
      problems.push(`${n} (${name}): choose the STAFF row in Bene Master.`);
      return;
    }
    if (entry.problems.length > 0) {
      problems.push(`${n} (${name}): the bank details of "${entry.accountName}" are not valid (${entry.problems.join(", ")}). Fix the STAFF tab.`);
      return;
    }
    if (!line.confirmed && !isExactStaffMatch(name, entry)) {
      problems.push(`${n} (${name}): this is a suggested STAFF match. Confirm it in the Staff screen before you make the file.`);
      return;
    }
    paid.push({
      beneficiaryName: entry.accountName,
      paidDate: line.paidDate,
      refNo: reference,
      amountPaise: line.amountPaise,
      ifsc: entry.ifsc,
      accountNumber: entry.accountNumber,
      separate: true,
    });
  });

  if (problems.length > 0) {
    throw new StaffError(
      `${problems.length} ${problems.length === 1 ? "salary line has a problem" : "salary lines have problems"}. Nothing was saved.`,
      problems,
    );
  }
  return paid;
}

/**
 * Make the staff bank CSV. Each employee is its own bank line, and the payment type is PAY.
 * The batch is saved like other batches, so it shows in the history and can be undone.
 * One transaction: a problem saves nothing.
 */
export async function createStaffBatch(
  db: Db,
  lines: readonly StaffLine[],
  staff: readonly StaffEntry[],
  now = new Date(),
  requestedFileName?: string,
): Promise<CreatedStaffBatch> {
  const fileName = resolveCsvFileName(requestedFileName, now);
  const paid = resolveStaffLines(lines, staff);

  let result;
  try {
    result = buildBankCsv(paid, () => undefined, { productCode: PAY_PRODUCT_CODE });
  } catch (error) {
    if (error instanceof BankCsvError) throw new StaffError(error.message);
    throw error;
  }
  const csvSha256 = createHash("sha256").update(result.csv, "utf8").digest("hex");

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(batch)
      .values({
        kind: "staff",
        fileName,
        csv: result.csv,
        csvSha256,
        lineCount: result.lines.length,
        billCount: 0,
        totalPaise: result.totalPaise,
      })
      .returning({ id: batch.id });
    if (!created) throw new Error("Batch was not saved");

    await tx.insert(payment).values(
      lines.map((line, index) => {
        const paidLine = paid[index] as PaidBill;
        return {
          billId: null,
          softwareName: cleanName(line.salaryName),
          batchId: created.id,
          amountPaise: paidLine.amountPaise,
          paidDate: paidLine.paidDate,
          beneficiaryName: paidLine.beneficiaryName,
          ifsc: paidLine.ifsc ?? "",
          accountNumber: paidLine.accountNumber ?? "",
          refNo: paidLine.refNo,
        };
      }),
    );

    await writeAudit(tx, "batch.staff", "batch", created.id, {
      fileName,
      csvSha256,
      lines: result.lines.length,
      payments: lines.length,
      totalPaise: result.totalPaise,
    });
    return { batchId: created.id, fileName, lineCount: result.lines.length, totalPaise: result.totalPaise };
  });
}
