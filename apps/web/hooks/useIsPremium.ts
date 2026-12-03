"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { api } from "../lib/api-client";

// Last known answer per account, shared by every mount: switching tabs shows
// it at once (and revalidates in the background) instead of starting over in
// a loading state during which Premium taps did nothing.
const known = new Map<string, boolean>();
const inFlight = new Map<string, Promise<boolean>>();

function fetchPremium(userId: string): Promise<boolean> {
  let pending = inFlight.get(userId);
  if (!pending) {
    pending = api
      .get<{ isPremium: boolean }>("/entitlements")
      .then((res) => {
        if (!res.success) throw new Error(res.error.message);
        known.set(userId, res.data.isPremium);
        return res.data.isPremium;
      })
      .finally(() => inFlight.delete(userId));
    inFlight.set(userId, pending);
  }
  return pending;
}

/** Test seam: forget every cached answer. */
export function clearPremiumCache(): void {
  known.clear();
  inFlight.clear();
}

export interface PremiumState {
  isPremium: boolean;
  /** No answer yet for this account — a Premium tap should wait, not be dropped. */
  loading: boolean;
  /** The check failed and there is no earlier answer: say so rather than "download the app". */
  error: boolean;
  retry: () => void;
}

/**
 * Web has no in-app purchase path, so this only gates the fast-path UX —
 * non-premium users get promptMobileApp() instead of a paywall (see CLAUDE.md
 * "No web premium/paywall UI"). Server routes enforce premium independently
 * where there is a write. Signed-out guests are never premium and make no
 * request (the route would only answer 401).
 */
export function useIsPremium(): PremiumState {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const account = isLoaded && isSignedIn && userId ? userId : null;
  const [state, setState] = useState(() => ({
    isPremium: account ? (known.get(account) ?? false) : false,
    loading: !isLoaded || (account !== null && !known.has(account)),
    error: false,
  }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isLoaded) return;
    if (!account) {
      setState({ isPremium: false, loading: false, error: false });
      return;
    }
    let active = true;
    const cached = known.get(account);
    setState({ isPremium: cached ?? false, loading: cached === undefined, error: false });
    fetchPremium(account)
      .then((isPremium) => {
        if (active) setState({ isPremium, loading: false, error: false });
      })
      .catch(() => {
        if (!active) return;
        // Keep an earlier answer if there is one; a failed refresh isn't news.
        const last = known.get(account);
        setState({ isPremium: last ?? false, loading: false, error: last === undefined });
      });
    return () => {
      active = false;
    };
  }, [isLoaded, account, attempt]);

  // Loading flips in the same render as the retry, so a Premium tap queued
  // with it (usePremiumGate) waits for the new answer instead of the old error.
  const retry = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: false }));
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, retry };
}
