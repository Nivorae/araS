import {
  APIException,
  Environment,
  Status,
  type StatusResponse,
} from "@apple/app-store-server-library";
import { SubscriptionStatus } from "@prisma/client";
import { deriveAppleAccountToken } from "@repo/shared";
import { apiClientFor, verifierFor } from "@/lib/app-store";
import { entitlementsService } from "@/services/entitlements.service";
import { subscriptionService } from "@/services/subscription.service";

export type SyncReason = "OTHER_ACCOUNT" | "NO_ACTIVE_SUBSCRIPTION" | "UNAVAILABLE";
export interface SyncResult {
  isPremium: boolean;
  reason?: SyncReason;
}

// Apple's "not found" answers: the id belongs to the other environment, or to
// nothing we can see.
const NOT_FOUND = new Set([4040010, 4040005, 4000006]);

async function statusesFor(
  transactionId: string
): Promise<{ environment: Environment; response: StatusResponse } | null> {
  // Production first: real customers. A TestFlight or review purchase lives in
  // Sandbox and answers "not found" there.
  for (const environment of [Environment.PRODUCTION, Environment.SANDBOX]) {
    const client = apiClientFor(environment);
    if (!client) return null;
    try {
      return { environment, response: await client.getAllSubscriptionStatuses(transactionId) };
    } catch (e) {
      const code = e instanceof APIException ? e.apiError : null;
      if (typeof code === "number" && NOT_FOUND.has(code)) continue;
      throw e;
    }
  }
  return null;
}

/**
 * Asks Apple directly about the subscriptions behind the given transaction ids
 * (the app reads them from RevenueCat's CustomerInfo) and records an active one
 * that belongs to this user.
 *
 * Covers what the webhook can't: a subscription whose notification never
 * arrived (Apple stops retrying after a few days, and doesn't resend), which
 * "回復購買" used to be unable to fix, and the gap right after a purchase
 * before Apple's notification lands.
 *
 * Ownership is Apple's appAccountToken — deriveAppleAccountToken(userId) of
 * whoever was signed in when buying — so restoring while signed in to a
 * different araS account doesn't grant it a second premium.
 */
export async function syncEntitlement(
  userId: string,
  transactionIds: string[]
): Promise<SyncResult> {
  if (await entitlementsService.isPremium(userId)) return { isPremium: true };
  if (!apiClientFor(Environment.PRODUCTION) || !verifierFor(Environment.PRODUCTION)) {
    return { isPremium: false, reason: "UNAVAILABLE" };
  }

  const token = deriveAppleAccountToken(userId);
  let otherAccount = false;

  for (const transactionId of transactionIds) {
    let found: Awaited<ReturnType<typeof statusesFor>>;
    try {
      found = await statusesFor(transactionId);
    } catch {
      return { isPremium: false, reason: "UNAVAILABLE" };
    }
    if (!found) continue;

    const verifier = verifierFor(found.environment);
    if (!verifier) return { isPremium: false, reason: "UNAVAILABLE" };

    for (const group of found.response.data ?? []) {
      for (const item of group.lastTransactions ?? []) {
        const live = item.status === Status.ACTIVE || item.status === Status.BILLING_GRACE_PERIOD;
        if (!live || !item.signedTransactionInfo) continue;

        const transaction = await verifier.verifyAndDecodeTransaction(item.signedTransactionInfo);
        if (transaction.appAccountToken !== token) {
          otherAccount = true;
          continue;
        }
        if (!transaction.originalTransactionId || !transaction.productId) continue;

        const inGrace = item.status === Status.BILLING_GRACE_PERIOD;
        const renewal =
          inGrace && item.signedRenewalInfo
            ? await verifier.verifyAndDecodeRenewalInfo(item.signedRenewalInfo)
            : undefined;
        const expiresMs = inGrace
          ? (renewal?.gracePeriodExpiresDate ?? transaction.expiresDate)
          : transaction.expiresDate;
        if (!expiresMs) continue;

        await subscriptionService.upsertFromStatus(
          {
            appleAccountToken: token,
            productId: transaction.productId,
            status: inGrace ? SubscriptionStatus.grace_period : SubscriptionStatus.active,
            expiresAt: new Date(expiresMs),
            environment: found.environment,
            lastSignedAt: new Date(transaction.signedDate ?? Date.now()),
          },
          transaction.originalTransactionId
        );
        if (await entitlementsService.isPremium(userId)) return { isPremium: true };
      }
    }
  }

  return {
    isPremium: false,
    reason: otherAccount ? "OTHER_ACCOUNT" : "NO_ACTIVE_SUBSCRIPTION",
  };
}
