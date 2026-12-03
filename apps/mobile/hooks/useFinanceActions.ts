import { useCallback } from "react";
import { ApiError, useApi } from "@/lib/api";
import { useFinanceStore } from "@/store/financeStore";
import { useDemoStore } from "@/store/demoStore";
import type {
  Entry,
  EntryHistory,
  Transaction,
  PortfolioItem,
  Recurrence,
  Insurance,
  CreateEntry,
  UpdateEntry,
  TransferEntry,
  TransferResult,
  CreateTransaction,
  CreatePortfolioItem,
  UpdatePortfolioItem,
  CreateRecurrence,
  UpdateRecurrence,
  CreateInsurance,
  UpdateInsurance,
  NetWorthRange,
  NetWorthPoint,
  NetWorthHistory,
  Dividend,
  CreateDividend,
  UpdateDividend,
  ReinvestDividend,
  DividendSummary,
} from "@repo/shared";

// In-flight net-worth-history requests, keyed by range. Module-level rather
// than a ref so two screens (or two mounts of the same one) share it: the
// chart effect can fire again before the first response lands, and a plain
// cache check only dedupes *after* the write. Entries are removed on settle,
// so a failed fetch is retried rather than being remembered as pending. The
// epoch each request started under is kept alongside it, so a request issued
// before an entry mutation is never handed to a caller asking after it.
const netWorthHistoryInFlight = new Map<
  NetWorthRange,
  { epoch: number; promise: Promise<NetWorthPoint[] | null> }
>();

/** 進出示範模式時呼叫，丟掉還在飛的淨值請求。 */
export function clearNetWorthHistoryInFlight(): void {
  netWorthHistoryInFlight.clear();
}

// 進出示範模式時，前一個狀態發出的請求可能還沒回來。回應寫進 store 之前用這個
// 確認「現在」跟「發請求時」是同一個狀態，否則真實資料會蓋掉示範資料（或反過來）。
const currentGeneration = () => useDemoStore.getState().generation;

// The home screen shows a failed first load's message on its retry card. ApiError
// messages are zh-TW already (network, server unreachable, validation); an English
// server fallback ("Internal server error", "Unauthorized") or a raw JS error is
// not, so those get the generic line.
const CJK = /[㐀-鿿]/;
function loadErrorMessage(e: unknown): string {
  return e instanceof Error && CJK.test(e.message) ? e.message : "資料載入失敗，請稍後再試";
}

// PUT /api/entries/:id and the transfer endpoint answer with the bare Entry row:
// no `loan` or `insurance`, which only the list endpoint joins in. Neither request
// can change those relations, so keep the stored ones — a loan entry that lost its
// `loan` would open ✏️ as an empty create form, and saving that POSTs a second
// loan. `units` is left as the response has it: after a purchase record the
// stored count is stale, and pricing the holding with it would be wrong.
function keepRelations(updated: Entry): Entry {
  const stored = useFinanceStore.getState().entries.find((e) => e.id === updated.id);
  if (!stored) return updated;
  return {
    ...updated,
    loan: updated.loan ?? stored.loan ?? null,
    insurance: updated.insurance ?? stored.insurance ?? null,
  };
}

export function useFinanceActions() {
  const api = useApi();

  // The two slices /api/recurrences/process can write to. Read together so the
  // initial wave and the post-process refresh below can't drift apart.
  const readRecurrenceSlices = useCallback(
    () =>
      Promise.all([
        api.get<Recurrence[]>("/api/recurrences"),
        api.get<Transaction[]>("/api/transactions"),
      ]),
    [api]
  );

  // Runs the cron step after the first paint, then refreshes only if it actually
  // generated rows. This races the initial reads by design — but unlike a bare
  // fire-and-forget, a run that created something re-reads the slices it touched,
  // so new transactions appear in this session rather than on the next launch.
  // It usually creates nothing, so the refresh is rare.
  const processRecurrencesInBackground = useCallback(async () => {
    const generation = currentGeneration();
    try {
      const result = await api.post<{ created: number }>("/api/recurrences/process", {});
      if (!result?.created) return;
      const [recurrences, transactions] = await readRecurrenceSlices();
      if (currentGeneration() !== generation) return;
      useFinanceStore.getState().setData({ recurrences, transactions });
    } catch {
      // Best-effort: a failed cron step must never surface on the loaded screen.
    }
  }, [api, readRecurrenceSlices]);

  const fetchAll = useCallback(async () => {
    const generation = currentGeneration();
    const { setLoading, setError, setData } = useFinanceStore.getState();
    setLoading(true);
    setError(null);
    try {
      // One wave, not two: these reads don't depend on each other, and the screen
      // is latency-bound, so serializing them just doubled time-to-paint.
      const [entries, portfolio, [recurrences, transactions]] = await Promise.all([
        api.get<Entry[]>("/api/entries"),
        api.get<PortfolioItem[]>("/api/portfolio"),
        readRecurrenceSlices(),
      ]);
      if (currentGeneration() !== generation) return;
      setData({ entries, portfolio, recurrences, transactions });
      void processRecurrencesInBackground();
    } catch (e) {
      if (currentGeneration() !== generation) return;
      setError(loadErrorMessage(e));
    } finally {
      // 過期的請求不碰 loading：那是新狀態的 fetchAll 在管的。
      if (currentGeneration() === generation) useFinanceStore.getState().setLoading(false);
    }
  }, [api, readRecurrenceSlices, processRecurrencesInBackground]);

  // Per-entry history. Lives here rather than in the entry screen so the store's
  // historyByEntry slice has an owner in the actions layer, like every other
  // resource — a second consumer can call this instead of re-rolling the fetch.
  const fetchEntryHistory = useCallback(
    async (id: string): Promise<EntryHistory[] | null> => {
      const generation = currentGeneration();
      try {
        const rows = await api.get<EntryHistory[]>(`/api/entries/${id}/history`);
        if (currentGeneration() !== generation) return null;
        useFinanceStore.getState().setEntryHistory(id, rows);
        return rows;
      } catch {
        // Cached rows stay on screen; the caller decides whether to surface this.
        return null;
      }
    },
    [api]
  );

  // Net-worth history for one range. Skips the request when that range is
  // already cached, so flicking between 6M/1Y/全部 only ever costs one fetch
  // each; entry mutations clear the cache and make the next view refetch.
  const fetchNetWorthHistory = useCallback(
    (range: NetWorthRange): Promise<NetWorthPoint[] | null> => {
      const cached = useFinanceStore.getState().netWorthHistory[range];
      if (cached) return Promise.resolve(cached);

      const epoch = useFinanceStore.getState().netWorthHistoryEpoch;
      const pending = netWorthHistoryInFlight.get(range);
      if (pending && pending.epoch === epoch) return pending.promise;

      const promise = api
        .get<NetWorthHistory>(`/api/entries/net-worth-history?range=${range}`)
        .then((result) => {
          // An entry changed while this was in flight, so these points describe
          // a net worth that no longer holds. Caching them would pin the chart
          // to stale numbers; the mutation already triggered a fresh fetch.
          if (useFinanceStore.getState().netWorthHistoryEpoch !== epoch) return null;
          useFinanceStore.getState().setNetWorthHistory(range, result.points);
          return result.points;
        })
        .catch(() => {
          // The chart falls back to its empty state; a failed chart read must
          // not take over the screen the way a failed initial load does.
          return null;
        })
        .finally(() => {
          // Only clear the slot if it is still this request's — a newer epoch
          // may have replaced it while this one was resolving.
          if (netWorthHistoryInFlight.get(range)?.promise === promise) {
            netWorthHistoryInFlight.delete(range);
          }
        });

      netWorthHistoryInFlight.set(range, { epoch, promise });
      return promise;
    },
    [api]
  );

  const addEntry = useCallback(
    async (data: CreateEntry) => {
      const entry = await api.post<Entry>("/api/entries", data);
      useFinanceStore.getState().addEntryLocal(entry);
      return entry;
    },
    [api]
  );

  const updateEntry = useCallback(
    async (id: string, data: UpdateEntry) => {
      const entry = await api.put<Entry>(`/api/entries/${id}`, data);
      useFinanceStore.getState().updateEntryLocal(id, keepRelations(entry));
      return entry;
    },
    [api]
  );

  // 「納入圖表」開關切換即存。只把這一個欄位併回 store 裡原本那筆，而不是像
  // updateEntry 整筆換掉 —— PUT 的回傳沒有列表 API 才有的 units／loan／insurance，
  // 整筆換掉會讓首頁的投資市值、貸款資訊在下次 fetchAll 前消失。
  const setEntryIncludeInChart = useCallback(
    async (id: string, includeInChart: boolean) => {
      const saved = await api.put<Entry>(`/api/entries/${id}`, { includeInChart });
      const store = useFinanceStore.getState();
      const current = store.entries.find((e) => e.id === id);
      if (current) {
        store.updateEntryLocal(id, { ...current, includeInChart: saved.includeInChart });
      }
    },
    [api]
  );

  const transferEntry = useCallback(
    async (data: TransferEntry) => {
      const result = await api.post<TransferResult>("/api/entries/transfer", data);
      // Paying into a loan is a repayment now, so the target is often a loan.
      useFinanceStore
        .getState()
        .updateEntriesLocal([keepRelations(result.from), keepRelations(result.to)]);
      return result;
    },
    [api]
  );

  const deleteEntry = useCallback(
    async (id: string) => {
      try {
        await api.delete(`/api/entries/${id}`);
      } catch (e) {
        // Already gone (e.g. a duplicate delete request) — treat as success.
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      }
      useFinanceStore.getState().deleteEntryLocal(id);
    },
    [api]
  );

  const addTransaction = useCallback(
    async (data: CreateTransaction) => {
      const tx = await api.post<Transaction>("/api/transactions", data);
      useFinanceStore.getState().addTransactionLocal(tx);
      return tx;
    },
    [api]
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      await api.delete(`/api/transactions/${id}`);
      useFinanceStore.getState().deleteTransactionLocal(id);
    },
    [api]
  );

  const addPortfolioItem = useCallback(
    async (data: CreatePortfolioItem) => {
      const item = await api.post<PortfolioItem>("/api/portfolio", data);
      useFinanceStore.getState().addPortfolioItemLocal(item);
      return item;
    },
    [api]
  );

  const updatePortfolioItem = useCallback(
    async (id: string, data: UpdatePortfolioItem) => {
      const item = await api.put<PortfolioItem>(`/api/portfolio/${id}`, data);
      useFinanceStore.getState().updatePortfolioItemLocal(id, item);
      return item;
    },
    [api]
  );

  const deletePortfolioItem = useCallback(
    async (id: string) => {
      await api.delete(`/api/portfolio/${id}`);
      useFinanceStore.getState().deletePortfolioItemLocal(id);
    },
    [api]
  );

  const addRecurrence = useCallback(
    async (data: CreateRecurrence) => {
      const rec = await api.post<Recurrence>("/api/recurrences", data);
      useFinanceStore.getState().addRecurrenceLocal(rec);
      return rec;
    },
    [api]
  );

  const updateRecurrence = useCallback(
    async (id: string, data: UpdateRecurrence) => {
      const rec = await api.put<Recurrence>(`/api/recurrences/${id}`, data);
      useFinanceStore.getState().updateRecurrenceLocal(id, rec);
      return rec;
    },
    [api]
  );

  const deleteRecurrence = useCallback(
    async (id: string) => {
      await api.delete(`/api/recurrences/${id}`);
      useFinanceStore.getState().deleteRecurrenceLocal(id);
    },
    [api]
  );

  const addInsurance = useCallback(
    async (data: CreateInsurance) => {
      // The create response carries the linked Entry (value:0,
      // includeInChart:false) alongside the Insurance fields — pushed straight
      // into the store so the new policy shows up instantly, with no extra
      // fetch and no loading flicker (its value never affects net worth).
      const result = await api.post<Insurance & { entry: Entry }>("/api/insurances", data);
      const { entry, ...insurance } = result;
      useFinanceStore.getState().addEntryLocal(entry);
      return insurance;
    },
    [api]
  );

  const updateInsurance = useCallback(
    async (id: string, data: UpdateInsurance) =>
      api.patch<Insurance>(`/api/insurances/${id}`, data),
    [api]
  );

  const deleteInsurance = useCallback(
    async (id: string) => {
      await api.delete(`/api/insurances/${id}`);
    },
    [api]
  );

  const fetchInsurance = useCallback(
    async (id: string): Promise<Insurance | null> => {
      try {
        return await api.get<Insurance>(`/api/insurances/${id}`);
      } catch {
        return null;
      }
    },
    [api]
  );

  const fetchInsurances = useCallback(
    async (): Promise<Insurance[]> => api.get<Insurance[]>("/api/insurances"),
    [api]
  );

  // 股利紀錄刻意不進 financeStore：跟保險模組一樣 on-demand 抓取。它會改動
  // Entry.value（入帳與再投資都寫 EntryHistory），所以呼叫端在變更後要自己跑一次
  // fetchAll() 讓 entry 值同步 —— 再多一份 store slice 只會多一處會走味的狀態。
  const fetchDividends = useCallback(
    async (entryId?: string): Promise<Dividend[]> =>
      api.get<Dividend[]>(
        `/api/dividends${entryId ? `?entryId=${encodeURIComponent(entryId)}` : ""}`
      ),
    [api]
  );

  const addDividend = useCallback(
    async (data: CreateDividend): Promise<Dividend> => api.post<Dividend>("/api/dividends", data),
    [api]
  );

  const updateDividend = useCallback(
    async (id: string, data: UpdateDividend): Promise<Dividend> =>
      api.patch<Dividend>(`/api/dividends/${id}`, data),
    [api]
  );

  const deleteDividend = useCallback(
    async (id: string): Promise<void> => {
      await api.delete(`/api/dividends/${id}`);
    },
    [api]
  );

  const reinvestDividend = useCallback(
    async (id: string, data: ReinvestDividend): Promise<Dividend> =>
      api.post<Dividend>(`/api/dividends/${id}/reinvest`, data),
    [api]
  );

  const fetchDividendSummary = useCallback(
    async (): Promise<DividendSummary> => api.get<DividendSummary>("/api/dividends/summary"),
    [api]
  );

  return {
    fetchAll,
    fetchEntryHistory,
    fetchNetWorthHistory,
    addEntry,
    updateEntry,
    setEntryIncludeInChart,
    transferEntry,
    deleteEntry,
    addTransaction,
    deleteTransaction,
    addPortfolioItem,
    updatePortfolioItem,
    deletePortfolioItem,
    addRecurrence,
    updateRecurrence,
    deleteRecurrence,
    addInsurance,
    updateInsurance,
    deleteInsurance,
    fetchInsurance,
    fetchInsurances,
    fetchDividends,
    addDividend,
    updateDividend,
    deleteDividend,
    reinvestDividend,
    fetchDividendSummary,
  };
}
