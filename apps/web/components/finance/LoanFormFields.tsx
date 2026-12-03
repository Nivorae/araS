"use client";

import { useId } from "react";
import type { RepaymentType } from "@repo/shared";
import { DateField } from "../ui/DatePickerSheet";
import { textOnColor } from "./categoryConfig";

export interface LoanFormValues {
  loanName: string;
  totalAmount: string;
  annualInterestRate: string;
  termMonths: string;
  startDate: string;
  gracePeriodMonths: string;
  repaymentType: RepaymentType;
}

interface Props {
  values: LoanFormValues;
  color: string;
  onChange: (values: LoanFormValues) => void;
  errors?: Partial<Record<keyof LoanFormValues, string>>;
  /** Editing shows the current balance rather than the original principal. */
  amountLabel?: string;
}

export function LoanFormFields({
  values,
  color,
  onChange,
  errors,
  amountLabel = "貸款金額",
}: Props) {
  const set = (key: keyof LoanFormValues) => (val: string) => onChange({ ...values, [key]: val });
  const id = useId();

  return (
    <div className="divide-y divide-[#f2f2f7]">
      {/* Loan name */}
      <div className="px-5 py-4">
        <label htmlFor={`${id}-name`} className="mb-1 block text-[12px] text-[#8e8e93]">
          貸款名稱
        </label>
        <input
          id={`${id}-name`}
          type="text"
          value={values.loanName}
          onChange={(e) => set("loanName")(e.target.value)}
          placeholder="例：台北房貸"
          className="w-full bg-transparent text-[17px] font-semibold text-[#1c1c1e] outline-none placeholder:text-[#c7c7cc]"
        />
      </div>

      {/* Total amount */}
      <div className="px-5 py-4">
        <label htmlFor={`${id}-amount`} className="mb-1 block text-[12px] text-[#8e8e93]">
          {amountLabel}
        </label>
        <input
          id={`${id}-amount`}
          type="number"
          value={values.totalAmount}
          onChange={(e) => set("totalAmount")(e.target.value)}
          placeholder="0"
          className="w-full bg-transparent text-[20px] font-bold text-[#1c1c1e] outline-none placeholder:text-[#c7c7cc]"
        />
        {errors?.totalAmount && (
          <p className="mt-1 text-[12px] text-[#ff3b30]">{errors.totalAmount}</p>
        )}
      </div>

      {/* Rate + term (split row) */}
      <div className="flex divide-x divide-[#f2f2f7]">
        <div className="w-1/2 px-5 py-4">
          <label htmlFor={`${id}-rate`} className="mb-1 block text-[12px] text-[#8e8e93]">
            年利率 (%)
          </label>
          <input
            id={`${id}-rate`}
            type="number"
            value={values.annualInterestRate}
            onChange={(e) => set("annualInterestRate")(e.target.value)}
            placeholder="2.00"
            step="0.01"
            className="w-full bg-transparent text-[17px] font-semibold text-[#1c1c1e] outline-none placeholder:text-[#c7c7cc]"
          />
          {errors?.annualInterestRate && (
            <p className="mt-1 text-[12px] text-[#ff3b30]">{errors.annualInterestRate}</p>
          )}
        </div>
        <div className="w-1/2 px-5 py-4">
          <label htmlFor={`${id}-term`} className="mb-1 block text-[12px] text-[#8e8e93]">
            貸款期數 (月)
          </label>
          <input
            id={`${id}-term`}
            type="number"
            value={values.termMonths}
            onChange={(e) => set("termMonths")(e.target.value)}
            placeholder="360"
            className="w-full bg-transparent text-[17px] font-semibold text-[#1c1c1e] outline-none placeholder:text-[#c7c7cc]"
          />
          {errors?.termMonths && (
            <p className="mt-1 text-[12px] text-[#ff3b30]">{errors.termMonths}</p>
          )}
        </div>
      </div>

      {/* Start date + grace (split row) */}
      <div className="flex divide-x divide-[#f2f2f7]">
        <div className="w-1/2 px-5 py-4">
          <p className="mb-1 text-[12px] text-[#8e8e93]">撥款日期</p>
          <DateField
            value={values.startDate}
            onChange={set("startDate")}
            ariaLabel="撥款日期"
            className="font-semibold"
          />
          {errors?.startDate && (
            <p className="mt-1 text-[12px] text-[#ff3b30]">{errors.startDate}</p>
          )}
        </div>
        <div className="w-1/2 px-5 py-4">
          <label htmlFor={`${id}-grace`} className="mb-1 block text-[12px] text-[#8e8e93]">
            寬限期 (月)
          </label>
          <input
            id={`${id}-grace`}
            type="number"
            value={values.gracePeriodMonths}
            onChange={(e) => set("gracePeriodMonths")(e.target.value)}
            placeholder="0"
            className="w-full bg-transparent text-[17px] font-semibold text-[#1c1c1e] outline-none placeholder:text-[#c7c7cc]"
          />
        </div>
      </div>

      {/* Repayment type */}
      <div className="px-5 py-4">
        <p id={`${id}-repayment`} className="mb-2 text-[12px] text-[#8e8e93]">
          還款方式
        </p>
        <div className="flex gap-2" role="group" aria-labelledby={`${id}-repayment`}>
          {(
            [
              { value: "principal_interest", label: "本息均攤" },
              { value: "principal_equal", label: "本金均攤" },
            ] as { value: RepaymentType; label: string }[]
          ).map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={values.repaymentType === value}
              onClick={() => onChange({ ...values, repaymentType: value })}
              className="flex-1 rounded-xl py-2 text-[14px] font-semibold transition-colors"
              style={
                values.repaymentType === value
                  ? { backgroundColor: color, color: textOnColor(color) }
                  : { backgroundColor: "#f2f2f7", color: "#6e6e73" }
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
