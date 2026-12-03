import { NextResponse } from "next/server";

// Per-user (per-IP when signed out) request budgets for /api/*, enforced in
// middleware. Sign-up is open, so auth() alone doesn't stop one scripted free
// account from draining the Finnhub key, getting the shared hnd1 IP throttled
// by Yahoo, or burning the Vercel allowance for everyone.
//
// Counting is a fixed window. With Upstash Redis configured (Vercel's Upstash
// integration sets KV_REST_API_URL / KV_REST_API_TOKEN; a plain Upstash database
// gives UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) the count is shared
// by every instance. Without it each instance counts on its own: a weaker
// limit, but it can only under-count, never block someone who is within budget.
// Any Redis failure also falls back to that — a limiter outage must not take
// the API down with it.

export interface RateLimitPolicy {
  name: string;
  limit: number;
  windowMs: number;
}

const MINUTE = 60_000;

export const POLICIES = {
  // Unauthenticated and touches the database.
  health: { name: "health", limit: 30, windowMs: MINUTE },
  // Calls Apple on every request.
  entitlementSync: { name: "entitlement-sync", limit: 10, windowMs: MINUTE },
  // Each uncached symbol costs several upstream calls (Yahoo, Finnhub, CoinGecko).
  // A portfolio of a few dozen holdings refreshes well inside this.
  market: { name: "market", limit: 180, windowMs: MINUTE },
  // Every write adds rows (history, transactions) that later reads have to scan.
  write: { name: "write", limit: 60, windowMs: MINUTE },
  read: { name: "read", limit: 300, windowMs: MINUTE },
} satisfies Record<string, RateLimitPolicy>;

const MARKET_PREFIXES = [
  "/api/stocks",
  "/api/quotes",
  "/api/exchange-rate",
  "/api/cathaylife-rates",
  "/api/funds",
];

export function policyFor(pathname: string, method: string): RateLimitPolicy | null {
  if (!pathname.startsWith("/api/")) return null;
  // Apple's servers; their retries must never be refused.
  if (pathname.startsWith("/api/webhooks/")) return null;
  if (pathname === "/api/health") return POLICIES.health;
  if (pathname === "/api/entitlements/sync") return POLICIES.entitlementSync;
  if (MARKET_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return POLICIES.market;
  }
  return method === "GET" || method === "HEAD" ? POLICIES.read : POLICIES.write;
}

export function clientIp(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

// ── In-memory fallback ──────────────────────────────────────────────────────
const MAX_MEMORY_KEYS = 10_000;
const memory = new Map<string, number>();

function countInMemory(key: string): number {
  if (memory.size >= MAX_MEMORY_KEYS) {
    const now = Date.now();
    for (const k of memory.keys()) {
      // Keys end with their window's end time; drop the finished ones.
      if (Number(k.slice(k.lastIndexOf(":") + 1)) <= now) memory.delete(k);
    }
    if (memory.size >= MAX_MEMORY_KEYS) memory.clear();
  }
  const count = (memory.get(key) ?? 0) + 1;
  memory.set(key, count);
  return count;
}

// ── Upstash Redis (REST) ────────────────────────────────────────────────────
const REDIS_TIMEOUT_MS = 800;

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function countInRedis(
  config: { url: string; token: string },
  key: string,
  ttlMs: number
): Promise<number> {
  const res = await fetch(`${config.url}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify([
      ["INCR", key],
      ["PEXPIRE", key, String(ttlMs)],
    ]),
    signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Upstash responded ${res.status}`);
  const [incr] = (await res.json()) as [{ result?: unknown; error?: string }];
  if (typeof incr?.result !== "number") throw new Error(incr?.error ?? "Unexpected Upstash reply");
  return incr.result;
}

export async function hit(identity: string, policy: RateLimitPolicy): Promise<RateLimitResult> {
  const now = Date.now();
  const windowEnd = (Math.floor(now / policy.windowMs) + 1) * policy.windowMs;
  const key = `rl:${policy.name}:${identity}:${windowEnd}`;
  const retryAfterSec = Math.max(1, Math.ceil((windowEnd - now) / 1000));

  let count: number;
  const redis = redisConfig();
  try {
    count = redis ? await countInRedis(redis, key, windowEnd - now + 1000) : countInMemory(key);
  } catch {
    count = countInMemory(key);
  }
  return { allowed: count <= policy.limit, retryAfterSec };
}

// Same envelope as lib/api-response.ts — not imported from there because that
// module pulls Prisma and Sentry, which don't belong in the middleware bundle.
export function rateLimitedResponse(retryAfterSec: number): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: { code: "RATE_LIMITED", message: "操作太頻繁，請稍後再試" },
      timestamp: new Date().toISOString(),
    },
    { status: 429, headers: { "Retry-After": String(retryAfterSec) } }
  );
}

/** Tests only. */
export function resetRateLimitMemory(): void {
  memory.clear();
}
