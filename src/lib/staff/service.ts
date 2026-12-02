import { readRange } from "@/lib/sheets/google";
import { staffSheet } from "@/lib/server/config";
import { StaffError } from "./errors";
import { parseStaffRows, type StaffEntry } from "./master";

/** Read the STAFF tab of Bene Master. The app only reads; it never changes the sheet. */
export async function loadStaffEntries(): Promise<StaffEntry[]> {
  const { id, range } = staffSheet();
  const entries = parseStaffRows(await readRange(id, range));
  if (entries.length === 0) {
    throw new StaffError("The STAFF tab has no bank rows. Check the STAFF tab of Bene Master.");
  }
  return entries;
}
