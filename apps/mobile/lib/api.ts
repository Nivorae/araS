import { useAuth } from "@clerk/clerk-expo";
import { useMemo, useRef } from "react";
import type { ApiResponse } from "@repo/shared";
import { createDemoApi } from "@/lib/demo/demoApi";
import { useDemoStore } from "@/store/demoStore";

const BASE_URL = process.env.EXPO_PUBLIC_API_URL;

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type GetToken = (options?: { template?: string }) => Promise<string | null>;

// A request that gets no answer is given up on instead of hanging until iOS
// times the socket out (~60-75 s) behind a spinner. Writes get longer: they do
// more work server-side, and abandoning one that would have landed invites a
// duplicate retry.
const READ_TIMEOUT_MS = 15_000;
const WRITE_TIMEOUT_MS = 30_000;

const NETWORK_MESSAGE = "網路連線中斷，請稍後再試";

// fetch rejects with a raw `TypeError: Network request failed` when the
// connection never completes — no server response, no HTTP status. The common
// cause on iOS is the OS suspending the socket the moment the app is
// backgrounded mid-request; an aborted (timed-out) request and a token refresh
// that fails offline land here too. All are a typed NETWORK ApiError (status 0)
// so callers can classify them (`code === "NETWORK"`). The message is
// user-facing Chinese, not the raw English "Network request failed": several
// screens surface `error.message` directly (inline text or Alert), so making it
// friendly here fixes all of them at the source.
const networkError = () => new ApiError("NETWORK", NETWORK_MESSAGE, 0);

// The server answered, but not with JSON — e.g. Vercel's HTML 502/504 page. A
// real outage, so it is not labelled as the user's connection.
const serverError = (status: number) =>
  new ApiError("SERVER", `伺服器暫時無法回應（HTTP ${status}）`, status);

// The backend's rate limiter answers 429 with code RATE_LIMITED; a 429 from the
// platform in front of it can carry any body (or none). Both read the same.
const rateLimitedError = () => new ApiError("RATE_LIMITED", "操作太頻繁，請稍後再試", 429);

function requireBaseUrl(): string {
  if (!BASE_URL) {
    throw new ApiError(
      "CONFIG",
      "EXPO_PUBLIC_API_URL is not set. Copy .env.example to .env and set your LAN IP.",
      0
    );
  }
  return BASE_URL;
}

// Fetches with the session token and a timeout, then hands the response to
// `read` while the timeout still applies. Network failures, aborts and a failed
// token fetch all become NETWORK; a body that isn't JSON becomes SERVER.
async function send<T>(
  getToken: GetToken,
  path: string,
  init: RequestInit | undefined,
  read: (res: Response) => Promise<T>
): Promise<T> {
  const url = `${requireBaseUrl()}${path}`;
  let token: string | null;
  try {
    token = await getToken();
  } catch {
    throw networkError();
  }

  const method = init?.method ?? "GET";
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    method === "GET" ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS
  );
  try {
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...init?.headers,
        },
      });
    } catch {
      throw networkError();
    }
    if (res.status === 429) throw rateLimitedError();
    try {
      return await read(res);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (controller.signal.aborted) throw networkError();
      throw serverError(res.status);
    }
  } finally {
    clearTimeout(timer);
  }
}

// Wraps fetch against the existing Next.js API (apps/web). Every call attaches
// the Clerk session token as `Authorization: Bearer <token>`, which the backend
// `auth()` validates networklessly — no backend changes required.
function request<T>(getToken: GetToken, path: string, init?: RequestInit): Promise<T> {
  return send(getToken, path, init, async (res) => {
    const body = (await res.json()) as ApiResponse<T> | null;
    if (body?.success) return body.data;
    // Valid JSON that isn't our error envelope (a proxy's own error body) is the
    // same outage as an HTML error page.
    if (!body?.error?.code) throw serverError(res.status);
    if (body.error.code === "RATE_LIMITED") throw rateLimitedError();
    throw new ApiError(body.error.code, body.error.message, res.status);
  });
}

// For endpoints that return plain JSON (not ApiResponse envelope), e.g. /api/stocks/*
function rawRequest<T>(getToken: GetToken, path: string): Promise<T> {
  return send(getToken, path, undefined, async (res) => {
    if (!res.ok) throw new ApiError("HTTP", `伺服器回應錯誤（HTTP ${res.status}）`, res.status);
    return (await res.json()) as T;
  });
}

export function createApi(getToken: GetToken) {
  return {
    get: <T>(path: string) => request<T>(getToken, path),
    post: <T>(path: string, data: unknown) =>
      request<T>(getToken, path, { method: "POST", body: JSON.stringify(data) }),
    put: <T>(path: string, data: unknown) =>
      request<T>(getToken, path, { method: "PUT", body: JSON.stringify(data) }),
    patch: <T>(path: string, data: unknown) =>
      request<T>(getToken, path, { method: "PATCH", body: JSON.stringify(data) }),
    delete: <T>(path: string) => request<T>(getToken, path, { method: "DELETE" }),
    rawGet: <T>(path: string) => rawRequest<T>(getToken, path),
  };
}

export type Api = ReturnType<typeof createApi>;

// Hook for components: gives an api client bound to the current session token.
export function useApi(): Api {
  // Clerk's getToken is a new function identity on every render (it isn't
  // memoized upstream). Reading it through a ref lets the returned `api` object
  // stay referentially stable across renders — otherwise every useCallback that
  // depends on `api` (directly, or via useFinanceActions) recreates every
  // render, which turns useFocusEffect into an infinite fetch/render loop (see
  // apps/mobile/app/(app)/entry/[id].tsx).
  const { getToken } = useAuth();
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  const real = useMemo(() => createApi((options) => getTokenRef.current(options)), []);
  // 示範模式：同一個介面，但資料來自記憶體裡的引擎。兩種狀態各自是穩定的參考，
  // 只有進出示範那一刻才換 —— 上面那段「api 不能每次 render 換新」的理由照樣成立。
  const engine = useDemoStore((s) => s.engine);
  return useMemo(
    () =>
      engine
        ? createDemoApi(
            engine,
            real,
            (code, message, status) => new ApiError(code, message, status)
          )
        : real,
    [engine, real]
  );
}
