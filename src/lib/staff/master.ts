import { createHash } from "node:crypto";
import { findBeneficiaryProblems } from "@/lib/bank-csv";
import { cleanAccountNumber, cleanEmail, cleanIfsc, cleanName } from "@/lib/bene/clean";

export type StaffProblem = "INVALID_IFSC" | "INVALID_ACCOUNT_NUMBER";

export interface StaffEntry {
  /** Stable key of the row. It does not show the account number. */
  readonly key: string;
  /** Short name in column A of the STAFF tab. */
  readonly nickname: string;
  /** Account name in column B. This name goes in the bank file. */
  readonly accountName: string;
  readonly ifsc: string;
  readonly accountNumber: string;
  readonly mobile: string;
  readonly email: string;
  readonly problems: StaffProblem[];
}

/** Key of a STAFF row: the first 16 characters of a SHA-256 hash of the row values. */
export function staffKey(nickname: string, accountName: string, ifsc: string, accountNumber: string): string {
  return createHash("sha256").update([nickname, accountName, ifsc, accountNumber].join("\u0000"), "utf8").digest("hex").slice(0, 16);
}

/**
 * Parse the rows of the STAFF tab (columns A to F, without the header row).
 * A row without an account name is dropped: the bank file cannot pay it.
 */
export function parseStaffRows(rows: readonly (readonly unknown[])[]): StaffEntry[] {
  const entries: StaffEntry[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const nickname = cleanName(row[0]);
    const accountName = cleanName(row[1]);
    if (accountName === "") continue;
    const ifsc = cleanIfsc(row[2]);
    const accountNumber = cleanAccountNumber(row[3]);
    const key = staffKey(nickname, accountName, ifsc, accountNumber);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      key,
      nickname,
      accountName,
      ifsc,
      accountNumber,
      mobile: cleanName(row[4]),
      email: cleanEmail(row[5]),
      problems: findBeneficiaryProblems({ ifsc, accountNumber }),
    });
  }
  return entries;
}
