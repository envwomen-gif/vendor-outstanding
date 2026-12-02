/** Longest file name without ".csv". */
export const MAX_FILE_NAME_LENGTH = 76;

export type FileNameResult = { readonly ok: true; readonly name: string } | { readonly ok: false; readonly message: string };

const ALLOWED = /^[A-Za-z0-9_][A-Za-z0-9_ ().-]*$/;

/**
 * Check a file name that the person typed. ".csv" is added when it is missing.
 * Only letters, numbers, spaces and _ - . ( ) are allowed, so the name is safe in a download header
 * and on every computer. The name is a label: it never changes the content of the CSV.
 */
export function normalizeCsvFileName(input: string): FileNameResult {
  const base = input.trim().replace(/\.csv$/i, "").trim();
  if (base === "") return { ok: false, message: "Type a file name." };
  if (base.length > MAX_FILE_NAME_LENGTH) {
    return { ok: false, message: `The file name is too long. Use ${MAX_FILE_NAME_LENGTH} characters at most.` };
  }
  if (!ALLOWED.test(base) || /[. ]$/.test(base)) {
    return {
      ok: false,
      message: "The file name can have letters, numbers, spaces and these signs: _ - . ( ). It must start with a letter or a number and must not end with a dot or a space.",
    };
  }
  return { ok: true, name: `${base}.csv` };
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Words at the start of the standard file name of each payee tab. */
const PAYEE_FILE_PREFIX = { personal: "RENT", karigar: "KARIGAR", staff: "SALARY" } as const;

/**
 * Standard file name of a Personal or Karigar file, without ".csv".
 * It is the tab word and the paid date: KARIGAR30NOV26, RENT01DEC26.
 * Returns an empty text when the date is not a valid ISO date (YYYY-MM-DD).
 */
export function payeeFileName(kind: keyof typeof PAYEE_FILE_PREFIX, paidDateIso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(paidDateIso);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || !month) return "";
  return `${PAYEE_FILE_PREFIX[kind]}${m[3]}${month}${m[1]?.slice(2)}`;
}
