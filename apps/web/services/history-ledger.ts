import { Prisma } from "@prisma/client";

// One place that owns how an Entry's EntryHistory rows and Entry.value stay in
// step. Every service that writes history (entries, transfers, dividends,
// loans) goes through these helpers inside its own $transaction.
//
// Invariants:
// - Rows are ordered by (createdAt, id). Clients send date-only dates, so every
//   record made on one day shares a createdAt; Prisma's cuid ids sort by
//   creation time, which makes `id` the insertion-order tiebreaker.
// - Entry.value only ever moves by the delta of the row being written, so a
//   user's total never jumps by more than what they just did.
// - Each row's `balance` is the running total after it, re-derived from the
//   deltas in canonical order on every write. Whatever part of Entry.value the
//   deltas don't explain (entries created before history existed) is treated
//   as an opening balance in front of the first row.

type Tx = Prisma.TransactionClient;
type Amount = Prisma.Decimal | number | string;

export const HISTORY_ORDER_ASC: Prisma.EntryHistoryOrderByWithRelationInput[] = [
  { createdAt: "asc" },
  { id: "asc" },
];
export const HISTORY_ORDER_DESC: Prisma.EntryHistoryOrderByWithRelationInput[] = [
  { createdAt: "desc" },
  { id: "desc" },
];

const dec = (v: Amount) => new Prisma.Decimal(v);

// Row-locks the user's given entries until the transaction ends, so concurrent
// writers to the same entry (double taps, web + phone) run one after another
// and each sees the other's result. Locked one at a time in sorted order so two
// transactions locking the same pair can't deadlock. Ids that aren't the
// user's lock nothing; the caller's own scoped read then reports them missing.
export async function lockEntries(
  tx: Tx,
  userId: string,
  ids: ReadonlyArray<string | null | undefined>
): Promise<void> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))].sort();
  for (const id of unique) {
    await tx.$executeRaw`SELECT 1 FROM "Entry" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
  }
}

// Pure core of rebalance(): the running balance after each delta, anchored so
// that the last one equals `finalValue`.
export function runningBalances(deltas: Amount[], finalValue: Amount): Prisma.Decimal[] {
  const total = deltas.reduce<Prisma.Decimal>((sum, delta) => sum.plus(delta), dec(0));
  let running = dec(finalValue).minus(total);
  return deltas.map((delta) => (running = running.plus(delta)));
}

// Sets Entry.value to `finalValue` and rewrites any running balance that no
// longer matches its position in canonical order.
export async function rebalance(tx: Tx, entryId: string, finalValue: Amount): Promise<void> {
  const rows = await tx.entryHistory.findMany({
    where: { entryId },
    orderBy: HISTORY_ORDER_ASC,
    select: { id: true, delta: true, balance: true },
  });
  const balances = runningBalances(
    rows.map((r) => r.delta),
    finalValue
  );
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const balance = balances[i]!;
    if (!dec(row.balance).equals(balance)) {
      await tx.entryHistory.update({ where: { id: row.id }, data: { balance } });
    }
  }
  await tx.entry.update({ where: { id: entryId }, data: { value: dec(finalValue) } });
}

async function currentValue(tx: Tx, entryId: string): Promise<Prisma.Decimal> {
  const entry = await tx.entry.findUniqueOrThrow({
    where: { id: entryId },
    select: { value: true },
  });
  return dec(entry.value);
}

export interface NewHistoryRow {
  delta: Amount;
  units?: Amount | null;
  pricePerShare?: Amount | null;
  note?: string | null;
  // Omitted = now (the column default).
  createdAt?: Date | undefined;
}

// Appends a row and moves Entry.value by its delta. A back-dated row lands in
// the middle of the history and every later running balance shifts with it.
// The caller must hold the entry's lock (lockEntries).
export async function postHistory(
  tx: Tx,
  entryId: string,
  row: NewHistoryRow
): Promise<{ id: string; value: Prisma.Decimal }> {
  const value = (await currentValue(tx, entryId)).plus(row.delta);
  const created = await tx.entryHistory.create({
    data: {
      entryId,
      delta: dec(row.delta),
      // Placeholder until rebalance() places the row; already correct when the
      // row is the newest one.
      balance: value,
      units: row.units ?? null,
      pricePerShare: row.pricePerShare ?? null,
      note: row.note ?? null,
      ...(row.createdAt ? { createdAt: row.createdAt } : {}),
    },
    select: { id: true },
  });
  await rebalance(tx, entryId, value);
  return { id: created.id, value };
}

export interface HistoryPatch {
  delta?: Amount;
  units?: Amount | null;
  pricePerShare?: Amount | null;
  note?: string | null;
  createdAt?: Date | undefined;
}

// Edits a row in place (amount, date, note…) and moves Entry.value by the
// change in its delta. Returns null when the row is gone. The caller must hold
// the entry's lock.
export async function reviseHistory(
  tx: Tx,
  historyId: string,
  patch: HistoryPatch
): Promise<{ entryId: string } | null> {
  const existing = await tx.entryHistory.findUnique({ where: { id: historyId } });
  if (!existing) return null;
  const deltaChange = patch.delta === undefined ? dec(0) : dec(patch.delta).minus(existing.delta);
  const value = (await currentValue(tx, existing.entryId)).plus(deltaChange);

  await tx.entryHistory.update({
    where: { id: historyId },
    data: {
      ...(patch.delta !== undefined ? { delta: dec(patch.delta) } : {}),
      ...(patch.units !== undefined ? { units: patch.units } : {}),
      ...(patch.pricePerShare !== undefined ? { pricePerShare: patch.pricePerShare } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
      ...(patch.createdAt !== undefined ? { createdAt: patch.createdAt } : {}),
    },
  });
  await rebalance(tx, existing.entryId, value);
  return { entryId: existing.entryId };
}

// Deletes a row and takes its delta back off Entry.value. A missing row is a
// no-op: "already gone" is what the caller wanted. The caller must hold the
// entry's lock.
export async function removeHistory(tx: Tx, historyId: string): Promise<void> {
  const existing = await tx.entryHistory.findUnique({ where: { id: historyId } });
  if (!existing) return;
  const value = (await currentValue(tx, existing.entryId)).minus(existing.delta);
  await tx.entryHistory.delete({ where: { id: historyId } });
  await rebalance(tx, existing.entryId, value);
}
