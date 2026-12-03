import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { useIsFocused } from "expo-router/react-navigation";
import { useResponsive } from "@/hooks/useResponsive";
import { useReduceMotion } from "@/hooks/useReduceMotion";

// Mirrors apps/web/app/(app)/welcome/page.tsx: each card "breathes" (scale oscillation
// by depth) and enters with a staggered scale-pop. Outer transform = enter,
// inner = breathe, so the final scale is enter × breathe (same as the web's
// nested DOM animations). Extracted so any screen can drop in the same
// decorative background (currently: the auth welcome screen and the paywall).

type Depth = "near" | "mid" | "far";

const DEPTH_SCALE: Record<Depth, { min: number; max: number }> = {
  near: { min: 1, max: 1.08 },
  mid: { min: 0.93, max: 1.02 },
  far: { min: 0.82, max: 0.91 },
};

interface CardConfig {
  name: string;
  color: string;
  textColor: string;
  value: string;
  depth: Depth;
  opacity: number;
  /**
   * Vertical position as a share of the stage height rather than a pixel
   * offset. The composition was laid out against a ~844pt phone; as a
   * percentage the same spread covers a taller iPad screen instead of
   * crowding into its top half.
   */
  topPct: number;
  left?: number;
  right?: number;
  durationMs: number;
}

const CARDS: CardConfig[] = [
  {
    name: "投資",
    color: "#66788E",
    textColor: "#ffffff",
    value: "$82,500",
    depth: "near",
    opacity: 1,
    topPct: 7.7,
    right: -30,
    durationMs: 3800,
  },
  {
    name: "負債",
    color: "#C7C7D4",
    textColor: "#1c1c1e",
    value: "$320,000",
    depth: "far",
    opacity: 0.55,
    topPct: 13.6,
    left: 32,
    durationMs: 5200,
  },
  {
    name: "流動資金",
    color: "#0e1424",
    textColor: "#ffffff",
    value: "$540,000",
    depth: "mid",
    opacity: 0.78,
    topPct: 33.8,
    left: -28,
    durationMs: 4500,
  },
  {
    name: "固定資產",
    color: "#374254",
    textColor: "#ffffff",
    value: "$200,000",
    depth: "far",
    opacity: 0.55,
    topPct: 43.6,
    right: -12,
    durationMs: 6100,
  },
  {
    name: "應收款",
    color: "#FFFFFF",
    textColor: "#1c1c1e",
    value: "$15,000",
    depth: "near",
    opacity: 1,
    topPct: 58.1,
    left: 38,
    durationMs: 4200,
  },
];

const ENTER_DELAYS = [40, 160, 280, 400, 520];

function FloatingCard({
  card,
  index,
  size,
  animate,
}: {
  card: CardConfig;
  index: number;
  size: number;
  animate: boolean;
}) {
  const enter = useRef(new Animated.Value(0)).current; // 0 → 1, scale-pop on mount
  const breathe = useRef(new Animated.Value(0)).current; // 0 ↔ 1 looping

  useEffect(() => {
    if (!animate) {
      // Still: fully entered, at rest.
      enter.setValue(1);
      breathe.setValue(0);
      return;
    }
    const half = card.durationMs / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration: half,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: half,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    const seq = Animated.sequence([
      Animated.delay(ENTER_DELAYS[index] ?? 0),
      // cubic-bezier(0.34,1.56,0.64,1) overshoot ≈ a lively spring
      Animated.spring(enter, {
        toValue: 1,
        useNativeDriver: true,
        friction: 5,
        tension: 90,
      }),
    ]);
    seq.start(() => loop.start());
    return () => {
      seq.stop();
      loop.stop();
    };
  }, [card.durationMs, index, enter, breathe, animate]);

  const { min, max } = DEPTH_SCALE[card.depth];
  const enterScale = enter.interpolate({
    inputRange: [0, 0.7, 1],
    outputRange: [0.55, 1.06, 1],
  });
  const breatheScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [min, max] });
  const scale = Animated.multiply(enterScale, breatheScale);
  const enterOpacity = enter.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0, 1, 1],
    extrapolate: "clamp",
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.cardWrap,
        {
          width: size,
          height: size,
          top: `${card.topPct}%`,
          ...(card.left !== undefined ? { left: card.left } : {}),
          ...(card.right !== undefined ? { right: card.right } : {}),
          opacity: enterOpacity,
          transform: [{ scale }],
        },
      ]}
    >
      <View
        style={[
          styles.card,
          { width: size, height: size, backgroundColor: card.color, opacity: card.opacity },
        ]}
      >
        <Text style={[styles.cardName, { color: card.textColor }]}>{card.name}</Text>
        <Text style={[styles.cardValue, { color: card.textColor }]}>{card.value}</Text>
      </View>
    </Animated.View>
  );
}

interface FloatingCardsBackgroundProps {
  /**
   * False draws the cards still. For screens that mostly cover them (the
   * paywall's overlay and sheet), where five endless loops cost GPU time for an
   * effect nobody sees.
   */
  animated?: boolean;
}

export function FloatingCardsBackground({ animated = true }: FloatingCardsBackgroundProps = {}) {
  const { isTablet, width } = useResponsive();
  const reduceMotion = useReduceMotion();
  // The loops would otherwise keep running under whatever screen is pushed on
  // top of this one.
  const isFocused = useIsFocused();
  const animate = animated && isFocused && !reduceMotion;
  // A centred stage keeps the composition at phone proportions, so on an iPad
  // the cards frame the logo instead of splaying out to the far edges of a
  // 768–1366pt screen. The cards' left/right offsets are relative to it.
  const stageWidth = Math.min(width, isTablet ? 600 : 430);
  const cardSize = isTablet ? 172 : 136;

  // Purely decorative: pointerEvents only blocks touches, VoiceOver would still
  // read every fake balance ("投資 $82,500"…) before the real buttons.
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.stage, { width: stageWidth, marginLeft: -stageWidth / 2 }]}
    >
      {CARDS.map((card, i) => (
        <FloatingCard key={card.name} card={card} index={i} size={cardSize} animate={animate} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: "absolute",
    top: 0,
    bottom: 0,
    // Centred with the left/-marginLeft pair rather than alignSelf, which
    // Yoga does not apply reliably to absolutely-positioned children.
    left: "50%",
  },
  cardWrap: { position: "absolute" },
  card: {
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 6,
  },
  cardName: {
    fontSize: 18,
    fontWeight: "600",
    letterSpacing: 0.3,
    width: "100%",
    textAlign: "center",
  },
  cardValue: {
    fontSize: 18,
    fontWeight: "700",
    width: "100%",
    textAlign: "center",
  },
});
