import { NotificationTypeV2, Subtype } from "@apple/app-store-server-library";
import type {
  JWSRenewalInfoDecodedPayload,
  JWSTransactionDecodedPayload,
  ResponseBodyV2DecodedPayload,
} from "@apple/app-store-server-library";
import { SubscriptionStatus } from "@prisma/client";
import { deriveAppleAccountToken } from "@repo/shared";
import { prisma } from "@/lib/prisma";
import { entitles } from "@/services/entitlements.service";

const DEV_PRODUCT_ID = "dev_test_premium";
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function resolveStatus(
  notificationType: NotificationTypeV2 | string | undefined,
  subtype: Subtype | string | undefined,
  transaction: JWSTransactionDecodedPayload
): SubscriptionStatus {
  if (transaction.revocationDate) return SubscriptionStatus.revoked;

  switch (notificationType) {
    case NotificationTypeV2.SUBSCRIBED:
    case NotificationTypeV2.DID_RENEW:
    case NotificationTypeV2.DID_CHANGE_RENEWAL_PREF:
    case NotificationTypeV2.OFFER_REDEEMED:
    case NotificationTypeV2.RENEWAL_EXTENDED:
    case NotificationTypeV2.RENEWAL_EXTENSION:
      return SubscriptionStatus.active;
    case NotificationTypeV2.DID_FAIL_TO_RENEW:
      return subtype === Subtype.GRACE_PERIOD
        ? SubscriptionStatus.grace_period
        : SubscriptionStatus.expired;
    case NotificationTypeV2.EXPIRED:
    case NotificationTypeV2.GRACE_PERIOD_EXPIRED:
      return SubscriptionStatus.expired;
    case NotificationTypeV2.REFUND:
    case NotificationTypeV2.REVOKE:
      return SubscriptionStatus.revoked;
    default:
      // DID_CHANGE_RENEWAL_STATUS, PRICE_INCREASE, CONSUMPTION_REQUEST, TEST,
      // etc. don't themselves change entitlement — fall back to expiresDate.
      return transaction.expiresDate && transaction.expiresDate > Date.now()
        ? SubscriptionStatus.active
        : SubscriptionStatus.expired;
  }
}

// Everything a verified Apple source (a notification, or a status lookup)
// says about one subscription.
export interface VerifiedSubscription {
  appleAccountToken: string;
  productId: string;
  status: SubscriptionStatus;
  expiresAt: Date;
  environment: string;
  // When Apple signed the data. Apple doesn't deliver in order, so older data
  // must never overwrite newer.
  lastSignedAt: Date;
}

export class SubscriptionService {
  // `transaction.appAccountToken` is `deriveAppleAccountToken(clerkUserId)`
  // (see @repo/shared) — set by the mobile purchase flow, not the raw Clerk
  // userId. Notifications without it (e.g. purchases made before that was
  // wired up) can't be attributed to a user and are skipped.
  //
  // Apple doesn't deliver notifications in order (and retries failures), so a
  // late DID_RENEW could otherwise reactivate a subscription a newer REFUND had
  // revoked. Each write records the notification's signedDate and only applies
  // over an older one.
  async upsertFromNotification(
    decoded: ResponseBodyV2DecodedPayload,
    transaction: JWSTransactionDecodedPayload,
    renewalInfo?: JWSRenewalInfoDecodedPayload
  ): Promise<void> {
    const { appAccountToken, originalTransactionId, productId } = transaction;
    if (!appAccountToken || !originalTransactionId || !productId) {
      return;
    }

    const status = resolveStatus(decoded.notificationType, decoded.subtype, transaction);
    // In a billing grace period the transaction has already expired; access
    // runs until the renewal info's grace end. Using expiresDate here made
    // isPremium() false for the whole grace period.
    const expiresMs =
      status === SubscriptionStatus.grace_period
        ? (renewalInfo?.gracePeriodExpiresDate ?? transaction.expiresDate)
        : transaction.expiresDate;

    await this.apply(
      {
        appleAccountToken: appAccountToken,
        productId,
        status,
        expiresAt: new Date(expiresMs ?? Date.now()),
        environment: decoded.data?.environment ?? "Production",
        lastSignedAt: new Date(decoded.signedDate ?? Date.now()),
      },
      originalTransactionId
    );
  }

  // Status read straight from the App Store Server API (restore, or right after
  // a purchase, before Apple's notification arrives). Same rules as a
  // notification.
  async upsertFromStatus(
    fields: VerifiedSubscription,
    originalTransactionId: string
  ): Promise<void> {
    await this.apply(fields, originalTransactionId);
  }

  private async apply(fields: VerifiedSubscription, originalTransactionId: string): Promise<void> {
    const signedAt = fields.lastSignedAt;
    const isOlderThanThis = { OR: [{ lastSignedAt: null }, { lastSignedAt: { lt: signedAt } }] };

    // The usual case: this subscription already has a row.
    const { count } = await prisma.subscription.updateMany({
      where: { originalTransactionId, ...isOlderThanThis },
      data: fields,
    });
    if (count > 0) return;
    if (await prisma.subscription.findUnique({ where: { originalTransactionId } })) {
      return; // a newer notification for it was already applied
    }

    // First data for this subscription. appleAccountToken is unique, so a row
    // may already hold it under another originalTransactionId — a dev row, or
    // one written before this purchase. Apple-verified data replaces it unless
    // that row has seen newer data…
    const tokenRow = await prisma.subscription.findUnique({
      where: { appleAccountToken: fields.appleAccountToken },
    });
    if (tokenRow) {
      if (tokenRow.lastSignedAt && tokenRow.lastSignedAt >= signedAt) return;
      // …or it is a live Production subscription and this is a Sandbox one: a
      // paying user who also buys in a TestFlight build would otherwise lose
      // premium when the sandbox subscription lapses after a few accelerated
      // renewals, until their next real renewal.
      if (
        fields.environment === "Sandbox" &&
        tokenRow.environment === "Production" &&
        entitles(tokenRow)
      ) {
        return;
      }
      await prisma.subscription.update({
        where: { id: tokenRow.id },
        data: { ...fields, originalTransactionId },
      });
      return;
    }

    await prisma.subscription.create({ data: { ...fields, originalTransactionId } });
  }

  // Dev-only escape hatch: lets a developer flip their OWN Subscription row
  // without a real Apple purchase, so premium-gated behavior (paywall, the
  // 20-entry free cap, insurance restrictions) can be exercised end-to-end
  // from Expo Go, where apps/mobile/lib/purchases.ts no-ops (no real IAP
  // possible). Callers are responsible for gating this to non-production.
  //
  // CAUTION: DATABASE_URL is a single shared Supabase instance (see
  // CLAUDE.md). Running this against your own account while it holds a real
  // webhook-written subscription will overwrite it (active=true) or
  // deleteMany it (active=false). It self-heals on the next real Apple
  // notification (keyed by originalTransactionId, which the update branch
  // preserves), but prefer a throwaway account or a separate dev DB.
  async setDevStatus(userId: string, active: boolean): Promise<void> {
    const appleAccountToken = deriveAppleAccountToken(userId);

    if (active) {
      await prisma.subscription.upsert({
        where: { appleAccountToken },
        create: {
          appleAccountToken,
          productId: DEV_PRODUCT_ID,
          status: SubscriptionStatus.active,
          expiresAt: new Date(Date.now() + ONE_YEAR_MS),
          originalTransactionId: `dev-${userId}`,
          environment: "Sandbox",
        },
        update: {
          productId: DEV_PRODUCT_ID,
          status: SubscriptionStatus.active,
          expiresAt: new Date(Date.now() + ONE_YEAR_MS),
          environment: "Sandbox",
        },
      });
    } else {
      // deleteMany (not delete) — no-throw if the row never existed, matching
      // this codebase's ownership-scoped delete convention (see CLAUDE.md).
      await prisma.subscription.deleteMany({ where: { appleAccountToken } });
    }
  }
}

export const subscriptionService = new SubscriptionService();
