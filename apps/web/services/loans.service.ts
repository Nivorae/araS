import { prisma } from "@/lib/prisma";
import { d } from "@/lib/serialize";
import type { CreateLoan, UpdateLoan, UpdateLoanRate } from "@repo/shared";
import { calculateLoanStatus } from "@repo/shared";
import { assertCanCreateEntry } from "@/services/entries.service";
import { entitlementsService } from "@/services/entitlements.service";
import { lockEntries, postHistory } from "@/services/history-ledger";

function serializeLoan<
  T extends {
    id: string;
    entryId: string;
    loanName: string;
    totalAmount: import("@prisma/client").Prisma.Decimal;
    annualInterestRate: import("@prisma/client").Prisma.Decimal;
    termMonths: number;
    startDate: Date;
    gracePeriodMonths: number;
    repaymentType: import("@prisma/client").RepaymentType;
    overrideTermMonths: number | null;
    createdAt: Date;
    updatedAt: Date;
  },
>(loan: T) {
  return {
    ...loan,
    totalAmount: d(loan.totalAmount),
    annualInterestRate: d(loan.annualInterestRate),
  };
}

function serializeEntry(entry: {
  id: string;
  name: string;
  topCategory: string;
  subCategory: string;
  stockCode: string | null;
  value: import("@prisma/client").Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}) {
  return { ...entry, value: d(entry.value) };
}

export class LoansService {
  async create(data: CreateLoan, userId: string) {
    const {
      loanName,
      category,
      totalAmount,
      annualInterestRate,
      termMonths,
      startDate,
      gracePeriodMonths,
      repaymentType,
      includeInChart,
    } = data;

    const premium = await entitlementsService.isPremium(userId);
    return prisma.$transaction(async (tx) => {
      // A loan is a 負債 Entry row, so it counts toward the free-plan cap.
      await assertCanCreateEntry(tx, userId, premium);

      const entry = await tx.entry.create({
        data: {
          userId,
          name: loanName,
          topCategory: "負債",
          subCategory: category,
          value: totalAmount,
          ...(includeInChart !== undefined && { includeInChart }),
        },
      });

      await tx.entryHistory.create({
        data: {
          entryId: entry.id,
          delta: totalAmount,
          balance: totalAmount,
        },
      });

      const loan = await tx.loan.create({
        data: {
          entryId: entry.id,
          loanName,
          totalAmount,
          annualInterestRate,
          termMonths,
          startDate: new Date(startDate),
          gracePeriodMonths,
          repaymentType,
        },
      });

      return { ...serializeEntry(entry), loan: serializeLoan(loan) };
    });
  }

  async findById(id: string, userId: string) {
    const loan = await prisma.loan.findFirst({
      where: { id, entry: { userId } },
      include: { entry: true },
    });
    if (!loan) return null;
    const { entry, ...loanRest } = loan;
    return { ...serializeLoan(loanRest), entry: serializeEntry(entry) };
  }

  async update(id: string, data: UpdateLoan, userId: string) {
    const existing = await prisma.loan.findFirst({
      where: { id, entry: { userId } },
      select: { entryId: true },
    });
    if (!existing) return null;

    return prisma.$transaction(async (tx) => {
      await lockEntries(tx, userId, [existing.entryId]);
      const before = await tx.loan.findFirst({
        where: { id, entry: { userId } },
        include: { entry: true },
      });
      if (!before) return null;

      // `balance` is explicit. A legacy `totalAmount` equal to the stored amount
      // is the old form echoing its pre-fill back untouched — applying it would
      // reset the balance to the original principal and erase every repayment
      // recorded since.
      const legacyEdit =
        data.totalAmount !== undefined && data.totalAmount !== d(before.totalAmount)
          ? data.totalAmount
          : undefined;
      const newBalance = data.balance ?? legacyEdit;

      await tx.loan.update({
        where: { id },
        data: {
          ...(data.loanName !== undefined && { loanName: data.loanName }),
          // Keep the stored amount equal to what an old form last submitted, so
          // its next untouched echo is recognised as one.
          ...(legacyEdit !== undefined && { totalAmount: legacyEdit }),
          ...(data.annualInterestRate !== undefined && {
            annualInterestRate: data.annualInterestRate,
          }),
          ...(data.termMonths !== undefined && { termMonths: data.termMonths }),
          ...(data.startDate !== undefined && { startDate: new Date(data.startDate) }),
          ...(data.gracePeriodMonths !== undefined && {
            gracePeriodMonths: data.gracePeriodMonths,
          }),
          ...(data.repaymentType !== undefined && { repaymentType: data.repaymentType }),
        },
      });

      const entryUpdates: { name?: string; includeInChart?: boolean } = {};
      if (data.loanName !== undefined) entryUpdates.name = data.loanName;
      if (data.includeInChart !== undefined) entryUpdates.includeInChart = data.includeInChart;
      if (Object.keys(entryUpdates).length > 0) {
        await tx.entry.update({ where: { id: before.entryId }, data: entryUpdates });
      }

      if (newBalance !== undefined && newBalance !== d(before.entry.value)) {
        await postHistory(tx, before.entryId, {
          delta: newBalance - d(before.entry.value),
          note: "手動調整餘額",
        });
      }

      const after = await tx.loan.findUniqueOrThrow({ where: { id }, include: { entry: true } });
      const { entry, ...loanRest } = after;
      return { ...serializeLoan(loanRest), entry: serializeEntry(entry) };
    });
  }

  async updateRate(id: string, data: UpdateLoanRate, userId: string) {
    const existing = await prisma.loan.findFirst({
      where: { id, entry: { userId } },
    });
    if (!existing) return null;
    const loan = await prisma.loan.update({
      where: { id },
      data: { annualInterestRate: data.annualInterestRate },
    });
    return serializeLoan(loan);
  }

  async syncBalance(
    loan: {
      id: string;
      entryId: string;
      totalAmount: number;
      annualInterestRate: number;
      termMonths: number;
      startDate: Date;
      gracePeriodMonths: number;
      repaymentType: "principal_interest" | "principal_equal";
      entry: { value: number };
    },
    manualBalance?: number,
    overrideTermMonths?: number
  ) {
    const newBalance =
      manualBalance !== undefined
        ? manualBalance
        : calculateLoanStatus(
            {
              totalAmount: loan.totalAmount,
              annualInterestRate: loan.annualInterestRate,
              termMonths: loan.termMonths,
              startDate: loan.startDate,
              gracePeriodMonths: loan.gracePeriodMonths,
              repaymentType: loan.repaymentType,
            },
            new Date()
          ).nextRemainingPrincipal;

    await prisma.$transaction(async (tx) => {
      // The route verified ownership; the entry's own userId scopes the lock.
      const { userId } = await tx.entry.findUniqueOrThrow({
        where: { id: loan.entryId },
        select: { userId: true },
      });
      await lockEntries(tx, userId, [loan.entryId]);
      const { value } = await tx.entry.findUniqueOrThrow({
        where: { id: loan.entryId },
        select: { value: true },
      });
      await postHistory(tx, loan.entryId, {
        delta: newBalance - d(value),
        note: "繳款同步",
      });
      if (overrideTermMonths !== undefined) {
        await tx.loan.update({
          where: { id: loan.id },
          data: { overrideTermMonths },
        });
      }
    });

    return { loan, entryValue: newBalance };
  }

  async deleteByEntryId(entryId: string, userId: string) {
    return prisma.entry.deleteMany({ where: { id: entryId, userId } });
  }
}

export const loansService = new LoansService();
