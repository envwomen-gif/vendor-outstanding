import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { batch } from "@/db/schema";
import { refreshBene } from "@/lib/bene/service";
import { InstantPaymentError } from "@/lib/batch/instant";
import { createPayeeBatch, listPayees, savePayees } from "@/lib/payees";
import { BENE_ROWS } from "./helpers/data";
import { createTestDb } from "./helpers/db";

const NOW = new Date("2026-11-23T06:00:00Z");
let db: Db;

beforeEach(async () => {
  db = await createTestDb();
  await refreshBene(db, BENE_ROWS);
});

const row = (softwareName: string, amountPaise: number, reference = "") => ({
  softwareName,
  accountName: "",
  reference,
  amountPaise,
  enabled: true,
});

describe("personal and karigar lists", () => {
  it("starts with the saved lists from the migration", async () => {
    expect(await listPayees(db, "personal")).toHaveLength(9);
    const karigars = await listPayees(db, "karigar");
    expect(karigars).toHaveLength(27);
    expect(karigars.every((k) => !k.enabled && k.reference === "")).toBe(true);
    expect(new Set(karigars.map((k) => k.softwareName)).size).toBe(27);
    expect((await listPayees(db, "personal"))[0]?.amountPaise).toBe(44_280_000);
  });

  it("pays the two Manoj Kheria lines to the PRSNL KOTAK -MK account", async () => {
    const personal = await listPayees(db, "personal");
    const manoj = personal.filter((p) => p.accountName === "MANOJKUMAR PREMCHAND KHERIA");
    expect(manoj.map((p) => [p.softwareName, p.reference, p.amountPaise])).toEqual([
      ["PRSNL KOTAK -MK", "RENT NOV 26", 44_280_000],
      ["PRSNL KOTAK -MK", "REMN OCT-26", 45_000_000],
    ]);
    expect(personal.some((p) => p.softwareName === "MANOJ P KHERIA")).toBe(false);
  });

  it("keeps two payments of the same person as two bank lines, with one date", async () => {
    const created = await createPayeeBatch(
      db,
      "personal",
      [row("MOHSHIN AKHTAR", 1_000_00, "RENT NOV 26"), row("MOHSHIN AKHTAR", 2_000_00, "REMN NOV 26")],
      "2026-11-02",
      NOW,
    );
    expect(created.lineCount).toBe(2);
    const [b] = await db.select().from(batch).where(eq(batch.id, created.batchId));
    expect(b?.kind).toBe("personal");
    const lines = (b?.csv ?? "").split("\n").filter((l) => l !== "");
    expect(lines).toHaveLength(4);
    expect(lines[1]?.split(",")[9]).toBe("02/11/2026");
    expect(lines[2]?.split(",")[9]).toBe("02/11/2026");
    expect(lines[1]?.split(",")[20]).toBe("BN RENT NOV 26");
    expect(lines[2]?.split(",")[20]).toBe("BN REMN NOV 26");
    expect(lines[3]?.split(",").slice(0, 3)).toEqual(["T", "2", "3000"]);
  });

  it("skips lines that are off and saves the new amounts for next month", async () => {
    await createPayeeBatch(
      db,
      "karigar",
      [row("MOHSHIN AKHTAR", 500_00, "ADVANCE"), { ...row("CHHEDA MANAGEMENT CONSULTANTS LLP", 0), enabled: false }],
      "2026-11-23",
      NOW,
    );
    const saved = await listPayees(db, "karigar");
    expect(saved.map((r) => [r.softwareName, r.amountPaise, r.enabled])).toEqual([
      ["MOHSHIN AKHTAR", 500_00, true],
      ["CHHEDA MANAGEMENT CONSULTANTS LLP", 0, false],
    ]);
    expect(await listPayees(db, "personal")).toHaveLength(9);
  });

  it("uses the payment type PAY for Karigar files and ACH for Personal files", async () => {
    const typeOf = async (id: string) => {
      const [b] = await db.select().from(batch).where(eq(batch.id, id));
      return (b?.csv ?? "").split("\n").filter((l) => l !== "").slice(1, -1).map((l) => l.split(",")[1]);
    };
    const karigar = await createPayeeBatch(db, "karigar", [row("MOHSHIN AKHTAR", 1_000_00)], "2026-11-02", NOW);
    const personal = await createPayeeBatch(db, "personal", [row("MOHSHIN AKHTAR", 1_000_00)], "2026-11-02", NOW);
    expect(await typeOf(karigar.batchId)).toEqual(["PAY"]);
    expect(await typeOf(personal.batchId)).toEqual(["ACH"]);
  });

  it("saves nothing when a line is not in Bene Master", async () => {
    await expect(createPayeeBatch(db, "karigar", [row("NOT A PARTY", 100_00)], "2026-11-23", NOW)).rejects.toBeInstanceOf(InstantPaymentError);
    expect(await listPayees(db, "karigar")).toHaveLength(27);
    expect(await db.select().from(batch)).toHaveLength(0);
  });

  it("rejects an invalid list on save", async () => {
    await expect(savePayees(db, "personal", [row("", 100)])).rejects.toBeInstanceOf(InstantPaymentError);
    expect(await listPayees(db, "personal")).toHaveLength(9);
  });
});
