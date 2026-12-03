"use client";

import { useCallback, useEffect, useState } from "react";
import type { PremiumState } from "./useIsPremium";

export const PREMIUM_CHECK_FAILED = "無法確認 Premium 訂閱狀態，要重新確認嗎？";

interface GatedAction {
  onPremium: () => void;
  onFree: () => void;
}

type PremiumStatus = Pick<PremiumState, "isPremium" | "loading"> &
  Partial<Pick<PremiumState, "error" | "retry">>;

/**
 * Runs a Premium-only action once the entitlement check can answer for it.
 * A tap made while the check is loading used to be dropped; now it waits
 * (`waiting` is true meanwhile, for a spinner) and runs when the answer lands.
 * Free accounts get `onFree`. A failed check offers to try again instead of
 * telling a paying user to download the app.
 */
export function usePremiumGate({ isPremium, loading, error, retry }: PremiumStatus) {
  const [queued, setQueued] = useState<GatedAction | null>(null);

  const settle = useCallback(
    (action: GatedAction) => {
      if (isPremium) action.onPremium();
      else if (error) {
        if (window.confirm(PREMIUM_CHECK_FAILED)) {
          retry?.();
          setQueued(action);
        }
      } else action.onFree();
    },
    [isPremium, error, retry]
  );

  useEffect(() => {
    if (!queued || loading) return;
    setQueued(null);
    settle(queued);
  }, [queued, loading, settle]);

  const run = (onPremium: () => void, onFree: () => void) => {
    const action = { onPremium, onFree };
    if (loading) setQueued(action);
    else settle(action);
  };

  return { run, waiting: queued !== null };
}
