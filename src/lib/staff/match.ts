import { cleanName } from "@/lib/bene/clean";
import type { StaffEntry } from "./master";
import type { MatchedSalaryRow, SalaryRow, StaffOption } from "./types";

const TITLES = new Set(["MR", "MRS", "MS", "MISS", "SHRI", "SMT"]);

/** Same shape for both sides of a name match: upper case, no punctuation, no hidden spaces. */
export function normalizePersonName(value: string): string {
  return cleanName(value)
    .toUpperCase()
    .replace(/&/g, " AND ")
    .replace(/[^A-Z0-9]+/g, " ")
    .split(" ")
    .filter((part) => part !== "" && !TITLES.has(part))
    .join(" ");
}

function tokens(name: string): Set<string> {
  return new Set(name.split(" ").filter((part) => part !== ""));
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  let current: number[] = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min((current[j - 1] ?? 0) + 1, (previous[j] ?? 0) + 1, (previous[j - 1] ?? 0) + cost);
    }
    [previous, current] = [current, previous];
  }
  return previous[b.length] ?? 0;
}

/** 0 to 1. A changed spelling, an extra middle name and a short nickname all get a high score. */
export function scoreName(a: string, b: string): number {
  const left = normalizePersonName(a);
  const right = normalizePersonName(b);
  if (left === "" || right === "") return 0;
  if (left === right) return 1;

  const leftTokens = tokens(left);
  const rightTokens = tokens(right);
  let common = 0;
  for (const part of leftTokens) if (rightTokens.has(part)) common += 1;
  const union = leftTokens.size + rightTokens.size - common;
  const jaccard = union === 0 ? 0 : common / union;
  const smaller = Math.min(leftTokens.size, rightTokens.size);
  const containment = smaller === 0 ? 0 : common / smaller;

  const length = Math.max(left.length, right.length);
  const sequence = length === 0 ? 0 : 1 - levenshtein(left, right) / length;
  const shortLength = Math.min(left.length, right.length);
  const prefix =
    shortLength >= 5 && (left.startsWith(right) || right.startsWith(left))
      ? 0.85 + 0.15 * (shortLength / length)
      : 0;

  return Math.max(sequence, jaccard, containment * 0.95, prefix);
}

function sameTokens(left: string, right: string): boolean {
  const a = [...tokens(left)].sort();
  const b = [...tokens(right)].sort();
  if (a.length === 0 || a.length !== b.length) return false;
  return a.every((part, index) => part === b[index]);
}

/** True when the salary name and the STAFF nickname or account name are the same after cleaning. */
export function isExactStaffMatch(salaryName: string, entry: StaffEntry): boolean {
  const name = normalizePersonName(salaryName);
  if (name === "") return false;
  for (const candidate of [entry.nickname, entry.accountName]) {
    const other = normalizePersonName(candidate);
    if (name === other || sameTokens(name, other)) return true;
  }
  return false;
}

/** The STAFF rows for the selector. The account number is cut to 4 digits. */
export function staffOptions(entries: readonly StaffEntry[]): StaffOption[] {
  return entries
    .map((entry) => ({
      key: entry.key,
      nickname: entry.nickname,
      accountName: entry.accountName,
      ifsc: entry.ifsc,
      last4: entry.accountNumber.slice(-4),
      problems: entry.problems,
    }))
    .sort((a, b) => (a.nickname || a.accountName).localeCompare(b.nickname || b.accountName));
}

/**
 * Match each salary name to the best STAFF row.
 * Only a single exact name match is "exact". Every other suggestion is "fuzzy" and needs a confirmation.
 */
export function matchSalaryRows(rows: readonly SalaryRow[], staff: readonly StaffEntry[]): MatchedSalaryRow[] {
  return rows.map((row) => {
    if (staff.length === 0) return { ...row, staffKey: undefined, status: "missing", confirmed: false };
    const scored = staff
      .map((entry) => ({
        entry,
        score: Math.max(scoreName(row.name, entry.nickname), scoreName(row.name, entry.accountName)),
      }))
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (!best) return { ...row, staffKey: undefined, status: "missing", confirmed: false };
    const exact = scored.filter((candidate) => isExactStaffMatch(row.name, candidate.entry));
    const usable = best.entry.problems.length === 0;

    if (exact.length === 1 && usable) {
      const match = exact[0] as { entry: StaffEntry; score: number };
      return { ...row, staffKey: match.entry.key, status: "exact", confirmed: true };
    }
    if (best.score >= 0.55) {
      return { ...row, staffKey: usable ? best.entry.key : undefined, status: "fuzzy", confirmed: false };
    }
    return { ...row, staffKey: undefined, status: "missing", confirmed: false };
  });
}
