import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Entry } from "@repo/shared";
import { useFinanceStore } from "@/store/financeStore";
import { useInvestmentMarketValues } from "@/hooks/useInvestmentMarketValues";
import { summarizeNetWorth, withMarketValues, type NetWorthTotals } from "@/hooks/netWorthSummary";

export interface NetWorthState extends NetWorthTotals {
  /** Every entry (charted or not), priced investments at market value. */
  entries: Entry[];
  /** Investments are still being priced: the totals are still at cost. */
  marketLoading: boolean;
  /** Re-fetch the live quotes (pull-to-refresh). */
  refreshPrices: () => void;
}

const NetWorthContext = createContext<NetWorthState | null>(null);

/**
 * One net worth for every tab: market value for priced investments, and only
 * the entries with 納入圖表 on. Home and 理財規劃 used to add up their own —
 * cost basis and every entry on the retirement tab — so the same user saw
 * different totals on each. Mounted once in the tabs layout, so the quotes are
 * fetched once for both screens.
 *
 * 投資損益 deliberately stays on cost basis (its totals sit on the
 * server-drawn history chart, which is cost) and labels them 成本 instead.
 */
export function NetWorthProvider({ children }: { children: ReactNode }) {
  const storeEntries = useFinanceStore((s) => s.entries);
  const [priceNonce, setPriceNonce] = useState(0);
  const { values, loading } = useInvestmentMarketValues(priceNonce);
  const entries = useMemo(() => withMarketValues(storeEntries, values), [storeEntries, values]);
  const totals = useMemo(() => summarizeNetWorth(entries), [entries]);
  const refreshPrices = useCallback(() => setPriceNonce((n) => n + 1), []);

  const state = useMemo<NetWorthState>(
    () => ({ ...totals, entries, marketLoading: loading, refreshPrices }),
    [totals, entries, loading, refreshPrices]
  );
  return createElement(NetWorthContext.Provider, { value: state }, children);
}

export function useNetWorth(): NetWorthState {
  const state = useContext(NetWorthContext);
  if (!state) throw new Error("useNetWorth must be used inside <NetWorthProvider>");
  return state;
}
