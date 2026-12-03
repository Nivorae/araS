import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Keyboard,
  type LayoutRectangle,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ChevronLeft, Pencil, Trash2, X } from "lucide-react-native";
import { INSURANCE_TYPE_LABELS, type Insurance } from "@repo/shared";
import { confirmDiscardChanges } from "@/hooks/useConfirmDiscard";
import { useFinanceActions } from "@/hooks/useFinanceActions";
import { useFocusRefresh } from "@/hooks/useFocusRefresh";
import { useIsPremium } from "@/hooks/useIsPremium";
import { isReduceMotionEnabled, useReduceMotion } from "@/hooks/useReduceMotion";
import { formatCurrency, formatTWDSpoken } from "@/lib/format";
import { PAYWALL_SOURCES } from "@/lib/analytics";
import { CATEGORIES } from "@/lib/categoryConfig";
import { TopGlassNav, NAV_CLEARANCE } from "@/components/TopGlassNav";
import { InsuranceForm } from "@/components/InsuranceForm";
import { InsurerLogo } from "@/components/InsurerLogo";

const UNKNOWN = "不確定";
const CARD_RADIUS = 22;
const EXPANDED_RADIUS = 26;
const DETAIL_FADE_START = 0.35;

// Text on a light card background (white/grey) reads dark; text on a dark
// card background (blue/navy) reads light.
const LIGHT_BG_TEXT = {
  muted: "rgba(28,28,30,0.55)",
  dashed: "rgba(28,28,30,0.16)",
  closeBg: "rgba(28,28,30,0.08)",
};
const DARK_BG_TEXT = {
  muted: "rgba(255,255,255,0.75)",
  dashed: "rgba(255,255,255,0.3)",
  closeBg: "rgba(255,255,255,0.22)",
};

// The project's five net-worth category colours (see categoryConfig.ts),
// minus the insurance category itself, reused here so each policy card in
// the deck cycles through the same established palette.
const PALETTE = CATEGORIES.filter((c) => c.name !== "保險").map((c) => ({
  bg: c.color,
  text: c.textColor,
  ...(c.textColor === "#ffffff" ? DARK_BG_TEXT : LIGHT_BG_TEXT),
}));

function themeFor(index: number) {
  return PALETTE[index % PALETTE.length]!;
}

function formatDate(iso: string | null): string {
  if (!iso) return UNKNOWN;
  const d = new Date(iso);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

type Theme = { text: string; muted: string };

// A label ─ value line in the expanded detail card. Read as one "label, value"
// element; `spokenValue` replaces a "$1,234" VoiceOver may read as dollars.
function Row({
  label,
  value,
  spokenValue,
  theme,
}: {
  label: string;
  value: string;
  spokenValue?: string;
  theme: Theme;
}) {
  return (
    <View style={s.row} accessible accessibilityLabel={`${label}，${spokenValue ?? value}`}>
      <Text style={[s.rowLabel, { color: theme.muted }]}>{label}</Text>
      <Text style={[s.rowValue, { color: theme.text }]}>{value}</Text>
    </View>
  );
}

/** Upper bound on the width the coverflow deck sizes itself from. */
const CARD_BASE_MAX_WIDTH = 700;
/** Bounds for the expanded detail card, so it stays card-shaped on a tablet. */
const EXPANDED_MAX_WIDTH = 640;
const EXPANDED_MAX_HEIGHT = 900;
/** Reduce Motion: the deck keeps its scale and fade, without the 3D swing. */
const FLAT_ROTATION = ["0deg", "0deg", "0deg", "0deg", "0deg"];

export default function InsuranceOverviewScreen() {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const { fetchInsurances, deleteInsurance, fetchAll } = useFinanceActions();
  const { isPremium, loading: premiumLoading } = useIsPremium();
  const reduceMotion = useReduceMotion();

  // Coverflow geometry. Cards overlap (negative SPACING) so ~2 neighbours
  // peek on each side of the active card, like a Framer-style cover flow.
  // A card is centred when scrollX === index * INTERVAL, thanks to the
  // sideInset padding on the scroll content.
  // Card size is derived from a *bounded* width, not the raw screen width:
  // at 0.54 × 1024pt an iPad would produce a 553pt-wide, 747pt-tall card, and
  // the extra height cap keeps it on screen in landscape too. Both bounds are
  // inert at phone sizes, so the phone deck is unchanged.
  const CARD_W = Math.round(Math.min(screenW, CARD_BASE_MAX_WIDTH) * 0.54);
  const CARD_H = Math.round(Math.min(CARD_W * 1.35, screenH * 0.62));
  const SPACING = -Math.round(CARD_W * 0.38);
  const INTERVAL = CARD_W + SPACING;
  const sideInset = (screenW - CARD_W) / 2;
  // Extra vertical room around the deck so each card's drop shadow can
  // render fully instead of being clipped by the scroll container's bounds.
  const SHADOW_PAD = 32;

  // Bounds the tapped card grows into — a near-fullscreen detail card,
  // centred over the deck.
  const EXPANDED_W = Math.round(Math.min(screenW * 0.86, EXPANDED_MAX_WIDTH));
  const EXPANDED_H = Math.round(Math.min(screenH * 0.72, EXPANDED_MAX_HEIGHT));
  const EXPANDED_LEFT = (screenW - EXPANDED_W) / 2;
  const EXPANDED_TOP = (screenH - EXPANDED_H) / 2;
  const HEADER_H_EXPANDED = 116;

  const [insurances, setInsurances] = useState<Insurance[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [expanded, setExpanded] = useState<Insurance | null>(null);
  const [expandedIndex, setExpandedIndex] = useState(0);
  const [detailMode, setDetailMode] = useState<"view" | "edit">("view");
  // Reported by the in-card InsuranceForm; only meaningful in edit mode.
  const [editDirty, setEditDirty] = useState(false);
  const [cardOrigin, setCardOrigin] = useState<LayoutRectangle | null>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const growth = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<ScrollView>(null);
  const cardRefs = useRef<Record<string, View | null>>({});
  const didInitialFocus = useRef(false);

  // Refetch on focus so an edit/delete on the detail screen is reflected on
  // return. Source of truth is the backend, not the store's slim entry copy.
  // Guarded by useFocusRefresh: the previous version cancelled stale replies but
  // still issued one request per focus-effect run, and those runs are not once
  // per visit — see the hook.
  useFocusRefresh(
    async () => {
      try {
        const data = await fetchInsurances();
        setInsurances(data);
        return data;
      } catch {
        setInsurances([]);
        return null;
      }
    },
    { context: "insurance.overview.refreshLoop" }
  );

  // Oldest first, so the deck reads left → right in creation order.
  const sorted = useMemo(() => {
    if (!insurances) return [];
    return [...insurances].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [insurances]);

  // Centre the deck on the policy the user tapped in from elsewhere — once, after data arrives.
  useEffect(() => {
    if (!insurances || didInitialFocus.current) return;
    didInitialFocus.current = true;
    const idx = Math.max(
      0,
      sorted.findIndex((i) => i.id === focus)
    );
    setActiveIndex(idx);
    if (idx > 0) {
      requestAnimationFrame(() =>
        scrollRef.current?.scrollTo({ x: idx * INTERVAL, animated: false })
      );
    }
  }, [insurances, sorted, focus, INTERVAL]);

  // activeIndex drives each card's zIndex, so it must track the scroll
  // position continuously (not just on settle) — otherwise the incoming
  // card stays layered behind its neighbour for the whole swipe gesture,
  // visibly "catching" on it before the transition completes.
  const sortedLengthRef = useRef(sorted.length);
  sortedLengthRef.current = sorted.length;
  const intervalRef = useRef(INTERVAL);
  intervalRef.current = INTERVAL;

  const updateActiveIndex = useCallback((offsetX: number) => {
    const count = sortedLengthRef.current || 1;
    const idx = Math.round(offsetX / intervalRef.current);
    const next = Math.max(0, Math.min(idx, count - 1));
    setActiveIndex((prev) => (prev === next ? prev : next));
  }, []);

  const onScroll = useRef(
    Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
      useNativeDriver: true,
      listener: (e: NativeSyntheticEvent<NativeScrollEvent>) =>
        updateActiveIndex(e.nativeEvent.contentOffset.x),
    })
  ).current;

  const onMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) =>
      updateActiveIndex(e.nativeEvent.contentOffset.x),
    [updateActiveIndex]
  );

  const goTo = useCallback(
    (i: number) =>
      scrollRef.current?.scrollTo({ x: i * INTERVAL, animated: !isReduceMotionEnabled() }),
    [INTERVAL]
  );

  // An iPad rotation or Stage Manager resize changes INTERVAL, but the deck
  // keeps its old content offset, stranding the active card between the new
  // snap points until the next swipe. Re-centre it on the new geometry.
  const snappedInterval = useRef(INTERVAL);
  useEffect(() => {
    if (snappedInterval.current === INTERVAL) return;
    snappedInterval.current = INTERVAL;
    scrollRef.current?.scrollTo({ x: activeIndex * INTERVAL, animated: false });
  }, [INTERVAL, activeIndex]);

  // Grow the tapped card, in place, from its measured on-screen rect into
  // the full detail card — no separate modal sliding in.
  const openDetail = useCallback(
    (ins: Insurance, index: number) => {
      const node = cardRefs.current[ins.id];
      node?.measureInWindow((x, y, width, height) => {
        setCardOrigin({ x, y, width, height });
        setExpanded(ins);
        setExpandedIndex(index);
        setDetailMode("view");
        if (isReduceMotionEnabled()) {
          growth.setValue(1);
          return;
        }
        Animated.spring(growth, {
          toValue: 1,
          useNativeDriver: false,
          friction: 9,
          tension: 70,
        }).start();
      });
    },
    [growth]
  );

  const [deleting, setDeleting] = useState(false);

  // Only ever called when it's safe to close (user taps are gated on
  // `deleting` at the call site) — the post-delete success path also calls
  // this directly, so it must not itself refuse to run while deleting=true.
  const closeDetail = useCallback(() => {
    const finish = () => {
      setExpanded(null);
      setCardOrigin(null);
      setDetailMode("view");
    };
    if (isReduceMotionEnabled()) {
      growth.setValue(0);
      finish();
      return;
    }
    Animated.timing(growth, { toValue: 0, duration: 220, useNativeDriver: false }).start(finish);
  }, [growth]);

  // Editing happens in place — swapping the expanded card's content to
  // `InsuranceForm`, not navigating to a separate screen.
  const handleEdit = useCallback(() => {
    setEditDirty(false);
    setDetailMode("edit");
  }, []);
  const handleCancelEdit = useCallback(() => setDetailMode("view"), []);

  // `saved` is the record the update/create API call itself returned — no
  // need to refetch the whole list just to see the same data back.
  const handleInlineSaved = useCallback((saved: Insurance) => {
    setInsurances((prev) => (prev ? prev.map((i) => (i.id === saved.id ? saved : i)) : prev));
    setExpanded(saved);
    setDetailMode("view");
  }, []);

  const handleDelete = useCallback(() => {
    if (!expanded) return;
    const target = expanded;
    Alert.alert("刪除保單", "確定要刪除這張保單嗎？此動作無法復原。", [
      { text: "取消", style: "cancel" },
      {
        text: "刪除",
        style: "destructive",
        onPress: async () => {
          setDeleting(true);
          try {
            await deleteInsurance(target.id);
            const updated = await fetchInsurances();
            setInsurances(updated);
            setActiveIndex((i) => Math.max(0, Math.min(i, updated.length - 1)));
            await fetchAll();
            closeDetail();
          } catch {
            Alert.alert("刪除失敗", "請稍後再試");
          } finally {
            setDeleting(false);
          }
        },
      },
    ]);
  }, [expanded, deleteInsurance, fetchInsurances, fetchAll, closeDetail]);

  if (insurances === null) {
    return (
      <View style={[s.root, s.center]}>
        <ActivityIndicator size="large" color="#B8865E" />
      </View>
    );
  }

  const origin = cardOrigin ?? {
    x: EXPANDED_LEFT,
    y: EXPANDED_TOP,
    width: EXPANDED_W,
    height: EXPANDED_H,
  };
  const growLeft = growth.interpolate({
    inputRange: [0, 1],
    outputRange: [origin.x, EXPANDED_LEFT],
  });
  const growTop = growth.interpolate({ inputRange: [0, 1], outputRange: [origin.y, EXPANDED_TOP] });
  const growWidth = growth.interpolate({
    inputRange: [0, 1],
    outputRange: [origin.width, EXPANDED_W],
  });
  const growHeight = growth.interpolate({
    inputRange: [0, 1],
    outputRange: [origin.height, EXPANDED_H],
  });
  const growRadius = growth.interpolate({
    inputRange: [0, 1],
    outputRange: [CARD_RADIUS, EXPANDED_RADIUS],
  });
  // The header block shrinks from the full card height (text sits centred in
  // the whole collapsed card) down to a fixed top strip (text centred just
  // within that strip) — so the header text stays continuously centred in
  // its own box the entire time, instead of jumping from middle to top.
  const headerHeight = growth.interpolate({
    inputRange: [0, 1],
    outputRange: [origin.height, HEADER_H_EXPANDED],
  });
  const detailOpacity = growth.interpolate({
    inputRange: [DETAIL_FADE_START, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const backdropOpacity = growth.interpolate({ inputRange: [0, 1], outputRange: [0, 0.55] });

  const expandedTheme = themeFor(expandedIndex);

  const editHasChanges = detailMode === "edit" && editDirty;
  // A stray tap beside the card mustn't throw away the editor's edits; its
  // own back button asks first.
  const backdropCloses = !deleting && !editHasChanges;
  const onBackdropPress = () => {
    // The number pads have no return key, so tapping outside the card is how
    // people hide them; with the keyboard up, that's all the tap does.
    if (Keyboard.isVisible()) Keyboard.dismiss();
    else if (backdropCloses) closeDetail();
  };
  // VoiceOver's escape gesture: asks before discarding edits.
  const requestCloseDetail = () => {
    if (deleting) return;
    if (editHasChanges) confirmDiscardChanges(closeDetail);
    else closeDetail();
  };

  return (
    <View style={s.root}>
      <SafeAreaView edges={["top", "bottom"]} style={s.safe}>
        {/* Reserve space below the floating nav pill. */}
        <View style={{ height: NAV_CLEARANCE + 24 }} />

        {/* ── The coverflow deck is vertically centred in the remaining space ── */}
        <View style={s.centerZone}>
          {sorted.length === 0 ? (
            <Text style={s.emptyText}>還沒有保單</Text>
          ) : (
            <View style={{ height: CARD_H + SHADOW_PAD * 2 }}>
              <Animated.ScrollView
                ref={scrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={INTERVAL}
                decelerationRate="fast"
                contentContainerStyle={{ paddingHorizontal: sideInset, alignItems: "center" }}
                onScroll={onScroll}
                scrollEventThrottle={16}
                onMomentumScrollEnd={onMomentumEnd}
              >
                {sorted.map((ins, i) => {
                  const inputRange = [
                    (i - 2) * INTERVAL,
                    (i - 1) * INTERVAL,
                    i * INTERVAL,
                    (i + 1) * INTERVAL,
                    (i + 2) * INTERVAL,
                  ];
                  const rotateY = scrollX.interpolate({
                    inputRange,
                    outputRange: reduceMotion
                      ? FLAT_ROTATION
                      : ["55deg", "40deg", "0deg", "-40deg", "-55deg"],
                    extrapolate: "clamp",
                  });
                  const scale = scrollX.interpolate({
                    inputRange,
                    outputRange: [0.66, 0.82, 1, 0.82, 0.66],
                    extrapolate: "clamp",
                  });
                  const opacity = scrollX.interpolate({
                    inputRange,
                    outputRange: [0.4, 0.7, 1, 0.7, 0.4],
                    extrapolate: "clamp",
                  });
                  const isActive = i === activeIndex;
                  const isBeingExpanded = expanded?.id === ins.id;
                  const theme = themeFor(i);
                  return (
                    <Pressable
                      key={ins.id}
                      onPress={() => (isActive ? openDetail(ins, i) : goTo(i))}
                      style={{ zIndex: sorted.length - Math.abs(i - activeIndex) }}
                      accessibilityRole="button"
                      accessibilityLabel={`${INSURANCE_TYPE_LABELS[ins.insuranceType]}，${ins.insurer}`}
                      accessibilityHint={isActive ? "點兩下可查看保單內容" : "點兩下可移到這張保單"}
                    >
                      <Animated.View
                        ref={(node) => {
                          cardRefs.current[ins.id] = node as unknown as View | null;
                        }}
                        style={[
                          s.policyCard,
                          {
                            width: CARD_W,
                            height: CARD_H,
                            marginRight: i === sorted.length - 1 ? 0 : SPACING,
                            backgroundColor: theme.bg,
                            opacity,
                            transform: [{ perspective: 900 }, { rotateY }, { scale }],
                          },
                        ]}
                      >
                        <Text style={[s.policyType, { color: theme.text }]}>
                          {INSURANCE_TYPE_LABELS[ins.insuranceType]}
                        </Text>
                        <View style={s.insurerRow}>
                          <InsurerLogo name={ins.insurer} size={18} />
                          <Text style={[s.policyInsurer, { color: theme.muted }]} numberOfLines={2}>
                            {ins.insurer}
                          </Text>
                        </View>
                        {/* Plain conditional render, not an Animated opacity toggle —
                            covers the source card while its content is shown in the
                            grown overlay instead. A native-driven prop (this card's
                            own `opacity` above, driven by `scrollX`) that gets swapped
                            between an Animated node and a static value across renders
                            leaves the native side stuck until an unrelated prop forces
                            a re-bind; masking with an ordinary (non-Animated) View
                            sidesteps that class of bug entirely. */}
                        {isBeingExpanded && (
                          <View
                            pointerEvents="none"
                            style={[
                              StyleSheet.absoluteFill,
                              { backgroundColor: theme.bg, borderRadius: CARD_RADIUS },
                            ]}
                          />
                        )}
                      </Animated.View>
                    </Pressable>
                  );
                })}
              </Animated.ScrollView>
            </View>
          )}
        </View>
      </SafeAreaView>

      <TopGlassNav
        addLabel="新增保單"
        onAddPress={() =>
          // Adding a policy is Premium: a known-free user goes straight to the
          // paywall (insurance/new would only swap itself for it on arrival).
          !premiumLoading && !isPremium
            ? router.push(`/paywall?source=${PAYWALL_SOURCES.INSURANCE_FORM}`)
            : router.push("/insurance/new")
        }
      />
      <Pressable
        style={[s.backBtn, { top: insets.top + 24 }]}
        onPress={() => router.back()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="返回"
      >
        <ChevronLeft size={22} color="#1c1c1e" />
      </Pressable>

      {/* ── The tapped card grows in place into the detail card ─────────── */}
      {expanded && (
        // Modal for VoiceOver: the deck and nav behind the card stay out of reach.
        <View
          style={[StyleSheet.absoluteFill, s.overlay]}
          pointerEvents="box-none"
          accessibilityViewIsModal
          onAccessibilityEscape={requestCloseDetail}
        >
          <Animated.View
            style={[StyleSheet.absoluteFill, s.backdrop, { opacity: backdropOpacity }]}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={deleting ? undefined : onBackdropPress}
              accessible={backdropCloses}
              accessibilityElementsHidden={!backdropCloses}
              importantForAccessibility={backdropCloses ? "auto" : "no-hide-descendants"}
              accessibilityRole="button"
              accessibilityLabel="關閉"
            />
          </Animated.View>

          <Animated.View
            style={[
              s.growCard,
              {
                left: growLeft,
                top: growTop,
                width: growWidth,
                height: growHeight,
                borderRadius: growRadius,
                backgroundColor: expandedTheme.bg,
              },
            ]}
          >
            {detailMode === "edit" ? (
              // Editing happens in place: the same grown card, just showing the
              // form instead of the read-only rows — no separate screen.
              <Animated.View style={[s.growEditFill, { opacity: detailOpacity }]}>
                <InsuranceForm
                  embedded
                  headerColor={expandedTheme.text}
                  isEdit
                  insuranceId={expanded.id}
                  initial={{
                    insurer: expanded.insurer,
                    insuredName: expanded.insuredName,
                    insuranceType: expanded.insuranceType,
                    policyName: expanded.policyName,
                    policyNumber: expanded.policyNumber,
                    startDate: expanded.startDate,
                    paymentTermYears: expanded.paymentTermYears,
                    coveragePeriod: expanded.coveragePeriod,
                    annualPremium: expanded.annualPremium,
                    coverage: expanded.coverage,
                  }}
                  onBack={handleCancelEdit}
                  onSaved={handleInlineSaved}
                  onDirtyChange={setEditDirty}
                />
              </Animated.View>
            ) : (
              <>
                {/* Header text stays centred within its own (shrinking) box, so
                    it never jumps — it just settles into a smaller strip. */}
                <Animated.View style={[s.growHeader, { height: headerHeight }]}>
                  <Text
                    style={[s.policyType, { color: expandedTheme.text }]}
                    accessibilityRole="header"
                  >
                    {INSURANCE_TYPE_LABELS[expanded.insuranceType]}
                  </Text>
                  <View style={s.insurerRow}>
                    <InsurerLogo name={expanded.insurer} size={18} />
                    <Text
                      style={[s.policyInsurer, { color: expandedTheme.muted }]}
                      numberOfLines={2}
                    >
                      {expanded.insurer}
                    </Text>
                  </View>
                </Animated.View>

                {/* Detail content fades in below the header once the card has mostly grown. */}
                <Animated.View
                  style={[s.growDetail, { top: headerHeight, opacity: detailOpacity }]}
                >
                  <ScrollView
                    style={s.growDetailScroll}
                    contentContainerStyle={s.expandedContent}
                    showsVerticalScrollIndicator={false}
                  >
                    {expanded.policyName ? (
                      <Text style={[s.expandedPolicyName, { color: expandedTheme.muted }]}>
                        {expanded.policyName}
                      </Text>
                    ) : null}

                    <View style={[s.dashed, { borderColor: expandedTheme.dashed }]} />

                    <Row label="被保人" value={expanded.insuredName} theme={expandedTheme} />
                    <Row
                      label="保單號碼"
                      value={expanded.policyNumber ?? UNKNOWN}
                      theme={expandedTheme}
                    />
                    <Row
                      label="投保日期"
                      value={formatDate(expanded.startDate)}
                      theme={expandedTheme}
                    />
                    <Row
                      label="繳費年期"
                      value={
                        expanded.paymentTermYears != null
                          ? `${expanded.paymentTermYears} 年`
                          : UNKNOWN
                      }
                      theme={expandedTheme}
                    />
                    <Row
                      label="保障期間"
                      value={expanded.coveragePeriod ?? UNKNOWN}
                      theme={expandedTheme}
                    />
                    <Row
                      label="年繳保費"
                      value={
                        expanded.annualPremium != null
                          ? formatCurrency(expanded.annualPremium)
                          : UNKNOWN
                      }
                      spokenValue={
                        expanded.annualPremium != null
                          ? formatTWDSpoken(expanded.annualPremium)
                          : UNKNOWN
                      }
                      theme={expandedTheme}
                    />

                    {expanded.coverage.length > 0 && (
                      <>
                        <View style={[s.dashed, { borderColor: expandedTheme.dashed }]} />
                        <Text style={[s.coverageTitle, { color: expandedTheme.muted }]}>
                          保障項目
                        </Text>
                        {expanded.coverage.map((c) => (
                          <Row
                            key={c.key}
                            label={c.label}
                            value={formatCurrency(c.value)}
                            spokenValue={formatTWDSpoken(c.value)}
                            theme={expandedTheme}
                          />
                        ))}
                      </>
                    )}
                  </ScrollView>

                  <View style={s.actionsBar}>
                    <Pressable
                      style={[s.actionBarBtn, { backgroundColor: expandedTheme.closeBg }]}
                      onPress={handleEdit}
                      disabled={deleting}
                      accessibilityRole="button"
                    >
                      <Pencil size={18} color={expandedTheme.text} />
                      <Text style={[s.actionBarLabel, { color: expandedTheme.text }]}>編輯</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        s.actionBarBtn,
                        { backgroundColor: expandedTheme.closeBg, opacity: deleting ? 0.5 : 1 },
                      ]}
                      onPress={handleDelete}
                      disabled={deleting}
                      accessibilityRole="button"
                    >
                      <Trash2 size={18} color="#ff3b30" />
                      <Text style={[s.actionBarLabel, { color: "#ff3b30" }]}>刪除</Text>
                    </Pressable>
                  </View>
                </Animated.View>

                {/* 44pt touch area around the 32pt circle. hitSlop couldn't do it:
                    a touch outside this absolutely positioned wrapper never
                    reaches the button inside it. */}
                <Animated.View style={[s.closeBtnWrap, { opacity: detailOpacity }]}>
                  <Pressable
                    style={s.closeHit}
                    onPress={closeDetail}
                    disabled={deleting}
                    accessibilityRole="button"
                    accessibilityLabel="關閉"
                  >
                    <View style={[s.closeBtn, { backgroundColor: expandedTheme.closeBg }]}>
                      <X size={18} color={expandedTheme.text} />
                    </View>
                  </Pressable>
                </Animated.View>
              </>
            )}

            {deleting && (
              <View style={[StyleSheet.absoluteFill, s.deletingOverlay]}>
                <ActivityIndicator size="large" color={expandedTheme.text} />
              </View>
            )}
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f2f2f7" },
  safe: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 15, color: "#8e8e93" },

  backBtn: {
    position: "absolute",
    left: 16,
    zIndex: 101,
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },

  centerZone: { flex: 1, alignItems: "center", justifyContent: "center" },

  policyCard: {
    borderRadius: CARD_RADIUS,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 8,
  },
  policyType: { fontSize: 24, fontWeight: "800", textAlign: "center" },
  policyInsurer: { fontSize: 15, fontWeight: "600", textAlign: "center" },
  insurerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 6,
  },

  // Grow-in-place detail overlay. Same background colour as the collapsed
  // card throughout — only position/size animate, nothing cross-fades.
  overlay: { zIndex: 200 },
  backdrop: { backgroundColor: "#000" },
  growCard: {
    position: "absolute",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 12,
  },
  growHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  growDetail: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "column",
  },
  growDetailScroll: { flex: 1 },
  growEditFill: StyleSheet.absoluteFill,
  closeBtnWrap: {
    position: "absolute",
    top: 8,
    right: 8,
    zIndex: 2,
  },
  closeHit: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  actionsBar: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
  },
  actionBarBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  actionBarLabel: { fontSize: 15, fontWeight: "600" },
  deletingOverlay: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.15)",
    zIndex: 3,
  },
  expandedContent: { paddingHorizontal: 20, paddingBottom: 12 },
  expandedPolicyName: { fontSize: 14, textAlign: "center" },
  dashed: {
    borderBottomWidth: 1,
    borderStyle: "dashed",
    marginVertical: 14,
  },
  coverageTitle: { fontSize: 13, fontWeight: "700", marginBottom: 6 },

  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
  },
  rowLabel: { fontSize: 14, flexShrink: 0, marginRight: 12 },
  rowValue: { fontSize: 14, fontWeight: "500", flexShrink: 1, textAlign: "right" },
});
