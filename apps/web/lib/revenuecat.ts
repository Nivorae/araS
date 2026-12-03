import { fetchWithTimeout } from "@/lib/fetch-with-timeout";

const TIMEOUT_MS = 4000;

/**
 * Deletes the user's RevenueCat customer (purchase history plus app and device
 * metadata) when their account is deleted. The app logs in to RevenueCat with
 * deriveAppleAccountToken(userId), so that is the app user id here.
 *
 * Needs REVENUECAT_SECRET_API_KEY (RevenueCat → Project settings → API keys →
 * a secret key). Without it this does nothing. Best-effort like the OAuth
 * revoke: account deletion is an App Store requirement and must not fail
 * because RevenueCat is down. Returns whether the customer is gone.
 */
export async function deleteRevenueCatCustomer(appUserId: string): Promise<boolean> {
  const key = process.env.REVENUECAT_SECRET_API_KEY?.trim();
  if (!key) return false;
  try {
    const res = await fetchWithTimeout(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${key}` } },
      TIMEOUT_MS
    );
    // 404: never had a RevenueCat customer (e.g. web-only user) — nothing to delete.
    const gone = res.ok || res.status === 404;
    if (!gone)
      console.warn(JSON.stringify({ type: "revenuecat_delete", ok: false, status: res.status }));
    return gone;
  } catch (e) {
    console.warn(
      JSON.stringify({
        type: "revenuecat_delete",
        ok: false,
        detail: e instanceof Error ? e.message : String(e),
      })
    );
    return false;
  }
}
