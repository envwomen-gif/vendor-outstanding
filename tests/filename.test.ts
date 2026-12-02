import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { batch } from "@/db/schema";
import { BankCsvError, normalizeCsvFileName, payeeFileName, resolveCsvFileName } from "@/lib/bank-csv";
import { createBatch } from "@/lib/batch/service";
import { createInstantBatch } from "@/lib/batch/instant";
import { refreshBene } from "@/lib/bene/service";
import { importOutstandings } from "@/lib/import/service";
import { BENE_ROWS, OUTSTANDING_ROWS } from "./helpers/data";
import { createTestDb } from "./helpers/db";

const NOW = new Date("2026-11-30T06:00:00Z");
const TODAY = "2026-11-30";

describe("normalizeCsvFileName", () => {
  it("adds .csv and keeps a name that has it", () => {
    expect(normalizeCsvFileName("Vendors 30-Nov (1)")).toEqual({ ok: true, name: "Vendors 30-Nov (1).csv" });
    expect(normalizeCsvFileName("  bank_file.CSV ")).toEqual({ ok: true, name: "bank_file.csv" });
  });

  it.each(["", "   ", ".csv", "a/b", "a\\b", "..\\x", "a\"b", "a;b", "né", "name.", "-start", "x".repeat(77), "a\nb", "‮exe"])(
    "rejects %j",
    (bad) => {
      expect(normalizeCsvFileName(bad).ok).toBe(false);
    },
  );

  it("accepts the longest name", () => {
    expect(normalizeCsvFileName("x".repeat(76)).ok).toBe(true);
  });
});

describe("resolveCsvFileName", () => {
  it("uses the standard name when no name is given", () => {
    expect(resolveCsvFileName(undefined, NOW)).toBe("BANK_FORMAT_2026-11-30.csv");
    expect(resolveCsvFileName("  ", NOW)).toBe("BANK_FORMAT_2026-11-30.csv");
  });
  it("throws a clear error for a bad name", () => {
    expect(() => resolveCsvFileName("a/b", NOW)).toThrow(BankCsvError);
  });
});

describe("batch file name", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
    await refreshBene(db, BENE_ROWS);
    await importOutstandings(db, { source: "upload", rows: OUTSTANDING_ROWS, fileName: "js1.xlsx" });
  });

  it("saves the name that the person chose and the CSV is the same as with the standard name", async () => {
    const lines = [{ softwareName: "MOHSHIN AKHTAR", amountPaise: 100_00, paidDate: TODAY, reference: "" }];
    const a = await createInstantBatch(db, lines, NOW, "Vendors 30 Nov");
    const b = await createInstantBatch(db, lines, NOW);
    const [rowA] = await db.select().from(batch).where(eq(batch.id, a.batchId));
    const [rowB] = await db.select().from(batch).where(eq(batch.id, b.batchId));
    expect(rowA?.fileName).toBe("Vendors 30 Nov.csv");
    expect(rowB?.fileName).toBe("BANK_FORMAT_2026-11-30.csv");
    expect(rowA?.csv).toBe(rowB?.csv);
    expect(rowA?.csvSha256).toBe(rowB?.csvSha256);
  });

  it("saves nothing when the name is not allowed", async () => {
    const lines = [{ softwareName: "MOHSHIN AKHTAR", amountPaise: 100_00, paidDate: TODAY, reference: "" }];
    await expect(createInstantBatch(db, lines, NOW, "../evil")).rejects.toThrow(BankCsvError);
    const [bill] = await db.query.bill.findMany({ limit: 1 });
    await expect(
      createBatch(db, [{ billId: bill?.id as string, amountPaise: 100, paidDate: TODAY }], NOW, "a/b"),
    ).rejects.toThrow(BankCsvError);
    expect(await db.select().from(batch)).toHaveLength(0);
  });
});

describe("payeeFileName", () => {
  it("joins the tab word and the paid date", () => {
    expect(payeeFileName("karigar", "2026-11-30")).toBe("KARIGAR30NOV26");
    expect(payeeFileName("personal", "2026-12-01")).toBe("RENT01DEC26");
    expect(payeeFileName("staff", "2026-12-01")).toBe("SALARY01DEC26");
    expect(normalizeCsvFileName(payeeFileName("personal", "2026-12-01"))).toEqual({ ok: true, name: "RENT01DEC26.csv" });
  });

  it("gives an empty text for a date that is not valid", () => {
    expect(payeeFileName("karigar", "")).toBe("");
    expect(payeeFileName("karigar", "2026-13-01")).toBe("");
    expect(payeeFileName("karigar", "30/11/2026")).toBe("");
  });
});
