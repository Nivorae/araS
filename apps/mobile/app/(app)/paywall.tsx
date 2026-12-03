import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useAuth } from "@clerk/clerk-expo";
import { Check, X } from "lucide-react-native";
import Purchases, {
  INTRO_ELIGIBILITY_STATUS,
  PURCHASES_ERROR_CODE,
  type PurchasesPackage,
} from "react-native-purchases";
import { FREE_ENTRY_LIMIT } from "@repo/shared";
import {
  SUBSCRIPTIONS_SUPPORTED,
  ensurePurchasesUser,
  isPurchasesConfigured,
} from "@/lib/purchases";
import {
  OTHER_ACCOUNT_MESSAGE,
  syncFailureMessage,
  transactionIdsOf,
  type EntitlementSyncResult,
} from "@/lib/entitlementSync";
import { introOfferText } from "@/lib/introOffer";
import { enterDemo } from "@/lib/demo/session";
import { useIsPremium } from "@/hooks/useIsPremium";
import { FloatingCardsBackground } from "@/components/FloatingCardsBackground";
import { useResponsive } from "@/hooks/useResponsive";
import { ANALYTICS_EVENTS, toPaywallSource, track } from "@/lib/analytics";

const PREMIUM_FEATURES = [
  `資產／負債無限新增（免費版上限 ${FREE_ENTRY_LIMIT} 筆）`,
  // Only adding a policy is gated (insurance.service.ts create). Viewing,
  // editing and deleting stay free, so a lapsed subscriber keeps control of
  // what they already entered — the copy used to promise all three as premium.
  "新增保單，整理保障內容與保費",
  "資產配置分析，掌握資產分佈與風險",
] as const;

// RevenueCat's PACKAGE_TYPE is a string enum ("ANNUAL", "MONTHLY", …) — reading
// it as a plain string key sidesteps importing the enum just for a lookup.
const PACKAGE_LABELS: Record<string, string> = {
  LIFETIME: "買斷",
  ANNUAL: "年繳",
  SIX_MONTH: "半年繳",
  THREE_MONTH: "季繳",
  TWO_MONTH: "雙月繳",
  MONTHLY: "月繳",
  WEEKLY: "週繳",
};
// How each plan's regular price recurs, for the intro-offer line.
const PACKAGE_RENEWAL: Record<string, string> = {
  ANNUAL: "每年",
  SIX_MONTH: "每半年",
  THREE_MONTH: "每季",
  TWO_MONTH: "每兩個月",
  MONTHLY: "每月",
  WEEKLY: "每週",
};
const isAnnual = (pkg: PurchasesPackage) => String(pkg.packageType) === "ANNUAL";

// Common view model for a selectable plan — real RevenueCat packages and the
// preview placeholders below both render through this shape.
interface PlanOption {
  id: string;
  label: string;
  priceString: string;
  bestValue: boolean;
  /** Free-trial / intro-price terms, only when this Apple ID can still get them. */
  introText?: string | null;
}

// Shown only when RevenueCat is genuinely unconfigured (Expo Go, where the
// native store module doesn't exist), so the full paywall UI can be seen and
// tested instead of a dead-end message. NOT used in a configured production
// build — there we never show placeholder prices, even if offerings fail to
// load. Real purchases can't run in this environment; the CTA explains that.
const PREVIEW_PLANS: PlanOption[] = [
  { id: "preview_annual", label: "年繳", priceString: "NT$300 / 年", bestValue: true },
  { id: "preview_monthly", label: "月繳", priceString: "NT$30 / 月", bestValue: false },
];

// The canonical domain, not ara-s-web.vercel.app: that host serves the same
// pages but is the API host too, so it can't simply redirect. Both serve the
// same AASA, which keeps these paths out of the app's universal links.
const PRIVACY_URL = "https://arasasset.com/privacy";
const TERMS_URL = "https://arasasset.com/terms";
const SUPPORT_URL = "https://arasasset.com/support";

// Apple guideline 3.1.2 requires auto-renewable subscription paywalls to state
// that the subscription renews automatically and how to cancel, next to the
// purchase action.
const RENEWAL_DISCLOSURE =
  "訂閱會自動續訂，除非在當期結束前至少 24 小時關閉自動續訂。續訂費用將於當期結束前 24 小時內向你的 Apple ID 收取。你可隨時於 App Store 帳戶設定管理或取消訂閱。";

// 購買後重讀權限的間隔：0、1、3、7、15、30 秒各讀一次。
const ACTIVATION_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;
// 第二次重讀（約 3 秒）還沒開通，就再請後端跟 Apple 核對一次。
const RESYNC_AFTER_POLL = 2;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 購買完成後，等後端把這筆訂閱記上去。
 *
 * 先請後端拿這筆交易直接跟 Apple 核對（sync），通常當場就開通。核對不成
 * （後端或 Apple 暫時連不上、舊版後端沒有這支 API）就退回原本的做法：等
 * Apple 的 App Store Server Notification —— 那則通知（加上 webhook 冷啟動）
 * 常常比 StoreKit 的完成畫面晚一點到，所以退避重讀約 30 秒，中途再核對一次。
 * refresh() 失敗時回 false，等同「還沒開通」，照樣繼續讀。
 *
 * 訂閱屬於另一個 araS 帳號（OTHER_ACCOUNT）時不必再等：等多久都不會開通到
 * 這個帳號。
 */
async function waitForPremium(
  sync: () => Promise<EntitlementSyncResult>,
  refresh: () => Promise<boolean>
): Promise<EntitlementSyncResult> {
  let result = await sync();
  if (result.isPremium || result.reason === "OTHER_ACCOUNT") return result;
  if (await refresh()) return { isPremium: true };
  for (const [i, ms] of ACTIVATION_RETRY_DELAYS_MS.entries()) {
    await sleep(ms);
    if (await refresh()) return { isPremium: true };
    if (i + 1 === RESYNC_AFTER_POLL) {
      result = await sync();
      if (result.isPremium || result.reason === "OTHER_ACCOUNT") return result;
    }
  }
  return result;
}

// Intro terms only for products this Apple ID can still get them on. RevenueCat
// advises showing the regular price when eligibility is unknown rather than
// promising a trial StoreKit then won't give.
async function introEligibleProducts(pkgs: PurchasesPackage[]): Promise<Set<string>> {
  const ids = pkgs.filter((p) => p.product.introPrice).map((p) => p.product.identifier);
  if (ids.length === 0) return new Set();
  try {
    const eligibility = await Purchases.checkTrialOrIntroductoryPriceEligibility(ids);
    return new Set(
      ids.filter(
        (id) =>
          eligibility[id]?.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE
      )
    );
  } catch {
    return new Set();
  }
}

export default function PaywallScreen() {
  const { isTablet, contentWidth } = useResponsive();
  const router = useRouter();
  // 每個 router.push("/paywall") 都會帶 ?source=…（見 PAYWALL_SOURCES）。
  // 沒帶或帶了不認得的值一律收斂成 "unknown"，事件不會因此漏掉。
  const { source } = useLocalSearchParams<{ source?: string }>();
  const { isPremium, refresh, sync } = useIsPremium();
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [introEligible, setIntroEligible] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(true);
  // 方案「載入失敗」（多半是網路）和「真的沒有上架的方案」要分開說：前者可以重試。
  const [offeringsError, setOfferingsError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  // 付款已完成、正在等後端開通權限（見 waitForPremium）。
  const [activating, setActivating] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // RevenueCat's native module doesn't exist in Expo Go, so no real offerings
  // load there. In that case we show preview plans instead of a dead-end
  // message, and the CTA explains purchases only work in a real build.
  //
  // Gated on SUBSCRIPTIONS_SUPPORTED so this stays an Expo-Go affordance. On
  // Android the SDK is unconfigured for a different reason — there is nothing
  // to sell — and preview plans there would be placeholder prices shown to
  // real users in a store build.
  const previewMode = SUBSCRIPTIONS_SUPPORTED && !isPurchasesConfigured();
  const { userId } = useAuth();

  // RevenueCat must name the signed-in account before anything is bought or
  // restored — otherwise, after an account switch on this device, the purchase
  // is credited to the previous account. Refuse rather than misattribute.
  const confirmPurchasesUser = useCallback(async () => {
    if (userId && (await ensurePurchasesUser(userId))) return true;
    Alert.alert("帳號同步中", "無法確認目前登入的帳號，請稍後再試一次。");
    return false;
  }, [userId]);

  // paywall_viewed：這個畫面 mount 就等於它顯示在使用者眼前（expo-router 的
  // Stack 是 push 才 mount）。空依賴陣列 = 一次 push 只送一次，回上一頁再進來
  // 是新的 mount、也就是新的一次曝光，這正是我們要算的。
  useEffect(() => {
    track(ANALYTICS_EVENTS.PAYWALL_VIEWED, { trigger_source: toPaywallSource(source) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadOfferings = useCallback(() => {
    if (!isPurchasesConfigured()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setOfferingsError(false);
    Purchases.getOfferings()
      .then((offerings) => {
        const available = offerings.current?.availablePackages ?? [];
        setPackages(available);
        void introEligibleProducts(available).then(setIntroEligible);
      })
      .catch(() => {
        setPackages([]);
        setOfferingsError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadOfferings();
  }, [loadOfferings]);

  // Real offerings when RevenueCat provides them; otherwise the preview plans,
  // but only when genuinely unconfigured — never placeholder prices in a
  // configured production build whose offerings merely failed to load.
  const plans = useMemo<PlanOption[]>(() => {
    if (packages.length > 0) {
      return packages.map((pkg) => ({
        id: pkg.identifier,
        label: PACKAGE_LABELS[String(pkg.packageType)] ?? pkg.product.title,
        priceString: pkg.product.priceString,
        bestValue: isAnnual(pkg),
        introText:
          pkg.product.introPrice && introEligible.has(pkg.product.identifier)
            ? introOfferText(
                pkg.product.introPrice,
                pkg.product.priceString,
                PACKAGE_RENEWAL[String(pkg.packageType)] ?? ""
              )
            : null,
      }));
    }
    return previewMode ? PREVIEW_PLANS : [];
  }, [packages, previewMode, introEligible]);

  // Default to the best-value plan once plans are known, if nothing's picked.
  useEffect(() => {
    if (plans.length === 0 || selectedId) return;
    const best = plans.find((p) => p.bestValue);
    setSelectedId((best ?? plans[0]!).id);
  }, [plans, selectedId]);

  const handlePurchase = useCallback(async () => {
    const pkgForPlan = packages.find((p) => p.identifier === selectedId);
    // 方案名稱用 RevenueCat 的 packageType（"ANNUAL"／"MONTHLY"…），不用畫面上
    // 的中文標籤：後台的漏斗不該因為改文案而斷掉。preview 模式沒有真的
    // package，就退回選取的 id。
    const plan = pkgForPlan ? String(pkgForPlan.packageType) : (selectedId ?? "unknown");
    // 「不論後續成功與否」—— 所以放在最前面，preview 模式與稍後的取消都算。
    track(ANALYTICS_EVENTS.SUBSCRIBE_CLICKED, { plan });

    // Preview mode has no real package to buy (Expo Go / unconfigured store).
    if (previewMode) {
      Alert.alert(
        "測試環境無法購買",
        "Expo Go 無法完成實際購買。請於正式版（TestFlight／App Store）購買，或用「設定 → 模擬升級」測試 Premium 功能。"
      );
      return;
    }
    const pkg = pkgForPlan;
    if (!pkg) return;
    setPurchasing(true);
    try {
      if (!(await confirmPurchasesUser())) return;
      const { customerInfo, transaction } = await Purchases.purchasePackage(pkg);
      // 是不是試用期：看 RevenueCat 回傳的 entitlement periodType。這裡只用來
      // 分析，權限判定仍然只認後端（下面的 sync／refresh）。
      const isTrial = Object.values(customerInfo?.entitlements?.active ?? {}).some(
        (entitlement) => String(entitlement.periodType) === "TRIAL"
      );
      track(ANALYTICS_EVENTS.SUBSCRIBE_SUCCESS, { plan, is_trial: isTrial });
      // Re-check entitlement now rather than at the next launch — otherwise the
      // just-upgraded user still reads as free. Only claim success once the
      // backend agrees (see waitForPremium).
      setActivating(true);
      const ids = transactionIdsOf(customerInfo, [transaction?.transactionIdentifier]);
      const result = await waitForPremium(() => sync(ids), refresh);
      if (result.isPremium) {
        Alert.alert("完成", "感謝訂閱！");
      } else if (result.reason === "OTHER_ACCOUNT") {
        // 這個 Apple ID 原本就有訂閱，是在別的 araS 帳號下買的：StoreKit 沒有
        // 重複收費，但也開通不到現在這個帳號。
        Alert.alert("無法開通", OTHER_ACCOUNT_MESSAGE);
      } else {
        // 錢已經付了，只是後端還沒確認：不能說「完成」，也不是失敗。之後回到
        // App 時 PremiumProvider 會再讀一次。
        Alert.alert("感謝訂閱", "購買完成，權限開通可能需要幾分鐘");
      }
    } catch (e) {
      const err = e as { code?: PURCHASES_ERROR_CODE; message?: string };
      if (err.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
        // 使用者自己取消，不用說什麼。
      } else if (err.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
        // 「詢問購買」（家人共享的孩子帳號）或需要額外確認的付款：還沒失敗，
        // 核准後 Apple 會通知後端，下次回到 App 時（PremiumProvider）就會讀到。
        Alert.alert("購買處理中", "等待核准，核准後會自動開通");
      } else if (
        err.code === PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR ||
        err.code === PURCHASES_ERROR_CODE.RECEIPT_ALREADY_IN_USE_ERROR
      ) {
        // 這個 Apple ID 已經擁有這個方案，或它的收據在 RevenueCat 歸另一個 app
        // user（= 另一個 araS 帳號）：都不是單純的購買失敗。請後端直接跟 Apple
        // 核對，是這個帳號買的就開通。
        setActivating(true);
        const info = await Purchases.getCustomerInfo().catch(() => null);
        const result = await sync(transactionIdsOf(info));
        if ((await refresh()) || result.isPremium) {
          Alert.alert("已開通", "你的 Premium 權限已恢復。");
        } else {
          Alert.alert(
            "無法確認訂閱",
            result.reason === "OTHER_ACCOUNT"
              ? OTHER_ACCOUNT_MESSAGE
              : "此 Apple ID 的訂閱無法確認屬於這個帳號。若是用另一個 araS 帳號購買的，請登入當時購買的帳號；否則請稍後按「回復購買」。"
          );
        }
      } else {
        Alert.alert("購買失敗", err.message ?? "請稍後再試");
      }
    } finally {
      setActivating(false);
      setPurchasing(false);
    }
  }, [previewMode, packages, selectedId, refresh, sync, confirmPurchasesUser]);

  // Apple guideline 3.1.1 requires a distinct, user-initiated Restore control
  // for any restorable IAP — restoring silently on launch is explicitly not
  // accepted. 1.2 was rejected for its absence.
  //
  // In practice a returning user rarely needs it: the backend keys entitlement
  // off deriveAppleAccountToken(clerkUserId), so signing in on a new device
  // already reads as premium without restoring anything. It matters when the
  // App Store has a subscription our own records don't — its server
  // notification never reached us (Apple doesn't resend those), or it was
  // bought while signed in to a different araS account.
  //
  // restorePurchases() only re-syncs receipts with RevenueCat; nothing in it
  // reaches our backend. The sync call after it does: the backend checks those
  // transactions with Apple, records a subscription bought by this account, and
  // says which of the two cases it is when it can't.
  const handleRestore = useCallback(async () => {
    if (previewMode) {
      Alert.alert(
        "測試環境無法回復購買",
        "Expo Go 無法連接 App Store。請於正式版（TestFlight／App Store）操作。"
      );
      return;
    }
    setRestoring(true);
    try {
      if (!(await confirmPurchasesUser())) return;
      let info: Awaited<ReturnType<typeof Purchases.restorePurchases>> | null = null;
      let receiptElsewhere = false;
      try {
        info = await Purchases.restorePurchases();
      } catch (e) {
        // RevenueCat keeps this Apple ID's receipt with the app user that made
        // it — app user ids come from araS accounts, so another araS account.
        // Still ask the backend: this account may have a subscription of its own.
        if ((e as { code?: string }).code !== PURCHASES_ERROR_CODE.RECEIPT_ALREADY_IN_USE_ERROR) {
          throw e;
        }
        receiptElsewhere = true;
      }
      const synced = await sync(transactionIdsOf(info));
      // Entitlement is decided by our backend, never by RevenueCat's
      // client-side CustomerInfo. refresh() also covers a backend that predates
      // the sync route.
      const restored = (await refresh()) || synced.isPremium;
      Alert.alert(
        restored ? "已回復購買" : "找不到可回復的購買",
        restored
          ? "你的 Premium 權限已恢復。"
          : syncFailureMessage(receiptElsewhere ? "OTHER_ACCOUNT" : synced.reason)
      );
    } catch (e) {
      const err = e as { message?: string };
      Alert.alert("回復失敗", err.message ?? "請稍後再試");
    } finally {
      setRestoring(false);
    }
  }, [previewMode, refresh, sync, confirmPurchasesUser]);

  return (
    <View style={s.root}>
      {/* 深色底：狀態列白字。離開付費牆（卸載）就回到 root 的黑字。 */}
      <StatusBar style="light" />
      <FloatingCardsBackground />
      <View style={s.overlay} pointerEvents="none" />

      <SafeAreaView edges={["top", "bottom"]} style={s.safe}>
        {/* Top hero — just the title/subtitle, floating over the background. */}
        <View style={s.top}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            style={s.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="關閉"
          >
            <X size={18} color="#ffffff" />
          </Pressable>
          <View style={s.hero}>
            <Text style={s.title}>升級 Premium</Text>
            <Text style={s.subtitle}>解鎖完整功能，體驗無限可能</Text>
          </View>
        </View>

        {/* Bottom sheet — plans, feature list, CTA, footer links. */}
        <View style={s.bottom}>
          <ScrollView
            style={s.scroll}
            contentContainerStyle={[
              s.content,
              isTablet && { width: contentWidth, alignSelf: "center" },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {/* Always visible — what upgrading gets you, regardless of premium/
                loading/offering state. This must never be conditional on
                !isPremium: a premium tester (or anyone re-visiting after
                purchasing) should still be able to see what the plan includes. */}
            <Text style={s.includedLabel}>升級後即可解鎖</Text>
            <View style={s.features}>
              {PREMIUM_FEATURES.map((feature) => (
                <View key={feature} style={s.featureRow}>
                  <Check size={16} color="#ffffff" />
                  <Text style={s.featureText}>{feature}</Text>
                </View>
              ))}
            </View>

            {loading ? (
              <ActivityIndicator style={s.loading} color="#ffffff" />
            ) : isPremium ? (
              <View style={s.messageCard}>
                <Check size={20} color="#ffffff" />
                <Text style={s.messageText}>你已是 Premium 會員</Text>
              </View>
            ) : plans.length > 0 ? (
              <>
                <View style={s.packageGroup}>
                  {plans.map((plan) => {
                    const selected = plan.id === selectedId;
                    return (
                      <Pressable
                        key={plan.id}
                        onPress={() => setSelectedId(plan.id)}
                        style={[s.packageRow, selected && s.packageRowSelected]}
                      >
                        <View style={[s.radio, selected && s.radioSelected]}>
                          {selected ? <View style={s.radioDot} /> : null}
                        </View>
                        <View style={s.packageInfo}>
                          <Text style={s.packageTitle}>{plan.label}</Text>
                          <Text style={s.packagePrice}>{plan.priceString}</Text>
                          {plan.introText ? (
                            <Text style={s.packageIntro}>{plan.introText}</Text>
                          ) : null}
                        </View>
                        {plan.bestValue ? (
                          <View style={s.badge}>
                            <Text style={s.badgeText}>最划算</Text>
                          </View>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
                {previewMode ? (
                  <Text style={s.previewNote}>預覽模式：實際方案與價格以正式版為準</Text>
                ) : null}
              </>
            ) : offeringsError ? (
              // 連不上商店不等於方案沒上架 —— 說「敬請期待」會讓人直接放棄。
              <View style={s.messageCard}>
                <Text style={s.messageText}>無法載入方案</Text>
                <Pressable
                  onPress={loadOfferings}
                  hitSlop={8}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.retryBtn, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <Text style={s.retryText}>重試</Text>
                </Pressable>
              </View>
            ) : (
              <View style={s.messageCard}>
                <Text style={s.messageText}>
                  {SUBSCRIPTIONS_SUPPORTED
                    ? "訂閱方案尚未上架，敬請期待。"
                    : "此版本尚未開放訂閱功能，敬請期待。"}
                </Text>
              </View>
            )}

            {!isPremium && !loading && plans.length > 0 ? (
              <Pressable
                onPress={handlePurchase}
                disabled={purchasing || !selectedId}
                style={({ pressed }) => [
                  s.ctaBtn,
                  { opacity: purchasing || !selectedId ? 0.6 : pressed ? 0.85 : 1 },
                ]}
              >
                {activating ? (
                  <View style={s.ctaBusy}>
                    <ActivityIndicator size="small" color="#1c1c1e" />
                    <Text style={s.ctaText}>開通中…</Text>
                  </View>
                ) : purchasing ? (
                  <ActivityIndicator size="small" color="#1c1c1e" />
                ) : (
                  <Text style={s.ctaText}>取得完整權限</Text>
                )}
              </Pressable>
            ) : null}

            {/* 先試再買：用內建的示範資料把 Premium 功能實際走一遍。不受
                plans.length 影響 —— 方案載不出來時這顆反而更該在。沒有商店的
                平台不顯示：示範完也買不到。 */}
            {!isPremium && !loading && SUBSCRIPTIONS_SUPPORTED ? (
              <Pressable
                onPress={() => enterDemo(toPaywallSource(source))}
                hitSlop={8}
                style={({ pressed }) => [s.demoBtn, { opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={s.demoText}>先用示範資料體驗</Text>
              </Pressable>
            ) : null}

            {/* Apple guideline 3.1.1: a distinct, user-initiated Restore
                control. Deliberately NOT gated on plans.length — if the
                offering fails to load (as it did while the Paid Apps agreement
                was unsigned) the buy button disappears, and gating Restore the
                same way would hide it exactly when a subscriber most needs it,
                and from the reviewer who checks it is there.

                It IS gated on SUBSCRIPTIONS_SUPPORTED, though: where no store
                exists there is nothing to restore, and Purchases.restorePurchases()
                would throw on an unconfigured SDK. */}
            {!isPremium && !loading && SUBSCRIPTIONS_SUPPORTED ? (
              <Pressable
                onPress={handleRestore}
                disabled={restoring}
                hitSlop={8}
                style={({ pressed }) => [
                  s.restoreBtn,
                  { opacity: restoring ? 0.6 : pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={s.restoreText}>{restoring ? "回復中…" : "回復購買"}</Text>
              </Pressable>
            ) : null}

            {/* Apple guideline 3.1.2: auto-renewal terms must be shown on the
                paywall itself, near the purchase action. */}
            {!isPremium && !loading && plans.length > 0 ? (
              <Text style={s.disclosure}>{RENEWAL_DISCLOSURE}</Text>
            ) : null}
          </ScrollView>

          {/* Pinned to the very bottom of the page, outside the scroll area. */}
          <View style={s.privacyRow}>
            <Pressable onPress={() => Linking.openURL(TERMS_URL)} hitSlop={8}>
              <Text style={s.footerLink}>使用條款</Text>
            </Pressable>
            <Text style={s.footerDot}>·</Text>
            <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} hitSlop={8}>
              <Text style={s.footerLink}>隱私權政策</Text>
            </Pressable>
            <Text style={s.footerDot}>·</Text>
            <Pressable onPress={() => Linking.openURL(SUPPORT_URL)} hitSlop={8}>
              <Text style={s.footerLink}>支援</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0e1424", overflow: "hidden" },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(8,10,18,0.78)" },
  safe: { flex: 1 },

  // Top hero — kept compact so the bottom sheet has room to fit its content
  // without scrolling.
  top: {
    flex: 0.26,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  closeBtn: {
    position: "absolute",
    top: 4,
    right: 16,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },

  // Bottom sheet — holds everything else; enlarged so content fits unscrolled.
  // Near-opaque on purpose: at 0.55 the decorative background cards showed
  // through the sheet and their labels collided with the plan rows, which on an
  // iPad-sized screen reads as a rendering fault (an App Review screenshot
  // caught exactly that). Keep it high enough that no background text is
  // legible behind the plans.
  bottom: {
    flex: 0.74,
    backgroundColor: "rgba(20,22,34,0.94)",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
  // Without this, the ScrollView has no bounded height inside the flex:0.6
  // sheet — its content (feature list, CTA button) overflows past what
  // `bottom`'s overflow:hidden shows, instead of scrolling into view.
  scroll: { flex: 1 },
  // maxWidth keeps the plan rows and CTA at phone proportions on an iPad —
  // stretched edge to edge across an 11" screen a single radio row is absurdly
  // wide, and reviewers do test on iPad.
  content: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 32,
    gap: 14,
  },

  hero: { alignItems: "center", gap: 6 },
  title: { fontSize: 24, fontWeight: "800", color: "#ffffff", textAlign: "center" },
  subtitle: { fontSize: 14, color: "rgba(255,255,255,0.68)", textAlign: "center" },

  loading: { marginTop: 24 },

  messageCard: {
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: "center",
    gap: 8,
  },
  messageText: { fontSize: 15, color: "rgba(255,255,255,0.85)", textAlign: "center" },

  previewNote: {
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    textAlign: "center",
    marginTop: 2,
  },

  disclosure: {
    fontSize: 11,
    lineHeight: 16,
    color: "rgba(255,255,255,0.45)",
    textAlign: "center",
    marginTop: 4,
  },

  packageGroup: {
    backgroundColor: "rgba(255,255,255,0.06)",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    padding: 8,
    gap: 8,
  },
  packageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "transparent",
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  packageRowSelected: {
    borderColor: "rgba(255,255,255,0.85)",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  radioSelected: { borderColor: "#ffffff" },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#ffffff" },
  packageInfo: { flex: 1, gap: 2 },
  packageTitle: { fontSize: 16, fontWeight: "700", color: "#ffffff" },
  packagePrice: { fontSize: 13, color: "rgba(255,255,255,0.6)" },
  packageIntro: { fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.85)" },
  badge: {
    backgroundColor: "#ff2d78",
    borderRadius: 100,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  badgeText: { fontSize: 11, fontWeight: "700", color: "#ffffff" },

  includedLabel: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: "rgba(255,255,255,0.55)",
    marginTop: 8,
  },
  features: { gap: 12 },
  featureRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  featureText: { flex: 1, fontSize: 14, color: "rgba(255,255,255,0.9)" },

  ctaBtn: {
    marginTop: 8,
    backgroundColor: "#ffffff",
    borderRadius: 100,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: { fontSize: 16, fontWeight: "700", color: "#1c1c1e" },
  ctaBusy: { flexDirection: "row", alignItems: "center", gap: 8 },

  retryBtn: {
    marginTop: 4,
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
  },
  retryText: { fontSize: 14, fontWeight: "600", color: "#ffffff" },

  demoBtn: {
    alignItems: "center",
    paddingVertical: 13,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
  },
  demoText: { fontSize: 15, fontWeight: "600", color: "#ffffff" },

  restoreBtn: { alignSelf: "center", marginTop: 12, paddingVertical: 6, paddingHorizontal: 12 },
  restoreText: {
    fontSize: 14,
    fontWeight: "600",
    color: "rgba(255,255,255,0.85)",
    textDecorationLine: "underline",
  },

  privacyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
  },
  footerLink: { fontSize: 12, color: "rgba(255,255,255,0.55)" },
  footerDot: { fontSize: 12, color: "rgba(255,255,255,0.35)" },
});
