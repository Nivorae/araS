import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { createFakePrisma, type FakePrisma } from "../helpers/fake-prisma";

// Behavioural tests against an in-memory Prisma: each asserts the balances,
// history rows and transactions a dividend operation leaves behind, not the
// sequence of calls that produced them.
const h = vi.hoisted(() => {
  const state = { fake: null as unknown as { client: Record<string, unknown> } };
  return {
    state,
    prisma: new Proxy({}, { get: (_t, key) => state.fake.client[key as string] }),
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@/services/entitlements.service", () => ({
  entitlementsService: { isPremium: vi.fn() },
}));

import { entitlementsService } from "../../services/entitlements.service";
import {
  dividendsService,
  PremiumRequiredError,
  NotFoundError,
  ConflictError,
} from "../../services/dividends.service";

const USER_ID = "user_test123";
let fake: FakePrisma;
let STOCK: string;
let BANK: string;

function seed(data: Record<string, unknown>) {
  const entry = fake.seedEntry({ userId: USER_ID, ...data });
  fake.seedHistory({ entryId: entry.id, delta: data.value, balance: data.value });
  return entry.id as string;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(entitlementsService.isPremium).mockResolvedValue(true);
  fake = createFakePrisma();
  h.state.fake = fake;
  STOCK = seed({
    name: "台積電",
    topCategory: "投資",
    subCategory: "台股",
    stockCode: "2330",
    value: 100000,
  });
  BANK = seed({ name: "國泰世華", topCategory: "流動資金", subCategory: "金融卡", value: 50000 });
});

const dividendRow = (id: string) => fake.tables.dividend!.find((d) => d.id === id)!;
const historyRows = (entryId: string) =>
  fake.tables.entryHistory!.filter((r) => r.entryId === entryId);

async function createWithBank(over: Record<string, unknown> = {}) {
  return dividendsService.create(
    {
      entryId: STOCK,
      payDate: "2026-08-13",
      amount: 1200,
      bankEntryId: BANK,
      recordIncome: false,
      ...over,
    },
    USER_ID
  );
}

describe("DividendsService.create", () => {
  it("rejects a non-premium user before touching the database", async () => {
    vi.mocked(entitlementsService.isPremium).mockResolvedValue(false);
    await expect(
      dividendsService.create(
        { entryId: STOCK, payDate: "2026-08-13", amount: 1200, recordIncome: true },
        USER_ID
      )
    ).rejects.toBeInstanceOf(PremiumRequiredError);
    expect(fake.tables.dividend).toHaveLength(0);
  });

  it("writes no entry history when no bank account is given", async () => {
    const before = fake.tables.entryHistory!.length;
    await dividendsService.create(
      { entryId: STOCK, payDate: "2026-08-13", amount: 1200, recordIncome: false },
      USER_ID
    );
    expect(fake.tables.entryHistory).toHaveLength(before);
    expect(fake.value(STOCK)).toBe(100000);
  });

  it("accepts a 海外股票 entry", async () => {
    const overseas = seed({
      name: "VWRA",
      topCategory: "投資",
      subCategory: "海外股票",
      stockCode: "VWRA.L",
      value: 30000,
    });
    await dividendsService.create(
      { entryId: overseas, payDate: "2026-08-13", amount: 800, recordIncome: false },
      USER_ID
    );
    expect(fake.tables.dividend).toHaveLength(1);
  });

  it("rejects an investment entry that is not a stock", async () => {
    const fund = seed({ name: "其他", topCategory: "投資", subCategory: "其他投資", value: 1 });
    await expect(
      dividendsService.create(
        { entryId: fund, payDate: "2026-08-13", amount: 800, recordIncome: false },
        USER_ID
      )
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("credits the bank entry when a bank account is given", async () => {
    await createWithBank();
    expect(fake.value(BANK)).toBe(51200);
    expect(fake.ledger(BANK).at(-1)).toEqual([1200, 51200]);
    expect(historyRows(BANK).at(-1)!.note).toBe("台積電 股利");
  });

  it("records an income transaction when recordIncome is true", async () => {
    await dividendsService.create(
      { entryId: STOCK, payDate: "2026-08-13", amount: 1200, recordIncome: true },
      USER_ID
    );
    expect(fake.tables.transaction).toHaveLength(1);
    expect(fake.tables.transaction![0]).toMatchObject({
      userId: USER_ID,
      type: "income",
      category: "股利",
      source: "台積電",
    });
    expect(Number(fake.tables.transaction![0]!.amount)).toBe(1200);
  });

  it("rejects a stock entry owned by someone else", async () => {
    await expect(
      dividendsService.create(
        { entryId: STOCK, payDate: "2026-08-13", amount: 1200, recordIncome: true },
        "user_other456"
      )
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(fake.tables.dividend).toHaveLength(0);
  });

  it("rejects a bank entry that is not 流動資金", async () => {
    const notCash = seed({ name: "基金", topCategory: "投資", subCategory: "基金", value: 10 });
    await expect(createWithBank({ bankEntryId: notCash })).rejects.toBeInstanceOf(ConflictError);
  });

  it("rejects a bank entry owned by someone else", async () => {
    const theirBank = fake.seedEntry({
      userId: "user_other789",
      name: "別人的帳戶",
      topCategory: "流動資金",
      subCategory: "金融卡",
      value: 9999,
    }).id as string;
    await expect(createWithBank({ bankEntryId: theirBank })).rejects.toBeInstanceOf(NotFoundError);
    expect(fake.value(theirBank)).toBe(9999);
  });

  it("locks the stock and the bank entry", async () => {
    await createWithBank();
    expect(fake.lockCalls).toEqual(
      expect.arrayContaining([
        [STOCK, USER_ID],
        [BANK, USER_ID],
      ])
    );
  });
});

describe("DividendsService.delete", () => {
  it("reverses the bank credit and deletes the income transaction", async () => {
    const div = await createWithBank({ recordIncome: true });
    await dividendsService.delete(div.id, USER_ID);

    expect(fake.value(BANK)).toBe(50000);
    expect(fake.ledger(BANK)).toEqual([[50000, 50000]]);
    expect(fake.tables.transaction).toHaveLength(0);
    expect(fake.tables.dividend).toHaveLength(0);
  });

  it("reverses both legs of a reinvested dividend", async () => {
    const div = await createWithBank();
    await dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID);
    expect(fake.value(STOCK)).toBe(101200);

    await dividendsService.delete(div.id, USER_ID);

    expect(fake.value(BANK)).toBe(50000);
    expect(fake.value(STOCK)).toBe(100000);
    expect(fake.ledger(BANK)).toEqual([[50000, 50000]]);
    expect(fake.ledger(STOCK)).toEqual([[100000, 100000]]);
  });

  it("keeps later records consistent when an earlier credit is removed", async () => {
    const div = await createWithBank();
    fake.seedHistory({ entryId: BANK, delta: -200, balance: 51000 });
    fake.tables.entry!.find((e) => e.id === BANK)!.value = new Prisma.Decimal(51000);

    await dividendsService.delete(div.id, USER_ID);

    expect(fake.ledger(BANK)).toEqual([
      [50000, 50000],
      [-200, 49800],
    ]);
    expect(fake.value(BANK)).toBe(49800);
  });

  it("throws NotFoundError for another user's dividend", async () => {
    const div = await createWithBank();
    await expect(dividendsService.delete(div.id, "user_other")).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(fake.value(BANK)).toBe(51200);
  });

  it("sets the entry value to 0 when no history remains", async () => {
    const empty = fake.seedEntry({
      userId: USER_ID,
      name: "新帳戶",
      topCategory: "流動資金",
      subCategory: "金融卡",
      value: 0,
    }).id as string;
    const div = await createWithBank({ bankEntryId: empty });
    expect(fake.value(empty)).toBe(1200);

    await dividendsService.delete(div.id, USER_ID);

    expect(fake.value(empty)).toBe(0);
    expect(fake.ledger(empty)).toEqual([]);
  });
});

describe("DividendsService.reinvest", () => {
  it("debits the bank and credits the stock with derived units", async () => {
    const div = await createWithBank();

    await dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID);

    expect(fake.value(BANK)).toBe(50000);
    expect(fake.value(STOCK)).toBe(101200);
    const stockLeg = historyRows(STOCK).at(-1)!;
    expect(Number(stockLeg.units)).toBe(2);
    expect(stockLeg.note).toBe("股利再投資");
  });

  it("skips the bank leg when the dividend has no bank account", async () => {
    const div = await dividendsService.create(
      { entryId: STOCK, payDate: "2026-08-13", amount: 1200, recordIncome: false },
      USER_ID
    );
    await dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID);
    expect(fake.value(BANK)).toBe(50000);
    expect(fake.value(STOCK)).toBe(101200);
  });

  it("rejects reinvesting the same dividend twice", async () => {
    const div = await createWithBank();
    await dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID);
    const rows = fake.tables.entryHistory!.length;

    await expect(
      dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID)
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.tables.entryHistory).toHaveLength(rows);
    expect(fake.value(STOCK)).toBe(101200);
  });

  it("rejects an amount larger than the dividend", async () => {
    const div = await createWithBank();
    await expect(
      dividendsService.reinvest(div.id, { amount: 5000, price: 600 }, USER_ID)
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.value(STOCK)).toBe(100000);
  });

  it("rejects a non-premium user", async () => {
    const div = await createWithBank();
    vi.mocked(entitlementsService.isPremium).mockResolvedValue(false);
    await expect(
      dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID)
    ).rejects.toBeInstanceOf(PremiumRequiredError);
  });
});

describe("DividendsService.update", () => {
  it("unwinds the old posting and replays the new amount", async () => {
    const div = await createWithBank({ recordIncome: true });

    await dividendsService.update(div.id, { amount: 2000 }, USER_ID);

    expect(fake.value(BANK)).toBe(52000);
    expect(fake.ledger(BANK)).toEqual([
      [50000, 50000],
      [2000, 52000],
    ]);
    expect(fake.tables.transaction).toHaveLength(1);
    expect(Number(fake.tables.transaction![0]!.amount)).toBe(2000);
  });

  it("keeps the bank credit on the day it was first posted", async () => {
    const div = await createWithBank();
    const postedAt = historyRows(BANK).at(-1)!.createdAt as Date;

    await dividendsService.update(div.id, { note: "現金股利" }, USER_ID);

    const replayed = fake.tables.entryHistory!.find(
      (r) => r.id === dividendRow(div.id).bankHistoryId
    )!;
    expect((replayed.createdAt as Date).getTime()).toBe(postedAt.getTime());
    expect(fake.value(BANK)).toBe(51200);
  });

  it("does not recreate an income transaction the user deleted", async () => {
    const div = await createWithBank({ recordIncome: true });
    fake.tables.transaction!.length = 0;

    await dividendsService.update(div.id, { amount: 1500 }, USER_ID);

    expect(fake.tables.transaction).toHaveLength(0);
    expect(dividendRow(div.id).transactionId).toBeNull();
  });

  it("refuses to change the amount of a reinvested dividend", async () => {
    const div = await createWithBank();
    await dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID);

    await expect(dividendsService.update(div.id, { amount: 2000 }, USER_ID)).rejects.toBeInstanceOf(
      ConflictError
    );
  });

  // A note-only PATCH on a reinvested dividend once slipped past the guard into
  // the full unwind + replay, silently deleting both reinvest legs.
  it("refuses a note-only edit of a reinvested dividend, and writes nothing", async () => {
    const div = await createWithBank({ recordIncome: true });
    await dividendsService.reinvest(div.id, { amount: 1200, price: 600 }, USER_ID);
    const snapshot = JSON.stringify({
      history: fake.tables.entryHistory,
      tx: fake.tables.transaction,
      div: fake.tables.dividend,
    });

    await expect(
      dividendsService.update(div.id, { note: "changed note" }, USER_ID)
    ).rejects.toBeInstanceOf(ConflictError);

    expect(
      JSON.stringify({
        history: fake.tables.entryHistory,
        tx: fake.tables.transaction,
        div: fake.tables.dividend,
      })
    ).toBe(snapshot);
  });

  it("clears the bank posting when bankEntryId is set to null", async () => {
    const div = await createWithBank();

    await dividendsService.update(div.id, { bankEntryId: null }, USER_ID);

    expect(fake.value(BANK)).toBe(50000);
    expect(dividendRow(div.id)).toMatchObject({ bankEntryId: null, bankHistoryId: null });
  });

  it("still edits a dividend after its entry stopped being a stock", async () => {
    const div = await createWithBank();
    const stock = fake.tables.entry!.find((e) => e.id === STOCK)!;
    Object.assign(stock, { topCategory: "其他資產", subCategory: "其他", stockCode: null });

    const updated = await dividendsService.update(div.id, { amount: 1500 }, USER_ID);

    expect(updated.amount).toBe(1500);
    expect(fake.value(BANK)).toBe(51500);
  });

  it("throws NotFoundError for another user's dividend", async () => {
    const div = await createWithBank();
    await expect(
      dividendsService.update(div.id, { amount: 1 }, "user_other")
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("DividendsService.summary", () => {
  function seedDividend(entryId: string, amount: number, payDate: Date) {
    fake.tables.dividend!.push({
      id: `div-${fake.tables.dividend!.length}`,
      userId: USER_ID,
      entryId,
      amount: new Prisma.Decimal(amount),
      payDate,
    });
  }

  it("totals all-time and this-year dividends per entry with yield on cost", async () => {
    const thisYear = new Date().getFullYear();
    seedDividend(STOCK, 1000, new Date(`${thisYear}-03-01`));
    seedDividend(STOCK, 500, new Date(`${thisYear - 2}-03-01`));

    const result = await dividendsService.summary(USER_ID);

    expect(result.totalAllTime).toBe(1500);
    expect(result.totalThisYear).toBe(1000);
    expect(result.byEntry).toHaveLength(1);
    expect(result.byEntry[0]).toMatchObject({
      entryId: STOCK,
      name: "台積電",
      totalAllTime: 1500,
      totalThisYear: 1000,
      costBasis: 100000,
      yieldOnCost: 0.01,
    });
  });

  it("returns null yield when cost basis is zero", async () => {
    const zero = seed({
      name: "零",
      topCategory: "投資",
      subCategory: "台股",
      stockCode: "1",
      value: 0,
    });
    seedDividend(zero, 100, new Date());
    const result = await dividendsService.summary(USER_ID);
    expect(result.byEntry.find((e) => e.entryId === zero)!.yieldOnCost).toBeNull();
  });

  it("returns zeroes when the user has no dividends", async () => {
    expect(await dividendsService.summary(USER_ID)).toEqual({
      totalAllTime: 0,
      totalThisYear: 0,
      byEntry: [],
    });
  });

  it("omits an entry that has no dividend rows, and queries entries by the dividend-derived id set", async () => {
    seedDividend(STOCK, 100, new Date());
    const findMany = vi.spyOn(fake.client.entry, "findMany");

    const result = await dividendsService.summary(USER_ID);

    expect(result.byEntry.map((e) => e.entryId)).toEqual([STOCK]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: USER_ID, id: { in: [STOCK] } }),
      })
    );
  });

  it("returns null yield when cost basis is negative", async () => {
    const negative = seed({
      name: "負",
      topCategory: "投資",
      subCategory: "台股",
      stockCode: "2",
      value: -500,
    });
    seedDividend(negative, 100, new Date());
    const result = await dividendsService.summary(USER_ID);
    expect(result.byEntry.find((e) => e.entryId === negative)!.yieldOnCost).toBeNull();
  });
});
