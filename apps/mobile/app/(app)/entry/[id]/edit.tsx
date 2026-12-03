import { useLocalSearchParams, useRouter } from "expo-router";
import { EntryForm } from "@/components/EntryForm";
import { EntryMissing } from "@/components/EntryMissing";
import { useFinanceStore } from "@/store/financeStore";
import { getTopCategory } from "@/lib/categoryConfig";

export default function EditEntryScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const router = useRouter();
  const entry = useFinanceStore((s) => s.entries.find((e) => e.id === id));
  const topCat = entry ? getTopCategory(entry.topCategory) : null;
  const addRecord = mode === "add";

  if (!entry || !topCat) return <EntryMissing />;

  return (
    <EntryForm
      topCategory={entry.topCategory}
      subCategory={entry.subCategory}
      isLiability={topCat.isLiability}
      color={topCat.color}
      isEdit
      entryId={entry.id}
      initialName={entry.name}
      initialValue={entry.value}
      initialStockCode={entry.stockCode ?? ""}
      initialBankCode={entry.bankCode ?? ""}
      initialIncludeInChart={entry.includeInChart ?? true}
      {...(entry.loan
        ? {
            initialLoan: {
              id: entry.loan.id,
              loanName: entry.loan.loanName,
              // The outstanding balance is the entry's value. `loan.totalAmount`
              // is the principal saved at creation, which repayments never move.
              balance: entry.value,
              annualInterestRate: entry.loan.annualInterestRate,
              termMonths: entry.loan.termMonths,
              startDate: entry.loan.startDate,
              gracePeriodMonths: entry.loan.gracePeriodMonths,
              repaymentType: entry.loan.repaymentType,
            },
          }
        : {})}
      {...(entry.units != null ? { initialUnits: entry.units } : {})}
      initialNote={entry.note ?? ""}
      addRecord={addRecord}
      baseValue={entry.value}
      lockStockPicker={addRecord}
      onBack={() => router.back()}
      onSaved={() => router.back()}
    />
  );
}
