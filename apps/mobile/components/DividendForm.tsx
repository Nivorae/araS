import { useEffect, useMemo, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { BottomSheet } from "@/components/BottomSheet";
import { useRouter } from "expo-router";
import type { Dividend } from "@repo/shared";
import { Calendar } from "lucide-react-native";
import { useApi } from "@/lib/api";
import { confirmDiscardChanges } from "@/hooks/useConfirmDiscard";
import { useFinanceActions } from "@/hooks/useFinanceActions";
import { useIsPremium } from "@/hooks/useIsPremium";
import { useFinanceStore } from "@/store/financeStore";
import { buildYfSymbol } from "@/lib/stockConstants";
import { DatePickerModal } from "./DatePickerModal";
import { CONTENT_MAX_WIDTH, useResponsive } from "@/hooks/useResponsive";
import { useSheetBottomPadding } from "@/hooks/useSheetBottomPadding";
import { parseISODate, toISODate, todayISO, formatDisplayDate } from "@/lib/date";
import { formatNumber } from "@/lib/format";
import { PAYWALL_SOURCES } from "@/lib/analytics";

interface DividendFormProps {
  visible: boolean;
  entryId: string;
  entryName: string;
  subCategory: string;
  stockCode: string;
  currentShares: number | null;
  /**
   * 有值就是編輯模式。後端 UpdateDividendSchema 只收
   * payDate/amount/note/bankEntryId，所以編輯時只開放這四個欄位 ——
   * 每股股利／股數與「同步記為收入」在編輯模式下不顯示，改不了。
   * 已再投資的股利後端一律拒絕修改，入口在 DividendSection 就先擋掉。
   */
  editing?: Dividend | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function DividendForm({
  visible,
  entryId,
  entryName,
  subCategory,
  stockCode,
  currentShares,
  editing = null,
  onClose,
  onSaved,
}: DividendFormProps) {
  const isEdit = editing !== null;
  const { isTablet } = useResponsive();
  const { height: windowHeight } = useWindowDimensions();
  const bottomPad = useSheetBottomPadding();
  const api = useApi();
  const router = useRouter();
  const { addDividend, updateDividend, fetchAll } = useFinanceActions();
  const { isPremium, loading: premiumLoading } = useIsPremium();

  // 入帳帳戶只能是流動資金。從 store 讀，不再打一次 API。
  //
  // CONTROLLER RULING R4 — use exactly these two lines, NOT a selector that
  // filters inline. A selector returning `s.entries.filter(...)` builds a new
  // array on every call, which gives zustand's useSyncExternalStore an unstable
  // snapshot: it re-renders on every unrelated store write and can trip React's
  // "getSnapshot should be cached" warning. Select the raw slice, filter in useMemo.
  const entries = useFinanceStore((s) => s.entries);
  const cashEntries = useMemo(() => entries.filter((e) => e.topCategory === "流動資金"), [entries]);

  const [mode, setMode] = useState<"perShare" | "amount">("amount");
  const [payDate, setPayDate] = useState(todayISO());
  const [perShareStr, setPerShareStr] = useState("");
  const [sharesStr, setSharesStr] = useState(currentShares != null ? String(currentShares) : "");
  const [amountStr, setAmountStr] = useState("");
  const [bankEntryId, setBankEntryId] = useState<string | null>(null);
  const [recordIncome, setRecordIncome] = useState(true);
  const [note, setNote] = useState("");
  const [fxRate, setFxRate] = useState(1);
  const [fxLoading, setFxLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  // Set by the user's own edits only — the prefilled shares / per-share rate
  // don't count, so opening and closing an untouched form never asks.
  const [dirty, setDirty] = useState(false);

  const isTWD = subCategory === "台股";

  /** Every user edit: clears a stale error and marks the form as having edits. */
  const edited = () => {
    setError(null);
    setDirty(true);
  };

  // Mid-save there's nothing to discard: the request carries on either way.
  const requestClose = () => {
    if (dirty && !submitting) confirmDiscardChanges(onClose);
    else onClose();
  };

  // The error sits at the bottom of a scrolling form, often below the
  // keyboard; VoiceOver users otherwise get no sign that saving failed.
  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  // FIX FOR FINDINGS 1 & 2 — the sheet is never unmounted, only `<Modal
  // visible>` toggles the native overlay, so every `useState` initialiser
  // above runs exactly once for the component's whole lifetime and nothing
  // resets on close. Without this, reopening for a DIFFERENT stock leaks the
  // previous stock's perShareStr/note/bankEntryId/amountStr/mode/error, and
  // the stale non-empty perShareStr then blocks the prefill effect below from
  // ever fetching the new stock's real rate. Separately, `sharesStr`'s
  // `useState(currentShares...)` initialiser only ever runs once, so a
  // `currentShares` that arrives later (Task 13 derives it from fetched
  // history, `null` on first render) can never land in the field without an
  // effect that re-applies it.
  //
  // This reset clears `perShareStr` to `""`, which is exactly the state the
  // prefill effect's `if (perShareStr !== "") return` guard needs in order to
  // fetch — see the note at that effect for why the two run in a safe order
  // despite both being declared with `visible` in their deps.
  useEffect(() => {
    if (!visible) return;
    // 編輯只走「依總金額」：perShare/shares 不在 UpdateDividendSchema 裡，
    // 給了也不會存，讓使用者以為改得動反而更糟。
    setMode("amount");
    setPerShareStr("");
    setSharesStr(currentShares != null ? String(currentShares) : "");
    setError(null);
    setDirty(false);
    if (editing) {
      setPayDate(editing.payDate.slice(0, 10));
      setAmountStr(String(editing.amount));
      setBankEntryId(editing.bankEntryId);
      setNote(editing.note ?? "");
      // recordIncome 在編輯時不顯示也不送出 —— 後端以既有的 transactionId
      // 判斷要不要重放收入，前端傳什麼都不會被採用。
      return;
    }
    setPayDate(todayISO());
    setAmountStr("");
    setBankEntryId(null);
    setRecordIncome(true);
    setNote("");
  }, [visible, entryId, currentShares, editing]);

  // 非台股的 perShare 以報價幣別輸入，換算成 TWD 才送出（設計文件「幣別處理」）。
  //
  // CONTROLLER RULING R10 — use exactly this. Two corrections to the original plan:
  //  1. `/api/stocks/*` and `/api/exchange-rate` return RAW JSON, not the
  //     `{success,data}` envelope. `api.get` parses the envelope and throws when
  //     `body.success` is falsy, so it CANNOT be used here. Use `api.rawGet`
  //     (apps/mobile/lib/api.ts:100) — the same call EntryForm,
  //     StockPickerModal and useInvestmentMarketValues already use.
  //  2. `/api/exchange-rate` returns `{ TWD }`, not `{ rate }`. Rather than
  //     depend on that endpoint at all, take the rate the way
  //     useInvestmentMarketValues:72-90 does: read the stock's own quote for its
  //     `currency`, then quote `<currency>TWD=X` for the rate.
  //
  // FIX FOR FINDING 3 — `fxLoading` gates submission below. Without it,
  // `fxRate` defaults to 1 and a user who fills perShare/shares and taps 儲存
  // before this async fetch resolves submits `perShare * shares * 1` — for a
  // non-TWD entry that's understated by roughly the USD/TWD (or other
  // currency) rate, silently, with no error. 台股 short-circuits above with
  // fxRate 1 and never sets fxLoading true, so it is unaffected. On fetch
  // failure fxRate stays 1 but fxLoading still clears in `finally`, so
  // submission isn't blocked forever — the existing UI hint below tells the
  // user to switch to 依總金額 and enter TWD directly in that case.
  useEffect(() => {
    // 編輯模式的金額欄位本來就是 TWD（讀回來的 amount 已換算過），不需要匯率，
    // 也就不該讓 fxLoading 擋住儲存。
    if (!visible || isTWD || isEdit) {
      setFxRate(1);
      setFxLoading(false);
      return;
    }
    let active = true;
    setFxLoading(true);
    (async () => {
      try {
        const symbol = buildYfSymbol(subCategory, stockCode);
        if (!symbol) return;
        const quote = await api.rawGet<{ price: number; currency: string }>(
          `/api/stocks/price?symbol=${encodeURIComponent(symbol)}`
        );
        const currency = quote?.currency ?? "TWD";
        if (currency === "TWD") {
          if (active) setFxRate(1);
          return;
        }
        const fx = await api.rawGet<{ price: number }>(
          `/api/stocks/price?symbol=${encodeURIComponent(`${currency}TWD=X`)}`
        );
        if (active && typeof fx?.price === "number" && fx.price > 0) setFxRate(fx.price);
      } catch {
        // 抓不到匯率就維持 1，並在畫面上提示使用者改用「依總金額」輸入 TWD。
      } finally {
        if (active) setFxLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, isTWD, isEdit, subCategory, stockCode, api]);

  // 每股股利預填。抓不到就留空，絕不阻擋輸入。
  //
  // Ordering note for FINDINGS 1/2's reset effect above: both effects list
  // `visible` in their deps and both run on the render where the sheet opens.
  // React runs a component's effects in declaration order within a commit, so
  // the reset effect's `setPerShareStr("")` is scheduled first — but effects
  // in the SAME commit still close over that render's state, so THIS effect's
  // `perShareStr` reference in that first pass is whatever it was before the
  // reset (possibly non-empty from the previous stock), and it may skip. The
  // reset's setState schedules a re-render; on that next pass `perShareStr` is
  // now `""`, the guard passes, and the fetch for the new stock actually
  // fires. Net effect: one extra render, but the new stock's real rate is
  // always fetched — never the stale one.
  useEffect(() => {
    // 編輯模式看不到每股股利欄位，預填只是白打一次 API。
    if (!visible || isEdit || perShareStr !== "") return;
    let active = true;
    (async () => {
      try {
        const symbol = buildYfSymbol(subCategory, stockCode);
        if (!symbol) return;
        // RULING R10 again — rawGet, not get. This endpoint also returns raw JSON.
        const r = await api.rawGet<{ dividendRate: number | null }>(
          `/api/stocks/dividend?symbol=${encodeURIComponent(symbol)}`
        );
        if (active && r?.dividendRate != null) setPerShareStr(String(r.dividendRate));
      } catch {
        // 預填只是方便，失敗不影響手動輸入。
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, isEdit, subCategory, stockCode, api, perShareStr]);

  const amountTWD = useMemo(() => {
    if (mode === "amount") return parseFloat(amountStr) || 0;
    const perShare = parseFloat(perShareStr) || 0;
    const shares = parseFloat(sharesStr) || 0;
    return perShare * shares * fxRate;
  }, [mode, amountStr, perShareStr, sharesStr, fxRate]);

  const promptPremiumUpgrade = () => {
    Alert.alert("股息紀錄是 Premium 功能", "升級 Premium 即可記錄股利並一鍵再投資。", [
      { text: "稍後再決定", style: "cancel" },
      {
        text: "解鎖 Premium",
        onPress: () => {
          // This sheet is a native <Modal>, which renders above the navigator —
          // pushing /paywall on top of it would leave this sheet still visible
          // in front of the paywall screen. Close it first.
          onClose();
          router.push(`/paywall?source=${PAYWALL_SOURCES.DIVIDEND_FORM}`);
        },
      },
    ]);
  };

  const handleSubmit = async () => {
    // FIX FOR FINDING 3 — block submission while the FX quote is still in
    // flight for a non-TWD entry, instead of silently sending `amountTWD`
    // computed against the placeholder fxRate of 1.
    if (fxLoading) {
      setError("匯率讀取中，請稍候");
      return;
    }
    // FIX FOR FINDING 4 — guard the ROUNDED value, the same value that gets
    // sent. Guarding the raw float let a tiny positive amount (e.g. 0.004)
    // pass this check and then round to 0, which the backend's
    // `z.number().positive()` rejects with an opaque generic error.
    const roundedAmount = Math.round(amountTWD * 100) / 100;
    if (roundedAmount <= 0) {
      setError("請輸入大於 0 的股利金額");
      return;
    }
    if (editing) {
      setError(null);
      setSubmitting(true);
      try {
        await updateDividend(editing.id, {
          payDate,
          amount: roundedAmount,
          // 空字串要送 null 才會清掉備註；undefined 在後端是「不動」。
          note: note.trim() ? note.trim() : null,
          bankEntryId,
        });
        // 後端是「整筆沖銷再重放」，入帳帳戶與金額都可能變，Entry.value 一定要重抓。
        await fetchAll();
        onSaved();
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : "儲存失敗，請稍後再試");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // 前端只是提前攔截讓 free 使用者立刻看到 paywall；後端才是權威。
    // 編輯既有紀錄不擋 —— 那筆股利當初就是 premium 才建得出來，後端的 PATCH
    // 也沒有 premium 閘門，這裡再擋只會把已付費過的使用者鎖在自己的資料外面。
    if (!premiumLoading && !isPremium) {
      promptPremiumUpgrade();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await addDividend({
        entryId,
        payDate,
        amount: roundedAmount,
        ...(mode === "perShare" && parseFloat(perShareStr) > 0
          ? { perShare: parseFloat(perShareStr) }
          : {}),
        ...(mode === "perShare" && parseFloat(sharesStr) > 0
          ? { shares: parseFloat(sharesStr) }
          : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(bankEntryId ? { bankEntryId } : {}),
        recordIncome,
      });
      // 入帳會改動 Entry.value，所以重抓一次讓首頁與詳情頁的金額同步。
      await fetchAll();
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "儲存失敗，請稍後再試");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={requestClose}
      // With edits, a stray tap beside the sheet mustn't throw them away;
      // 取消 / the escape gesture ask first instead.
      dismissOnBackdrop={!dirty}
      sheetStyle={[s.sheet, { maxHeight: windowHeight * 0.88 }, isTablet && s.sheetTablet]}
    >
      <View style={s.handle} />
      <Text style={s.title} accessibilityRole="header">
        {isEdit ? "編輯股利" : "新增股利"} · {entryName}
      </Text>

      <ScrollView style={s.body}>
        {!isEdit && (
          <View style={s.segment} accessibilityRole="radiogroup">
            {[
              { m: "amount" as const, label: "依總金額" },
              { m: "perShare" as const, label: "依每股股利" },
            ].map(({ m, label }) => (
              <Pressable
                key={m}
                onPress={() => {
                  setMode(m);
                  setError(null);
                }}
                style={[s.segmentBtn, mode === m && s.segmentBtnActive]}
                accessibilityRole="radio"
                accessibilityState={{ selected: mode === m }}
              >
                <Text style={[s.segmentText, mode === m && s.segmentTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        )}

        <Text style={s.label}>發放日</Text>
        {/* FIX FOR FINDING 5 — a bare TextInput accepted any free-text
                format (`2026/08/13`, `13-08-2026`, ...). Route through the
                same DatePickerModal InsuranceForm/EntryForm already use for
                every other date field in the app; `payDate` stays a
                YYYY-MM-DD string in state. */}
        <Pressable
          style={s.dateRow}
          onPress={() => setShowDatePicker(true)}
          accessibilityRole="button"
          accessibilityLabel={`發放日，${formatDisplayDate(payDate)}`}
          accessibilityHint="點兩下可選擇日期"
        >
          <Text style={s.dateRowText}>{formatDisplayDate(payDate)}</Text>
          <Calendar size={16} color="#8e8e93" />
        </Pressable>

        {mode === "perShare" ? (
          <>
            <Text style={s.label}>每股股利{isTWD ? "（TWD）" : "（報價幣別）"}</Text>
            <TextInput
              style={s.input}
              value={perShareStr}
              onChangeText={(v) => {
                setPerShareStr(v);
                edited();
              }}
              keyboardType="decimal-pad"
              placeholder="例如 4.5"
              placeholderTextColor="#c7c7cc"
              accessibilityLabel="每股股利"
            />
            <Text style={s.label}>股數</Text>
            <TextInput
              style={s.input}
              value={sharesStr}
              onChangeText={(v) => {
                setSharesStr(v);
                edited();
              }}
              keyboardType="decimal-pad"
              placeholder="持股數"
              placeholderTextColor="#c7c7cc"
              accessibilityLabel="股數"
            />
          </>
        ) : (
          <>
            <Text style={s.label}>總金額（TWD）</Text>
            <TextInput
              style={s.input}
              value={amountStr}
              onChangeText={(v) => {
                setAmountStr(v);
                edited();
              }}
              keyboardType="decimal-pad"
              placeholder="實收總額"
              placeholderTextColor="#c7c7cc"
              accessibilityLabel="總金額，新台幣"
            />
          </>
        )}

        {isEdit ? (
          <Text style={s.editHint}>
            每股股利、股數與「同步記為收入」建立後不可修改，需要調整請刪除後重新建立。
          </Text>
        ) : (
          <Text style={s.computed}>換算後入帳：NT$ {formatNumber(amountTWD, 2)}</Text>
        )}
        {/* FIX FOR FINDING 3 — surface the in-flight FX fetch so the user
                knows why 儲存 is disabled, instead of it silently sending an
                understated amount. */}
        {!isTWD && fxLoading && <Text style={s.fxHint}>正在讀取匯率…</Text>}

        <Text style={s.label}>入帳帳戶</Text>
        <View style={s.bankList} accessibilityRole="radiogroup" accessibilityLabel="入帳帳戶">
          <Pressable
            onPress={() => {
              setBankEntryId(null);
              edited();
            }}
            style={[s.bankChip, bankEntryId === null && s.bankChipActive]}
            accessibilityRole="radio"
            accessibilityState={{ selected: bankEntryId === null }}
          >
            <Text style={[s.bankChipText, bankEntryId === null && s.bankChipTextActive]}>
              不記錄
            </Text>
          </Pressable>
          {cashEntries.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => {
                setBankEntryId(e.id);
                edited();
              }}
              style={[s.bankChip, bankEntryId === e.id && s.bankChipActive]}
              accessibilityRole="radio"
              accessibilityState={{ selected: bankEntryId === e.id }}
            >
              <Text style={[s.bankChipText, bankEntryId === e.id && s.bankChipTextActive]}>
                {e.name}
              </Text>
            </Pressable>
          ))}
        </View>

        {!isEdit && (
          <View style={s.switchRow}>
            <Text style={s.label}>同步記為收入</Text>
            <Switch
              value={recordIncome}
              onValueChange={(v) => {
                setRecordIncome(v);
                edited();
              }}
              accessibilityLabel="同步記為收入"
            />
          </View>
        )}

        <Text style={s.label}>備註</Text>
        <TextInput
          style={s.input}
          value={note}
          onChangeText={(v) => {
            setNote(v);
            edited();
          }}
          placeholder="選填"
          placeholderTextColor="#c7c7cc"
          accessibilityLabel="備註"
        />

        {error && (
          <Text style={s.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
      </ScrollView>

      <View style={[s.actions, { paddingBottom: bottomPad }]}>
        <Pressable onPress={requestClose} style={[s.btn, s.btnGhost]} accessibilityRole="button">
          <Text style={s.btnGhostText}>取消</Text>
        </Pressable>
        <Pressable
          onPress={handleSubmit}
          disabled={submitting || fxLoading}
          style={[s.btn, s.btnPrimary, (submitting || fxLoading) && s.btnDisabled]}
          accessibilityRole="button"
        >
          <Text style={s.btnPrimaryText}>
            {submitting ? "儲存中…" : fxLoading ? "匯率讀取中…" : isEdit ? "更新" : "儲存"}
          </Text>
        </Pressable>
      </View>

      <DatePickerModal
        visible={showDatePicker}
        date={parseISODate(payDate)}
        onConfirm={(picked) => {
          setPayDate(toISODate(picked));
          edited();
        }}
        onClose={() => setShowDatePicker(false)}
      />
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  // A full-bleed bottom sheet becomes a 1024pt-wide slab on an iPad; capping
  // and centring it keeps it sheet-shaped.
  sheetTablet: { width: CONTENT_MAX_WIDTH, alignSelf: "center" },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#d1d1d6",
    alignSelf: "center",
    marginTop: 10,
  },
  title: {
    fontSize: 16,
    fontWeight: "600",
    color: "#1c1c1e",
    textAlign: "center",
    marginVertical: 14,
  },
  body: { paddingHorizontal: 20 },
  segment: {
    flexDirection: "row",
    backgroundColor: "#f2f2f7",
    borderRadius: 10,
    padding: 3,
    marginBottom: 16,
  },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
  segmentBtnActive: { backgroundColor: "#fff" },
  segmentText: { fontSize: 13, color: "#8e8e93" },
  segmentTextActive: { color: "#1c1c1e", fontWeight: "600" },
  label: { fontSize: 13, color: "#8e8e93", marginBottom: 6, marginTop: 12 },
  input: {
    borderWidth: 1,
    borderColor: "#e5e5ea",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: "#1c1c1e",
  },
  computed: { fontSize: 14, fontWeight: "600", color: "#66788E", marginTop: 14 },
  fxHint: { fontSize: 12, color: "#8e8e93", marginTop: 4 },
  editHint: { fontSize: 12, color: "#8e8e93", marginTop: 14, lineHeight: 17 },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: "#e5e5ea",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dateRowText: { fontSize: 15, color: "#1c1c1e" },
  bankList: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  bankChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "#f2f2f7",
  },
  bankChipActive: { backgroundColor: "#66788E" },
  bankChipText: { fontSize: 13, color: "#1c1c1e" },
  bankChipTextActive: { color: "#fff" },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  error: { color: "#d93025", fontSize: 13, marginTop: 12 },
  actions: { flexDirection: "row", gap: 12, padding: 20 },
  btn: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: "center" },
  btnGhost: { backgroundColor: "#f2f2f7" },
  btnGhostText: { fontSize: 15, color: "#1c1c1e" },
  btnPrimary: { backgroundColor: "#66788E" },
  btnPrimaryText: { fontSize: 15, color: "#fff", fontWeight: "600" },
  btnDisabled: { opacity: 0.5 },
});
