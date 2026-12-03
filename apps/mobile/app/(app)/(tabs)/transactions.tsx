import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { NetWorthRange } from "@repo/shared";
import { useFinanceStore } from "@/store/financeStore";
import { chartedEntries } from "@/lib/chartedEntries";
import { useResponsive } from "@/hooks/useResponsive";
import { BalanceScale } from "@/components/BalanceScale";
import { NetWorthChart } from "@/components/NetWorthChart";
import { AssetAllocationView } from "@/components/AssetAllocationView";
import { DividendOverview } from "@/components/DividendOverview";
import { formatCurrency, formatPeriodRange, formatTWDSpoken } from "@/lib/format";
import { NAV_CLEARANCE } from "@/components/TopGlassNav";
import { useIsPremium } from "@/hooks/useIsPremium";
import { useFinanceActions } from "@/hooks/useFinanceActions";
import { PAYWALL_SOURCES } from "@/lib/analytics";
import { SegmentedToggle, type SegmentOption } from "@/components/SegmentedToggle";

type ChartView = "trend" | "allocation" | "dividends";

const VIEWS: SegmentOption<ChartView>[] = [
  { key: "trend", label: "走勢" },
  { key: "allocation", label: "配置" },
  { key: "dividends", label: "股息" },
];

const RANGES: { key: NetWorthRange; label: string; spoken: string }[] = [
  { key: "6m", label: "6M", spoken: "6 個月" },
  { key: "1y", label: "1Y", spoken: "1 年" },
  { key: "all", label: "全部", spoken: "全部" },
];

// The header is a fixed share of the screen height; its text may grow with
// Dynamic Type only this far before it spills out.
const HEADER_MAX_FONT_SCALE = 1.3;
// Liability figures: #C7C7D4 is the liability fill colour, 1.5:1 as text.
const LIABILITY_TEXT = "#5a6a7e";

export default function TransactionsScreen() {
  const router = useRouter();
  const { height: screenH, isTablet, contentWidth, wideContentWidth } = useResponsive();
  const { isPremium } = useIsPremium();
  const { fetchNetWorthHistory } = useFinanceActions();
  const [view, setView] = useState<ChartView>("trend");
  const [range, setRange] = useState<NetWorthRange>("6m");
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  // Identifies the newest request so a superseded one can't clear the spinner
  // out from under its replacement. Deliberately not a per-effect-run
  // "cancelled" flag: the fetch completing is what writes to the store, which
  // re-runs the effect below, so a cleanup-based flag would cancel the very
  // continuation that turns the spinner off and leave the chart loading
  // forever.
  const requestTokenRef = useRef(0);
  // Mounted-once-then-kept-alive: switching `view` only toggles which pane is
  // visible below (see `display: none` in chartZone), so a tab's component
  // never unmounts once visited and doesn't reset/refetch on every switch
  // back to it. Trend is visible from the start so it needs no flag; the
  // other two mount lazily on first visit.
  const [everVisitedAllocation, setEverVisitedAllocation] = useState(false);
  const [everVisitedDividends, setEverVisitedDividends] = useState(false);
  // 示範模式的落點：從「配置／股息」付費牆進示範的人，直接落在那個分頁。
  // 免費帳號帶這個參數進來不生效，付費檢查照舊由下面的 onPress 負責。
  const { view: viewParam } = useLocalSearchParams<{ view?: string }>();
  useEffect(() => {
    if (!isPremium) return;
    if (viewParam === "allocation") {
      setEverVisitedAllocation(true);
      setView("allocation");
    } else if (viewParam === "dividends") {
      setEverVisitedDividends(true);
      setView("dividends");
    }
  }, [viewParam, isPremium]);
  const entries = useFinanceStore((s) => s.entries);
  const netWorthHistory = useFinanceStore((s) => s.netWorthHistory);

  // 這兩個數字就印在走勢圖正上方，描述的是圖表所呈現的那份資產，所以要跟折線
  // 用同一組項目 —— 折線是伺服器算的、已經濾掉「納入圖表」關閉的項目，這裡漏濾
  // 的話關掉開關後數字不動，看起來就像設定沒生效。
  // They are also at cost, like the line (the server rebuilds it from recorded
  // balances), so they differ from the market-value net worth on 資產 and
  // 理財規劃 — hence the 成本 label on the asset figure.
  const charted = useMemo(() => chartedEntries(entries), [entries]);

  const totalAssets = useMemo(
    () => charted.filter((e) => e.topCategory !== "負債").reduce((s, e) => s + e.value, 0),
    [charted]
  );
  const totalLiabilities = useMemo(
    () => charted.filter((e) => e.topCategory === "負債").reduce((s, e) => s + e.value, 0),
    [charted]
  );

  // Only the selected range is fetched, and only once — the store caches it and
  // clears the cache whenever an entry changes. Loading only shows for an
  // uncached range so switching back to an already-fetched range is instant.
  useEffect(() => {
    if (netWorthHistory[range]) {
      // Cached — including the case where this run was triggered by the fetch
      // below landing in the store, so this is the success path's clear, not
      // just an early return.
      setIsHistoryLoading(false);
      return;
    }
    const token = ++requestTokenRef.current;
    setIsHistoryLoading(true);
    void fetchNetWorthHistory(range).finally(() => {
      // Covers the failure path, which writes nothing and so never re-runs this
      // effect. A newer request owning the token means it will do the clearing.
      if (requestTokenRef.current === token) setIsHistoryLoading(false);
    });
  }, [fetchNetWorthHistory, range, netWorthHistory]);

  const points = useMemo(() => netWorthHistory[range] ?? [], [netWorthHistory, range]);
  const periodLabel = useMemo(
    () => (points.length === 0 ? "" : formatPeriodRange(points[0]!, points[points.length - 1]!)),
    [points]
  );

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      {/* Header: balance scale — same height as retirement header. Capped to
          the content column on tablet so the values row (a % of its parent)
          does not fan out to the far edges of an iPad while the scale itself
          stays a fixed 220pt composition. */}
      <View
        style={[
          s.headerZone,
          { height: screenH * 0.44 },
          isTablet && { width: contentWidth, alignSelf: "center" },
        ]}
      >
        <Text
          style={[s.title, isTablet && s.titleTablet]}
          maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}
        >
          資產損益
        </Text>

        {/* The scale is fixed-size art, so it is scaled as a unit rather than
            re-laid-out; the values below it are a share of the same column. */}
        <View style={isTablet ? s.scaleTablet : undefined}>
          <BalanceScale assets={totalAssets} liabilities={totalLiabilities} />
        </View>

        {/* Asset / Liability values aligned below the pans */}
        <View style={s.valuesRow}>
          <View
            style={s.valueCol}
            accessible
            accessibilityLabel={`資產成本 ${formatTWDSpoken(totalAssets)}`}
          >
            <Text
              style={[s.valueNum, { color: "#374254" }]}
              maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}
            >
              {formatCurrency(totalAssets)}
            </Text>
            <Text style={s.valueLabel} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>
              資產（成本）
            </Text>
          </View>
          <View
            style={s.valueCol}
            accessible
            accessibilityLabel={`負債 ${formatTWDSpoken(totalLiabilities)}`}
          >
            <Text
              style={[s.valueNum, { color: LIABILITY_TEXT }]}
              maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}
            >
              {formatCurrency(totalLiabilities)}
            </Text>
            <Text style={s.valueLabel} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>
              負債
            </Text>
          </View>
        </View>

        <Text style={s.periodLabel} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>
          {periodLabel}
        </Text>

        {/* Trend / allocation / dividends toggle. Free users tapping 配置 or
            股息 go straight to the paywall (decision five of the
            asset-allocation-analysis spec, applied identically to dividends
            since that module is also Premium-only) instead of switching —
            the free/premium check must also happen server-side (GET
            /api/entries/allocation and the dividend write endpoints both
            return 403), this is just the fast UX path. */}
        <SegmentedToggle
          options={VIEWS}
          value={view}
          onPress={(next) => {
            if (next === "allocation" || next === "dividends") {
              if (!isPremium) {
                router.push(
                  `/paywall?source=${
                    next === "allocation"
                      ? PAYWALL_SOURCES.ALLOCATION_TAB
                      : PAYWALL_SOURCES.DIVIDEND_TAB
                  }`
                );
                return;
              }
              if (next === "allocation") setEverVisitedAllocation(true);
              else setEverVisitedDividends(true);
            }
            setView(next);
          }}
        />
      </View>

      {/* Chart zone — fills remaining height. All visited panes stay mounted;
          `display: none` removes the hidden ones from layout without
          unmounting them, so switching tabs never re-triggers their fetch. */}
      <View style={[s.chartZone, isTablet && { width: wideContentWidth, alignSelf: "center" }]}>
        <View style={[s.tabPane, view !== "trend" && s.hiddenPane]}>
          <View style={s.rangeRow} accessibilityRole="radiogroup" accessibilityLabel="走勢區間">
            {RANGES.map((r) => (
              <Pressable
                key={r.key}
                disabled={isHistoryLoading}
                style={[
                  s.rangeBtn,
                  range === r.key && s.rangeBtnActive,
                  isHistoryLoading && s.rangeBtnDisabled,
                ]}
                // The pills are ~21pt tall; reach 44pt vertically. Sideways
                // they are only 4pt apart, so no horizontal slop.
                hitSlop={{ top: 12, bottom: 12 }}
                accessibilityRole="radio"
                accessibilityLabel={r.spoken}
                accessibilityState={{ selected: range === r.key, disabled: isHistoryLoading }}
                onPress={() => setRange(r.key)}
              >
                <Text
                  style={[s.rangeText, range === r.key && s.rangeTextActive]}
                  maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}
                >
                  {r.label}
                </Text>
              </Pressable>
            ))}
          </View>
          {isHistoryLoading ? (
            <View style={s.chartLoading}>
              <ActivityIndicator size="small" color="#8e8e93" />
            </View>
          ) : (
            <NetWorthChart data={points} />
          )}
        </View>
        {everVisitedAllocation && (
          <View style={[s.tabPane, view !== "allocation" && s.hiddenPane]}>
            <AssetAllocationView />
          </View>
        )}
        {everVisitedDividends && (
          <View style={[s.tabPane, view !== "dividends" && s.hiddenPane]}>
            <DividendOverview />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f2f2f7", paddingTop: NAV_CLEARANCE },
  headerZone: {
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  title: { fontSize: 22, fontWeight: "700", color: "#1c1c1e" },
  titleTablet: { fontSize: 27 },
  // `scale` does not grow the layout box, so the extra 30% of the 108pt art
  // would overlap the title and values; the margin gives it that room back.
  scaleTablet: { transform: [{ scale: 1.3 }], marginVertical: 18 },
  valuesRow: {
    width: "75%",
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  valueCol: { alignItems: "center" },
  valueNum: { fontSize: 15, fontWeight: "700" },
  valueLabel: { fontSize: 11, color: "#8e8e93" },
  periodLabel: { fontSize: 11, color: "#6e6e73" },
  chartZone: {
    flex: 1,
    paddingHorizontal: 30,
    paddingBottom: 36,
  },
  rangeRow: {
    flexDirection: "row",
    alignSelf: "flex-end",
    gap: 4,
    marginBottom: 8,
  },
  rangeBtn: { paddingVertical: 4, paddingHorizontal: 12, borderRadius: 12 },
  rangeBtnActive: { backgroundColor: "#e5e5ea" },
  rangeBtnDisabled: { opacity: 0.4 },
  rangeText: { fontSize: 11, fontWeight: "600", color: "#6e6e73" },
  rangeTextActive: { color: "#1c1c1e" },
  chartLoading: { flex: 1, alignItems: "center", justifyContent: "center" },
  tabPane: { flex: 1 },
  hiddenPane: { display: "none" },
});
