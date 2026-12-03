"use client";
import { useAuth } from "@clerk/nextjs";
import { useEffect } from "react";
import { useFinanceStore } from "@/store/useFinanceStore";
import { createAccountChangeTracker } from "@/lib/accountChange";
import { clearCachedFetch } from "@/hooks/useCachedFetch";
import { setUnauthorizedHandler } from "@/lib/api-client";

/**
 * Drop everything cached for the current account. The store and fetch caches
 * are module-level and outlive sign-out, so the next account (or guest) on
 * this browser would otherwise first render the previous account's data.
 */
export function clearAccountData() {
  useFinanceStore.getState().reset();
  clearCachedFetch();
}

/** Clear account data and the service worker's market-data cache, then sign out. */
export async function signOutAndClear(signOut: () => Promise<unknown>) {
  clearAccountData();
  // Cached quote URLs name the tickers the user holds.
  if (typeof caches !== "undefined") void caches.delete("public-data").catch(() => {});
  try {
    await signOut();
  } catch (e) {
    // Still signed in: load the data back rather than leave an empty screen.
    void useFinanceStore.getState().fetchAll(true, { force: true });
    throw e;
  }
}

// Module scope, not per mount: signing out navigates away from (finance) and
// unmounts this provider before Clerk reports the signed-out state, so a
// per-instance tracker never saw the change and the next mount started fresh.
const trackAccount = createAccountChangeTracker(clearAccountData);

export function FinanceDataProvider() {
  const { isLoaded, isSignedIn, userId, signOut } = useAuth();
  const fetchAll = useFinanceStore((s) => s.fetchAll);

  useEffect(() => {
    if (!isLoaded) return;
    trackAccount(userId ?? null);
    fetchAll(!!isSignedIn);
  }, [isLoaded, isSignedIn, userId, fetchAll]);

  // A 401 while Clerk still reports a session means it was revoked or expired
  // server-side: every request would keep failing, so sign out and send the
  // user to sign in again, back to this page afterwards. Once per session —
  // the requests already in flight fail the same way.
  useEffect(() => {
    if (!isSignedIn) return;
    let handled = false;
    setUnauthorizedHandler(() => {
      if (handled) return;
      handled = true;
      const back = window.location.pathname + window.location.search;
      void signOutAndClear(() =>
        signOut({ redirectUrl: `/sign-in?redirect_url=${encodeURIComponent(back)}` })
      ).catch(() => {});
    });
    return () => setUnauthorizedHandler(null);
  }, [isSignedIn, signOut]);

  return null;
}
