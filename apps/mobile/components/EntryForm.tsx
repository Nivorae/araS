import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Calculator, Calendar, Check, ChevronLeft, ChevronRight } from "lucide-react-native";
import { BankLogo } from "./BankLogo";
import { useConfirmDiscardOnLeave } from "@/hooks/useConfirmDiscard";
import { useFinanceActions } from "@/hooks/useFinanceActions";
import { useKeyboardAvoidingOffset } from "@/hooks/useKeyboardAvoidingOffset";
import { useResponsive } from "@/hooks/useResponsive";
import { useFinanceStore } from "@/store/financeStore";
import { useApi, ApiError } from "@/lib/api";
import {
  INVESTMENT_CATS,
  STOCK_CATS,
  LOAN_SUBCATS,
  buildYfSymbol,
  getUnitsLabel,
  type StockItem,
} from "@/lib/stockConstants";
import { StockPickerModal } from "./StockPickerModal";
import { FxCalculatorSheet } from "./FxCalculatorSheet";
import { BankPickerModal, BANKS, type BankItem } from "./BankPickerModal";
import { LoanFormFields, type LoanFormValues } from "./LoanFormFields";
import { DatePickerModal } from "./DatePickerModal";
import { parseISODate, toISODate, todayISO, formatDisplayDate } from "@/lib/date";
import { formatCurrency, formatNumber, formatTWDSpoken } from "@/lib/format";
import { fetchTwdRate } from "@/lib/fx";
import { PAYWALL_SOURCES, trackRecordCreated } from "@/lib/analytics";
import type { RepaymentType } from "@repo/shared";

// ─── helpers ──────────────────────────────────────────────────────────────────

// Money amount fields (帳戶餘額 / 投入金額 / …) accept at most 10 digits — a
// 10-digit whole number is already ~100 億, well past any realistic balance.
const MAX_AMOUNT_LENGTH = 10;

function getBalanceLabel(topCategory: string) {
  if (topCategory === "應收款") return "應收餘額";
  if (topCategory === "負債") return "負債金額";
  return "帳戶餘額";
}

// ─────────────────────────────────────────────────────────────────────────────

// Add-record direction. A liability's value is the amount owed, so for it the
// "decrease" side is a repayment.
type RecordDirection = "increase" | "decrease";
const ASSET_RECORD_DIRECTIONS: { direction: RecordDirection; label: string }[] = [
  { direction: "increase", label: "收入" },
  { direction: "decrease", label: "支出" },
];
const LIABILITY_RECORD_DIRECTIONS: { direction: RecordDirection; label: string }[] = [
  { direction: "increase", label: "新增負債" },
  { direction: "decrease", label: "還款" },
];

function defaultLoanValues(): LoanFormValues {
  return {
    loanName: "",
    totalAmount: "",
    annualInterestRate: "",
    termMonths: "",
    startDate: todayISO(),
    gracePeriodMonths: "0",
    repaymentType: "principal_interest" as RepaymentType,
  };
}

// ─── Props ────────────────────────────────────────────────────────────────────

export interface EntryFormProps {
  topCategory: string;
  subCategory: string;
  isLiability: boolean;
  color: string;
  isEdit: boolean;
  entryId?: string;
  initialName?: string;
  initialValue?: number;
  initialStockCode?: string;
  initialUnits?: number;
  initialNote?: string;
  /** Pre-select the bank icon (金融卡) chosen when the entry was created. */
  initialBankCode?: string;
  /** Whether this entry counts toward the net-worth chart (default true). */
  initialIncludeInChart?: boolean;
  /** Existing loan being edited — prefills LoanFormFields and routes submit to PATCH. */
  initialLoan?: {
    id: string;
    loanName: string;
    /** Outstanding balance now — the entry's value, not the principal at creation. */
    balance: number;
    annualInterestRate: number;
    termMonths: number;
    startDate: string;
    gracePeriodMonths: number;
    repaymentType: RepaymentType;
  };
  /** Lock the stock to the prefilled one (adding a record to an existing holding). */
  lockStockPicker?: boolean;
  /**
   * Append a new record to THIS entry (same id) instead of replacing its value.
   * The entered amount is ADDED on top of `baseValue`, and the service logs the
   * difference as a fresh history line ("子項目"). Requires `isEdit` + `entryId`.
   */
  addRecord?: boolean;
  /** Current value of the entry, used as the base when `addRecord` is true. */
  baseValue?: number;
  onBack: () => void;
  onSaved: () => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function EntryForm({
  topCategory,
  subCategory,
  isLiability,
  color,
  isEdit,
  entryId,
  initialName = "",
  initialValue,
  initialStockCode = "",
  initialUnits,
  initialNote = "",
  initialBankCode = "",
  initialIncludeInChart = true,
  initialLoan,
  lockStockPicker = false,
  addRecord = false,
  baseValue = 0,
  onBack,
  onSaved,
}: EntryFormProps) {
  const { isTablet, contentWidth } = useResponsive();
  const { addEntry, updateEntry, setEntryIncludeInChart, fetchAll } = useFinanceActions();
  const entries = useFinanceStore((s) => s.entries);
  const api = useApi();
  const apiRef = useRef(api);
  apiRef.current = api;
  const router = useRouter();

  // ── Mode flags ───────────────────────────────────────────────────────────────
  const isInvestment =
    topCategory === "投資" && (INVESTMENT_CATS as readonly string[]).includes(subCategory);
  const hasStockPicker = (STOCK_CATS as readonly string[]).includes(subCategory);
  // The loan form creates a loan or edits its terms. Appending a record to a
  // loan is a plain balance change (新增負債 / 還款) like any other liability's —
  // the loan form there only offered to retype the balance.
  const isLoan = !addRecord && (LOAN_SUBCATS as readonly string[]).includes(subCategory);
  const isLoanEdit = isLoan && isEdit;
  const isBankCard = subCategory === "金融卡";
  // The ✏️ edit button edits the entry's BASIC INFO only (name / icon / 納入圖表).
  // It must not touch the balance — that lives in the history records — so the
  // amount fields are hidden and `value` is never sent (no history line created).
  const editBasicInfoOnly = isEdit && !addRecord && !isLoan;

  // ── Common state ─────────────────────────────────────────────────────────────
  const [name, setName] = useState(initialName);
  // Appending a record starts a fresh note — the entry's stored note belongs to
  // the entry/last record, not this new line, so it must not pre-fill here.
  const [note, setNote] = useState(addRecord ? "" : initialNote);
  const [date, setDate] = useState(todayISO);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [includeInChart, setIncludeInChart] = useState(initialIncludeInChart);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Re-enable together with the "新增定期" action block below.
  // const [showRecurrenceInfo, setShowRecurrenceInfo] = useState(false);

  // ── Standard balance ─────────────────────────────────────────────────────────
  // When adding a record, the field is the NEW amount to append — start empty.
  const [balance, setBalance] = useState(
    !isInvestment && !addRecord && initialValue != null ? String(initialValue) : ""
  );
  // Add-record toggle: 收入/支出 for assets, 新增負債/還款 for liabilities. Only
  // the standard-balance block renders it, so investments always stay "increase".
  const [recordDirection, setRecordDirection] = useState<RecordDirection>("increase");
  const isDecreaseRecord = addRecord && recordDirection === "decrease";
  const recordDirections = isLiability ? LIABILITY_RECORD_DIRECTIONS : ASSET_RECORD_DIRECTIONS;
  const amountLabel = !addRecord
    ? getBalanceLabel(topCategory)
    : isLiability && isDecreaseRecord
      ? "還款金額"
      : "新增金額";

  // ── Investment / stock state ──────────────────────────────────────────────────
  const [units, setUnits] = useState(() => {
    if (!isInvestment || addRecord) return "";
    if (hasStockPicker) return initialUnits != null ? String(initialUnits) : "";
    return initialValue != null ? String(initialValue) : "";
  });

  const [selectedStock, setSelectedStock] = useState<StockItem | null>(
    initialStockCode ? { code: initialStockCode, name: initialName } : null
  );
  const [showStockPicker, setShowStockPicker] = useState(false);
  const [priceLoading, setPriceLoading] = useState(false);
  const [originalPrice, setOriginalPrice] = useState(0);
  const [currency, setCurrency] = useState("TWD");
  const [exchangeRate, setExchangeRate] = useState(1);
  // 這檔股票的報價幣別，不受匯率成敗影響 —— 換匯計算機要知道它（`currency` 在匯率
  // 抓不到時會退回 TWD，讓手動輸入的股價以台幣計）。
  const [quoteCurrency, setQuoteCurrency] = useState<string | null>(null);
  const [showFxCalculator, setShowFxCalculator] = useState(false);
  const hasFxCalculator = quoteCurrency != null && quoteCurrency !== "TWD";
  const [isPriceManual, setIsPriceManual] = useState(false);
  const [manualPriceStr, setManualPriceStr] = useState("");
  // Input mode for stock-picker investments: enter a quantity ("units") or a
  // cost amount in TWD ("amount"). Crypto defaults to amount — fractional coin
  // counts are unintuitive, so users think in money (item 4). Stocks default to
  // quantity but can switch to amount → shares (item 17).
  const isCrypto = subCategory === "加密貨幣";
  const [inputMode, setInputMode] = useState<"units" | "amount">(
    isCrypto && initialUnits == null ? "amount" : "units"
  );
  const [amountStr, setAmountStr] = useState("");

  // ── Bank picker ───────────────────────────────────────────────────────────────
  // Pre-select the bank chosen at creation so editing shows the current icon.
  const [selectedBank, setSelectedBank] = useState<BankItem | null>(() =>
    initialBankCode ? (BANKS.find((b) => b.code === initialBankCode) ?? null) : null
  );
  const [showBankPicker, setShowBankPicker] = useState(false);

  // ── Loan state ────────────────────────────────────────────────────────────────
  // Editing pre-fills the amount with the CURRENT balance. The principal saved at
  // creation is stale once repayments are recorded, and echoing it back on save
  // used to reset the balance to it.
  const [loanValues, setLoanValues] = useState<LoanFormValues>(() =>
    initialLoan
      ? {
          loanName: initialLoan.loanName,
          totalAmount: String(initialLoan.balance),
          annualInterestRate: String(initialLoan.annualInterestRate),
          termMonths: String(initialLoan.termMonths),
          startDate: initialLoan.startDate,
          gracePeriodMonths: String(initialLoan.gracePeriodMonths),
          repaymentType: initialLoan.repaymentType,
        }
      : defaultLoanValues()
  );
  const [loanErrors, setLoanErrors] = useState<Partial<Record<keyof LoanFormValues, string>>>({});

  // ── Price + computed value (investment) ───────────────────────────────────────
  // Effective per-unit price in TWD (manual override or fetched × FX).
  const priceTWD = useMemo(() => {
    const price = isPriceManual ? parseFloat(manualPriceStr) || 0 : originalPrice;
    return currency === "TWD" ? price : price * exchangeRate;
  }, [isPriceManual, manualPriceStr, originalPrice, currency, exchangeRate]);

  // Shares implied by a cost amount (amount mode). Used both for the preview chip
  // and for the `units` saved to the backend so P&L keeps working.
  const derivedUnits = useMemo(() => {
    if (inputMode !== "amount") return parseFloat(units) || 0;
    const amount = parseFloat(amountStr) || 0;
    return priceTWD > 0 ? amount / priceTWD : 0;
  }, [inputMode, units, amountStr, priceTWD]);

  const computedValue = useMemo(() => {
    if (!hasStockPicker) return parseFloat(units) || 0;
    if (inputMode === "amount") return parseFloat(amountStr) || 0;
    return (parseFloat(units) || 0) * priceTWD;
  }, [hasStockPicker, inputMode, units, amountStr, priceTWD]);

  // ── Existing holdings for picker (台股 dedup) ──────────────────────────────
  const twHoldings = useMemo<StockItem[]>(() => {
    if (subCategory !== "台股") return [];
    const seen = new Set<string>();
    return entries
      .filter((e) => e.subCategory === "台股" && e.stockCode)
      .filter((e) => {
        if (seen.has(e.stockCode!)) return false;
        seen.add(e.stockCode!);
        return true;
      })
      .map((e) => ({ code: e.stockCode!, name: e.name }));
  }, [entries, subCategory]);

  // ── Shared price fetch (mount, on select, and manual 更新 button) ─────────────
  const fetchPriceFor = useCallback(async (yfSymbol: string) => {
    setPriceLoading(true);
    try {
      const data = await apiRef.current.rawGet<{ price: number; currency: string }>(
        `/api/stocks/price?symbol=${encodeURIComponent(yfSymbol)}`
      );
      if (typeof data.price !== "number") return;
      const c = data.currency ?? "TWD";
      setQuoteCurrency(c);
      const rate = await fetchTwdRate(apiRef.current.rawGet, c);
      if (rate == null) {
        // 匯率不明：當作抓不到價格（顯示 --），手動輸入的股價就以台幣計。
        // 不能留著原幣價 × 舊匯率（或 × 1）去算成本。
        setOriginalPrice(0);
        setCurrency("TWD");
        setExchangeRate(1);
        return;
      }
      setOriginalPrice(data.price);
      setCurrency(c);
      setExchangeRate(rate);
    } catch {
      /* silently fail */
    } finally {
      setPriceLoading(false);
    }
  }, []);

  // Fetch the price ONCE on mount when a stock is prefilled (editing an existing
  // stock entry, or adding a record to a holding). Item 8: no repeated auto-fetch
  // afterwards — the user taps 更新 to refresh.
  useEffect(() => {
    if (!initialStockCode || !isInvestment || !hasStockPicker) return;
    const yfSymbol = buildYfSymbol(subCategory, initialStockCode);
    if (yfSymbol) fetchPriceFor(yfSymbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // mount only — intentionally ignore deps; values are stable at mount

  // ── Fetch price when a stock is selected in the picker ────────────────────────
  const handleSelectStock = useCallback(
    async (stock: StockItem) => {
      setSelectedStock(stock);
      if (!name) setName(stock.name);
      setIsPriceManual(false);
      setManualPriceStr("");

      const yfSymbol = buildYfSymbol(subCategory, stock.code);
      if (!yfSymbol) {
        setOriginalPrice(0);
        setCurrency("TWD");
        setExchangeRate(1);
        setQuoteCurrency(null);
        return;
      }
      await fetchPriceFor(yfSymbol);
    },
    [name, subCategory, fetchPriceFor]
  );

  // Manual refresh (item 8): re-fetch the currently selected stock's price.
  const refreshPrice = useCallback(() => {
    if (!selectedStock) return;
    const yfSymbol = buildYfSymbol(subCategory, selectedStock.code);
    if (yfSymbol) fetchPriceFor(yfSymbol);
  }, [selectedStock, subCategory, fetchPriceFor]);

  // ── Validation ────────────────────────────────────────────────────────────────
  const validateLoan = (): boolean => {
    const errs: Partial<Record<keyof LoanFormValues, string>> = {};
    if (isLoanEdit) {
      // The outstanding balance — 0 once the loan is paid off.
      const loanBalance = parseFloat(loanValues.totalAmount);
      if (isNaN(loanBalance) || loanBalance < 0) errs.totalAmount = "請輸入目前貸款餘額";
    } else if (!loanValues.totalAmount || parseFloat(loanValues.totalAmount) <= 0)
      errs.totalAmount = "請輸入貸款金額";
    if (!loanValues.annualInterestRate || parseFloat(loanValues.annualInterestRate) < 0)
      errs.annualInterestRate = "請輸入年利率";
    if (!loanValues.termMonths || parseInt(loanValues.termMonths) <= 0)
      errs.termMonths = "請輸入貸款期數";
    if (!loanValues.startDate) errs.startDate = "請選擇撥款日期";
    setLoanErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateGeneral = (): boolean => {
    if (isInvestment) {
      if (hasStockPicker && inputMode === "amount") {
        if (!amountStr || parseFloat(amountStr) <= 0) {
          setError("請輸入金額");
          return false;
        }
      } else if (!units || parseFloat(units) <= 0) {
        setError(`請輸入${getUnitsLabel(subCategory)}`);
        return false;
      }
    } else {
      if (!balance || isNaN(parseFloat(balance))) {
        setError(`請輸入${amountLabel}`);
        return false;
      }
    }
    setError(null);
    return true;
  };

  // ── Derived name/amount/date ────────────────────────────────────────────────────
  // Single source of truth for what's about to be saved — used by both the
  // preview card and handleSubmit, so the two can never drift apart.
  const finalName = isLoan
    ? loanValues.loanName.trim() || subCategory
    : name.trim() || selectedStock?.name || subCategory;
  // The signed amount typed in: the whole balance for a new entry, the change
  // for an added record.
  const enteredAmount = useMemo(() => {
    const typedBalance = parseFloat(balance) || 0;
    return isInvestment ? computedValue : isDecreaseRecord ? -typedBalance : typedBalance;
  }, [balance, isInvestment, computedValue, isDecreaseRecord]);
  const finalValue = useMemo(() => {
    if (isLoan) return parseFloat(loanValues.totalAmount) || 0;
    if (editBasicInfoOnly) return null;
    return addRecord ? baseValue + enteredAmount : enteredAmount;
  }, [isLoan, loanValues.totalAmount, editBasicInfoOnly, enteredAmount, addRecord, baseValue]);
  const finalDate = isLoan ? loanValues.startDate : date;

  // 已存在的項目：「納入圖表」切換即存，不必再按儲存 —— 使用者直覺把它當成設定
  // 開關，切完就按返回。先樂觀更新畫面，失敗再彈回；連點時只讓最後一次決定結果。
  const chartToggleToken = useRef(0);
  const handleIncludeInChartChange = async (next: boolean) => {
    setIncludeInChart(next);
    if (!isEdit || !entryId) return;
    const token = ++chartToggleToken.current;
    try {
      await setEntryIncludeInChart(entryId, next);
    } catch (e) {
      if (chartToggleToken.current !== token) return;
      setIncludeInChart(!next);
      setError(e instanceof Error ? e.message : "納入圖表設定儲存失敗");
    }
  };

  // ── Unsaved changes ───────────────────────────────────────────────────────────
  // Everything typed or picked here, against what the screen opened with; while
  // it differs, leaving asks first. An existing entry's 納入圖表 switch saves on
  // its own, so it only counts for a new entry.
  const formSnapshot = JSON.stringify([
    name,
    note,
    date,
    balance,
    units,
    amountStr,
    isPriceManual ? manualPriceStr : null,
    selectedStock?.code ?? null,
    selectedBank?.code ?? null,
    loanValues,
    isEdit ? null : includeInChart,
  ]);
  const initialSnapshot = useRef(formSnapshot).current;
  const allowLeave = useConfirmDiscardOnLeave(formSnapshot !== initialSnapshot && !submitting);

  const keyboardOffset = useKeyboardAvoidingOffset();

  // ── Submit ────────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    // Without its loan record an edit would fall through to the create branch
    // below and POST a second, duplicate loan.
    if (isLoanEdit && !initialLoan) {
      setError("找不到這筆貸款的資料，請回首頁下拉重新整理後再試");
      return;
    }
    if (isLoan && !validateLoan()) return;
    // Basic-info edit has no amount field, so skip the value/units validation.
    if (!isLoan && !editBasicInfoOnly && !validateGeneral()) return;
    // A record can't take the balance below zero (the server refuses a negative
    // value too): a repayment larger than the debt, or spending more than the
    // account holds.
    if (isDecreaseRecord && finalValue !== null && finalValue < 0) {
      setError(
        isLiability
          ? `還款金額超過目前負債（${formatCurrency(baseValue)}）`
          : `支出金額超過目前餘額（${formatCurrency(baseValue)}）`
      );
      return;
    }
    setError(null);
    setSubmitting(true);

    try {
      if (isLoan) {
        const loanTerms = {
          loanName: loanValues.loanName.trim() || subCategory,
          annualInterestRate: parseFloat(loanValues.annualInterestRate) || 0,
          termMonths: parseInt(loanValues.termMonths) || 0,
          startDate: new Date(loanValues.startDate).toISOString(),
          gracePeriodMonths: parseInt(loanValues.gracePeriodMonths) || 0,
          repaymentType: loanValues.repaymentType,
        };
        const loanAmount = parseFloat(loanValues.totalAmount) || 0;
        if (isLoanEdit && initialLoan) {
          // Update the existing loan in place — POSTing here would create a
          // second, duplicate loan entry instead of editing this one. The amount
          // is the outstanding balance, sent only when the user changed it: the
          // balance may have moved since this screen opened (a repayment, a 繳款
          // 同步), and the untouched pre-fill must not overwrite that. Never
          // `totalAmount` — the server reads that as the legacy principal echo.
          await apiRef.current.patch(`/api/loans/${initialLoan.id}`, {
            ...loanTerms,
            ...(loanAmount !== initialLoan.balance ? { balance: loanAmount } : {}),
          });
        } else {
          await apiRef.current.post("/api/loans", {
            ...loanTerms,
            totalAmount: loanAmount,
            category: subCategory,
            includeInChart,
          });
        }
        await fetchAll();
        // 貸款走的是 /api/loans，但對使用者來說一樣是「新增了一筆負債紀錄」，
        // 所以跟 addEntry 算同一個事件。isEdit 時不算，那不是新增。
        if (!isEdit) void trackRecordCreated(topCategory);
      } else if (editBasicInfoOnly && entryId) {
        // Edit basic info only: update name + icon (金融卡). No `value` is sent,
        // so the backend creates no history line and the balance is untouched.
        await updateEntry(entryId, {
          name: finalName,
          includeInChart,
          ...(isBankCard && selectedBank ? { bankCode: selectedBank.code } : {}),
        });
      } else {
        // finalValue is only null in the editBasicInfoOnly branch above.
        const value = finalValue!;
        // In amount mode `units` is derived from the cost amount ÷ price so the
        // holding's share count (and P&L) stays correct.
        const unitsParsed = hasStockPicker ? derivedUnits || undefined : undefined;
        // `priceTWD` is already computed for the total-cost math above (manual
        // override or fetched × FX) — send it through so the backend stores the
        // actual per-share price paid instead of it being lost after this screen.
        const pricePerShareParsed = hasStockPicker && priceTWD > 0 ? priceTWD : undefined;

        if (isEdit && entryId) {
          await updateEntry(entryId, {
            name: finalName,
            topCategory,
            subCategory,
            includeInChart,
            note: note.trim() || undefined,
            ...(hasStockPicker && selectedStock ? { stockCode: selectedStock.code } : {}),
            ...(unitsParsed != null ? { units: unitsParsed } : {}),
            ...(pricePerShareParsed != null ? { pricePerShare: pricePerShareParsed } : {}),
            ...(isBankCard && selectedBank ? { bankCode: selectedBank.code } : {}),
            // An added record sends the change, back-dated to the chosen day. A
            // new total from this screen's cached balance would overwrite
            // anything recorded on another device (the web) since the last load.
            ...(addRecord ? { delta: enteredAmount, createdAt: date } : { value }),
          });
        } else {
          await addEntry({
            name: finalName,
            topCategory,
            subCategory,
            value,
            includeInChart,
            note: note.trim() || undefined,
            ...(hasStockPicker && selectedStock ? { stockCode: selectedStock.code } : {}),
            ...(unitsParsed != null ? { units: unitsParsed } : {}),
            ...(pricePerShareParsed != null ? { pricePerShare: pricePerShareParsed } : {}),
            ...(isBankCard && selectedBank ? { bankCode: selectedBank.code } : {}),
            createdAt: date,
          });
          // 埋在 addEntry 成功之後、onSaved() 之前：只有真的寫進後端才算一筆。
          // 不 await —— 送事件要讀 AsyncStorage，沒有理由讓使用者多等。
          void trackRecordCreated(topCategory);
        }
      }
      // Saved: the edits are no longer at risk, so the way out shouldn't ask.
      allowLeave();
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.code === "ENTRY_LIMIT_REACHED") {
        Alert.alert(
          "你的資產版圖越來越豐富了",
          "身為重度用戶，你值得更大的空間。免費版可記 20 筆，升級 Premium 解鎖無上限，輕鬆管理。",
          [
            { text: "稍後再決定", style: "cancel" },
            {
              text: "解鎖無上限",
              onPress: () => router.push(`/paywall?source=${PAYWALL_SOURCES.ENTRY_LIMIT}`),
            },
          ]
        );
        return;
      }
      setError(e instanceof Error ? e.message : "儲存失敗，請重試");
    } finally {
      setSubmitting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────────
  const accentColor = color === "#FFFFFF" ? "#374254" : color;
  const stockLocked = isEdit || lockStockPicker;
  // Sign before the standard amount. Appending a record, it is the change to
  // this entry's balance; creating a liability, the "−" marks the amount owed.
  const amountSign = addRecord
    ? isDecreaseRecord
      ? "−"
      : isLiability
        ? "+"
        : null
    : isLiability
      ? "−"
      : null;
  // Red when the amount counts against net worth: a debt, or money leaving an
  // asset. A repayment lowers a debt, so it isn't.
  const amountIsAdverse = addRecord ? isDecreaseRecord !== isLiability : isLiability;

  return (
    <SafeAreaView style={s.root} ref={keyboardOffset.ref} onLayout={keyboardOffset.onLayout}>
      <KeyboardAvoidingView
        style={s.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={keyboardOffset.offset}
      >
        <ScrollView
          style={s.flex}
          contentContainerStyle={[
            s.scrollContent,
            isTablet && { width: contentWidth, alignSelf: "center" },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {/* ── Nav row: back on the left, title centred, save moved into the
              preview card below ──────────────────────────────────────── */}
          <View style={s.navRow}>
            <TouchableOpacity
              onPress={onBack}
              style={s.navCircle}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="返回"
            >
              <ChevronLeft size={20} color="#1c1c1e" />
            </TouchableOpacity>
            <Text style={s.titleText} accessibilityRole="header">
              {addRecord ? "新增記錄" : editBasicInfoOnly ? "編輯帳戶" : "帳戶"}
            </Text>
            {/* Subcategory badge — same row as back/title, pinned far right. */}
            <View style={s.badge}>
              <Text style={s.badgeText}>{subCategory}</Text>
            </View>
          </View>

          {/* ── Preview card: reflects the fields below as they're typed,
              and carries the save action (was the checkmark in navRow) ── */}
          <View style={[s.previewCard, { backgroundColor: accentColor }]}>
            <View style={s.previewText}>
              <Text style={s.previewName} numberOfLines={1}>
                {finalName}
              </Text>
              {finalValue !== null && (
                // One line that shrinks, rather than a big total wrapping mid-number.
                <Text
                  style={s.previewAmount}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.5}
                  maxFontSizeMultiplier={1.3}
                  accessibilityLabel={formatTWDSpoken(finalValue)}
                >
                  {formatCurrency(finalValue)}
                </Text>
              )}
              {hasStockPicker && (
                <Text style={s.previewMeta}>
                  {`${isCrypto ? "幣價" : "股價"} ${formatCurrency(priceTWD)} · ${getUnitsLabel(subCategory)} ${
                    derivedUnits > 0 ? formatNumber(derivedUnits, 4) : "--"
                  }`}
                </Text>
              )}
              <Text style={s.previewDate}>{formatDisplayDate(finalDate)}</Text>
            </View>
            {/* Badge stacked directly above the save button, both centred as
                one column on the card's right edge. */}
            <View style={s.previewRight}>
              {includeInChart && (
                <View style={s.previewChartBadge}>
                  <Text style={s.previewChartBadgeText}>圖表</Text>
                  <Check size={12} color="#ffffff" strokeWidth={3} />
                </View>
              )}
              <TouchableOpacity
                onPress={handleSubmit}
                disabled={submitting}
                style={[s.previewSaveBtn, { opacity: submitting ? 0.4 : 1 }]}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={isEdit && !addRecord ? "儲存" : "新增"}
                accessibilityState={{ disabled: submitting }}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  // 編輯（基本資料，或貸款條件與餘額）時沒有新增任何東西，寫「新增」
                  // 會讓人以為這頁不用存、開關切了就生效，按返回就把改動丟掉了。
                  <Text style={s.previewSaveText} maxFontSizeMultiplier={1.3}>
                    {isEdit && !addRecord ? "儲存" : "新增"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* ── Main form card ─────────────────────────────────────────── */}
          <View style={s.card}>
            {/* Amount block — hidden when editing basic info only. */}
            {!editBasicInfoOnly &&
              (isLoan ? (
                <>
                  <LoanFormFields
                    values={loanValues}
                    isEdit={isLoanEdit}
                    color={color}
                    onChange={(v) => {
                      setLoanValues(v);
                      setLoanErrors({});
                    }}
                    errors={loanErrors}
                  />
                  <View style={s.sep} />
                  <View style={s.row}>
                    <Text style={s.rowLabel}>納入圖表</Text>
                    <Switch
                      value={includeInChart}
                      onValueChange={handleIncludeInChartChange}
                      trackColor={{ false: "#e5e5ea", true: "#66788E" }}
                      thumbColor="#ffffff"
                      ios_backgroundColor="#e5e5ea"
                      accessibilityLabel="納入圖表"
                    />
                  </View>
                </>
              ) : isInvestment ? (
                <>
                  {/* Stock selector row */}
                  {hasStockPicker && (
                    <>
                      <TouchableOpacity
                        onPress={() => !stockLocked && setShowStockPicker(true)}
                        disabled={stockLocked}
                        style={[s.row, { opacity: stockLocked ? 0.6 : 1 }]}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: stockLocked }}
                      >
                        <Text style={s.rowLabel}>選擇標的</Text>
                        <View style={s.rowRight}>
                          {selectedStock ? (
                            <View style={{ alignItems: "flex-end" }}>
                              <Text style={s.stockCode}>{selectedStock.code}</Text>
                              <Text style={s.stockNameSmall} numberOfLines={1}>
                                {selectedStock.name}
                              </Text>
                            </View>
                          ) : (
                            <Text style={s.placeholderText}>未選擇</Text>
                          )}
                          {!stockLocked && <ChevronRight size={16} color="#c7c7cc" />}
                        </View>
                      </TouchableOpacity>
                      <View style={s.sep} />
                    </>
                  )}

                  {/* Input mode: quantity vs cost amount (items 4 & 17) */}
                  {hasStockPicker && (
                    <View style={s.modeRow} accessibilityRole="radiogroup">
                      {(
                        [
                          { mode: "units" as const, label: isCrypto ? "依數量" : "依股數" },
                          { mode: "amount" as const, label: "依金額" },
                        ] satisfies { mode: "units" | "amount"; label: string }[]
                      ).map(({ mode, label }) => (
                        <TouchableOpacity
                          key={mode}
                          onPress={() => {
                            setInputMode(mode);
                            setError(null);
                          }}
                          style={[s.modeBtn, inputMode === mode && s.modeBtnActive]}
                          activeOpacity={0.7}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: inputMode === mode }}
                        >
                          <Text style={[s.modeText, inputMode === mode && s.modeTextActive]}>
                            {label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  {/* Price (left) | Units-or-Amount (right) */}
                  {hasStockPicker ? (
                    <View style={s.splitRow}>
                      <View style={[s.half, s.rightBorder]}>
                        <View style={s.priceLabelRow}>
                          <Text style={s.fieldLabel}>{isCrypto ? "幣價" : "股價"}</Text>
                          {/* Manual refresh (item 8) — price is fetched once, then
                              refreshed on demand instead of on every render. */}
                          {selectedStock && !isPriceManual && (
                            <TouchableOpacity
                              onPress={refreshPrice}
                              disabled={priceLoading}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={isCrypto ? "更新幣價" : "更新股價"}
                              accessibilityState={{ disabled: priceLoading }}
                            >
                              <Text style={s.refreshLink}>{priceLoading ? "更新中…" : "更新"}</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        {isPriceManual ? (
                          <View style={s.manualRow}>
                            <TextInput
                              style={s.priceInput}
                              value={manualPriceStr}
                              onChangeText={setManualPriceStr}
                              placeholder="0.00"
                              placeholderTextColor="#c7c7cc"
                              keyboardType="decimal-pad"
                              accessibilityLabel={isCrypto ? "幣價" : "股價"}
                            />
                            <TouchableOpacity
                              onPress={() => setIsPriceManual(false)}
                              accessibilityRole="button"
                              accessibilityLabel="改回自動報價"
                            >
                              <Text style={s.autoLink}>自動</Text>
                            </TouchableOpacity>
                          </View>
                        ) : priceLoading ? (
                          <Text style={s.priceLoading}>查詢中…</Text>
                        ) : (
                          <TouchableOpacity
                            onPress={() => {
                              setIsPriceManual(true);
                              setManualPriceStr(originalPrice > 0 ? String(originalPrice) : "");
                            }}
                            accessibilityRole="button"
                          >
                            <Text style={s.priceValue}>
                              {originalPrice > 0 ? formatNumber(originalPrice, 6) : "--"}
                            </Text>
                            {currency !== "TWD" && originalPrice > 0 && (
                              <Text style={s.fxNote}>
                                {currency} × {exchangeRate.toFixed(2)}
                              </Text>
                            )}
                            <Text style={s.manualHint}>手動輸入</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      <View style={s.half}>
                        {inputMode === "amount" ? (
                          <>
                            <View style={s.priceLabelRow}>
                              <Text style={s.fieldLabel}>投入金額 (TWD)</Text>
                              {/* 用外幣付款時，換算成台幣再帶入。台股不需要。 */}
                              {hasFxCalculator && (
                                <TouchableOpacity
                                  onPress={() => setShowFxCalculator(true)}
                                  hitSlop={8}
                                  accessibilityRole="button"
                                  accessibilityLabel="換匯計算機"
                                >
                                  <Calculator size={16} color="#8e8e93" />
                                </TouchableOpacity>
                              )}
                            </View>
                            <TextInput
                              style={s.unitsInput}
                              value={amountStr}
                              onChangeText={(t) => {
                                setAmountStr(t);
                                setError(null);
                              }}
                              placeholder="0"
                              placeholderTextColor="#c7c7cc"
                              keyboardType="decimal-pad"
                              maxLength={MAX_AMOUNT_LENGTH}
                              accessibilityLabel="投入金額"
                            />
                          </>
                        ) : (
                          <>
                            <Text style={s.fieldLabel}>{getUnitsLabel(subCategory)}</Text>
                            <TextInput
                              style={s.unitsInput}
                              value={units}
                              onChangeText={(t) => {
                                setUnits(t);
                                setError(null);
                              }}
                              placeholder="0"
                              placeholderTextColor="#c7c7cc"
                              keyboardType="decimal-pad"
                              accessibilityLabel={getUnitsLabel(subCategory)}
                            />
                          </>
                        )}
                      </View>
                    </View>
                  ) : (
                    <View style={s.row}>
                      <Text style={s.rowLabel}>{getUnitsLabel(subCategory)}</Text>
                      <View style={s.rowRight}>
                        <TextInput
                          style={[s.bigInput, { textAlign: "right" }]}
                          value={units}
                          onChangeText={(t) => {
                            setUnits(t);
                            setError(null);
                          }}
                          placeholder="0"
                          placeholderTextColor="#c7c7cc"
                          keyboardType="decimal-pad"
                          accessibilityLabel={getUnitsLabel(subCategory)}
                        />
                        <View style={s.badge}>
                          <Text style={s.badgeText}>TWD</Text>
                        </View>
                      </View>
                    </View>
                  )}

                  {/* Computed value chip — shows the counterpart of what's typed:
                      amount mode → implied units; quantity mode → TWD value. */}
                  <View style={s.computedRow}>
                    <View style={s.computedChip}>
                      {hasStockPicker && inputMode === "amount" ? (
                        <Text style={s.computedText}>
                          {"≈ "}
                          <Text style={s.computedNum}>
                            {derivedUnits > 0 ? formatNumber(derivedUnits, 4) : "--"}
                          </Text>
                          {` ${getUnitsLabel(subCategory)}`}
                        </Text>
                      ) : (
                        <Text style={s.computedText}>
                          {"= TWD "}
                          <Text style={s.computedNum}>
                            {formatNumber(Math.round(computedValue))}
                          </Text>
                        </Text>
                      )}
                    </View>
                  </View>
                </>
              ) : (
                /* Standard balance */
                <>
                  {/* Add-record direction: 收入/支出, or 新增負債/還款 for a liability. */}
                  {addRecord && (
                    <View style={s.modeRow} accessibilityRole="radiogroup">
                      {recordDirections.map(({ direction, label }) => (
                        <TouchableOpacity
                          key={direction}
                          onPress={() => {
                            setRecordDirection(direction);
                            setError(null);
                          }}
                          style={[s.modeBtn, recordDirection === direction && s.modeBtnActive]}
                          activeOpacity={0.7}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: recordDirection === direction }}
                        >
                          <Text
                            style={[s.modeText, recordDirection === direction && s.modeTextActive]}
                          >
                            {label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                  <View style={s.row}>
                    <Text style={s.rowLabel}>{amountLabel}</Text>
                    <View style={s.rowRight}>
                      {amountSign && (
                        <Text style={[s.sign, amountIsAdverse && s.adverse]}>{amountSign}</Text>
                      )}
                      <TextInput
                        style={[s.bigInput, { textAlign: "right" }, amountIsAdverse && s.adverse]}
                        value={balance}
                        onChangeText={(t) => {
                          setBalance(t);
                          setError(null);
                        }}
                        placeholder="0"
                        placeholderTextColor="#c7c7cc"
                        keyboardType="decimal-pad"
                        maxLength={MAX_AMOUNT_LENGTH}
                        accessibilityLabel={amountLabel}
                      />
                      <View style={[s.badge, amountIsAdverse && s.adverseBadge]}>
                        <Text style={s.badgeText}>TWD</Text>
                      </View>
                    </View>
                  </View>
                </>
              ))}

            {!isLoan && !editBasicInfoOnly && <View style={s.sep} />}

            {/* Bank picker (金融卡 only). Hidden when appending a record — the
                bank icon is fixed at creation time and can't be changed here. */}
            {isBankCard && !isLoan && !addRecord && (
              <>
                <TouchableOpacity
                  onPress={() => setShowBankPicker(true)}
                  style={s.row}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={s.rowLabel}>銀行圖示</Text>
                  <View style={s.rowRight}>
                    {selectedBank ? (
                      <View style={s.bankIcon}>
                        <BankLogo code={selectedBank.code} name={selectedBank.name} size={28} />
                        <Text style={s.bankLabel}>{selectedBank.name}</Text>
                      </View>
                    ) : (
                      <Text style={[s.bankLabel, { color: "#c7c7cc" }]}>未選擇</Text>
                    )}
                    <ChevronRight size={16} color="#c7c7cc" />
                  </View>
                </TouchableOpacity>
                <View style={s.sep} />
              </>
            )}

            {/* Account name — the name is fixed at creation time, so when merely
                appending a record we only expose 新增金額 / 納入圖表 / 備註. */}
            {!isLoan && (
              <>
                {!addRecord && (
                  <View style={s.row}>
                    <Text style={s.rowLabel}>帳戶名稱</Text>
                    <TextInput
                      style={s.inputRight}
                      value={name}
                      onChangeText={setName}
                      placeholder={`自訂名稱，預設為${subCategory}`}
                      placeholderTextColor="#c7c7cc"
                      returnKeyType="done"
                      accessibilityLabel="帳戶名稱"
                    />
                  </View>
                )}

                {/* Date — pure-JS picker, not free text. Shown when creating a
                    new entry and when appending a record (item 7), so the record
                    can be back-dated to the actual transaction date. */}
                {(!isEdit || addRecord) && (
                  <>
                    <View style={s.sep} />
                    <TouchableOpacity
                      style={s.row}
                      onPress={() => setShowDatePicker(true)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`日期，${formatDisplayDate(date)}`}
                    >
                      <Text style={s.rowLabel}>日期</Text>
                      <View style={s.rowRight}>
                        <Text style={s.dateText}>{formatDisplayDate(date)}</Text>
                        <Calendar size={16} color="#8e8e93" />
                      </View>
                    </TouchableOpacity>
                  </>
                )}

                {/* Include in chart — skip the divider in add-record mode where the
                    account-name row above is hidden, to avoid a doubled separator. */}
                {!addRecord && <View style={s.sep} />}
                <View style={s.row}>
                  <Text style={s.rowLabel}>納入圖表</Text>
                  <Switch
                    value={includeInChart}
                    onValueChange={handleIncludeInChartChange}
                    trackColor={{ false: "#e5e5ea", true: "#66788E" }}
                    thumbColor="#ffffff"
                    ios_backgroundColor="#e5e5ea"
                    accessibilityLabel="納入圖表"
                  />
                </View>

                {/* Note (vertical layout) — hidden when editing basic info only. */}
                {!editBasicInfoOnly && (
                  <>
                    <View style={s.sep} />
                    <View style={s.noteSection}>
                      <Text style={s.rowLabel}>備註</Text>
                      <TextInput
                        style={s.noteInput}
                        value={note}
                        onChangeText={setNote}
                        placeholder="選填（最多 10 字）"
                        placeholderTextColor="#c7c7cc"
                        returnKeyType="done"
                        maxLength={10}
                        multiline
                        accessibilityLabel="備註"
                      />
                    </View>
                  </>
                )}
              </>
            )}
          </View>

          {error != null && <Text style={s.errorText}>{error}</Text>}

          {/* ── Bottom action row ───────────────────────────────────────── */}
          {/* {!isLoan && (
            <View style={s.bottomRow}>
              <TouchableOpacity style={s.addRecurrenceBtn} activeOpacity={0.8}>
                <Text style={s.addRecurrenceText}>新增定期</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setShowRecurrenceInfo((v) => !v)} style={s.infoBtn}>
                <Info size={14} color="#8e8e93" />
              </TouchableOpacity>
            </View>
          )}

          {showRecurrenceInfo && (
            <View style={s.infoCard}>
              <Info size={16} color="#8e8e93" style={{ marginTop: 2 }} />
              <Text style={s.infoText}>
                新增定期交易，例如帳單、薪資、租金等。可以先填入預估金額，之後再依實際情況調整。
              </Text>
            </View>
          )} */}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Pickers ──────────────────────────────────────────────────────── */}
      {isInvestment && hasStockPicker && (
        <StockPickerModal
          visible={showStockPicker}
          onClose={() => setShowStockPicker(false)}
          onSelect={handleSelectStock}
          subCategory={subCategory}
          existingHoldings={twHoldings}
        />
      )}
      {hasStockPicker && hasFxCalculator && quoteCurrency && (
        <FxCalculatorSheet
          visible={showFxCalculator}
          onClose={() => setShowFxCalculator(false)}
          quoteCurrency={quoteCurrency}
          quoteFxRate={currency === quoteCurrency ? exchangeRate : null}
          onApply={(twd) => {
            setAmountStr(String(twd));
            setError(null);
          }}
        />
      )}
      {isBankCard && (
        <BankPickerModal
          visible={showBankPicker}
          onClose={() => setShowBankPicker(false)}
          onSelect={setSelectedBank}
          selectedCode={selectedBank?.code ?? null}
        />
      )}

      {/* ── Date picker ──────────────────────────────────────────────────── */}
      <DatePickerModal
        visible={showDatePicker}
        date={parseISODate(date)}
        onConfirm={(picked) => setDate(toISODate(picked))}
        onClose={() => setShowDatePicker(false)}
      />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f2f2f7" },
  flex: { flex: 1 },

  scrollContent: { paddingHorizontal: 16, paddingBottom: 48 },

  // ── Floating nav ─────────────────────────────────────────────────────────────
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 4,
    paddingBottom: 16,
  },
  navCircle: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },

  // ── Title row ─────────────────────────────────────────────────────────────────
  titleText: { fontSize: 22, fontWeight: "700", color: "#1c1c1e" },

  // ── Preview card ──────────────────────────────────────────────────────────────
  previewCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  previewText: { flex: 1, gap: 4 },
  previewName: { fontSize: 17, fontWeight: "700", color: "#ffffff" },
  previewAmount: { fontSize: 24, fontWeight: "800", color: "#ffffff" },
  previewMeta: { fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.9)" },
  previewDate: { fontSize: 12, color: "rgba(255,255,255,0.75)" },
  previewRight: { alignItems: "center", gap: 6 },
  previewChartBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(255,255,255,0.22)",
    borderRadius: 100,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  previewChartBadgeText: { fontSize: 11, fontWeight: "700", color: "#ffffff" },
  previewSaveBtn: {
    minWidth: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  previewSaveText: { fontSize: 15, fontWeight: "700", color: "#ffffff" },

  // ── Card ──────────────────────────────────────────────────────────────────────
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  sep: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#f2f2f7",
    marginHorizontal: 20,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    minHeight: 52,
  },
  rowLabel: { fontSize: 16, fontWeight: "500", color: "#1c1c1e", flexShrink: 0 },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    justifyContent: "flex-end",
  },

  // Note section (vertical)
  noteSection: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 8,
  },
  noteInput: {
    fontSize: 14,
    color: "#8e8e93",
    minHeight: 36,
  },

  // Split row (price | units)
  splitRow: { flexDirection: "row" },
  half: { flex: 1, paddingHorizontal: 16, paddingVertical: 14 },
  rightBorder: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: "#f2f2f7",
  },
  fieldLabel: { fontSize: 12, color: "#8e8e93", marginBottom: 6 },

  // Input-mode toggle (依股數 / 依金額) — the two buttons split the row exactly
  // 50/50 with no gap; borderRadius+overflow on the row (not the buttons) is
  // what still gives the pair rounded outer corners.
  modeRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 10,
    overflow: "hidden",
  },
  modeBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    backgroundColor: "#f2f2f7",
  },
  modeBtnActive: { backgroundColor: "#374254" },
  modeText: { fontSize: 13, fontWeight: "600", color: "#8e8e93" },
  modeTextActive: { color: "#ffffff" },
  priceLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  refreshLink: { fontSize: 12, fontWeight: "600", color: "#374254" },

  // Stock price display
  priceValue: { fontSize: 20, fontWeight: "600", color: "#1c1c1e" },
  priceLoading: { fontSize: 14, color: "#8e8e93", marginTop: 4 },
  fxNote: { fontSize: 11, color: "#8e8e93", marginTop: 2 },
  manualHint: { fontSize: 11, color: "#374254", marginTop: 2 },
  manualRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  priceInput: { flex: 1, fontSize: 20, fontWeight: "600", color: "#1c1c1e" },
  autoLink: { fontSize: 12, color: "#374254" },
  unitsInput: { fontSize: 20, fontWeight: "600", color: "#1c1c1e" },

  // Computed chip
  computedRow: { paddingHorizontal: 16, paddingBottom: 14 },
  computedChip: {
    alignSelf: "flex-start",
    backgroundColor: "#f2f2f7",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  computedText: { fontSize: 13, color: "#8e8e93" },
  computedNum: { fontWeight: "600", color: "#1c1c1e" },

  // Inputs
  inputRight: {
    flex: 1,
    textAlign: "right",
    fontSize: 14,
    color: "#8e8e93",
    minWidth: 60,
    marginLeft: 12,
  },
  bigInput: { fontSize: 20, fontWeight: "600", color: "#1c1c1e", minWidth: 80 },
  dateText: { fontSize: 15, color: "#1c1c1e" },
  sign: { fontSize: 20, fontWeight: "600", color: "#1c1c1e" },
  adverse: { color: "#ff3b30" },
  adverseBadge: { backgroundColor: "#ff3b30" },
  badge: {
    backgroundColor: "#66788E",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  placeholderText: { fontSize: 15, color: "#c7c7cc" },

  // Stock display
  stockCode: { fontSize: 15, fontWeight: "700", color: "#1c1c1e", textAlign: "right" },
  stockNameSmall: { fontSize: 12, color: "#8e8e93", maxWidth: 140, textAlign: "right" },

  // Bank display
  bankIcon: { flexDirection: "row", alignItems: "center", gap: 6 },
  bankLabel: { fontSize: 15, color: "#374254" },

  errorText: {
    marginTop: 12,
    textAlign: "center",
    fontSize: 13,
    color: "#ff3b30",
  },

  // Bottom action
  bottomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 24,
  },
  addRecurrenceBtn: {
    flex: 1,
    backgroundColor: "#1c1c1e",
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: "center",
  },
  addRecurrenceText: { fontSize: 14, fontWeight: "600", color: "#ffffff" },
  infoBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#c7c7cc",
    alignItems: "center",
    justifyContent: "center",
  },
  infoCard: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 14,
    marginTop: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  infoText: { flex: 1, fontSize: 13, color: "#8e8e93", lineHeight: 20 },
});
