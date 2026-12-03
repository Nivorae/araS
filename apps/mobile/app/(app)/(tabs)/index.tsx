import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  LayoutChangeEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Eye, EyeOff } from "lucide-react-native";
import type { Entry } from "@repo/shared";
import { useFinanceStore } from "@/store/financeStore";
import { useFinanceActions } from "@/hooks/useFinanceActions";
import { useNetWorth } from "@/hooks/useNetWorth";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { formatCurrency, formatTWDSpoken } from "@/lib/format";
import { chartedEntries } from "@/lib/chartedEntries";
import { CATEGORIES, getNodeIcon } from "@/lib/categoryConfig";
import {
  CategoryCardStack,
  STACK_SPRING_CLOSE,
  STACK_SPRING_OPEN,
  type CategoryCardStackHandle,
  type StackCategory,
} from "@/components/CategoryCardStack";
import { NAV_CLEARANCE } from "@/components/TopGlassNav";
import { EmptyAssetsVortex } from "@/components/EmptyAssetsVortex";
import { useResponsive } from "@/hooks/useResponsive";

// Deck order, bottom card → top card. In CategoryCardStack the LAST name renders
// at the very top of the stack, so 保險 is forced to the end to sit above 應收款.
const CARD_ORDER = [...CATEGORIES.map((c) => c.name).filter((n) => n !== "保險"), "保險"];

// The two zones are sized ONCE, for the expanded state, and never resize. What
// used to be a 40%→28% spring on the top zone's `height` is now a translate of
// the deck (and of the net-worth block riding above it) by the same 12%.
//
// The height animation had to run with useNativeDriver:false, so every frame
// re-laid out the whole subtree on the JS thread — and because each card is
// height:"100%" with a 26pt radius and a 12pt shadow, iOS also re-rasterised
// every card's shadow each frame. Meanwhile the card springs themselves run on
// the UI thread. The two clocks drifted apart and the card edges visibly
// juddered; on an iPad, where the shadow passes cover far more pixels, it read
// as a flicker. Transforms keep the whole transition on the UI thread with zero
// layout passes.
const TOP_ZONE_RATIO = 0.28;
const COLLAPSED_DROP_RATIO = 0.12;
// Half the drop, so the net-worth block stays centred in the taller space the
// collapsed deck leaves above it — visually identical to the old 40% zone.
const NET_SHIFT_RATIO = COLLAPSED_DROP_RATIO / 2;

export default function AssetsScreen() {
  const router = useRouter();
  const { isTablet, contentWidth } = useResponsive();
  const entries = useFinanceStore((state) => state.entries);
  const loading = useFinanceStore((state) => state.loading);
  const loadError = useFinanceStore((state) => state.error);
  const { fetchAll } = useFinanceActions();
  const [hideBalance, setHideBalance] = useState(false);
  const [isCardExpanded, setIsCardExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const reduceMotion = useReduceMotion();
  const cardStackRef = useRef<CategoryCardStackHandle>(null);
  // 這個分頁在 _layout 關掉了換頁的淡入滑動，改由卡片堆疊自己在每次回到這頁時
  // 一張一張彈上來。第一次 focus 就是初次掛載，不播。
  const [entranceKey, setEntranceKey] = useState(0);
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) setEntranceKey((k) => k + 1);
      focusedOnce.current = true;
    }, [])
  );

  // Investments at live market value (cost + total P&L), not cost: the same
  // net worth 理財規劃 starts its projection from (hooks/useNetWorth.ts).
  // `marketLoading` holds the total behind a spinner on first load so it doesn't
  // flash the cost-basis figure before the market value arrives.
  const { entries: displayEntries, netWorth, marketLoading, refreshPrices } = useNetWorth();

  // Pull-to-refresh (item 16). Disabled while a card is expanded so the inner
  // entry list scrolls freely without gesture conflict.
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchAll();
      refreshPrices();
    } finally {
      setRefreshing(false);
    }
  }, [fetchAll, refreshPrices]);

  const [containerH, setContainerH] = useState(0);
  const netShift = useRef(new Animated.Value(0)).current;

  // grouped stack categories (skip empty), in CARD_ORDER. 「納入圖表」關閉的項目
  // 不計入分類卡總額（卡片裡照樣列出），跟淨資產用同一套 chartedEntries 規則。
  const stackCategories: StackCategory[] = useMemo(() => {
    const grouped = displayEntries.reduce<Record<string, Entry[]>>((acc, e) => {
      (acc[e.topCategory] ??= []).push(e);
      return acc;
    }, {});
    return CARD_ORDER.flatMap((name) => {
      const cfg = CATEGORIES.find((c) => c.name === name)!;
      const catEntries = grouped[name] ?? [];
      if (catEntries.length === 0) return [];
      return [
        {
          name,
          color: cfg.color,
          textColor: cfg.textColor,
          isLiability: cfg.isLiability,
          entries: catEntries,
          total: chartedEntries(catEntries).reduce((s, e) => s + e.value, 0),
        },
      ];
    });
  }, [displayEntries]);

  // Ride the net-worth block down with the resting deck, on the deck's own
  // spring so the two never drift apart mid-transition.
  useEffect(() => {
    if (containerH === 0) return;
    const toValue = isCardExpanded ? 0 : containerH * NET_SHIFT_RATIO;
    // Under Reduce Motion the deck jumps instead of sliding; so does this block.
    if (reduceMotion) {
      netShift.setValue(toValue);
      return;
    }
    Animated.spring(netShift, {
      toValue,
      ...(isCardExpanded ? STACK_SPRING_OPEN : STACK_SPRING_CLOSE),
    }).start();
  }, [isCardExpanded, containerH, netShift, reduceMotion]);

  const onContainerLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h === containerH) return;
    setContainerH(h);
    netShift.setValue(isCardExpanded ? 0 : h * NET_SHIFT_RATIO);
  };

  if (loading && entries.length === 0) {
    return (
      <SafeAreaView style={[s.root, s.center]} edges={["top"]}>
        <ActivityIndicator size="large" color="#374254" />
      </SafeAreaView>
    );
  }

  // Both states below are pull-to-refreshable. A refresh flips them to the
  // spinner above (loading with no entries) until the result is in.
  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#374254" />
  );

  // 載入失敗而且手上沒有任何資料：這不是「沒有資產」。秀漩渦會讓人以為資料不見了、
  // 重新輸入一遍，所以改成說明＋重試。已經有資料時就留著舊資料，不擋畫面。
  if (loadError && entries.length === 0) {
    return (
      <SafeAreaView style={s.root} edges={["top"]}>
        <ScrollView
          style={s.flex}
          contentContainerStyle={s.stateScroll}
          refreshControl={refreshControl}
        >
          <View style={s.errorBox}>
            <Text style={s.errorTitle}>無法載入資料</Text>
            <Text style={s.errorDetail}>{loadError}</Text>
            <TouchableOpacity
              style={s.retryBtn}
              onPress={() => void fetchAll()}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Text style={s.retryText}>重試</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // 空狀態：整個 body 讓給漩渦動畫，連 Net Worth 區塊一起收掉——沒有任何資料時
  // 那個 $0 只是雜訊，畫面上唯一該存在的動作就是新增第一筆。頂部導覽仍由
  // s.root 的 NAV_CLEARANCE 保留位置。
  if (stackCategories.length === 0) {
    return (
      <SafeAreaView style={s.root} edges={["top"]}>
        <ScrollView
          style={s.body}
          contentContainerStyle={s.stateScroll}
          showsVerticalScrollIndicator={false}
          refreshControl={refreshControl}
        >
          <EmptyAssetsVortex
            onAdd={() => router.push("/entry/new")}
            maxWidth={isTablet ? contentWidth : undefined}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <View style={s.body} onLayout={onContainerLayout}>
        {/* Top zone: net worth — pull-to-refresh lives ONLY here, and has no
            Pressable ancestor, so the pull gesture is never intercepted. Both
            scrolling and the refresh control itself are locked while a card is
            expanded, so pulling down there can't trigger a refresh underneath. */}
        <Animated.View
          style={[
            s.topZone,
            { height: containerH * TOP_ZONE_RATIO, transform: [{ translateY: netShift }] },
          ]}
        >
          <ScrollView
            style={s.flex}
            contentContainerStyle={s.netScroll}
            scrollEnabled={!isCardExpanded}
            alwaysBounceVertical={!isCardExpanded}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                enabled={!isCardExpanded}
                tintColor="#374254"
              />
            }
          >
            {/* Tapping anywhere in the net-worth block (label OR the number)
                collapses an expanded card. The eye toggle is a nested touchable,
                so it still just flips hideBalance without collapsing. Not
                accessible: it only catches taps, and as one VoiceOver element it
                would hide the amount and the eye toggle inside it. */}
            <Pressable
              style={s.netBlock}
              accessible={false}
              onPress={() => {
                if (isCardExpanded) cardStackRef.current?.collapse();
              }}
            >
              <View style={s.netLabelRow}>
                <Text style={s.netLabel} maxFontSizeMultiplier={1.3}>
                  淨資產（TWD）
                </Text>
                {/* The icon is 14pt; the hitSlop takes the target to ~42pt. */}
                <TouchableOpacity
                  onPress={() => setHideBalance((v) => !v)}
                  hitSlop={14}
                  accessibilityRole="button"
                  accessibilityLabel={hideBalance ? "顯示金額" : "隱藏金額"}
                >
                  {hideBalance ? (
                    <EyeOff size={14} color="#8e8e93" />
                  ) : (
                    <Eye size={14} color="#8e8e93" />
                  )}
                </TouchableOpacity>
              </View>
              {hideBalance ? (
                <Text
                  style={[s.netValue, isTablet && s.netValueTablet]}
                  maxFontSizeMultiplier={1.3}
                  accessibilityLabel="淨資產已隱藏"
                >
                  araS
                </Text>
              ) : marketLoading ? (
                // Investments still being priced — hold the total behind a spinner
                // so it doesn't flash the cost-basis figure first.
                <View style={s.netLoading}>
                  <ActivityIndicator size="small" color="#8e8e93" />
                </View>
              ) : (
                // Shrinks instead of wrapping between digits once the amount is
                // wider than the screen (12+ digits at 40pt).
                <Text
                  style={[s.netValue, isTablet && s.netValueTablet]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.5}
                  maxFontSizeMultiplier={1.3}
                  accessibilityLabel={`淨資產 ${formatTWDSpoken(netWorth)}`}
                >
                  {formatCurrency(netWorth).replace("NT", "")}
                </Text>
              )}
            </Pressable>
          </ScrollView>
        </Animated.View>

        {/* Bottom zone: card stack — a fixed, non-scrolling Pressable, so the
            scrub gesture only peeks cards without shifting the whole stack.
            Tapping empty space here collapses an expanded card. Not accessible:
            as one VoiceOver element it would swallow every card and entry. */}
        <Pressable
          style={[s.bottomZone, isTablet && { width: contentWidth, alignSelf: "center" }]}
          accessible={false}
          onPress={() => {
            if (isCardExpanded) cardStackRef.current?.collapse();
          }}
        >
          {/* Held back until the body has been measured: the stack measures its
              own height exactly once to lay the fan out, and before `containerH`
              is known the top zone is 0-tall, so it would measure the full body
              and space the deck too far apart for good. */}
          {containerH === 0 ? null : (
            <CategoryCardStack
              ref={cardStackRef}
              entranceKey={entranceKey}
              categories={stackCategories}
              hideBalance={hideBalance}
              collapsedOffset={containerH * COLLAPSED_DROP_RATIO}
              getEntryIcon={(topCategory, subCategory) => getNodeIcon(topCategory, subCategory)}
              onEntryClick={(entry) =>
                // 保險走總攬頁（3D 翻轉＋發票預覽），focus 定位到點選的那張保單。
                entry.insurance
                  ? router.push({
                      pathname: "/insurance/overview",
                      params: { focus: entry.insurance.id },
                    })
                  : router.push(`/entry/${entry.id}`)
              }
              onExpandChange={setIsCardExpanded}
              onAddClick={(categoryName) =>
                // 保險走專屬表單，其餘分類走一般 entry 新增流程。
                categoryName === "保險"
                  ? router.push("/insurance/new")
                  : router.push(`/entry/new?topCategory=${encodeURIComponent(categoryName)}`)
              }
            />
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f2f2f7", paddingTop: NAV_CLEARANCE },
  center: { alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
  body: { flex: 1, overflow: "hidden" },
  // Fills the viewport so the vortex / error card can centre in it.
  stateScroll: { flexGrow: 1 },

  errorBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 32,
  },
  errorTitle: { fontSize: 17, fontWeight: "600", color: "#1c1c1e" },
  errorDetail: { fontSize: 14, color: "#8e8e93", textAlign: "center" },
  retryBtn: {
    marginTop: 8,
    backgroundColor: "#1c1c1e",
    borderRadius: 100,
    paddingHorizontal: 28,
    paddingVertical: 12,
  },
  retryText: { fontSize: 15, fontWeight: "600", color: "#ffffff" },

  topZone: { overflow: "hidden" },
  netScroll: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  // Stretched, with side padding, so a long amount has a width to shrink into.
  netBlock: { alignItems: "center", alignSelf: "stretch", paddingHorizontal: 24 },
  netLabelRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  netLabel: { fontSize: 12, fontWeight: "600", color: "#8e8e93" },
  netValue: { fontSize: 40, fontWeight: "700", letterSpacing: -1, color: "#1c1c1e" },
  netValueTablet: { fontSize: 54 },
  netLoading: { height: 48, alignItems: "center", justifyContent: "center" },

  bottomZone: { flex: 1 },
});
