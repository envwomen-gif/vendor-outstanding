import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { batch, payment } from "@/db/schema";
import { createStaffBatch } from "@/lib/staff/batch";
import { StaffError } from "@/lib/staff/errors";
import { isExactStaffMatch, matchSalaryRows, normalizePersonName, staffOptions } from "@/lib/staff/match";
import { parseStaffRows } from "@/lib/staff/master";
import { parseSalaryRows } from "@/lib/staff/parse";
import { createTestDb } from "./helpers/db";

const NOW = new Date("2026-11-23T06:00:00Z");

const STAFF_ROWS = [
  ["ANISHA AMIT SAKPAL", "ANISHA AMIT SAKPAL", "HDFC0008269", "50100828260762", "", ""],
  ["VIMLESH SINGH YADAV", "VIMLESH SINGH YADAV", "UBIN0541567", "415602010019283", "", ""],
  ["DINESH GAUR", "DINESH KUMAR", "UBIN0549169", "491602120010504", "", ""],
  ["DINESH CHAUHAN", "DINESH", "IDIB000S636", "59121873584", "", ""],
  ["AKSHAY", "AKSHAY SHANTARAM SHELAR", "HDFC0001120", "50100785780140", "", ""],
  ["SANJIVANI", "HEGISHTE SANJIVANI SANTOSH", "SRCB0000125", "125200126106913", "", ""],
  ["BAD ROW", "BAD ACCOUNT", "BADIFSC", "123", "", ""],
];

const staff = parseStaffRows(STAFF_ROWS);
const staffByNickname = new Map(staff.map((row) => [row.nickname, row]));

describe("salary sheet parser", () => {
  it("finds the Name and Net Amt columns below the first empty rows", () => {
    const sheet = parseSalaryRows([
      {
        name: "ENV- SALARY-Oct 26",
        rows: [
          [],
          [],
          ["Sr. no", "Employee code", "Name", "Net Amt"],
          [1, "P01", "ANISHA AMIT SAKPAL", 39825],
          [2, "P02", "ZERO AMOUNT", 0],
          [3, "P03", "NO AMOUNT", ""],
          [4, "P04", "SECOND PERSON", "30119.5"],
          [null, null, null, 738955],
        ],
      },
    ]);
    expect(sheet.sheetName).toBe("ENV- SALARY-Oct 26");
    expect(sheet.rows).toEqual([
      { rowNumber: 4, employeeCode: "P01", name: "ANISHA AMIT SAKPAL", amountPaise: 39825_00 },
      { rowNumber: 7, employeeCode: "P04", name: "SECOND PERSON", amountPaise: 30119_50 },
    ]);
    expect(sheet.skipped).toBe(3);
  });

  it("rejects a sheet without the two columns", () => {
    expect(() => parseSalaryRows([{ name: "Sheet1", rows: [["Name", "Amount"]] }])).toThrow(StaffError);
  });

  it("gives a clear error for a bad amount", () => {
    expect(() =>
      parseSalaryRows([
        {
          name: "ENV- SALARY-Oct 26",
          rows: [
            ["Name", "Net Amt"],
            ["ANISHA AMIT SAKPAL", "not a number"],
          ],
        },
      ]),
    ).toThrow(/not a number/);
  });
});

describe("staff name matching", () => {
  it("marks the same words in another order as fuzzy", () => {
    expect(isExactStaffMatch("SANJIVANI SANTOSH HEGISHTE", staffByNickname.get("SANJIVANI")!)).toBe(false);
    const rows = matchSalaryRows([{ rowNumber: 2, employeeCode: "P10", name: "SANJIVANI SANTOSH HEGISHTE", amountPaise: 100 }], staff);
    expect(rows[0]?.status).toBe("fuzzy");
    expect(rows[0]?.confirmed).toBe(false);
    expect(normalizePersonName("SANJIVANI  SANTOSH HEGISHTE")).toBe("SANJIVANI SANTOSH HEGISHTE");
  });

  it("marks a short name as fuzzy and asks for a confirmation", () => {
    const rows = matchSalaryRows([{ rowNumber: 2, employeeCode: "P73", name: "AKSHAY SHELAR", amountPaise: 100 }], staff);
    expect(rows[0]?.status).toBe("fuzzy");
    expect(rows[0]?.confirmed).toBe(false);
    expect(rows[0]?.staffKey).toBe(staffByNickname.get("AKSHAY")?.key);
  });

  it("marks a name with no good match as missing", () => {
    const rows = matchSalaryRows([{ rowNumber: 2, employeeCode: "P99", name: "NOBODY HERE", amountPaise: 100 }], staff);
    expect(rows[0]?.status).toBe("missing");
    expect(rows[0]?.staffKey).toBeUndefined();
    expect(rows[0]?.confirmed).toBe(false);
  });

  it("does not offer a row with bad bank details", () => {
    const rows = matchSalaryRows([{ rowNumber: 2, employeeCode: "P98", name: "BAD ROW", amountPaise: 100 }], staff);
    expect(rows[0]?.staffKey).toBeUndefined();
    expect(rows[0]?.status).toBe("fuzzy");
  });

  it("sends only the last 4 digits of the account number to the browser", () => {
    const options = staffOptions(staff);
    expect(JSON.stringify(options)).not.toContain("50100828260762");
    expect(options.find((option) => option.nickname === "ANISHA AMIT SAKPAL")?.last4).toBe("0762");
  });
});

describe("staff batch", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it("makes a PAY file with one line for each employee and saves the batch", async () => {
    const anisha = staffByNickname.get("ANISHA AMIT SAKPAL")!;
    const akshay = staffByNickname.get("AKSHAY")!;
    const created = await createStaffBatch(
      db,
      [
        { salaryName: "ANISHA AMIT SAKPAL", employeeCode: "P01", staffKey: anisha.key, amountPaise: 39825_00, paidDate: "2026-11-02", reference: "SALARY OCT 26", confirmed: false },
        { salaryName: "AKSHAY SHELAR", employeeCode: "P73", staffKey: akshay.key, amountPaise: 31174_00, paidDate: "2026-11-02", reference: "SALARY OCT 26", confirmed: true },
      ],
      staff,
      NOW,
      "Salary Oct 26",
    );
    expect(created.fileName).toBe("Salary Oct 26.csv");
    expect(created.lineCount).toBe(2);
    expect(created.totalPaise).toBe(70999_00);

    const [row] = await db.select().from(batch).where(eq(batch.id, created.batchId));
    expect(row?.kind).toBe("staff");
    expect(row?.billCount).toBe(0);
    const lines = (row?.csv ?? "").split("\n").filter((line) => line !== "");
    expect(lines).toHaveLength(4);
    for (const line of lines) expect(line.split(",")).toHaveLength(63);
    expect(lines[1]?.split(",").slice(0, 3)).toEqual(["P", "PAY", "BA"]);
    expect(lines[1]?.split(",")[9]).toBe("02/11/2026");
    expect(lines[1]?.split(",")[10]).toBe("ANISHA AMIT SAKPAL");
    expect(lines[1]?.split(",")[20]).toBe("BN SALARY OCT 26");
    expect(lines[2]?.split(",")[10]).toBe("AKSHAY SHANTARAM SHELAR");
    expect(lines[3]?.split(",").slice(0, 3)).toEqual(["T", "2", "70999"]);

    const pays = await db.select().from(payment).where(eq(payment.batchId, created.batchId));
    expect(pays.map((pay) => [pay.softwareName, pay.beneficiaryName, pay.amountPaise])).toEqual([
      ["ANISHA AMIT SAKPAL", "ANISHA AMIT SAKPAL", 39825_00],
      ["AKSHAY SHELAR", "AKSHAY SHANTARAM SHELAR", 31174_00],
    ]);
  });

  it("refuses an unconfirmed fuzzy match", async () => {
    const akshay = staffByNickname.get("AKSHAY")!;
    await expect(
      createStaffBatch(
        db,
        [{ salaryName: "AKSHAY SHELAR", employeeCode: "P73", staffKey: akshay.key, amountPaise: 100_00, paidDate: "2026-11-02", reference: "", confirmed: false }],
        staff,
        NOW,
      ),
    ).rejects.toBeInstanceOf(StaffError);
    expect(await db.select().from(batch)).toHaveLength(0);
  });

  it("accepts an exact match without a confirmation flag", async () => {
    const anisha = staffByNickname.get("ANISHA AMIT SAKPAL")!;
    const created = await createStaffBatch(
      db,
      [{ salaryName: "ANISHA AMIT SAKPAL", employeeCode: "P01", staffKey: anisha.key, amountPaise: 100_00, paidDate: "2026-11-02", reference: "", confirmed: false }],
      staff,
      NOW,
    );
    expect(created.lineCount).toBe(1);
  });

  it("refuses a line with no STAFF row and saves nothing", async () => {
    await expect(
      createStaffBatch(
        db,
        [{ salaryName: "ANISHA AMIT SAKPAL", employeeCode: "P01", staffKey: "not-a-key", amountPaise: 100_00, paidDate: "2026-11-02", reference: "", confirmed: false }],
        staff,
        NOW,
      ),
    ).rejects.toBeInstanceOf(StaffError);
    expect(await db.select().from(batch)).toHaveLength(0);
  });
});
