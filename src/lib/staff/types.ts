export type StaffMatchStatus = "exact" | "fuzzy" | "missing";

/** One STAFF row as the browser sees it. The account number is cut to the last 4 digits. */
export interface StaffOption {
  readonly key: string;
  readonly nickname: string;
  readonly accountName: string;
  readonly ifsc: string;
  readonly last4: string;
  readonly problems: readonly string[];
}

export interface SalaryRow {
  /** Row number in the salary sheet. It starts at 1. */
  readonly rowNumber: number;
  readonly employeeCode: string;
  readonly name: string;
  readonly amountPaise: number;
}

export interface MatchedSalaryRow extends SalaryRow {
  /** The best STAFF row. Empty when the app found no good match. */
  readonly staffKey: string | undefined;
  /** exact: same name. fuzzy: a suggestion. missing: choose the STAFF row. */
  readonly status: StaffMatchStatus;
  /** True only for an exact match or after the person confirms a suggestion. */
  readonly confirmed: boolean;
}

/** The result of reading one salary sheet. */
export interface SalaryPreview {
  readonly fileName: string;
  readonly sheetName: string;
  readonly rows: readonly MatchedSalaryRow[];
  readonly staff: readonly StaffOption[];
  readonly skipped: number;
  readonly totalPaise: number;
}
