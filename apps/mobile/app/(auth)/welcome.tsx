import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { HelpCircle } from "lucide-react-native";
import { useOAuth } from "@/hooks/useOAuth";
import { useAppleAuth } from "@/hooks/useAppleAuth";
import { useResponsive } from "@/hooks/useResponsive";
import { FloatingCardsBackground } from "@/components/FloatingCardsBackground";
import { OnboardingSheet } from "@/components/OnboardingSheet";
import iconPng from "../../assets/icon.png";

// ─── OAuth provider icons ───────────────────────────────────────────────────────

function AppleIcon() {
  return (
    <Svg width={18} height={22} viewBox="0 0 24 24">
      <Path
        fill="#ffffff"
        d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.51 4.09l-.02-.01M12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25"
      />
    </Svg>
  );
}

function GoogleIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <Path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <Path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <Path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </Svg>
  );
}

function LineIcon() {
  return (
    <View style={styles.lineIcon}>
      <Text style={styles.lineIconText}>L</Text>
    </View>
  );
}

// ─── OAuth pill button ──────────────────────────────────────────────────────────

function OAuthPill({
  variant,
  icon,
  label,
  loading,
  disabled,
  onPress,
}: {
  variant: "apple" | "google" | "line";
  icon: React.ReactNode;
  label: string;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  // Google is a white pill with dark text; Apple and LINE are dark pills with
  // white text.
  const textColor = variant === "google" ? "#1c1c1e" : "#ffffff";
  const variantStyle =
    variant === "apple"
      ? styles.oauthApple
      : variant === "line"
        ? styles.oauthLine
        : styles.oauthGoogle;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      // Named even while the spinner replaces the text.
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
      style={({ pressed }) => [
        styles.oauthPill,
        variantStyle,
        { opacity: loading ? 0.7 : disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <>
          {icon}
          <Text style={[styles.oauthText, { color: textColor }]} maxFontSizeMultiplier={1.5}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

// ─── Screen ─────────────────────────────────────────────────────────────────────

export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { height, isTablet } = useResponsive();
  const { start, busy } = useOAuth();
  const { start: startApple, busy: appleBusy } = useAppleAuth();
  const [error, setError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  const anyBusy = busy !== null || appleBusy;

  // A failed sign-in only shows red text under the buttons; VoiceOver users
  // would never hear it.
  useEffect(() => {
    if (error) AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  return (
    <View style={styles.root}>
      {/* Background depth cards */}
      <FloatingCardsBackground />

      {/* 「這是什麼？」—— 三步說明。刻意是使用者主動打開的入口，不是首次啟動
          就擋在前面的引導流程：這一頁本身就該是第一個畫面。 */}
      <Pressable
        onPress={() => setShowGuide(true)}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="這是什麼"
        style={[styles.helpBtn, { top: insets.top + 12 }]}
      >
        <HelpCircle size={20} color="#6b7280" />
      </Pressable>

      {/* One column instead of two absolutely placed layers, which ran into
          each other once larger text sizes grew the buttons upward. */}
      <View style={[styles.column, { paddingTop: insets.top, paddingBottom: insets.bottom + 36 }]}>
        {/* Holds the logo where it always sat (48% down) and is the first thing
            to give way when the buttons need the room. */}
        <View style={{ height: Math.max(0, height * 0.48 - 96 - insets.top), flexShrink: 1 }} />

        {/* Center: icon + title + subtitle */}
        <View style={styles.center}>
          <Image source={iconPng} style={[styles.icon, isTablet && styles.iconTablet]} />
          <Text style={[styles.title, isTablet && styles.titleTablet]} maxFontSizeMultiplier={1.3}>
            araS
          </Text>
          <Text
            style={[styles.subtitle, isTablet && styles.subtitleTablet]}
            maxFontSizeMultiplier={1.3}
          >
            個人資產管理工具
          </Text>
        </View>

        <View style={styles.filler} />

        {/* Bottom: OAuth login (no separate sign-in / sign-up screens) */}
        <View style={styles.buttons}>
          {/* Apple is native and iOS-only; on Android it has no native flow. */}
          {Platform.OS === "ios" ? (
            <OAuthPill
              variant="apple"
              icon={<AppleIcon />}
              label="以 Apple 繼續"
              loading={appleBusy}
              disabled={anyBusy}
              onPress={() => startApple(setError)}
            />
          ) : null}
          <OAuthPill
            variant="google"
            icon={<GoogleIcon />}
            label="以 Google 繼續"
            loading={busy === "oauth_google"}
            disabled={anyBusy}
            onPress={() => start("oauth_google", setError)}
          />
          <OAuthPill
            variant="line"
            icon={<LineIcon />}
            label="以 LINE 繼續"
            loading={busy === "oauth_line"}
            disabled={anyBusy}
            onPress={() => start("oauth_line", setError)}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      </View>

      <OnboardingSheet visible={showGuide} onClose={() => setShowGuide(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f7f7fa", overflow: "hidden" },

  // 右上角的說明入口。zIndex 要壓過背景卡片，否則點不到。
  helpBtn: {
    position: "absolute",
    right: 20,
    zIndex: 20,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.72)",
  },

  // Above the background cards; the help button (zIndex 20) stays above it.
  column: { flex: 1, zIndex: 10 },
  // Center block
  center: { alignItems: "center", flexShrink: 0 },
  filler: { flex: 1, minHeight: 16 },
  icon: {
    width: 96,
    height: 96,
    borderRadius: 22,
    shadowColor: "#374254",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 8,
  },
  iconTablet: { width: 124, height: 124, borderRadius: 28 },
  title: {
    marginTop: 12,
    fontSize: 24,
    fontWeight: "700",
    fontStyle: "italic",
    color: "#4b5563",
    textAlign: "center",
  },
  titleTablet: { fontSize: 30 },
  subtitle: {
    fontSize: 16,
    fontWeight: "700",
    fontStyle: "italic",
    color: "#4b5563",
    textAlign: "center",
  },

  subtitleTablet: { fontSize: 19 },

  // Buttons
  buttons: {
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 24,
  },
  oauthPill: {
    minWidth: 240,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 100,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 5,
  },
  oauthApple: { backgroundColor: "#000000" },
  oauthGoogle: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.08)",
  },
  oauthLine: { backgroundColor: "#06C755" },
  oauthText: { fontSize: 15, fontWeight: "600" },
  error: { color: "#ff3b30", fontSize: 13, textAlign: "center", marginTop: 4 },

  lineIcon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  lineIconText: { fontSize: 12, fontWeight: "800", color: "#06C755" },
});
