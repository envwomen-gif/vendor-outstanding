import { createHash } from "node:crypto";
import Papa from "papaparse";
import readXlsxFile from "read-excel-file/node";
import { parseRupeesToPaise } from "@/lib/bank-csv";
import { cleanName } from "@/lib/bene/clean";
import { readXls, XlsError } from "@/lib/import/xls";
import type { Cell } from "@/lib/outstanding/parse";
import { StaffError } from "./errors";
import type { SalaryRow } from "./types";

export const SALARY_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 500;

const NAME_HEADERS = new Set(["NAME", "EMPLOYEE NAME", "EMPLOYEE"]);
const NET_HEADERS = new Set(["NET AMT", "NET AMOUNT", "NET SALARY", "NET PAY", "NET PAYABLE", "NETT AMT", "NETT AMOUNT"]);
const CODE_HEADERS = new Set(["EMPLOYEE CODE", "EMP CODE", "CODE"]);

export interface SalarySheet {
  readonly sheetName: string;
  readonly rows: SalaryRow[];
  /** Rows with a name but no amount, or an amount that is zero or less. */
  readonly skipped: number;
}

export interface ParsedSalaryUpload {
  readonly sheet: SalarySheet;
  readonly sha256: string;
}

interface Header {
  readonly rowIndex: number;
  readonly name: number;
  readonly net: number;
  readonly code: number | undefined;
}

function headerWord(value: unknown): string {
  return cleanName(value).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

function findHeader(rows: readonly (readonly Cell[])[]): Header | undefined {
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    let name = -1;
    let net = -1;
    let code = -1;
    row.forEach((cell, column) => {
      const word = headerWord(cell);
      if (name < 0 && NAME_HEADERS.has(word)) name = column;
      if (net < 0 && NET_HEADERS.has(word)) net = column;
      if (code < 0 && CODE_HEADERS.has(word)) code = column;
    });
    if (name >= 0 && net >= 0) return { rowIndex: r, name, net, code: code >= 0 ? code : undefined };
  }
  return undefined;
}

function amountOf(value: unknown, rowNumber: number): number | undefined {
  if (value === null || value === undefined || cleanName(value) === "") return undefined;
  try {
    return parseRupeesToPaise(value as string | number);
  } catch {
    throw new StaffError(`Row ${rowNumber}: the Net Amt "${cleanName(value)}" is not a number.`);
  }
}

/** Read the Name and Net Amt columns of the first sheet that has them. The salary sheet is the first one. */
export function parseSalaryRows(sheets: readonly { readonly name: string; readonly rows: readonly (readonly Cell[])[] }[]): SalarySheet {
  const candidates = sheets
    .map((sheet) => ({ sheet, header: findHeader(sheet.rows) }))
    .filter((item): item is { sheet: { name: string; rows: readonly (readonly Cell[])[] }; header: Header } => item.header !== undefined);
  const chosen = candidates.find((item) => /salary/i.test(item.sheet.name)) ?? candidates[0];
  if (!chosen) throw new StaffError("The file has no sheet with Name and Net Amt columns. Use the salary sheet.");

  const { sheet, header } = chosen;
  const rows: SalaryRow[] = [];
  let skipped = 0;
  for (let index = header.rowIndex + 1; index < sheet.rows.length; index += 1) {
    const row = sheet.rows[index] ?? [];
    const rowNumber = index + 1;
    const name = cleanName(row[header.name]);
    if (name === "") {
      if (cleanName(row[header.net]) !== "") skipped += 1; // a total row
      continue;
    }
    const amount = amountOf(row[header.net], rowNumber);
    if (amount === undefined || amount <= 0) {
      skipped += 1;
      continue;
    }
    const employeeCode = header.code === undefined ? "" : cleanName(row[header.code]);
    rows.push({ rowNumber, employeeCode, name, amountPaise: amount });
    if (rows.length > MAX_ROWS) throw new StaffError(`Too many salary rows. Use ${MAX_ROWS} rows at most.`);
  }
  if (rows.length === 0) throw new StaffError("The salary sheet has no rows with a net amount more than zero.");
  return { sheetName: sheet.name, rows, skipped };
}

/** Read a salary sheet from .xlsx, .xls or .csv. Nothing in the file is run. */
export async function parseSalaryUpload(fileName: string, bytes: Uint8Array): Promise<ParsedSalaryUpload> {
  if (bytes.byteLength === 0) throw new StaffError("The file is empty.");
  if (bytes.byteLength > SALARY_MAX_UPLOAD_BYTES) throw new StaffError("The file is larger than 5 MB.");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const text = new TextDecoder("utf-8").decode(bytes).replace(/^\ufeff/, "");
    const result = Papa.parse<string[]>(text, { skipEmptyLines: false });
    if (result.errors.some((e) => e.type === "Quotes")) throw new StaffError("The CSV file has a broken quote.");
    return { sheet: parseSalaryRows([{ name: fileName, rows: result.data }]), sha256 };
  }

  if (lower.endsWith(".xlsx")) {
    try {
      const sheets = await readXlsxFile(Buffer.from(bytes));
      return {
        sheet: parseSalaryRows(sheets.map((sheet) => ({ name: sheet.sheet, rows: sheet.data as Cell[][] }))),
        sha256,
      };
    } catch (error) {
      if (error instanceof StaffError) throw error;
      throw new StaffError("The .xlsx file cannot be read. Save it again as .xlsx or .csv.");
    }
  }

  if (lower.endsWith(".xls")) {
    try {
      return { sheet: parseSalaryRows([{ name: fileName, rows: readXls(bytes) }]), sha256 };
    } catch (error) {
      if (error instanceof StaffError) throw error;
      if (error instanceof XlsError) throw new StaffError(error.message);
      throw new StaffError("The .xls file cannot be read. Save it again as .xlsx or .csv.");
    }
  }

  throw new StaffError("Use a .xls, .xlsx or .csv file.");
}
