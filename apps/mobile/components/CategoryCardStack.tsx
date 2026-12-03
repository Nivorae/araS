import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  Animated,
  FlatList,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ArrowDown, ArrowUp, type LucideIcon } from "lucide-react-native";
import { INSURANCE_TYPE_LABELS, type Entry } from "@repo/shared";
import { formatCurrency, formatTWDSpoken } from "@/lib/format";
import { isReduceMotionEnabled } from "@/hooks/useReduceMotion";
import { BankLogo } from "./BankLogo";

export interface StackCategory {
  name: string;
  color: string;
  textColor: string;
  isLiability: boolean;
  entries: Entry[];
  total: number;
}

interface Props {
  categories: StackCategory[];
  hideBalance: boolean;
  getEntryIcon: (topCategory: string, subCategory: string) => LucideIcon;
  onEntryClick: (entry: Entry) => void;
  onExpandChange: (expanded: boolean) => void;
  onAddClick?: (categoryName: string) => void;
  /** How far below the top of the zone the resting (collapsed) deck sits. The
   *  zone is sized for the EXPANDED state and never resizes, so this offset —
   *  a transform, carried by the same native-driven springs as the cards — is
   *  what makes the deck look lower while nothing is open. */
  collapsedOffset?: number;
  /** Fired while a scrub gesture is active so the parent can pause its
   *  pull-to-refresh scroll and avoid a gesture tug-of-war. */
  onScrubActiveChange?: (active: boolean) => void;
  /** 值一變就重播進場：卡片從區塊下方一張一張彈上來回到堆疊位置。初次掛載不播
   *  （卡片照舊直接就位），所以呼叫端只在「再次進入畫面」時遞增它。 */
  entranceKey?: number;
}

export interface CategoryCardStackHandle {
  collapse: () => void;
}

const MAX_STACK_SPACING = 70;
const FRONT_CARD_HEADER_HEIGHT = 80;
// How far the scrubbed-over card peeks up — subtle "about to be drawn" feel.
const PEEK_LIFT = 11;
// Headroom above the resting stack so the topmost card can peek up without being
// clipped by the zone's overflow:hidden. Must be ≥ PEEK_LIFT.
const TOP_INSET = 16;
// Min finger travel before a drag counts as a scrub (below this = a tap).
const SCRUB_THRESHOLD = 8;

// Web parity (motion/react): lively spring (stiffness 220 / damping 25) when a
// card opens. On collapse the cards return UP and slot back behind the top card;
// an underdamped overshoot would momentarily over-cover the topmost card and look
// "clipped", so collapse uses a near-critical damping (no overshoot).
// Exported so anything that has to travel WITH the deck (the net-worth block
// above it) moves on the same curve instead of drifting against it.
export const STACK_SPRING_OPEN = {
  stiffness: 220,
  damping: 25,
  mass: 1,
  useNativeDriver: true,
} as const;
export const STACK_SPRING_CLOSE = {
  stiffness: 220,
  damping: 30,
  mass: 1,
  useNativeDriver: true,
} as const;
// Content fades in shortly after the card opens. On collapse the fade-out is
// stretched to span the whole re-stack: the incoming cards wipe up over the list
// while it dims, so there's never a "solid colour, no content" ghost window.
// 進場時每張卡之間的間隔。
const ENTRANCE_STAGGER = 60;
const CONTENT_MOUNT_DELAY = 110;
const CONTENT_FADE_IN = 250;
const CONTENT_FADE_OUT = 300;
const CONTENT_UNMOUNT_DELAY = 340;
// Card headers sit in bands as little as ~50pt tall (six categories on an
// iPhone SE), so their text may grow with Dynamic Type only this far before
// the next card covers the total.
const HEADER_MAX_FONT_SCALE = 1.2;

const EntrySeparator = () => <View style={st.separator} />;

export const CategoryCardStack = forwardRef<CategoryCardStackHandle, Props>(
  function CategoryCardStack(
    {
      categories,
      hideBalance,
      getEntryIcon,
      onEntryClick,
      onExpandChange,
      onAddClick,
      collapsedOffset = 0,
      onScrubActiveChange,
      entranceKey = 0,
    },
    ref
  ) {
    const [selectedName, setSelectedName] = useState<string | null>(null);
    const [displayedName, setDisplayedName] = useState<string | null>(null);
    // Per-category sort direction for the entry list — defaults to descending
    // (largest balance first).
    const [sortDirs, setSortDirs] = useState<Record<string, "asc" | "desc">>({});
    const getSortDir = (name: string): "asc" | "desc" => sortDirs[name] ?? "desc";
    const toggleSort = (name: string) =>
      setSortDirs((prev) => ({ ...prev, [name]: getSortDir(name) === "desc" ? "asc" : "desc" }));
    // The zone is sized for the expanded state and keeps its height while cards
    // open and close; it changes only when the window does (iPad rotation,
    // Split View / Stage Manager resize). Then the fan is laid out again —
    // measured only once, the lower cards stayed clipped below the new edge.
    const [zoneHeight, setZoneHeight] = useState(0);
    // The geometry the cards were last placed for; a change means "re-lay out",
    // which places them instantly instead of springing.
    const placedFor = useRef("");

    const contentOpacity = useRef(new Animated.Value(0)).current;
    const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const initialized = useRef(false);

    // one persistent translateY per category name
    const yMap = useRef<Record<string, Animated.Value>>({});
    // additional peek offset per card, driven by the scrub gesture (0 → -PEEK)
    const peekMap = useRef<Record<string, Animated.Value>>({});
    categories.forEach((c) => {
      if (!yMap.current[c.name]) yMap.current[c.name] = new Animated.Value(0);
      if (!peekMap.current[c.name]) peekMap.current[c.name] = new Animated.Value(0);
    });

    const total = categories.length;
    // The fan only gets what is left below the resting offset: the deck starts
    // `collapsedOffset` down, and the bottom card's header still has to clear
    // the zone's bottom edge or it gets sliced by overflow:hidden.
    const fanHeight = zoneHeight - collapsedOffset;
    const spacing =
      total > 1
        ? Math.min(
            MAX_STACK_SPACING,
            Math.floor((fanHeight - FRONT_CARD_HEADER_HEIGHT - TOP_INSET) / (total - 1))
          )
        : 0;

    // Position springs run ONLY when the selection (or the one-time measure /
    // category set) changes — never on every layout frame.
    useEffect(() => {
      if (zoneHeight === 0) return;
      const firstRun = !initialized.current;
      initialized.current = true;
      const geometry = `${zoneHeight}:${collapsedOffset}`;
      const relayout = placedFor.current !== geometry;
      placedFor.current = geometry;
      // First measure, a window resize, or Reduce Motion: jump, don't spring.
      const instant = firstRun || relayout || isReduceMotionEnabled();
      // A selection that no longer maps to a visible card — its category was
      // removed while this stack stayed mounted (e.g. the user deleted the last
      // policy on the insurance detail screen) — must behave as collapsed.
      // Otherwise every remaining card counts as "not selected" and gets flung
      // off-screen, which reads as "all the cards vanished".
      const selectionValid =
        selectedName !== null && categories.some((c) => c.name === selectedName);
      const collapsing = !selectionValid;
      // Just below the zone — clear of its bottom edge without the huge travel
      // that amplifies overshoot.
      const offScreenY = Math.round(zoneHeight * 1.3);
      const anims: Animated.CompositeAnimation[] = [];
      categories.forEach((cat, index) => {
        const defaultY = collapsedOffset + TOP_INSET + (total - 1 - index) * spacing;
        let target: number;
        if (collapsing) target = defaultY;
        else if (selectedName === cat.name) target = 0;
        else target = offScreenY;
        if (instant) {
          yMap.current[cat.name]!.setValue(target);
        } else {
          const cfg = collapsing ? STACK_SPRING_CLOSE : STACK_SPRING_OPEN;
          anims.push(Animated.spring(yMap.current[cat.name]!, { toValue: target, ...cfg }));
        }
      });
      if (anims.length) Animated.parallel(anims).start();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedName, zoneHeight, total, collapsedOffset]);

    // 進場：先把每張卡放到區塊下方，再從最後面那張（堆疊最上緣）開始依序彈回
    // 原位，前面的卡一張張疊上來。有卡片展開時不播 —— 那時其他卡本來就在畫面外，
    // 重播只會把展開的那張也拉走。
    const lastEntranceKey = useRef(entranceKey);
    useEffect(() => {
      if (lastEntranceKey.current === entranceKey) return;
      lastEntranceKey.current = entranceKey;
      // Reduce Motion: the cards simply stay where they rest.
      if (zoneHeight === 0 || selectedName !== null || isReduceMotionEnabled()) return;
      const offScreenY = Math.round(zoneHeight * 1.3);
      const order = [...categories.keys()].reverse();
      order.forEach((index) => yMap.current[categories[index]!.name]!.setValue(offScreenY));
      Animated.stagger(
        ENTRANCE_STAGGER,
        order.map((index) =>
          Animated.spring(yMap.current[categories[index]!.name]!, {
            toValue: collapsedOffset + TOP_INSET + (total - 1 - index) * spacing,
            ...STACK_SPRING_OPEN,
          })
        )
      ).start();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [entranceKey]);

    const clearTimers = () => {
      if (openTimer.current) clearTimeout(openTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      openTimer.current = null;
      closeTimer.current = null;
    };

    const collapse = () => {
      clearTimers();
      setSelectedName(null);
      onExpandChange(false);
      Animated.timing(contentOpacity, {
        toValue: 0,
        duration: CONTENT_FADE_OUT,
        useNativeDriver: true,
      }).start();
      closeTimer.current = setTimeout(() => setDisplayedName(null), CONTENT_UNMOUNT_DELAY);
    };

    useImperativeHandle(ref, () => ({ collapse }));

    useEffect(() => () => clearTimers(), []);

    // If the selected category disappears entirely (its last entry was deleted
    // on a detail screen while this stack stayed mounted), fold the deck back up
    // and tell the parent. The position effect above already keeps the remaining
    // cards home; this syncs the selection + expanded state so they don't stick.
    useEffect(() => {
      if (selectedName !== null && !categories.some((c) => c.name === selectedName)) {
        clearTimers();
        setSelectedName(null);
        setDisplayedName(null);
        onExpandChange(false);
      }
    }, [categories, selectedName, onExpandChange]);

    const handleCardPress = (name: string) => {
      if (selectedName === name) {
        collapse();
        return;
      }
      clearTimers();
      // Card spring starts immediately…
      setSelectedName(name);
      onExpandChange(true);
      // …content mounts + fades in slightly later, so the mount cost lands
      // after the spring's first frames (matches web's delayed content).
      contentOpacity.setValue(0);
      openTimer.current = setTimeout(() => {
        setDisplayedName(name);
        Animated.timing(contentOpacity, {
          toValue: 1,
          duration: CONTENT_FADE_IN,
          useNativeDriver: true,
        }).start();
      }, CONTENT_MOUNT_DELAY);
    };

    // ── Scrub-to-preview gesture ──────────────────────────────────────────────
    // Dragging (not tapping) across the stack lifts whichever card sits under the
    // finger — like drawing a card from a deck — and releasing opens that card.
    // Built on core PanResponder so it ships OTA (no native gesture-handler).
    const zoneViewRef = useRef<View>(null);
    const zoneTopRef = useRef(0);
    const hoverName = useRef<string | null>(null);
    // Live copies so the once-created PanResponder always reads current values.
    const spacingRef = useRef(spacing);
    spacingRef.current = spacing;
    const totalRef = useRef(total);
    totalRef.current = total;
    const categoriesRef = useRef(categories);
    categoriesRef.current = categories;
    const selectedRef = useRef(selectedName);
    selectedRef.current = selectedName;
    const collapsedOffsetRef = useRef(collapsedOffset);
    collapsedOffsetRef.current = collapsedOffset;
    const onScrubActiveChangeRef = useRef(onScrubActiveChange);
    onScrubActiveChangeRef.current = onScrubActiveChange;

    const springPeek = (name: string, to: number) => {
      const v = peekMap.current[name];
      if (!v) return;
      if (isReduceMotionEnabled()) v.setValue(to);
      else Animated.spring(v, { toValue: to, ...STACK_SPRING_OPEN }).start();
    };

    // Lift `name` (null = lift none), dropping whichever card was lifted before.
    const setHover = (name: string | null) => {
      if (hoverName.current === name) return;
      if (hoverName.current) springPeek(hoverName.current, 0);
      hoverName.current = name;
      if (name) springPeek(name, -PEEK_LIFT);
    };

    // Which card the finger (window Y) is currently over.
    const hoverForY = (pageY: number): string | null => {
      const cats = categoriesRef.current;
      const tot = totalRef.current;
      if (tot === 0) return null;
      if (tot === 1) return cats[0]?.name ?? null;
      // The resting deck starts `collapsedOffset` below the zone top, so the
      // bands are measured from there, not from the zone itself.
      const fingerY = pageY - zoneTopRef.current - collapsedOffsetRef.current;
      const sp = spacingRef.current || 1;
      // Cards fan top→bottom with the last index on top; map the band to an index.
      const band = Math.max(0, Math.min(tot - 1, Math.floor(fingerY / sp)));
      return cats[tot - 1 - band]?.name ?? null;
    };

    const pan = useRef(
      PanResponder.create({
        // Only claim drags while collapsed; taps (no move) fall through to headers.
        onMoveShouldSetPanResponder: (_e, g) =>
          selectedRef.current === null &&
          (Math.abs(g.dy) > SCRUB_THRESHOLD || Math.abs(g.dx) > SCRUB_THRESHOLD),
        onPanResponderGrant: (e) => {
          onScrubActiveChangeRef.current?.(true);
          setHover(hoverForY(e.nativeEvent.pageY));
        },
        onPanResponderMove: (e) => {
          setHover(hoverForY(e.nativeEvent.pageY));
        },
        onPanResponderRelease: () => {
          // Pure preview: releasing just drops the peeked card back — it does
          // NOT expand. Expanding stays a tap-only action.
          setHover(null);
          onScrubActiveChangeRef.current?.(false);
        },
        onPanResponderTerminate: () => {
          setHover(null);
          onScrubActiveChangeRef.current?.(false);
        },
      })
    ).current;

    // Height drives the fan; the window offset drives the scrub hit-testing.
    // Rounded so sub-point layout jitter can't re-lay the deck out.
    const onLayout = (e: LayoutChangeEvent) => {
      const h = Math.round(e.nativeEvent.layout.height);
      if (h > 0) setZoneHeight(h);
      zoneViewRef.current?.measureInWindow((_x, y) => {
        zoneTopRef.current = y;
      });
    };

    return (
      <View ref={zoneViewRef} style={st.zone} onLayout={onLayout} {...pan.panHandlers}>
        {/* Tap-outside-to-collapse. Hidden from VoiceOver, which collapses via
            the expanded card's own header (or the escape gesture). */}
        {selectedName !== null && (
          <Pressable style={StyleSheet.absoluteFill} onPress={collapse} accessible={false} />
        )}

        {categories.map((cat, index) => {
          const isSelected = selectedName === cat.name;
          const isDisplayed = displayedName === cat.name;
          const isInsurance = cat.name === "保險";
          const widthPct = Math.max(50, 92 - index * 8);
          const leftPct = (100 - widthPct) / 2;
          // Only the actively-selected card floats on top. On collapse it drops
          // to its resting layer immediately, so the other cards wipe up over it
          // instead of it lingering on top as a content-less colour ghost.
          const zIndex = isSelected ? total + 1 : total - index;
          const y = yMap.current[cat.name]!;
          const peek = peekMap.current[cat.name]!;
          const dir = getSortDir(cat.name);
          // Only the open card lists its entries, so only it needs them sorted.
          const sortedEntries = isDisplayed
            ? [...cat.entries].sort((a, b) =>
                dir === "desc" ? b.value - a.value : a.value - b.value
              )
            : [];
          // While a card is open the others sit off-screen: keep VoiceOver on
          // the open one.
          const hiddenFromA11y = selectedName !== null && !isSelected;
          const totalSpoken = isInsurance
            ? `共 ${cat.entries.length} 張保單`
            : hideBalance
              ? "金額已隱藏"
              : formatTWDSpoken(cat.total);

          return (
            <Animated.View
              key={cat.name}
              accessibilityElementsHidden={hiddenFromA11y}
              importantForAccessibility={hiddenFromA11y ? "no-hide-descendants" : "auto"}
              onAccessibilityEscape={isSelected ? collapse : undefined}
              style={[
                st.card,
                {
                  width: `${widthPct}%`,
                  left: `${leftPct}%`,
                  backgroundColor: cat.color,
                  zIndex,
                  transform: [{ translateY: Animated.add(y, peek) }],
                },
                isInsurance && st.insuranceCardBorder,
              ]}
            >
              {/* Always-visible header */}
              <Pressable
                onPress={() => handleCardPress(cat.name)}
                style={[st.header, isInsurance && st.headerRow]}
                accessibilityRole="button"
                accessibilityLabel={`${cat.name}，${totalSpoken}`}
                accessibilityState={{ expanded: isSelected }}
              >
                <Text
                  style={[st.headerTitle, { color: cat.textColor }]}
                  maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}
                >
                  {cat.name}
                </Text>
                <Text
                  style={[st.headerTotal, { color: cat.textColor }]}
                  maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}
                >
                  {isInsurance
                    ? `共 ${cat.entries.length} 張保單`
                    : hideBalance
                      ? "••••••"
                      : formatCurrency(cat.total)}
                </Text>
              </Pressable>

              {/* Entry list — deferred mount + fade, kept until card returns home */}
              {isDisplayed && (
                <Animated.View style={[st.contentWrap, { opacity: contentOpacity }]}>
                  {/* 保險列出的是保單張數而非金額，排序按鈕沒有意義，故不顯示。 */}
                  {!isInsurance && (
                    <View style={st.sortRow}>
                      <Pressable
                        onPress={() => toggleSort(cat.name)}
                        style={st.sortBtn}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={`依金額排序，目前${dir === "desc" ? "由大到小" : "由小到大"}`}
                      >
                        <Text style={[st.sortText, { color: cat.textColor }]}>金額</Text>
                        {dir === "desc" ? (
                          <ArrowDown size={13} color={cat.textColor} />
                        ) : (
                          <ArrowUp size={13} color={cat.textColor} />
                        )}
                      </Pressable>
                    </View>
                  )}
                  {/* Virtualised: a Premium account's category can hold any
                      number of entries, and the card mounts its list on open. */}
                  <FlatList
                    data={sortedEntries}
                    keyExtractor={(entry) => entry.id}
                    contentContainerStyle={st.listContent}
                    showsVerticalScrollIndicator={false}
                    ItemSeparatorComponent={EntrySeparator}
                    renderItem={({ item: entry }) => {
                      const EntryIcon = getEntryIcon(cat.name, entry.subCategory);
                      return (
                        <Pressable
                          onPress={() => onEntryClick(entry)}
                          style={st.entryRow}
                          accessibilityRole="button"
                          accessibilityLabel={
                            entry.insurance
                              ? INSURANCE_TYPE_LABELS[entry.insurance.insuranceType]
                              : `${entry.name}，${hideBalance ? "金額已隱藏" : formatTWDSpoken(entry.value)}`
                          }
                        >
                          {!entry.insurance && (
                            <View style={st.entryIcon}>
                              {entry.bankCode ? (
                                <BankLogo code={entry.bankCode} name={entry.name} size={28} />
                              ) : (
                                <EntryIcon size={15} color="#1c1c1e" />
                              )}
                            </View>
                          )}
                          {entry.insurance ? (
                            <Text style={st.entryName} numberOfLines={1}>
                              🧾 {INSURANCE_TYPE_LABELS[entry.insurance.insuranceType]}
                            </Text>
                          ) : (
                            <>
                              <Text style={st.entryName} numberOfLines={1}>
                                {entry.name}
                              </Text>
                              <Text style={st.entryValue}>
                                {hideBalance ? "••••" : formatCurrency(entry.value)}
                              </Text>
                            </>
                          )}
                          <Text style={st.chevron}>›</Text>
                        </Pressable>
                      );
                    }}
                    ListFooterComponent={
                      onAddClick ? (
                        <Pressable
                          onPress={() => onAddClick(cat.name)}
                          style={[st.entryRow, st.addRow]}
                          accessibilityRole="button"
                          accessibilityLabel={`新增${cat.name}`}
                        >
                          <Text style={st.addText}>+ 新增</Text>
                        </Pressable>
                      ) : null
                    }
                  />
                </Animated.View>
              )}
            </Animated.View>
          );
        })}
      </View>
    );
  }
);

const st = StyleSheet.create({
  zone: { flex: 1, position: "relative", overflow: "hidden" },
  card: {
    position: "absolute",
    top: 0,
    height: "100%", // native fill — rises smoothly with the resizing parent
    overflow: "hidden",
    borderRadius: 26,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 6,
  },
  insuranceCardBorder: {
    borderWidth: 1,
    borderColor: "rgba(28,28,30,0.12)",
  },
  header: { alignItems: "center", paddingTop: 14 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: FRONT_CARD_HEADER_HEIGHT,
    paddingTop: 0,
  },
  headerTitle: { fontSize: 18, fontWeight: "800" },
  headerTotal: { fontSize: 12, opacity: 0.5 },

  contentWrap: { flex: 1, marginTop: 14 },
  sortRow: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: "6.5%" },
  sortBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.45)",
  },
  sortText: { fontSize: 11, fontWeight: "600" },
  // Rows are spaced by EntrySeparator, not `gap`: a FlatList also puts its
  // virtualisation spacers in this container, and `gap` would pad them too.
  listContent: { paddingHorizontal: "6.5%", paddingTop: 8, paddingBottom: 12 },
  separator: { height: 7 },
  entryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "rgba(255,255,255,0.55)",
  },
  entryIcon: {
    width: 28,
    height: 28,
    borderRadius: 8,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  entryName: { flex: 1, fontSize: 13, fontWeight: "600", color: "#1c1c1e" },
  entryValue: { fontSize: 12, color: "#1c1c1e" },
  chevron: { fontSize: 11, color: "rgba(0,0,0,0.3)" },
  // 11 = the 7pt row spacing + the 4pt extra the add row always had.
  addRow: { justifyContent: "center", marginTop: 11 },
  addText: { fontSize: 13, fontWeight: "600", color: "#1c1c1e" },
});
