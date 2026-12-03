import type { CustomerInfo } from "react-native-purchases";

/**
 * POST /api/entitlements/sync — the backend asks Apple directly about the
 * subscriptions behind these StoreKit transaction ids and records an active one
 * that was bought by this araS account. It is what lets 回復購買 recover a
 * subscription whose App Store server notification never reached us, and what
 * turns premium on right after a purchase instead of waiting for that
 * notification.
 */
export const ENTITLEMENT_SYNC_PATH = "/api/entitlements/sync";

export type EntitlementSyncReason = "OTHER_ACCOUNT" | "NO_ACTIVE_SUBSCRIPTION" | "UNAVAILABLE";

export interface EntitlementSyncResult {
  isPremium: boolean;
  /** Why it isn't premium. UNAVAILABLE = no verdict (server or Apple unreachable, older backend). */
  reason?: EntitlementSyncReason;
}

/** What a failed or unanswered sync counts as: no verdict either way. */
export const SYNC_UNAVAILABLE: EntitlementSyncResult = { isPremium: false, reason: "UNAVAILABLE" };

// Mirrors the route's schema: StoreKit ids are decimal strings, at most 10.
const TRANSACTION_ID = /^\d{1,32}$/;
const MAX_TRANSACTION_IDS = 10;

/**
 * The StoreKit transaction ids to send: every subscription's
 * `storeTransactionId` from RevenueCat's CustomerInfo, plus any ids the caller
 * already holds (the transaction a purchase just returned). Deduped, capped.
 */
export function transactionIdsOf(
  info: Pick<CustomerInfo, "subscriptionsByProductIdentifier"> | null | undefined,
  extra: (string | null | undefined)[] = []
): string[] {
  const ids = new Set<string>();
  const candidates = [
    ...extra,
    ...Object.values(info?.subscriptionsByProductIdentifier ?? {}).map(
      (sub) => sub?.storeTransactionId
    ),
  ];
  for (const id of candidates) {
    if (typeof id === "string" && TRANSACTION_ID.test(id)) ids.add(id);
  }
  return [...ids].slice(0, MAX_TRANSACTION_IDS);
}

const KNOWN_REASONS = new Set<string>(["OTHER_ACCOUNT", "NO_ACTIVE_SUBSCRIPTION", "UNAVAILABLE"]);

/** The route's answer, with a missing or unknown reason read as UNAVAILABLE. */
export function normalizeSyncResult(data: unknown): EntitlementSyncResult {
  const body = data as { isPremium?: unknown; reason?: unknown } | null;
  if (body?.isPremium === true) return { isPremium: true };
  const reason =
    typeof body?.reason === "string" && KNOWN_REASONS.has(body.reason)
      ? (body.reason as EntitlementSyncReason)
      : "UNAVAILABLE";
  return { isPremium: false, reason };
}

export const OTHER_ACCOUNT_MESSAGE = "這個訂閱是用另一個 araS 帳號購買的，請登入當時購買的帳號。";
const NO_SUBSCRIPTION_MESSAGE = "此 Apple ID 沒有有效的訂閱。";
// No verdict: say both things it can be, plus that trying later may help.
const UNKNOWN_CAUSE_MESSAGE =
  "此 Apple ID 可能沒有有效的訂閱，或訂閱是用另一個 araS 帳號購買的（請登入當時購買的帳號）。若確定已用這個帳號訂閱，請稍後再試。";

/** The text for a sync that didn't make this account premium. */
export function syncFailureMessage(reason: EntitlementSyncReason | undefined): string {
  if (reason === "OTHER_ACCOUNT") return OTHER_ACCOUNT_MESSAGE;
  if (reason === "NO_ACTIVE_SUBSCRIPTION") return NO_SUBSCRIPTION_MESSAGE;
  return UNKNOWN_CAUSE_MESSAGE;
}
