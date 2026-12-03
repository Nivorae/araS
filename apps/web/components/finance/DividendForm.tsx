"use client";

import { useEffect, useMemo, useState } from "react";
import type { Dividend } from "@repo/shared";
import { Spinner } from "../ui/Spinner";
import { BottomSheet } from "../ui/BottomSheet";
import { DateField } from "../ui/DatePickerSheet";
import { todayISO } from "../../lib/date";
import { useFinanceStore } from "../../store/useFinanceStore";
import { buildYfSymbol } from "../../lib/stockSymbol";
import { promptMobileApp } from "../../lib/mobileAppPrompt";

interface DividendFormProps {
  open: boolean;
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
   * 與 apps/mobile/components/DividendForm.tsx 的 `editing` 行為一致。
   */
  editing?: Dividend | null;
  onClose: () => void;
  onSaved: () => void;
}

export function DividendForm({
  open,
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
  const entries = useFinanceStore((s) => s.entries);
  const refreshEntries = useFinanceStore((s) => s.refreshEntries);
  const cashEntries = useMemo(() => entries.filter((e) => e.topCategory === "流動資金"), [entries]);

  const [mode, setMode] = useState<"amount" | "perShare">("amount");
  const [payDate, setPayDate] = useState(() => todayISO());
  const [perShareStr, setPerShareStr] = useState("");
  const [sharesStr, setSharesStr] = useState(currentShares != null ? String(currentShares) : "");
  const [amountStr, setAmountStr] = useState("");
  const [bankEntryId, setBankEntryId] = useState<string | null>(null);
  const [recordIncome, setRecordIncome] = useState(true);
  const [note, setNote] = useState("");
  const [fxRate, setFxRate] = useState(1);
  const [fxLoading, setFxLoading] = useState(false);
  // The quote or FX lookup failed: a per-share amount can't be converted, and
  // booking it at rate 1 would record US$150 as NT$150.
  const [fxFailed, setFxFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTWD = subCategory === "台股";

  // Reset every time the sheet opens for a (possibly different) entry — this
  // component stays mounted between opens, only `open` toggles visibility.
  useEffect(() => {
    if (!open) return;
    // 編輯只走「依總金額」：perShare/shares 不在 UpdateDividendSchema 裡，
    // 給了也不會存，讓使用者以為改得動反而更糟。
    setMode("amount");
    setPerShareStr("");
    setSharesStr(currentShares != null ? String(currentShares) : "");
    setError(null);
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
  }, [open, entryId, currentShares, editing]);

  // Non-TWD holdings quote perShare in the stock's own currency; convert to
  // TWD before submitting (amount is always TWD server-side).
  useEffect(() => {
    // 編輯模式的金額欄位本來就是 TWD（讀回來的 amount 已換算過），不需要匯率，
    // 也就不該讓 fxLoading 擋住儲存。
    setFxFailed(false);
    if (!open || isTWD || isEdit) {
      setFxRate(1);
      setFxLoading(false);
      return;
    }
    let active = true;
    setFxLoading(true);
    (async () => {
      try {
        const symbol = buildYfSymbol(subCategory, stockCode);
        if (!symbol) throw new Error("no symbol");
        const quoteRes = await fetch(`/api/stocks/price?symbol=${encodeURIComponent(symbol)}`);
        const quote = quoteRes.ok ? await quoteRes.json() : null;
        // A failed quote says nothing about the currency — don't assume TWD.
        if (typeof quote?.currency !== "string") throw new Error("no quote");
        if (quote.currency === "TWD") {
          if (active) setFxRate(1);
          return;
        }
        const fxRes = await fetch(
          `/api/stocks/price?symbol=${encodeURIComponent(`${quote.currency}TWD=X`)}`
        );
        const fx = fxRes.ok ? await fxRes.json() : null;
        if (!(typeof fx?.price === "number" && fx.price > 0)) throw new Error("no fx");
        if (active) setFxRate(fx.price);
      } catch {
        // 抓不到匯率：每股模式無法換算，提示改用「依總金額」輸入 TWD。
        if (active) setFxFailed(true);
      } finally {
        if (active) setFxLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, isTWD, isEdit, subCategory, stockCode]);

  // 每股股利預填，抓不到就留空。
  useEffect(() => {
    // 編輯模式看不到每股股利欄位，預填只是白打一次 API。
    if (!open || isEdit || perShareStr !== "") return;
    let active = true;
    (async () => {
      try {
        const symbol = buildYfSymbol(subCategory, stockCode);
        if (!symbol) return;
        const res = await fetch(`/api/stocks/dividend?symbol=${encodeURIComponent(symbol)}`);
        const r = await res.json();
        if (active && typeof r?.dividendRate === "number") setPerShareStr(String(r.dividendRate));
      } catch {
        // 預填只是方便，失敗不影響手動輸入。
      }
    })();
    return () => {
      active = false;
    };
  }, [open, isEdit, subCategory, stockCode, perShareStr]);

  const amountTWD = useMemo(() => {
    if (mode === "amount") return parseFloat(amountStr) || 0;
    const perShare = parseFloat(perShareStr) || 0;
    const shares = parseFloat(sharesStr) || 0;
    return perShare * shares * fxRate;
  }, [mode, amountStr, perShareStr, sharesStr, fxRate]);

  async function handleSubmit() {
    if (fxLoading) {
      setError("匯率讀取中，請稍候");
      return;
    }
    if (mode !== "amount" && fxFailed) {
      setError("無法取得匯率，請改用「依總金額」直接輸入台幣金額");
      return;
    }
    const roundedAmount = Math.round(amountTWD * 100) / 100;
    if (roundedAmount <= 0) {
      setError("請輸入大於 0 的股利金額");
      return;
    }

    setError(null);
    setSubmitting(true);

    if (editing) {
      try {
        const res = await fetch(`/api/dividends/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            payDate,
            amount: roundedAmount,
            // 空字串要送 null 才會清掉備註；undefined 在後端是「不動」。
            note: note.trim() ? note.trim() : null,
            bankEntryId,
          }),
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.error?.message ?? "更新失敗，請重試");
        // 後端是「整筆沖銷再重放」，入帳帳戶與金額都可能變，Entry.value 一定要重抓。
        // Already saved: a failed read-back must not read as a failed save.
        await refreshEntries().catch(() => {});
        onSaved();
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : "更新失敗，請稍後再試");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      const body: Record<string, unknown> = {
        entryId,
        payDate,
        amount: roundedAmount,
        recordIncome,
      };
      if (mode === "perShare" && parseFloat(perShareStr) > 0)
        body.perShare = parseFloat(perShareStr);
      if (mode === "perShare" && parseFloat(sharesStr) > 0) body.shares = parseFloat(sharesStr);
      if (note.trim()) body.note = note.trim();
      if (bankEntryId) body.bankEntryId = bankEntryId;

      const res = await fetch("/api/dividends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!json.success) {
        if (json.error?.code === "PREMIUM_REQUIRED") {
          promptMobileApp("股息紀錄是 Premium 功能，如果要使用該功能，請下載手機版本。");
          onClose();
          return;
        }
        throw new Error(json.error?.message ?? "儲存失敗，請重試");
      }
      // 入帳會改動 Entry.value，所以重抓一次讓詳情頁的金額同步。
      // Already saved: a failed read-back must not read as a failed save.
      await refreshEntries().catch(() => {});
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "儲存失敗，請稍後再試");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      maxHeight="88dvh"
      panelClassName="px-5 pt-4 pb-10"
      label={isEdit ? "編輯股利" : "新增股利"}
    >
      <div className="mx-auto mb-4 h-1 w-10 shrink-0 rounded-full bg-[#e5e5ea]" />
      <p className="mb-5 shrink-0 text-center text-[16px] font-semibold text-[#1c1c1e]">
        {isEdit ? "編輯股利" : "新增股利"} · {entryName}
      </p>

      <div className="overflow-y-auto">
        {!isEdit && (
          <div className="mb-4 flex rounded-[10px] bg-[#f2f2f7] p-[3px]">
            {(
              [
                { m: "amount" as const, label: "依總金額" },
                { m: "perShare" as const, label: "依每股股利" },
              ] as const
            ).map(({ m, label }) => (
              <button
                key={m}
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-2 text-[13px] font-semibold ${
                  mode === m ? "bg-white text-[#1c1c1e]" : "text-[#8e8e93]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <label className="mt-3 mb-1.5 block text-[13px] text-[#8e8e93]">發放日</label>
        <DateField
          value={payDate}
          onChange={(v) => {
            setPayDate(v);
            setError(null);
          }}
          ariaLabel="發放日"
          className="w-full justify-between rounded-[10px] border border-[#e5e5ea] px-3 py-2.5"
        />

        {mode === "perShare" ? (
          <>
            <label className="mt-3 mb-1.5 block text-[13px] text-[#8e8e93]">
              每股股利{isTWD ? "（TWD）" : "（報價幣別）"}
            </label>
            <input
              aria-label="每股股利"
              type="number"
              value={perShareStr}
              onChange={(e) => {
                setPerShareStr(e.target.value);
                setError(null);
              }}
              placeholder="例如 4.5"
              className="w-full rounded-[10px] border border-[#e5e5ea] px-3 py-2.5 text-[16px] text-[#1c1c1e] outline-none"
            />
            <label className="mt-3 mb-1.5 block text-[13px] text-[#8e8e93]">股數</label>
            <input
              aria-label="股數"
              type="number"
              value={sharesStr}
              onChange={(e) => {
                setSharesStr(e.target.value);
                setError(null);
              }}
              placeholder="持股數"
              className="w-full rounded-[10px] border border-[#e5e5ea] px-3 py-2.5 text-[16px] text-[#1c1c1e] outline-none"
            />
          </>
        ) : (
          <>
            <label className="mt-3 mb-1.5 block text-[13px] text-[#8e8e93]">總金額（TWD）</label>
            <input
              aria-label="總金額（TWD）"
              type="number"
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value);
                setError(null);
              }}
              placeholder="實收總額"
              className="w-full rounded-[10px] border border-[#e5e5ea] px-3 py-2.5 text-[16px] text-[#1c1c1e] outline-none"
            />
          </>
        )}

        {isEdit ? (
          <p className="mt-3.5 text-[12px] leading-[17px] text-[#8e8e93]">
            每股股利、股數與「同步記為收入」建立後不可修改，需要調整請刪除後重新建立。
          </p>
        ) : (
          <p className="mt-3.5 text-[14px] font-semibold text-[#66788E]">
            換算後入帳：NT$ {amountTWD.toLocaleString()}
          </p>
        )}
        {!isTWD && fxLoading && <p className="mt-1 text-[12px] text-[#8e8e93]">正在讀取匯率…</p>}
        {!isTWD && fxFailed && (
          <p role="alert" className="mt-1 text-[12px] text-[#ff3b30]">
            無法取得匯率，請改用「依總金額」輸入台幣金額
          </p>
        )}

        <label className="mt-3 mb-1.5 block text-[13px] text-[#8e8e93]">入帳帳戶</label>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              setBankEntryId(null);
              setError(null);
            }}
            className={`rounded-2xl px-3 py-2 text-[13px] ${
              bankEntryId === null ? "bg-[#66788E] text-white" : "bg-[#f2f2f7] text-[#1c1c1e]"
            }`}
          >
            不記錄
          </button>
          {cashEntries.map((e) => (
            <button
              key={e.id}
              onClick={() => {
                setBankEntryId(e.id);
                setError(null);
              }}
              className={`rounded-2xl px-3 py-2 text-[13px] ${
                bankEntryId === e.id ? "bg-[#66788E] text-white" : "bg-[#f2f2f7] text-[#1c1c1e]"
              }`}
            >
              {e.name}
            </button>
          ))}
        </div>

        <div className={`mt-3 flex items-center justify-between ${isEdit ? "hidden" : ""}`}>
          <p className="text-[13px] text-[#8e8e93]">同步記為收入</p>
          <button
            role="switch"
            aria-checked={recordIncome}
            onClick={() => {
              setRecordIncome((v) => !v);
              setError(null);
            }}
            className={`h-6 w-10 rounded-full transition-colors ${
              recordIncome ? "bg-[#374254]" : "bg-[#e5e5ea]"
            }`}
          >
            <span
              className={`block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow transition-transform ${
                recordIncome ? "translate-x-[18px]" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>

        <label className="mt-3 mb-1.5 block text-[13px] text-[#8e8e93]">備註</label>
        <input
          aria-label="備註"
          type="text"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setError(null);
          }}
          placeholder="選填"
          className="w-full rounded-[10px] border border-[#e5e5ea] px-3 py-2.5 text-[16px] text-[#1c1c1e] outline-none"
        />

        {error && <p className="mt-3 text-[13px] text-[#ff3b30]">{error}</p>}
      </div>

      <div className="mt-4 flex shrink-0 gap-3">
        <button
          onClick={onClose}
          className="flex-1 rounded-full border border-[#e5e5ea] py-3 text-[15px] font-semibold text-[#1c1c1e] active:bg-[#f2f2f7]"
        >
          取消
        </button>
        <button
          onClick={handleSubmit}
          disabled={submitting || fxLoading}
          className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#66788E] py-3 text-[15px] font-semibold text-white active:opacity-80 disabled:opacity-40"
        >
          {submitting && <Spinner size={14} />}
          {submitting ? "儲存中..." : fxLoading ? "匯率讀取中…" : isEdit ? "更新" : "儲存"}
        </button>
      </div>
    </BottomSheet>
  );
}
