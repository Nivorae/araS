import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createElement } from "react";
import { AppState } from "react-native";
import { useApi } from "@/lib/api";
import {
  ENTITLEMENT_SYNC_PATH,
  SYNC_UNAVAILABLE,
  normalizeSyncResult,
  type EntitlementSyncResult,
} from "@/lib/entitlementSync";
import { isDemoActive, useDemoStore } from "@/store/demoStore";

export interface PremiumState {
  isPremium: boolean;
  /** True only on the very first fetch, before we have any value to show. */
  loading: boolean;
  /**
   * Force a re-fetch of entitlement status, resolving to the freshly read
   * value. Call it at the moments the value legitimately changes within a
   * session: after a purchase completes, after a restore, and when the
   * dev-only toggle flips the simulated subscription.
   *
   * The returned value is what lets a restore report its own outcome — the
   * provider's `isPremium` state won't have re-rendered yet at the call site.
   */
  refresh: () => Promise<boolean>;
  /**
   * Has the backend check these StoreKit transaction ids with Apple and record
   * an active subscription bought by this account (see lib/entitlementSync).
   * Never rejects: a failure, or a backend without the route, resolves to
   * reason UNAVAILABLE, and callers fall back to refresh().
   */
  sync: (transactionIds: string[]) => Promise<EntitlementSyncResult>;
}

const PremiumContext = createContext<PremiumState | null>(null);

// Source of truth is the backend (EntitlementsService), never RevenueCat's
// client-side CustomerInfo — the client can't self-report premium status.
// Fails closed: an unverified client is treated as free, matching the
// authoritative server-side enforcement.
//
// Mounted once at the authenticated layout (app/(app)/_layout.tsx), so the
// entitlement is fetched when the app is entered — before any tab or the entry
// flow — and then cached in this provider, re-read only on explicit refresh()
// and when the app returns from the background. Screens read the ready value
// via useIsPremium() without each one re-confirming on its own mount.
export function PremiumProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const [isPremium, setIsPremium] = useState(false);
  const [loading, setLoading] = useState(true);
  const demoActive = useDemoStore((s) => s.engine !== null);

  const refresh = useCallback(async (): Promise<boolean> => {
    // 示範模式一律當作 Premium，而且不發請求 —— 真實的權限值留在 state 裡不動，
    // 離開示範就直接恢復。
    if (isDemoActive()) return true;
    try {
      const data = await api.get<{ isPremium: boolean }>("/api/entitlements");
      setIsPremium(data.isPremium);
      return data.isPremium;
    } catch {
      // Keep the last known value; fail-closed means the initial false stands
      // if the very first fetch fails. Callers get false for the same reason —
      // an unconfirmed entitlement is not an entitlement.
      return false;
    } finally {
      setLoading(false);
    }
  }, [api]);

  const sync = useCallback(
    async (transactionIds: string[]): Promise<EntitlementSyncResult> => {
      if (isDemoActive()) return { isPremium: true };
      try {
        const result = normalizeSyncResult(
          await api.post<unknown>(ENTITLEMENT_SYNC_PATH, { transactionIds })
        );
        if (result.isPremium) setIsPremium(true);
        return result;
      } catch {
        return SYNC_UNAVAILABLE;
      }
    },
    [api]
  );

  // `api` is referentially stable across renders (see useApi), so this runs
  // exactly once for the lifetime of the authenticated session.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Re-read when the app comes back from the background: Apple's server
  // notification for a purchase can land after the paywall stopped polling, and
  // an Ask to Buy approval arrives whenever the parent gets to it. Without this
  // the user stays "free" until a cold start. Only after a real background —
  // the Face ID sheet or Control Center also bounce through `inactive`, and
  // those shouldn't each cost a request.
  useEffect(() => {
    let wasBackgrounded = false;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        wasBackgrounded = true;
      } else if (next === "active" && wasBackgrounded) {
        wasBackgrounded = false;
        void refresh();
      }
    });
    return () => sub.remove();
  }, [refresh]);

  // Memoized because this provider wraps the whole authenticated Stack: a fresh
  // object literal here re-renders every useIsPremium() consumer on any render of
  // this component, however unrelated.
  const value = useMemo(
    () =>
      demoActive
        ? { isPremium: true, loading: false, refresh, sync }
        : { isPremium, loading, refresh, sync },
    [demoActive, isPremium, loading, refresh, sync]
  );

  return createElement(PremiumContext.Provider, { value }, children);
}

export function useIsPremium(): PremiumState {
  const ctx = useContext(PremiumContext);
  if (!ctx) {
    throw new Error("useIsPremium must be used within a PremiumProvider");
  }
  return ctx;
}
