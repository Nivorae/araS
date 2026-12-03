import { describe, it, expect } from "vitest";
import {
  normalizeSyncResult,
  OTHER_ACCOUNT_MESSAGE,
  syncFailureMessage,
  transactionIdsOf,
} from "../../../mobile/lib/entitlementSync";

// Only the field transactionIdsOf reads; RevenueCat's real entries carry more.
function info(...storeTransactionIds: (string | undefined)[]) {
  return {
    subscriptionsByProductIdentifier: Object.fromEntries(
      storeTransactionIds.map((id, i) => [`premium_${i}`, { storeTransactionId: id }])
    ),
  } as unknown as Parameters<typeof transactionIdsOf>[0];
}

describe("transactionIdsOf", () => {
  it("sends the purchase's own transaction first, then the subscriptions'", () => {
    expect(transactionIdsOf(info("2000000000000001"), ["2000000000000002"])).toEqual([
      "2000000000000002",
      "2000000000000001",
    ]);
  });

  it("drops duplicates and anything the route would reject", () => {
    // The route accepts decimal StoreKit ids only; one bad id fails the whole call.
    expect(
      transactionIdsOf(info("2000000000000001", "", undefined, "rc_promo_abc"), [
        "2000000000000001",
        null,
        undefined,
        "1".repeat(33),
      ])
    ).toEqual(["2000000000000001"]);
  });

  it("caps the list at the route's limit", () => {
    const ids = Array.from({ length: 12 }, (_, i) => String(3000000000000000 + i));
    expect(transactionIdsOf(info(...ids))).toHaveLength(10);
  });

  it("copes with no customer info at all (restore failed, demo)", () => {
    expect(transactionIdsOf(null)).toEqual([]);
    expect(transactionIdsOf(undefined, ["2000000000000003"])).toEqual(["2000000000000003"]);
  });
});

describe("normalizeSyncResult", () => {
  it("passes a premium verdict through without a reason", () => {
    expect(normalizeSyncResult({ isPremium: true, reason: "OTHER_ACCOUNT" })).toEqual({
      isPremium: true,
    });
  });

  it("keeps a reason the app knows", () => {
    expect(normalizeSyncResult({ isPremium: false, reason: "OTHER_ACCOUNT" })).toEqual({
      isPremium: false,
      reason: "OTHER_ACCOUNT",
    });
    expect(normalizeSyncResult({ isPremium: false, reason: "NO_ACTIVE_SUBSCRIPTION" })).toEqual({
      isPremium: false,
      reason: "NO_ACTIVE_SUBSCRIPTION",
    });
  });

  it("reads a missing, unknown or malformed answer as no verdict", () => {
    for (const body of [null, undefined, "ok", {}, { isPremium: "true" }, { reason: "NEW" }]) {
      expect(normalizeSyncResult(body)).toEqual({ isPremium: false, reason: "UNAVAILABLE" });
    }
  });
});

describe("syncFailureMessage", () => {
  it("names the other account only when the backend said so", () => {
    expect(syncFailureMessage("OTHER_ACCOUNT")).toBe(OTHER_ACCOUNT_MESSAGE);
    expect(syncFailureMessage("NO_ACTIVE_SUBSCRIPTION")).toBe("此 Apple ID 沒有有效的訂閱。");
  });

  it("gives both possible causes when there is no verdict", () => {
    for (const reason of ["UNAVAILABLE", undefined] as const) {
      const message = syncFailureMessage(reason);
      expect(message).toContain("可能沒有有效的訂閱");
      expect(message).toContain("另一個 araS 帳號");
    }
  });
});
