import { describe, it, expect } from "vitest";
import {
  diagnoseLedger,
  formatReport,
  planDriftRepairs,
  type DiagnosticEntry,
  type DiagnosticRow,
} from "../../prisma/ledger-diagnostics";

const USER = "user_1";
const AFTER_HISTORY = new Date("2026-09-01T00:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

let seq = 0;
function entry(over: Partial<DiagnosticEntry> & { id: string; value: number }): DiagnosticEntry {
  return {
    userId: USER,
    name: over.id,
    topCategory: "流動資金",
    createdAt: AFTER_HISTORY,
    ...over,
  };
}
// Rows with balances already consistent, unless a test overrides one.
function ledger(entryId: string, rows: [string, number, string?][]): DiagnosticRow[] {
  let balance = 0;
  return rows.map(([date, delta, note]) => {
    balance += delta;
    return {
      id: `h${String(++seq).padStart(4, "0")}`,
      entryId,
      delta,
      balance,
      note: note ?? null,
      createdAt: day(date),
    };
  });
}

describe("diagnoseLedger", () => {
  it("finds nothing in a healthy ledger", () => {
    const bank = entry({ id: "bank", value: 700 });
    const card = entry({ id: "card", topCategory: "負債", value: 200 });
    const rows = [
      ...ledger("bank", [
        ["2026-10-01", 1000],
        ["2026-10-05", -300, "轉帳至「信用卡」"],
      ]),
      ...ledger("card", [
        ["2026-10-01", 500],
        ["2026-10-05", -300, "轉帳自「銀行」"],
      ]),
    ];

    expect(diagnoseLedger([bank, card], rows, [])).toEqual([]);
  });

  it("flags a card repayment that raised the debt, and suggests undoing it twice over", () => {
    const card = entry({ id: "card", topCategory: "負債", value: 800 });
    const rows = ledger("card", [
      ["2026-10-01", 500],
      ["2026-10-05", 300, "轉帳自「銀行」"],
    ]);

    const [finding, ...rest] = diagnoseLedger([card], rows, []);

    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      kind: "LIABILITY_TRANSFER_REVERSED",
      entryId: "card",
      amount: 300,
      suggestedDelta: -600,
    });
  });

  it("flags a cash advance that lowered the debt, fee included", () => {
    const card = entry({ id: "card", topCategory: "負債", value: 385 });
    const rows = ledger("card", [
      ["2026-10-01", 500],
      ["2026-10-05", -115, "轉帳至「錢包」（含手續費 $15）"],
    ]);

    expect(diagnoseLedger([card], rows, [])).toEqual([
      expect.objectContaining({
        kind: "LIABILITY_TRANSFER_REVERSED",
        amount: -115,
        suggestedDelta: 230,
      }),
    ]);
  });

  it("leaves transfers with a custom note alone, since they can't be recognised", () => {
    const card = entry({ id: "card", topCategory: "負債", value: 800 });
    const rows = ledger("card", [
      ["2026-10-01", 500],
      ["2026-10-05", 300, "繳卡費"],
    ]);

    expect(diagnoseLedger([card], rows, [])).toEqual([]);
  });

  it("never flags an asset's transfers", () => {
    const bank = entry({ id: "bank", value: 1300 });
    const rows = ledger("bank", [
      ["2026-10-01", 1000],
      ["2026-10-05", 300, "轉帳自「信用卡」"],
    ]);

    expect(diagnoseLedger([bank], rows, [])).toEqual([]);
  });

  it("flags a loan adjustment that put the balance back to the original principal", () => {
    const loan = entry({ id: "loan", topCategory: "負債", value: 1_000_000 });
    const rows = ledger("loan", [
      ["2026-09-01", 1_000_000, "初始建立"],
      ["2026-10-01", -20_000, "繳款"],
      ["2026-11-01", 20_000, "手動調整餘額"],
    ]);

    expect(diagnoseLedger([loan], rows, [{ entryId: "loan", totalAmount: 1_000_000 }])).toEqual([
      expect.objectContaining({
        kind: "LOAN_BALANCE_RESET",
        amount: 20_000,
        suggestedDelta: -20_000,
      }),
    ]);
  });

  it("doesn't flag a loan adjustment to any other figure", () => {
    const loan = entry({ id: "loan", topCategory: "負債", value: 990_000 });
    const rows = ledger("loan", [
      ["2026-09-01", 1_000_000],
      ["2026-10-01", -20_000],
      ["2026-11-01", 10_000, "手動調整餘額"],
    ]);

    expect(diagnoseLedger([loan], rows, [{ entryId: "loan", totalAmount: 1_000_000 }])).toEqual([]);
  });

  it("reports stale running balances once per entry, with the largest difference", () => {
    const bank = entry({ id: "bank", value: 1200 });
    const rows = ledger("bank", [
      ["2026-10-01", 1000],
      ["2026-10-03", 500],
      ["2026-10-05", -300],
    ]);
    // A back-dated record written by the old code: the later rows kept the
    // balances they had before it.
    rows[1]!.balance = 1600;
    rows[2]!.balance = 1300;

    expect(diagnoseLedger([bank], rows, [])).toEqual([
      expect.objectContaining({ kind: "BALANCE_DRIFT", entryId: "bank", amount: 100 }),
    ]);
  });

  it("calls an unexplained opening balance normal only for entries older than history", () => {
    const legacy = entry({ id: "legacy", value: 1500, createdAt: day("2026-03-01") });
    const recent = entry({ id: "recent", value: 1500 });
    const rows = [
      ...ledger("legacy", [["2026-10-01", 500]]),
      ...ledger("recent", [["2026-10-01", 500]]),
    ];
    // Balances anchored on the entry's value, as the ledger stores them.
    rows[0]!.balance = 1500;
    rows[1]!.balance = 1500;

    const findings = diagnoseLedger([legacy, recent], rows, []);

    expect(findings).toHaveLength(2);
    expect(findings.every((f) => f.kind === "OPENING_GAP" && f.amount === 1000)).toBe(true);
    expect(findings.find((f) => f.entryId === "legacy")!.detail).toContain("正常");
    expect(findings.find((f) => f.entryId === "recent")!.detail).toContain("沒有留下紀錄");
  });

  it("orders rows by date, then id, before checking them", () => {
    const bank = entry({ id: "bank", value: 700 });
    const rows = ledger("bank", [
      ["2026-10-01", 1000],
      ["2026-10-05", -300],
    ]).reverse();

    expect(diagnoseLedger([bank], rows, [])).toEqual([]);
  });

  it("ignores float residue below a cent in balances and totals", () => {
    const bank = entry({ id: "bank", value: 0.30000000000000004 });
    const rows = ledger("bank", [
      ["2026-10-01", 0.1],
      ["2026-10-05", 0.2],
    ]);
    rows[1]!.balance = 0.3000000000001;

    expect(diagnoseLedger([bank], rows, [])).toEqual([]);
  });

  it("still reports a difference of one cent", () => {
    const bank = entry({ id: "bank", value: 1000.01 });
    const rows = ledger("bank", [["2026-10-01", 1000]]);
    rows[0]!.balance = 1000.01;

    expect(diagnoseLedger([bank], rows, [])).toEqual([
      expect.objectContaining({ kind: "OPENING_GAP", amount: expect.closeTo(0.01, 6) }),
    ]);
  });
});

describe("planDriftRepairs", () => {
  it("rewrites the stale balances to the running total in canonical order", () => {
    const bank = entry({ id: "bank", value: 1200 });
    const rows = ledger("bank", [
      ["2026-10-01", 1000],
      ["2026-10-03", 500],
      ["2026-10-05", -300],
    ]);
    rows[1]!.balance = 1600;
    rows[2]!.balance = 1300;

    const { repairs, skipped } = planDriftRepairs([bank], [...rows].reverse());

    expect(skipped).toEqual([]);
    expect(repairs).toHaveLength(1);
    expect(repairs[0]!.entryId).toBe("bank");
    expect(repairs[0]!.worst.toNumber()).toBe(100);
    expect(
      repairs[0]!.updates.map((u) => [u.historyId, u.from.toNumber(), u.to.toNumber()])
    ).toEqual([
      [rows[1]!.id, 1600, 1500],
      [rows[2]!.id, 1300, 1200],
    ]);
  });

  it("skips a drifted entry whose total its records don't explain", () => {
    const bank = entry({ id: "bank", value: 6000 });
    const rows = ledger("bank", [
      ["2026-10-01", 1000],
      ["2026-10-05", -300],
    ]);
    rows[1]!.balance = 500;

    const { repairs, skipped } = planDriftRepairs([bank], rows);

    expect(repairs).toEqual([]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.gap.toNumber()).toBe(5300);
  });

  it("leaves healthy entries and float residue alone", () => {
    const healthy = entry({ id: "healthy", value: 700 });
    const residue = entry({ id: "residue", value: 0.3 });
    const rows = [
      ...ledger("healthy", [
        ["2026-10-01", 1000],
        ["2026-10-05", -300],
      ]),
      ...ledger("residue", [
        ["2026-10-01", 0.1],
        ["2026-10-05", 0.2],
      ]),
    ];

    expect(planDriftRepairs([healthy, residue], rows)).toEqual({ repairs: [], skipped: [] });
  });
});

describe("formatReport", () => {
  it("says so when there is nothing to fix", () => {
    expect(formatReport([])).toBe("沒有發現任何問題。");
  });

  it("groups findings by user and shows the suggested correction", () => {
    const card = entry({ id: "card", name: "信用卡", topCategory: "負債", value: 800 });
    const rows = ledger("card", [
      ["2026-10-01", 500],
      ["2026-10-05", 300, "轉帳自「銀行」"],
    ]);

    const report = formatReport(diagnoseLedger([card], rows, []));

    expect(report).toContain("共 1 項：負債轉帳方向相反 1");
    expect(report).toContain(`使用者 ${USER}`);
    expect(report).toContain("信用卡（card）");
    expect(report).toContain("建議補一筆 -600");
  });
});
