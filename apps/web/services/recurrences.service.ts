import { prisma } from "@/lib/prisma";
import { d } from "@/lib/serialize";
import type { CreateRecurrence, UpdateRecurrence } from "@repo/shared";
import { RECURRENCE_BACKDATE_MESSAGE, isWithinRecurrenceBackdateWindow } from "@repo/shared";

type RecurrenceFreq = "MONTHLY" | "WEEKLY" | "BIWEEKLY" | "YEARLY";

function serializeRecurrence(r: {
  id: string;
  entryId: string;
  userId: string;
  type: string;
  amount: import("@prisma/client").Prisma.Decimal;
  category: string;
  source: string;
  note: string | null;
  frequency: RecurrenceFreq;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  monthOfYear: number | null;
  startDate: Date;
  nextRunAt: Date;
  lastRunAt: Date | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: r.id,
    entryId: r.entryId,
    type: r.type,
    amount: d(r.amount),
    category: r.category,
    source: r.source,
    note: r.note,
    frequency: r.frequency,
    dayOfMonth: r.dayOfMonth,
    dayOfWeek: r.dayOfWeek,
    monthOfYear: r.monthOfYear,
    startDate: r.startDate.toISOString(),
    nextRunAt: r.nextRunAt.toISOString(),
    lastRunAt: r.lastRunAt?.toISOString() ?? null,
    active: r.active,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

const daysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

// The given day of a month, clamped to that month's length: day 31 of
// February is the 28th/29th, never 3 March. `month` may run past 11.
function clampedDate(year: number, month: number, day: number): Date {
  const first = new Date(year, month, 1);
  first.setDate(Math.min(day, daysInMonth(first.getFullYear(), first.getMonth())));
  return first;
}

function computeInitialNextRunAt(
  frequency: RecurrenceFreq,
  startDate: Date,
  dayOfMonth?: number | null,
  dayOfWeek?: number | null,
  monthOfYear?: number | null
): Date {
  const start = new Date(startDate);
  start.setHours(0, 0, 0, 0);

  switch (frequency) {
    case "MONTHLY": {
      const dom = dayOfMonth ?? 1;
      const candidate = clampedDate(start.getFullYear(), start.getMonth(), dom);
      return candidate < start
        ? clampedDate(start.getFullYear(), start.getMonth() + 1, dom)
        : candidate;
    }
    case "WEEKLY": {
      const dow = dayOfWeek ?? 0;
      const candidate = new Date(start);
      const diff = (dow - candidate.getDay() + 7) % 7;
      candidate.setDate(candidate.getDate() + diff);
      return candidate;
    }
    case "BIWEEKLY": {
      const dow = dayOfWeek ?? 0;
      const candidate = new Date(start);
      const diff = (dow - candidate.getDay() + 7) % 7;
      candidate.setDate(candidate.getDate() + diff);
      return candidate;
    }
    case "YEARLY": {
      const m = (monthOfYear ?? 1) - 1;
      const dom = dayOfMonth ?? 1;
      const candidate = clampedDate(start.getFullYear(), m, dom);
      return candidate < start ? clampedDate(start.getFullYear() + 1, m, dom) : candidate;
    }
  }
}

export function computeNextRunAt(
  frequency: RecurrenceFreq,
  from: Date,
  dayOfMonth?: number | null,
  monthOfYear?: number | null
): Date {
  const next = new Date(from);
  switch (frequency) {
    case "MONTHLY":
      // From the 1st, so the 31st can't overflow past the month after.
      return clampedDate(from.getFullYear(), from.getMonth() + 1, dayOfMonth ?? from.getDate());
    case "WEEKLY":
      next.setDate(next.getDate() + 7);
      break;
    case "BIWEEKLY":
      next.setDate(next.getDate() + 14);
      break;
    case "YEARLY":
      return clampedDate(
        from.getFullYear() + 1,
        monthOfYear ? monthOfYear - 1 : from.getMonth(),
        dayOfMonth ?? from.getDate()
      );
  }
  return next;
}

// Each recurrence multiplies the rows process() writes, so cap how many one
// user can hold. Far above any real household's schedules.
export const MAX_RECURRENCES_PER_USER = 100;
// Rows written for one recurrence per process() call; the remainder carries
// over to the next call. startDate's back-date window keeps real backlogs below it.
const MAX_RUNS_PER_PROCESS = 366;

// Thrown by update() when startDate is moved further back than the create-time
// window allows; the route maps it to 400.
export class RecurrenceBackdateError extends Error {
  constructor() {
    super(RECURRENCE_BACKDATE_MESSAGE);
    this.name = "RecurrenceBackdateError";
  }
}

// Thrown by create() at MAX_RECURRENCES_PER_USER; the route maps it to 403.
export class RecurrenceLimitError extends Error {
  constructor() {
    super("Recurrence limit reached");
    this.name = "RecurrenceLimitError";
  }
}

export class RecurrencesService {
  async list(userId: string, entryId?: string) {
    const rows = await prisma.recurrence.findMany({
      where: { userId, ...(entryId ? { entryId } : {}) },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(serializeRecurrence);
  }

  async create(data: CreateRecurrence, userId: string) {
    const entry = await prisma.entry.findFirst({
      where: { id: data.entryId, userId },
    });
    if (!entry) return null;
    const startDate = new Date(data.startDate);
    const nextRunAt = computeInitialNextRunAt(
      data.frequency as RecurrenceFreq,
      startDate,
      data.dayOfMonth,
      data.dayOfWeek,
      data.monthOfYear
    );
    const row = await prisma.$transaction(async (tx) => {
      // Counted under a per-user lock (released at commit), so parallel
      // requests can't all see room below the cap and all insert. Its own key:
      // assertCanCreateEntry's lock is hashtext(userId).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recurrence:${userId}`}))`;
      const existing = await tx.recurrence.count({ where: { userId } });
      if (existing >= MAX_RECURRENCES_PER_USER) throw new RecurrenceLimitError();
      return tx.recurrence.create({
        data: {
          userId,
          entryId: data.entryId,
          type: data.type,
          amount: data.amount,
          category: data.category,
          source: data.source ?? "daily",
          note: data.note ?? null,
          frequency: data.frequency as RecurrenceFreq,
          dayOfMonth: data.dayOfMonth ?? null,
          dayOfWeek: data.dayOfWeek ?? null,
          monthOfYear: data.monthOfYear ?? null,
          startDate,
          nextRunAt,
        },
      });
    });
    return serializeRecurrence(row);
  }

  async update(id: string, data: UpdateRecurrence, userId: string) {
    const existing = await prisma.recurrence.findFirst({ where: { id, userId } });
    if (!existing) return null;

    const freq = (data.frequency ?? existing.frequency) as RecurrenceFreq;
    const dom = data.dayOfMonth !== undefined ? data.dayOfMonth : existing.dayOfMonth;
    const dow = data.dayOfWeek !== undefined ? data.dayOfWeek : existing.dayOfWeek;
    const moy = data.monthOfYear !== undefined ? data.monthOfYear : existing.monthOfYear;
    const startDate = data.startDate ? new Date(data.startDate) : existing.startDate;
    // Only a changed startDate is held to the back-date window — the edit form
    // re-sends the original, which may be older for a long-running recurrence.
    if (
      startDate.getTime() !== existing.startDate.getTime() &&
      !isWithinRecurrenceBackdateWindow(startDate)
    ) {
      throw new RecurrenceBackdateError();
    }

    // Edit forms re-send every field, so compare values, not presence.
    const scheduleChanged =
      freq !== existing.frequency ||
      dom !== existing.dayOfMonth ||
      dow !== existing.dayOfWeek ||
      moy !== existing.monthOfYear ||
      startDate.getTime() !== existing.startDate.getTime();

    let nextRunAt: Date | undefined;
    if (scheduleChanged) {
      nextRunAt = computeInitialNextRunAt(freq, startDate, dom, dow, moy);
      // Runs up to lastRunAt already exist as transactions; restarting before
      // them would post every one of them again on the next process().
      while (existing.lastRunAt && nextRunAt <= existing.lastRunAt) {
        nextRunAt = computeNextRunAt(freq, nextRunAt, dom, moy);
      }
    }

    const row = await prisma.recurrence.update({
      where: { id },
      data: {
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.amount !== undefined ? { amount: data.amount } : {}),
        ...(data.category !== undefined ? { category: data.category } : {}),
        ...(data.source !== undefined ? { source: data.source } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
        ...(data.frequency !== undefined ? { frequency: data.frequency as RecurrenceFreq } : {}),
        ...(data.dayOfMonth !== undefined ? { dayOfMonth: data.dayOfMonth } : {}),
        ...(data.dayOfWeek !== undefined ? { dayOfWeek: data.dayOfWeek } : {}),
        ...(data.monthOfYear !== undefined ? { monthOfYear: data.monthOfYear } : {}),
        ...(data.startDate !== undefined ? { startDate } : {}),
        // Left out when the schedule is unchanged, so an edit racing process()
        // can't write back a stale nextRunAt.
        ...(nextRunAt ? { nextRunAt } : {}),
      },
    });
    return serializeRecurrence(row);
  }

  async delete(id: string, userId: string) {
    return prisma.recurrence.deleteMany({ where: { id, userId } });
  }

  async process(userId: string): Promise<number> {
    const now = new Date();
    const pending = await prisma.recurrence.findMany({
      where: { userId, active: true, nextRunAt: { lte: now } },
    });

    let created = 0;
    for (const rec of pending) {
      const freq = rec.frequency as RecurrenceFreq;
      const runs: Date[] = [];
      let nextRun = new Date(rec.nextRunAt);
      while (nextRun <= now && runs.length < MAX_RUNS_PER_PROCESS) {
        runs.push(nextRun);
        nextRun = computeNextRunAt(freq, nextRun, rec.dayOfMonth, rec.monthOfYear);
      }

      // Claim the runs by advancing nextRunAt only if it is still the value we
      // read. A concurrent process() call that got there first has already
      // moved it, so this update matches nothing and its runs aren't written
      // twice. Claim and insert commit together.
      created += await prisma.$transaction(async (tx) => {
        const { count } = await tx.recurrence.updateMany({
          where: { id: rec.id, userId, nextRunAt: rec.nextRunAt },
          data: { nextRunAt: nextRun, lastRunAt: now },
        });
        if (count === 0) return 0;
        await tx.transaction.createMany({
          data: runs.map((date) => ({
            userId,
            type: rec.type,
            amount: rec.amount,
            category: rec.category,
            source: rec.source,
            note: rec.note,
            date,
          })),
        });
        return runs.length;
      });
    }

    return created;
  }

  async findById(id: string, userId: string) {
    const row = await prisma.recurrence.findFirst({ where: { id, userId } });
    return row ? serializeRecurrence(row) : null;
  }
}

export const recurrencesService = new RecurrencesService();
