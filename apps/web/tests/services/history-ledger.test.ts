import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakePrisma, type FakePrisma } from "../helpers/fake-prisma";

// The services import `prisma` once at load; the proxy forwards every call to
// the fake of the current test, so each test starts from an empty database.
const h = vi.hoisted(() => {
  const state = { fake: null as unknown as { client: Record<string, unknown> } };
  return {
    state,
    prisma: new Proxy({}, { get: (_t, key) => state.fake.client[key as string] }),
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/services/entitlements.service", () => ({
  entitlementsService: { isPremium: vi.fn(async () => true) },
}));

import { runningBalances } from "../../services/history-ledger";
import {
  entriesService,
  EntryNotFoundError,
  InsufficientBalanceError,
  InvalidTransferError,
} from "../../services/entries.service";
import { loansService } from "../../services/loans.service";

const USER = "user_ledger";
let fake: FakePrisma;

beforeEach(() => {
  fake = createFakePrisma();
  h.state.fake = fake;
});

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function seedAccount(topCategory: string, rows: [string, number][], extra = {}) {
  const value = rows.reduce((s, [, delta]) => s + delta, 0);
  const entry = fake.seedEntry({
    userId: USER,
    name: topCategory === "負債" ? "信用卡" : "銀行",
    topCategory,
    subCategory: topCategory === "負債" ? "信用卡" : "金融卡",
    value,
    ...extra,
  });
  let balance = 0;
  for (const [date, delta] of rows) {
    balance += delta;
    fake.seedHistory({ entryId: entry.id, delta, balance, createdAt: day(date) });
  }
  return entry.id as string;
}

const historyIdAt = (entryId: string, index: number) =>
  fake.tables
    .entryHistory!.filter((r) => r.entryId === entryId)
    .sort((a, b) =>
      (a.createdAt as Date).getTime() === (b.createdAt as Date).getTime()
        ? String(a.id).localeCompare(String(b.id))
        : (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime()
    )[index]!.id as string;

describe("runningBalances", () => {
  it("is the cumulative sum when the deltas explain the whole value", () => {
    expect(runningBalances([1000, 500, -200], 1300).map(Number)).toEqual([1000, 1500, 1300]);
  });

  it("puts a difference the deltas don't explain in front of the first row", () => {
    // An entry created before EntryHistory existed: 5000 with no rows, then +500.
    expect(runningBalances([500], 5500).map(Number)).toEqual([5500]);
  });

  it("adds decimals exactly", () => {
    expect(runningBalances([0.1, 0.2], 0.3).map(String)).toEqual(["0.1", "0.3"]);
  });
});

describe("entry history stays consistent", () => {
  it("deleting one of several same-day records recomputes the rest", async () => {
    const bank = seedAccount("流動資金", [["2026-11-20", 1000]]);
    await entriesService.update(bank, { value: 1500, createdAt: "2026-11-20" }, USER);
    await entriesService.update(bank, { value: 1300, createdAt: "2026-11-20" }, USER);
    expect(fake.ledger(bank)).toEqual([
      [1000, 1000],
      [500, 1500],
      [-200, 1300],
    ]);

    await entriesService.deleteHistory(historyIdAt(bank, 1), USER);

    expect(fake.value(bank)).toBe(800);
    expect(fake.ledger(bank)).toEqual([
      [1000, 1000],
      [-200, 800],
    ]);
  });

  it("a back-dated record shifts every later balance, and later edits keep it", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 1000]]);
    await entriesService.update(bank, { value: 1500, createdAt: "2026-11-20" }, USER);
    await entriesService.update(bank, { value: 1600, createdAt: "2026-11-10" }, USER);
    expect(fake.ledger(bank)).toEqual([
      [1000, 1000],
      [100, 1100],
      [500, 1600],
    ]);

    await entriesService.updateHistory(historyIdAt(bank, 2), { delta: 400 }, USER);

    expect(fake.value(bank)).toBe(1500);
    expect(fake.ledger(bank)).toEqual([
      [1000, 1000],
      [100, 1100],
      [400, 1500],
    ]);
  });

  it("moving a record to another date re-derives the balances around it", async () => {
    const bank = seedAccount("流動資金", [
      ["2026-11-01", 1000],
      ["2026-11-10", 100],
      ["2026-11-20", 400],
    ]);

    await entriesService.updateHistory(historyIdAt(bank, 1), { createdAt: "2026-11-25" }, USER);

    expect(fake.value(bank)).toBe(1500);
    expect(fake.ledger(bank)).toEqual([
      [1000, 1000],
      [400, 1400],
      [100, 1500],
    ]);
  });

  it("keeps the value of an entry created before history existed", async () => {
    const legacy = fake.seedEntry({
      userId: USER,
      name: "舊帳戶",
      topCategory: "流動資金",
      subCategory: "現金",
      value: 5000,
    }).id as string;

    await entriesService.update(legacy, { value: 5500, createdAt: "2026-11-20" }, USER);

    expect(fake.value(legacy)).toBe(5500);
    expect(fake.ledger(legacy)).toEqual([[500, 5500]]);
  });

  it("locks the entry before reading the balance it changes", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 1000]]);
    await entriesService.update(bank, { value: 900 }, USER);
    expect(fake.lockCalls).toContainEqual([bank, USER]);
  });

  it("returns the entry with its new balance", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 1000]]);
    const updated = await entriesService.update(bank, { value: 0, name: "空錢包" }, USER);
    expect(updated).toMatchObject({ value: 0, name: "空錢包" });
  });

  it("answers in the list's shape, so a holding keeps its units on screen", async () => {
    const stock = fake.seedEntry({
      userId: USER,
      name: "台積電",
      topCategory: "股票",
      subCategory: "台股",
      value: 100000,
    });
    fake.seedHistory({ entryId: stock.id, delta: 100000, balance: 100000, units: 100 });

    const updated = await entriesService.update(
      stock.id as string,
      { delta: 50000, units: 50, pricePerShare: 1000 },
      USER
    );

    expect(updated).toMatchObject({ value: 150000, units: 150, loan: null, insurance: null });
  });

  it("does nothing for another user's entry", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 1000]]);
    expect(await entriesService.update(bank, { value: 1 }, "user_other")).toBeNull();
    expect(fake.value(bank)).toBe(1000);
  });

  it("an added record's delta lands on the balance held now, not a stale screen's", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 10000]]);
    // The web records +2000; the phone, still showing 10000, then adds 1000.
    // As a new total (11000) the phone's write would have erased the web's.
    await entriesService.update(bank, { delta: 2000, createdAt: "2026-11-10" }, USER);
    await entriesService.update(bank, { delta: 1000, createdAt: "2026-11-20" }, USER);

    expect(fake.value(bank)).toBe(13000);
    expect(fake.ledger(bank)).toEqual([
      [10000, 10000],
      [2000, 12000],
      [1000, 13000],
    ]);
  });

  it("refuses a record that would take a balance below 0, and writes nothing", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 500]]);
    const card = seedAccount("負債", [["2026-11-01", 300]]);

    await expect(entriesService.update(bank, { delta: -600 }, USER)).rejects.toThrow(
      new InsufficientBalanceError("支出金額超過目前餘額")
    );
    await expect(entriesService.update(card, { delta: -301 }, USER)).rejects.toThrow(
      new InsufficientBalanceError("還款金額超過目前負債")
    );
    expect(fake.ledger(bank)).toEqual([[500, 500]]);
    expect(fake.ledger(card)).toEqual([[300, 300]]);
  });

  it("lets a repayment clear a debt exactly", async () => {
    const card = seedAccount("負債", [["2026-11-01", 300]]);
    await entriesService.update(card, { delta: -300 }, USER);
    expect(fake.value(card)).toBe(0);
  });

  it("creates the legacy 初始建立 row only once", async () => {
    const legacy = fake.seedEntry({
      userId: USER,
      name: "舊帳戶",
      topCategory: "流動資金",
      subCategory: "現金",
      value: 5000,
    }).id as string;

    const first = await entriesService.ensureInitialHistory(legacy, USER);
    const second = await entriesService.ensureInitialHistory(legacy, USER);

    expect(first).toMatchObject({ delta: 5000, balance: 5000, note: "初始建立" });
    expect(second).toBeNull();
    expect(fake.ledger(legacy)).toEqual([[5000, 5000]]);
  });
});

describe("transfers move liabilities the right way", () => {
  it("paying a credit card from the bank lowers both", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 50000]]);
    const card = seedAccount("負債", [["2026-11-01", 10000]]);

    const result = await entriesService.transfer(
      { fromEntryId: bank, toEntryId: card, amount: 10000 },
      USER
    );

    expect(fake.value(bank)).toBe(40000);
    expect(fake.value(card)).toBe(0);
    expect(result.from).toMatchObject({ id: bank, value: 40000, units: null, loan: null });
    expect(result.to).toMatchObject({ id: card, value: 0, units: null, loan: null });
  });

  it("a cash advance raises the debt by amount + fee and credits the amount", async () => {
    const card = seedAccount("負債", [["2026-11-01", 10000]]);
    const wallet = seedAccount("流動資金", [["2026-11-01", 500]]);

    await entriesService.transfer(
      { fromEntryId: card, toEntryId: wallet, amount: 3000, fee: 100 },
      USER
    );

    expect(fake.value(card)).toBe(13100);
    expect(fake.value(wallet)).toBe(3500);
  });

  it("refuses to repay more than is owed, and writes nothing", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 50000]]);
    const card = seedAccount("負債", [["2026-11-01", 10000]]);

    await expect(
      entriesService.transfer({ fromEntryId: bank, toEntryId: card, amount: 12000 }, USER)
    ).rejects.toBeInstanceOf(InvalidTransferError);
    expect(fake.value(bank)).toBe(50000);
    expect(fake.value(card)).toBe(10000);
  });

  it("refuses to overdraw an asset", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 5000]]);
    const savings = seedAccount("流動資金", [["2026-11-01", 0]]);

    await expect(
      entriesService.transfer(
        { fromEntryId: bank, toEntryId: savings, amount: 4950, fee: 100 },
        USER
      )
    ).rejects.toBeInstanceOf(InsufficientBalanceError);
  });

  it("moves assets as before: the source pays amount + fee, the target gets amount", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 5000]]);
    const receivable = seedAccount("應收款", [["2026-11-01", 0]]);

    await entriesService.transfer(
      { fromEntryId: bank, toEntryId: receivable, amount: 1000, fee: 15 },
      USER
    );

    expect(fake.value(bank)).toBe(3985);
    expect(fake.value(receivable)).toBe(1000);
  });

  it("a back-dated transfer shifts the later balances on both sides", async () => {
    const bank = seedAccount("流動資金", [
      ["2026-11-01", 50000],
      ["2026-11-20", -1000],
    ]);
    const card = seedAccount("負債", [["2026-11-01", 10000]]);

    await entriesService.transfer(
      { fromEntryId: bank, toEntryId: card, amount: 2000, createdAt: "2026-11-10" },
      USER
    );

    expect(fake.ledger(bank)).toEqual([
      [50000, 50000],
      [-2000, 48000],
      [-1000, 47000],
    ]);
    expect(fake.value(card)).toBe(8000);
  });

  it("rejects an entry the user doesn't own as missing", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 5000]]);
    const theirs = fake.seedEntry({
      userId: "user_other",
      name: "別人的帳戶",
      topCategory: "流動資金",
      subCategory: "現金",
      value: 100,
    }).id as string;

    await expect(
      entriesService.transfer({ fromEntryId: bank, toEntryId: theirs, amount: 10 }, USER)
    ).rejects.toBeInstanceOf(EntryNotFoundError);
    expect(fake.value(bank)).toBe(5000);
  });

  it("rejects categories outside 流動資金／負債／應收款", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 5000]]);
    const stock = seedAccount("投資", [["2026-11-01", 1000]]);

    await expect(
      entriesService.transfer({ fromEntryId: bank, toEntryId: stock, amount: 10 }, USER)
    ).rejects.toBeInstanceOf(InvalidTransferError);
  });

  it("locks both entries in a fixed order", async () => {
    const bank = seedAccount("流動資金", [["2026-11-01", 50000]]);
    const card = seedAccount("負債", [["2026-11-01", 10000]]);
    await entriesService.transfer({ fromEntryId: card, toEntryId: bank, amount: 1 }, USER);
    expect(fake.lockCalls.slice(0, 2)).toEqual([
      [[bank, card].sort()[0], USER],
      [[bank, card].sort()[1], USER],
    ]);
  });
});

describe("editing a loan", () => {
  async function createLoan() {
    const created = await loansService.create(
      {
        loanName: "房貸",
        category: "房貸",
        totalAmount: 6_000_000,
        annualInterestRate: 2,
        termMonths: 360,
        startDate: "2026-01-01T00:00:00.000Z",
        gracePeriodMonths: 0,
        repaymentType: "principal_interest",
      },
      USER
    );
    return { loanId: created.loan.id, entryId: created.id };
  }

  it("sets the outstanding balance from `balance`", async () => {
    const { loanId, entryId } = await createLoan();

    const result = await loansService.update(loanId, { balance: 5_800_000 }, USER);

    expect(fake.value(entryId)).toBe(5_800_000);
    expect(result?.entry.value).toBe(5_800_000);
    expect(fake.ledger(entryId).at(-1)).toEqual([-200_000, 5_800_000]);
  });

  it("an old app echoing its untouched pre-fill does not reset the balance", async () => {
    const { loanId, entryId } = await createLoan();
    await loansService.update(loanId, { balance: 5_800_000 }, USER);

    // Old form: pre-filled with the 6,000,000 saved at creation, rate edited.
    await loansService.update(
      loanId,
      { loanName: "房貸", totalAmount: 6_000_000, annualInterestRate: 2.1 },
      USER
    );

    expect(fake.value(entryId)).toBe(5_800_000);
    expect(fake.tables.loan![0]!.annualInterestRate!.toString()).toBe("2.1");
  });

  it("an old app's real change still applies, and its next echo is recognised", async () => {
    const { loanId, entryId } = await createLoan();

    await loansService.update(loanId, { totalAmount: 5_700_000 }, USER);
    expect(fake.value(entryId)).toBe(5_700_000);

    // A repayment recorded elsewhere, then the old form echoes 5,700,000 back.
    const bank = seedAccount("流動資金", [["2026-11-01", 500_000]]);
    await entriesService.transfer({ fromEntryId: bank, toEntryId: entryId, amount: 100_000 }, USER);
    await loansService.update(loanId, { totalAmount: 5_700_000, annualInterestRate: 2 }, USER);

    expect(fake.value(entryId)).toBe(5_600_000);
  });

  it("leaves the balance alone when only the rate changes", async () => {
    const { loanId, entryId } = await createLoan();
    await loansService.update(loanId, { annualInterestRate: 1.8 }, USER);
    expect(fake.value(entryId)).toBe(6_000_000);
    expect(fake.ledger(entryId)).toHaveLength(1);
  });

  it("persists includeInChart on the loan's entry", async () => {
    const { loanId, entryId } = await createLoan();

    const result = await loansService.update(loanId, { includeInChart: false }, USER);

    expect(fake.tables.entry!.find((e) => e.id === entryId)!.includeInChart).toBe(false);
    expect(result?.entry).toMatchObject({ includeInChart: false, value: 6_000_000 });
  });

  it("returns null for another user's loan and changes nothing", async () => {
    const { loanId, entryId } = await createLoan();

    const result = await loansService.update(loanId, { balance: 1 }, "user_other");

    expect(result).toBeNull();
    expect(fake.value(entryId)).toBe(6_000_000);
  });
});
