import { describe, it, expect } from "vitest";
import {
  CreateEntrySchema,
  CreateLoanSchema,
  CreateTransactionSchema,
  TransferEntrySchema,
  UpdateEntryHistorySchema,
  UpdateEntrySchema,
  UpdateLoanSchema,
  MAX_AMOUNT,
  MAX_LOAN_TERM_MONTHS,
} from "../src";

const loan = {
  loanName: "房貸",
  category: "房貸",
  totalAmount: 6_000_000,
  annualInterestRate: 2,
  termMonths: 360,
  startDate: "2026-01-01",
  gracePeriodMonths: 0,
  repaymentType: "principal_interest",
};

// Each of these used to pass validation and then fail inside Prisma (or, for
// the loan term, exhaust the server's memory), answering a 500 instead of 400.
describe("numeric and date bounds on write schemas", () => {
  it("caps the loan term so the schedule stays small", () => {
    expect(CreateLoanSchema.safeParse({ ...loan, termMonths: MAX_LOAN_TERM_MONTHS }).success).toBe(
      true
    );
    expect(
      CreateLoanSchema.safeParse({ ...loan, termMonths: MAX_LOAN_TERM_MONTHS + 1 }).success
    ).toBe(false);
    expect(UpdateLoanSchema.safeParse({ termMonths: 2_147_483_647 }).success).toBe(false);
  });

  it("requires the grace period to be shorter than the term", () => {
    expect(CreateLoanSchema.safeParse({ ...loan, gracePeriodMonths: 359 }).success).toBe(true);
    const r = CreateLoanSchema.safeParse({ ...loan, gracePeriodMonths: 360 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["gracePeriodMonths"]);
  });

  it("rejects Infinity and out-of-range amounts", () => {
    const entry = { name: "現金", topCategory: "流動資金", subCategory: "現金" };
    expect(CreateEntrySchema.safeParse({ ...entry, value: Infinity }).success).toBe(false);
    expect(CreateEntrySchema.safeParse({ ...entry, value: MAX_AMOUNT * 10 }).success).toBe(false);
    expect(CreateEntrySchema.safeParse({ ...entry, value: MAX_AMOUNT }).success).toBe(true);
    expect(UpdateEntryHistorySchema.safeParse({ delta: -Infinity }).success).toBe(false);
    expect(UpdateEntryHistorySchema.safeParse({ delta: -500 }).success).toBe(true);
    expect(
      TransferEntrySchema.safeParse({ fromEntryId: "a", toEntryId: "b", amount: 1e300 }).success
    ).toBe(false);
  });

  it("rejects dates that don't parse, and keeps '' meaning 'not given'", () => {
    expect(UpdateEntrySchema.safeParse({ createdAt: "not-a-date" }).success).toBe(false);
    expect(UpdateEntrySchema.safeParse({ createdAt: "2026-12-01" }).success).toBe(true);
    expect(UpdateEntrySchema.safeParse({ createdAt: "" }).success).toBe(true);
    expect(UpdateEntryHistorySchema.safeParse({ createdAt: "2026-13-45" }).success).toBe(false);
  });

  it("still requires the dates a record can't exist without", () => {
    const tx = { type: "expense", amount: 1, category: "餐飲", source: "daily" };
    expect(CreateTransactionSchema.safeParse({ ...tx, date: "" }).success).toBe(false);
    expect(CreateTransactionSchema.safeParse({ ...tx, date: "x" }).success).toBe(false);
    expect(CreateLoanSchema.safeParse({ ...loan, startDate: "" }).success).toBe(false);
  });

  it("lets an entry's balance be edited down to 0 but not below", () => {
    expect(UpdateEntrySchema.safeParse({ value: 0 }).success).toBe(true);
    expect(UpdateEntrySchema.safeParse({ value: -1 }).success).toBe(false);
    expect(UpdateLoanSchema.safeParse({ balance: 0 }).success).toBe(true);
    expect(UpdateLoanSchema.safeParse({ balance: -1 }).success).toBe(false);
  });

  it("takes an add-record as a signed change or a new total, never both", () => {
    expect(UpdateEntrySchema.safeParse({ delta: -500 }).success).toBe(true);
    expect(UpdateEntrySchema.safeParse({ delta: Infinity }).success).toBe(false);
    expect(UpdateEntrySchema.safeParse({ value: 1000, delta: 500 }).success).toBe(false);
  });
});
