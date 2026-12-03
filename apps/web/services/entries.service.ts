import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { d, dn } from "@/lib/serialize";
import type {
  CreateEntry,
  UpdateEntry,
  UpdateEntryHistory,
  NetWorthRange,
  NetWorthHistory,
  TransferEntry,
} from "@repo/shared";
import { entitlementsService } from "@/services/entitlements.service";
import {
  HISTORY_ORDER_ASC,
  HISTORY_ORDER_DESC,
  lockEntries,
  postHistory,
  removeHistory,
  reviseHistory,
} from "@/services/history-ledger";
import { FREE_ENTRY_LIMIT, LIABILITY_TOP_CATEGORIES, TRANSFER_TOP_CATEGORIES } from "@repo/shared";

const LIABILITY_SET = new Set(LIABILITY_TOP_CATEGORIES);
const TRANSFER_SET = new Set(TRANSFER_TOP_CATEGORIES);

function serializeHistory(h: {
  id: string;
  entryId: string;
  delta: import("@prisma/client").Prisma.Decimal;
  balance: import("@prisma/client").Prisma.Decimal;
  units: import("@prisma/client").Prisma.Decimal | null;
  pricePerShare: import("@prisma/client").Prisma.Decimal | null;
  note: string | null;
  createdAt: Date;
}) {
  return {
    ...h,
    delta: d(h.delta),
    balance: d(h.balance),
    units: dn(h.units),
    pricePerShare: dn(h.pricePerShare),
  };
}

function serializeLoan(loan: {
  id: string;
  entryId: string;
  loanName: string;
  totalAmount: import("@prisma/client").Prisma.Decimal;
  annualInterestRate: import("@prisma/client").Prisma.Decimal;
  termMonths: number;
  startDate: Date;
  gracePeriodMonths: number;
  repaymentType: string;
  overrideTermMonths: number | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...loan,
    totalAmount: d(loan.totalAmount),
    annualInterestRate: d(loan.annualInterestRate),
  };
}

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

// Past this many months the "all" range switches to yearly buckets, so a long
// history stays readable on a phone-width chart instead of turning into noise.
const MAX_MONTHLY_BUCKETS = 24;
const MONTHS_IN_RANGE = { "6m": 6, "1y": 12 } as const;

// Taiwan has no daylight saving time, so its offset never changes.
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

// Records are dated by calendar day: the app sends "YYYY-MM-DD", stored as that
// day's UTC midnight. So the chart's "today" has to be Taiwan's today. Measured
// against the UTC clock, a record dated today sat in the future from 00:00 to
// 08:00 local time and was left out of the chart until then, and on the first
// of a month it fell past the last bucket altogether.
interface ChartClock {
  nowMs: number;
  // Taiwan's current year and month (0-11).
  year: number;
  month: number;
  // Rows dated before this have happened: the day after Taiwan's today.
  cutoffMs: number;
}

function chartClock(nowMs: number): ChartClock {
  const local = new Date(nowMs + TAIPEI_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  return { nowMs, year, month, cutoffMs: Date.UTC(year, month, local.getUTCDate() + 1) };
}

interface Bucket {
  period: string;
  // Rows dated before this make up the bucket's balance.
  end: Date;
  // The point's date: the period's end, or now for the period still running.
  date: Date;
}

function makeBucket(period: string, boundary: number, clock: ChartClock): Bucket {
  return {
    period,
    end: new Date(Math.min(boundary, clock.cutoffMs)),
    date: new Date(Math.min(boundary, clock.nowMs)),
  };
}

// Bucket boundaries are UTC midnights, the same calendar-day convention the
// rows are stored in. Date.UTC normalises out-of-range months, which is what
// lets the offset below walk backwards across a year boundary.
function monthlyBuckets(count: number, clock: ChartClock): Bucket[] {
  return Array.from({ length: count }, (_, i) => {
    const offset = clock.month - (count - 1 - i);
    const period = MONTH_LABELS[((offset % 12) + 12) % 12]!;
    return makeBucket(period, Date.UTC(clock.year, offset + 1, 1), clock);
  });
}

function buildBuckets(range: NetWorthRange, earliest: Date, clock: ChartClock): Bucket[] {
  if (range !== "all") return monthlyBuckets(MONTHS_IN_RANGE[range], clock);

  const spanMonths =
    (clock.year - earliest.getUTCFullYear()) * 12 + (clock.month - earliest.getUTCMonth());
  if (spanMonths <= MAX_MONTHLY_BUCKETS) return monthlyBuckets(spanMonths + 1, clock);

  const firstYear = earliest.getUTCFullYear();
  return Array.from({ length: clock.year - firstYear + 1 }, (_, i) =>
    makeBucket(`${firstYear + i}`, Date.UTC(firstYear + i + 1, 0, 1), clock)
  );
}

// Where a fixed range's first bucket begins.
function rangeStart(range: keyof typeof MONTHS_IN_RANGE, clock: ChartClock): Date {
  return new Date(Date.UTC(clock.year, clock.month - (MONTHS_IN_RANGE[range] - 1), 1));
}

type BalancePoint = { entryId: string; balance: Prisma.Decimal; createdAt: Date };

// Thrown by assertCanCreateEntry() when a non-premium user is already at
// FREE_ENTRY_LIMIT. The route layer maps this to a 403 ENTRY_LIMIT_REACHED envelope.
export class EntryLimitError extends Error {
  constructor() {
    super("Free plan entry limit reached");
    this.name = "EntryLimitError";
  }
}

// The free-plan cap covers every Entry row, so every service that inserts one
// (entries, loans) must call this first, inside the transaction that does the
// insert. Server-side enforcement is the authoritative defence (client hints
// are advisory); premium users skip the count.
//
// The per-user advisory lock (released at commit) serialises concurrent
// creates for one user — without it, parallel requests could all count
// below the cap and all insert.
//
// `isPremium` is resolved by the caller before the transaction opens: looked
// up in here, it ran on the global client while the transaction held its own
// pooled connection, so each create needed two — and with connection_limit=1
// (Supabase's serverless advice) it would wait on itself until timeout.
export async function assertCanCreateEntry(
  tx: Prisma.TransactionClient,
  userId: string,
  isPremium: boolean
): Promise<void> {
  if (isPremium) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
  const count = await tx.entry.count({ where: { userId } });
  if (count >= FREE_ENTRY_LIMIT) throw new EntryLimitError();
}

// Thrown by transfer() — the route layer maps these to 404/400 envelopes.
export class EntryNotFoundError extends Error {
  constructor(message = "項目不存在") {
    super(message);
    this.name = "EntryNotFoundError";
  }
}
export class InvalidTransferError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidTransferError";
  }
}
export class InsufficientBalanceError extends Error {
  constructor(message = "來源項目餘額不足") {
    super(message);
    this.name = "InsufficientBalanceError";
  }
}

// Liabilities store the amount owed as a positive value, so money arriving
// (a repayment) lowers them and money leaving (a cash advance) raises them —
// the opposite of an asset.
function inflowSign(topCategory: string): 1 | -1 {
  return LIABILITY_SET.has(topCategory) ? -1 : 1;
}

export class EntriesService {
  async list(userId: string) {
    return this.listShape(prisma, { userId });
  }

  // The shape list() returns — loan, the insurance summary and summed units —
  // for any set of the user's entries. Update and transfer answer with it too:
  // the app stores what they return in place of the list row, and a bare entry
  // made holdings lose their units and loans their details until the next full
  // reload.
  private async listShape(client: Prisma.TransactionClient, where: Prisma.EntryWhereInput) {
    const entries = await client.entry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        loan: true,
        insurance: { select: { id: true, insuranceType: true, insurer: true, insuredName: true } },
      },
    });
    if (entries.length === 0) return [];

    // Summed in the database: loading every history row of every entry just to
    // add up units made each launch heavier the longer an account was used.
    const sums = await client.entryHistory.groupBy({
      by: ["entryId"],
      where: { entryId: { in: entries.map((e) => e.id) } },
      _sum: { units: true },
      _count: { units: true },
    });
    const unitsByEntry = new Map(
      sums
        .filter((row) => row._count.units > 0)
        .map((row) => [row.entryId, row._sum.units ? d(row._sum.units) : 0])
    );

    return entries.map(({ loan, insurance, ...e }) => ({
      ...e,
      value: d(e.value),
      loan: loan ? serializeLoan(loan) : null,
      insurance: insurance ?? null,
      units: unitsByEntry.get(e.id) ?? null,
    }));
  }

  async findById(id: string, userId: string) {
    const entry = await prisma.entry.findFirst({
      where: { id, userId },
      include: { loan: true },
    });
    if (!entry) return null;
    const { loan, ...rest } = entry;
    return { ...rest, value: d(rest.value), loan: loan ? serializeLoan(loan) : null };
  }

  // Ownership check and history read in a single round trip — the entry screen
  // is latency-bound, so the saved query is the whole point. The `userId` in the
  // where-clause carries the same scoping guarantee as findById.
  //
  // The returned entry deliberately omits `loan` (unlike findById), because the
  // only caller reads `value`/`createdAt` and joining loan would waste the round
  // trip this exists to save. It is therefore NOT substitutable for findById.
  async findByIdWithHistory(id: string, userId: string) {
    const entry = await prisma.entry.findFirst({
      where: { id, userId },
      include: { history: { orderBy: HISTORY_ORDER_DESC } },
    });
    if (!entry) return null;
    const { history, ...rest } = entry;
    return {
      entry: { ...rest, value: d(rest.value) },
      history: history.map(serializeHistory),
    };
  }

  async create(data: CreateEntry, userId: string) {
    const { units, pricePerShare, stockCode, bankCode, createdAt, note, includeInChart, ...rest } =
      data;
    const timestamp = createdAt ? new Date(createdAt) : undefined;
    const premium = await entitlementsService.isPremium(userId);

    const entry = await prisma.$transaction(async (tx) => {
      await assertCanCreateEntry(tx, userId, premium);
      const created = await tx.entry.create({
        data: {
          ...rest,
          userId,
          stockCode: stockCode ?? null,
          bankCode: bankCode ?? null,
          note: note ?? null,
          ...(includeInChart !== undefined ? { includeInChart } : {}),
          ...(timestamp !== undefined ? { createdAt: timestamp } : {}),
        },
      });

      await tx.entryHistory.create({
        data: {
          entryId: created.id,
          delta: created.value,
          balance: created.value,
          units: units ?? null,
          pricePerShare: pricePerShare ?? null,
          ...(timestamp !== undefined ? { createdAt: timestamp } : {}),
        },
      });
      return created;
    });

    return { ...entry, value: d(entry.value) };
  }

  async update(id: string, data: UpdateEntry, userId: string) {
    // `createdAt` is not an entry-column edit here — it dates the appended
    // history line (e.g. back-dating an added record). `delta` is that line's
    // change; `value` (older app builds) is the new balance it should reach.
    const { units, pricePerShare, createdAt, value, delta, ...updateData } = data;
    const cleaned = Object.fromEntries(
      Object.entries(updateData).filter(([, v]) => v !== undefined)
    ) as Parameters<typeof prisma.entry.update>[0]["data"];

    return prisma.$transaction(async (tx) => {
      // Lock first, then read: the delta must be measured against the balance
      // this write actually replaces, not one a concurrent write already moved.
      await lockEntries(tx, userId, [id]);
      const existing = await tx.entry.findFirst({ where: { id, userId } });
      if (!existing) return null;

      // A `delta` lands on the balance held now, so a record added from a stale
      // screen still adds what the user typed; a `value` would replace whatever
      // another device recorded in the meantime.
      const change =
        delta !== undefined
          ? new Prisma.Decimal(delta)
          : value !== undefined
            ? new Prisma.Decimal(value).minus(existing.value)
            : undefined;
      if (change?.plus(existing.value).isNegative()) {
        throw new InsufficientBalanceError(
          LIABILITY_SET.has(existing.topCategory) ? "還款金額超過目前負債" : "支出金額超過目前餘額"
        );
      }

      if (Object.keys(cleaned).length > 0) {
        await tx.entry.update({ where: { id }, data: cleaned });
      }
      if (change !== undefined) {
        await postHistory(tx, id, {
          delta: change,
          units: units ?? null,
          pricePerShare: pricePerShare ?? null,
          note: data.note ?? null,
          ...(createdAt ? { createdAt: new Date(createdAt) } : {}),
        });
      }
      const [entry] = await this.listShape(tx, { id, userId });
      return entry ?? null;
    });
  }

  async delete(id: string, userId: string) {
    return prisma.entry.deleteMany({ where: { id, userId } });
  }

  // `userId` scopes the lookup through the parent Entry — EntryHistory carries no
  // userId column of its own. Enforcing that here rather than trusting the caller
  // keeps the method safe on its own: a future route that forgets the
  // verifyHistoryOwnership pre-check still cannot reach another user's record.
  // Same shape as insurance.service.ts / loans.service.ts — null means "not
  // yours or not there", which the route turns into a 404.
  async updateHistory(historyId: string, data: UpdateEntryHistory, userId: string) {
    const owned = await prisma.entryHistory.findFirst({
      where: { id: historyId, entry: { userId } },
      select: { entryId: true },
    });
    if (!owned) return null;

    return prisma.$transaction(async (tx) => {
      await lockEntries(tx, userId, [owned.entryId]);
      const revised = await reviseHistory(tx, historyId, {
        ...(data.delta !== undefined ? { delta: data.delta } : {}),
        ...(data.units !== undefined ? { units: data.units } : {}),
        ...(data.pricePerShare !== undefined ? { pricePerShare: data.pricePerShare } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
        ...(data.createdAt !== undefined ? { createdAt: new Date(data.createdAt) } : {}),
      });
      // Deleted between the ownership check and the lock.
      if (!revised) return null;
      const updated = await tx.entryHistory.findUniqueOrThrow({ where: { id: historyId } });
      return serializeHistory(updated);
    });
  }

  // Scoped through the parent Entry for the same reason as updateHistory above.
  // A missing row is a no-op, not an error: the only way to get here past the
  // route's ownership check is a concurrent delete, and "already gone" is the
  // outcome the caller wanted.
  async deleteHistory(historyId: string, userId: string) {
    const owned = await prisma.entryHistory.findFirst({
      where: { id: historyId, entry: { userId } },
      select: { entryId: true },
    });
    if (!owned) return;

    await prisma.$transaction(async (tx) => {
      await lockEntries(tx, userId, [owned.entryId]);
      await removeHistory(tx, historyId);
    });
  }

  // Entries created before EntryHistory existed have a value but no rows. Give
  // them the single "初始建立" row their history screen needs. Re-checked under
  // the entry lock, so two screens opening at once can't both insert it.
  async ensureInitialHistory(entryId: string, userId: string) {
    return prisma.$transaction(async (tx) => {
      await lockEntries(tx, userId, [entryId]);
      const entry = await tx.entry.findFirst({ where: { id: entryId, userId } });
      if (!entry || d(entry.value) === 0) return null;
      if ((await tx.entryHistory.count({ where: { entryId } })) > 0) return null;
      const row = await tx.entryHistory.create({
        data: {
          entryId,
          delta: entry.value,
          balance: entry.value,
          note: "初始建立",
          createdAt: entry.createdAt,
        },
      });
      return serializeHistory(row);
    });
  }

  // Moves money between two entries (流動資金/負債/應收款 only), writing one
  // EntryHistory row on each side inside a single transaction so the two
  // balances never observably diverge. `fee`, when set, leaves the source on
  // top of `amount` — the target always receives `amount` exactly.
  //
  // Direction follows the money, so liabilities move the opposite way to
  // assets: bank → credit card is a repayment (both go down), credit card →
  // wallet is a cash advance (both go up, the debt by amount + fee).
  async transfer(data: TransferEntry, userId: string) {
    return prisma.$transaction(async (tx) => {
      await lockEntries(tx, userId, [data.fromEntryId, data.toEntryId]);
      const [from, to] = await Promise.all([
        tx.entry.findFirst({ where: { id: data.fromEntryId, userId } }),
        tx.entry.findFirst({ where: { id: data.toEntryId, userId } }),
      ]);
      if (!from) throw new EntryNotFoundError("來源項目不存在");
      if (!to) throw new EntryNotFoundError("目標項目不存在");
      if (!TRANSFER_SET.has(from.topCategory) || !TRANSFER_SET.has(to.topCategory)) {
        throw new InvalidTransferError("轉帳僅限流動資金、負債、應收款之間");
      }

      const fee = data.fee ?? 0;
      const fromDelta = new Prisma.Decimal(data.amount + fee).times(-inflowSign(from.topCategory));
      const toDelta = new Prisma.Decimal(data.amount).times(inflowSign(to.topCategory));
      // Only an asset can run short; a liability source just grows the debt.
      if (new Prisma.Decimal(from.value).plus(fromDelta).isNegative()) {
        throw new InsufficientBalanceError();
      }
      if (new Prisma.Decimal(to.value).plus(toDelta).isNegative()) {
        throw new InvalidTransferError(`還款金額超過「${to.name}」的剩餘負債`);
      }

      const timestamp = data.createdAt ? new Date(data.createdAt) : undefined;
      const fromNote = data.note ?? `轉帳至「${to.name}」${fee > 0 ? `（含手續費 $${fee}）` : ""}`;
      const toNote = data.note ?? `轉帳自「${from.name}」`;

      // Sequential: both sides run on the transaction's one connection anyway.
      await postHistory(tx, from.id, { delta: fromDelta, note: fromNote, createdAt: timestamp });
      await postHistory(tx, to.id, { delta: toDelta, note: toNote, createdAt: timestamp });

      const shaped = await this.listShape(tx, { id: { in: [from.id, to.id] }, userId });
      return {
        from: shaped.find((e) => e.id === from.id)!,
        to: shaped.find((e) => e.id === to.id)!,
      };
    });
  }

  async getAssetAllocation(userId: string) {
    const entries = await prisma.entry.findMany({
      where: { userId, includeInChart: true },
      select: { id: true, name: true, topCategory: true, value: true },
    });

    // Single pass: decode each entry's Decimal once, split into asset/liability
    // totals, and accumulate the per-category breakdown map as we go.
    let totalAssets = 0;
    let totalLiabilities = 0;
    const byTopCategory = new Map<string, number>();
    const assetValues: { id: string; name: string; value: number }[] = [];
    for (const e of entries) {
      const value = d(e.value);
      if (LIABILITY_SET.has(e.topCategory)) {
        totalLiabilities += value;
        continue;
      }
      // An emptied account has no share of the whole, and a negative one would
      // push the others past 100% — and with no positive asset at all every
      // percentage would be 0/0 = NaN (null in the JSON).
      if (value <= 0) continue;
      totalAssets += value;
      byTopCategory.set(e.topCategory, (byTopCategory.get(e.topCategory) ?? 0) + value);
      assetValues.push({ id: e.id, name: e.name, value });
    }
    const debtToAssetRatio = totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : null;

    const breakdown = [...byTopCategory.entries()]
      .map(([topCategory, value]) => ({
        topCategory,
        value,
        percentage: (value / totalAssets) * 100,
      }))
      .sort((a, b) => b.value - a.value);

    const concentrationWarnings = assetValues
      .map((e) => ({ entryId: e.id, name: e.name, percentage: (e.value / totalAssets) * 100 }))
      .filter((w) => w.percentage >= 40);

    return { breakdown, concentrationWarnings, debtToAssetRatio };
  }

  // Real net-worth history, reconstructed from the EntryHistory balances that
  // create() and update() already write. The mobile store used to approximate
  // this client-side from the entries currently on screen, which could only ever
  // produce a single "today" point — this is the only source with real history.
  async getNetWorthHistory(userId: string, range: NetWorthRange): Promise<NetWorthHistory> {
    const entries = await prisma.entry.findMany({
      where: { userId, includeInChart: true },
      select: { id: true, topCategory: true },
    });
    if (entries.length === 0) return { range, points: [] };

    const entryIds = entries.map((e) => e.id);
    const clock = chartClock(Date.now());
    const select = { entryId: true, balance: true, createdAt: true } as const;

    let rows: BalancePoint[];
    if (range === "all") {
      rows = await prisma.entryHistory.findMany({
        where: { entryId: { in: entryIds } },
        select,
        orderBy: HISTORY_ORDER_ASC,
      });
    } else {
      // From before the range only the balance each entry carried into it
      // matters: one row per entry instead of its whole past.
      const start = rangeStart(range, clock);
      const carried = await prisma.$queryRaw<BalancePoint[]>`
        SELECT DISTINCT ON ("entryId") "entryId", "balance", "createdAt"
        FROM "EntryHistory"
        WHERE "entryId" IN (${Prisma.join(entryIds)}) AND "createdAt" < ${start}
        ORDER BY "entryId", "createdAt" DESC, "id" DESC`;
      const within = await prisma.entryHistory.findMany({
        where: { entryId: { in: entryIds }, createdAt: { gte: start } },
        select,
        orderBy: HISTORY_ORDER_ASC,
      });
      // Every carried row predates every row in the range, so each entry's
      // rows stay in canonical order.
      rows = [...carried, ...within];
    }
    if (rows.length === 0) return { range, points: [] };

    const buckets = buildBuckets(range, rows[0]!.createdAt, clock);
    const byEntry = new Map<string, { createdAt: Date; balance: number }[]>();
    for (const r of rows) {
      const list = byEntry.get(r.entryId);
      const point = { createdAt: r.createdAt, balance: d(r.balance) };
      if (list) list.push(point);
      else byEntry.set(r.entryId, [point]);
    }

    // Buckets are ascending, so each entry's rows are consumed with a cursor
    // that only moves forward — one pass over the history, not one per bucket.
    const cursors = new Map<string, number>();
    const balances = new Map<string, number>();

    const points = buckets.map((bucket) => {
      let totalAssets = 0;
      let totalLiabilities = 0;

      for (const entry of entries) {
        const list = byEntry.get(entry.id);
        if (!list) continue;
        let i = cursors.get(entry.id) ?? 0;
        while (i < list.length && list[i]!.createdAt < bucket.end) {
          balances.set(entry.id, list[i]!.balance);
          i++;
        }
        cursors.set(entry.id, i);

        // Absent means the entry had not been created yet at this point in
        // time, which is not the same as a balance of zero.
        const balance = balances.get(entry.id);
        if (balance === undefined) continue;
        if (LIABILITY_SET.has(entry.topCategory)) totalLiabilities += balance;
        else totalAssets += balance;
      }

      return {
        period: bucket.period,
        date: bucket.date.toISOString(),
        totalAssets,
        totalLiabilities,
        netWorth: totalAssets - totalLiabilities,
      };
    });

    return { range, points };
  }

  async verifyHistoryOwnership(historyId: string, userId: string): Promise<boolean> {
    const row = await prisma.entryHistory.findFirst({
      where: { id: historyId, entry: { userId } },
    });
    return row !== null;
  }
}

export const entriesService = new EntriesService();
