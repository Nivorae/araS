import type { Entry } from "@repo/shared";
import { chartedEntries } from "../lib/chartedEntries";

// The pure half of useNetWorth, kept free of React and the store so it can be
// unit-tested on its own.

export interface NetWorthTotals {
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  /** 投資 entries only — the base for the passive-income estimate. */
  totalInvestment: number;
  /** 流動資金 entries only. */
  liquidAssets: number;
}

// Entry values arrive from /api/entries as a plain cast with no runtime
// validation, so a null / NaN / mistyped value can slip through. It must be a
// finite number here: a non-finite total reaches the retirement projection
// chart as a "NaN" SVG coordinate, which hard-crashes react-native-svg on iOS.
const finite = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Each priced investment at its live market value; the rest keep their stored value. */
export function withMarketValues(entries: Entry[], marketValues: Record<string, number>): Entry[] {
  return entries.map((e) =>
    marketValues[e.id] != null ? { ...e, value: marketValues[e.id]! } : e
  );
}

/**
 * Net worth as the home screen shows it: entries with 納入圖表 turned off don't
 * count (they are still listed on their category card), and liabilities are
 * the amount owed.
 */
export function summarizeNetWorth(entries: Entry[]): NetWorthTotals {
  const totals = {
    totalAssets: 0,
    totalLiabilities: 0,
    netWorth: 0,
    totalInvestment: 0,
    liquidAssets: 0,
  };
  for (const e of chartedEntries(entries)) {
    const value = finite(e.value);
    if (e.topCategory === "負債") {
      totals.totalLiabilities += value;
      continue;
    }
    totals.totalAssets += value;
    if (e.topCategory === "投資") totals.totalInvestment += value;
    if (e.topCategory === "流動資金") totals.liquidAssets += value;
  }
  totals.netWorth = totals.totalAssets - totals.totalLiabilities;
  return totals;
}
