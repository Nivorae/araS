import type { ApiResponse } from "@repo/shared";

const API_BASE = "/api";

export const NETWORK_ERROR_MESSAGE = "網路連線中斷，請稍後再試";
export const RATE_LIMITED_MESSAGE = "操作太頻繁，請稍後再試";
const SIGN_IN_REQUIRED_MESSAGE = "請先登入後再試";
const NOT_FOUND_MESSAGE = "資料不存在或已被刪除";
const SERVER_ERROR_MESSAGE = "伺服器暫時無法回應，請稍後再試";
const GENERIC_ERROR_MESSAGE = "發生錯誤，請稍後再試";

// Route messages are a mix of zh-TW (validation, limits) and English developer
// text ("Authentication required", "Entry not found"); only the former is
// written for users.
const CJK = /[㐀-鿿]/;

/** A failed API call. `message` is always zh-TW text that is safe to show. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The zh-TW text for an API failure, from its envelope code, HTTP status and server message. */
export function apiErrorMessage(
  code: string | undefined,
  status: number | undefined,
  serverMessage: string | undefined,
  fallback = GENERIC_ERROR_MESSAGE
): string {
  if (code === "RATE_LIMITED" || status === 429) return RATE_LIMITED_MESSAGE;
  if (code === "UNAUTHORIZED" || status === 401) return SIGN_IN_REQUIRED_MESSAGE;
  if (code === "NETWORK_ERROR") return NETWORK_ERROR_MESSAGE;
  if (serverMessage && CJK.test(serverMessage)) return serverMessage;
  if (code === "NOT_FOUND" || status === 404) return NOT_FOUND_MESSAGE;
  if (status !== undefined && status >= 500) return SERVER_ERROR_MESSAGE;
  return fallback;
}

/** The text to show for anything a `catch` received — never a raw parser or English message. */
export function errorMessage(e: unknown, fallback = GENERIC_ERROR_MESSAGE): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && CJK.test(e.message)) return e.message;
  return fallback;
}

let unauthorizedHandler: (() => void) | null = null;

/**
 * Registered by FinanceDataProvider while signed in: a 401 then means the
 * session is gone server-side, and the user has to sign in again.
 */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/**
 * The parsed JSON body, or null when there is none — an HTML error page from a
 * proxy, an empty 502, a truncated body. Never throws.
 */
export async function readJsonBody(res: Response): Promise<unknown> {
  const type = res.headers?.get?.("content-type") ?? "";
  if (type && !type.includes("json")) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** For the market-data proxies, which answer with bare JSON: null unless it's a 2xx JSON body. */
export async function readJsonIfOk(res: Response): Promise<unknown> {
  if (res.ok === false) return null;
  return readJsonBody(res);
}

interface Envelope {
  success?: unknown;
  data?: unknown;
  error?: { code?: string; message?: string };
}

function toEnvelope<T>(res: Response, body: unknown, fallback?: string): ApiResponse<T> {
  if (res.status === 401) unauthorizedHandler?.();
  const env = (body && typeof body === "object" ? body : {}) as Envelope;
  if (env.success === true) return body as ApiResponse<T>;
  const code = env.error?.code ?? (res.status ? `HTTP_${res.status}` : "UNKNOWN");
  return {
    success: false,
    error: { code, message: apiErrorMessage(code, res.status, env.error?.message, fallback) },
    timestamp: new Date().toISOString(),
  };
}

/** A /api response's `data`, or an ApiError carrying the envelope code and zh-TW text. */
export async function readApiResponse<T>(res: Response, fallback?: string): Promise<T> {
  const env = toEnvelope<T>(res, await readJsonBody(res), fallback);
  if (env.success) return env.data;
  throw new ApiError(env.error.message, env.error.code, res.status ?? 0);
}

/** `fetch` + `readApiResponse`; a request that never got through is an ApiError too. */
export async function apiRequest<T>(
  url: string,
  init?: RequestInit,
  fallback?: string
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError(NETWORK_ERROR_MESSAGE, "NETWORK_ERROR", 0);
  }
  return readApiResponse<T>(res, fallback);
}

class ApiClient {
  private async request<T>(path: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    const url = `${API_BASE}${path}`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...((options.headers as Record<string, string>) ?? {}),
    };
    let response: Response;
    try {
      response = await fetch(url, { ...options, headers });
    } catch {
      return {
        success: false,
        error: { code: "NETWORK_ERROR", message: NETWORK_ERROR_MESSAGE },
        timestamp: new Date().toISOString(),
      };
    }
    return toEnvelope<T>(response, await readJsonBody(response));
  }

  async get<T>(path: string): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: "GET" });
  }

  async post<T>(path: string, body: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: "POST", body: JSON.stringify(body) });
  }

  async put<T>(path: string, body: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: "PUT", body: JSON.stringify(body) });
  }

  async patch<T>(path: string, body: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: "PATCH", body: JSON.stringify(body) });
  }

  async delete<T>(path: string): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: "DELETE" });
  }
}

export const api = new ApiClient();
