import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { d } from "@/lib/serialize";
import type { CreateTransaction } from "@repo/shared";

function serializeTransaction(tx: {
  id: string;
  type: string;
  amount: import("@prisma/client").Prisma.Decimal;
  category: string;
  source: string;
  note: string | null;
  date: Date;
  createdAt: Date;
  userId: string;
}) {
  return { ...tx, amount: d(tx.amount) };
}

export class TransactionsService {
  // `month` is "YYYY-MM" (the route validates it). Dates are stored as their
  // calendar day's UTC midnight, so the month's bounds are UTC midnights too:
  // the server's local midnight put the first and last day of a month on the
  // wrong side whenever it didn't run in UTC.
  async list(userId: string, month?: string) {
    const where: Prisma.TransactionWhereInput = { userId };
    if (month) {
      const [year, m] = month.split("-").map(Number) as [number, number];
      where.date = { gte: new Date(Date.UTC(year, m - 1, 1)), lt: new Date(Date.UTC(year, m, 1)) };
    }
    // createdAt breaks ties so same-day transactions keep a stable order.
    const rows = await prisma.transaction.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    });
    return rows.map(serializeTransaction);
  }

  async create(data: CreateTransaction, userId: string) {
    const { date, note, ...rest } = data;
    const row = await prisma.transaction.create({
      data: { ...rest, date: new Date(date), note: note ?? null, userId },
    });
    return serializeTransaction(row);
  }

  async delete(id: string, userId: string) {
    return prisma.transaction.deleteMany({ where: { id, userId } });
  }
}

export const transactionsService = new TransactionsService();
