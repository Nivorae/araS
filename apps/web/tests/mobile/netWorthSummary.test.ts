import { describe, it, expect } from "vitest";
import type { Entry } from "@repo/shared";
import { summarizeNetWorth, withMarketValues } from "../../../mobile/hooks/netWorthSummary";

function entry(id: string, topCategory: string, value: unknown, extra: Partial<Entry> = {}): Entry {
  return {
    id,
    name: id,
    topCategory,
    subCategory: "其他",
    value,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  } as Entry;
}

// Home (資產) and 理財規劃 both read these totals, so they must agree: the
// audit found the tabs showing three different net worths.
describe("summarizeNetWorth", () => {
  it("nets liabilities off assets and splits out investments and cash", () => {
    const totals = summarizeNetWorth([
      entry("cash", "流動資金", 100),
      entry("stock", "投資", 300),
      entry("house", "不動產", 1_000),
      entry("loan", "負債", 150),
    ]);
    expect(totals).toEqual({
      totalAssets: 1_400,
      totalLiabilities: 150,
      netWorth: 1_250,
      totalInvestment: 300,
      liquidAssets: 100,
    });
  });

  it("leaves out entries with 納入圖表 off, like the home screen does", () => {
    const totals = summarizeNetWorth([
      entry("cash", "流動資金", 100),
      entry("hidden", "流動資金", 5_000, { includeInChart: false }),
      entry("hiddenLoan", "負債", 900, { includeInChart: false }),
      entry("legacy", "投資", 40, { includeInChart: undefined }),
    ]);
    expect(totals.totalAssets).toBe(140);
    expect(totals.totalLiabilities).toBe(0);
    expect(totals.netWorth).toBe(140);
  });

  it("counts a bad value as zero so no total can turn NaN", () => {
    const totals = summarizeNetWorth([
      entry("nan", "投資", Number.NaN),
      entry("inf", "流動資金", Number.POSITIVE_INFINITY),
      entry("null", "負債", null),
      entry("text", "流動資金", "1200"),
    ]);
    expect(totals).toEqual({
      totalAssets: 1_200,
      totalLiabilities: 0,
      netWorth: 1_200,
      totalInvestment: 0,
      liquidAssets: 1_200,
    });
  });
});

describe("withMarketValues", () => {
  it("swaps in live prices for priced investments only, without mutating", () => {
    const entries = [entry("stock", "投資", 300), entry("cash", "流動資金", 100)];
    const priced = withMarketValues(entries, { stock: 450 });
    expect(priced.map((e) => e.value)).toEqual([450, 100]);
    expect(entries[0]!.value).toBe(300);
    expect(priced[1]).toBe(entries[1]);
    expect(summarizeNetWorth(priced).totalInvestment).toBe(450);
  });
});
