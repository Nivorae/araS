import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hit, policyFor, POLICIES, resetRateLimitMemory } from "../../lib/rate-limit";

describe("policyFor", () => {
  it.each([
    ["/api/health", "GET", POLICIES.health],
    ["/api/entitlements/sync", "POST", POLICIES.entitlementSync],
    ["/api/stocks/price", "GET", POLICIES.market],
    ["/api/quotes/AAPL", "GET", POLICIES.market],
    ["/api/funds/search", "GET", POLICIES.market],
    ["/api/exchange-rate", "GET", POLICIES.market],
    ["/api/entries", "GET", POLICIES.read],
    ["/api/entries", "POST", POLICIES.write],
    ["/api/entries/abc", "DELETE", POLICIES.write],
  ])("%s %s → its budget", (path, method, policy) => {
    expect(policyFor(path, method)).toBe(policy);
  });

  it("leaves webhooks and non-API paths alone", () => {
    expect(policyFor("/api/webhooks/app-store-notifications", "POST")).toBeNull();
    expect(policyFor("/assets", "GET")).toBeNull();
    // A prefix match must not swallow a different route that merely starts alike.
    expect(policyFor("/api/stocksfoo", "GET")).toBe(POLICIES.read);
  });
});

describe("hit", () => {
  const policy = { name: "test", limit: 2, windowMs: 60_000 };

  beforeEach(() => {
    resetRateLimitMemory();
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("counts in memory when Redis isn't configured", async () => {
    expect((await hit("u:1", policy)).allowed).toBe(true);
    expect((await hit("u:1", policy)).allowed).toBe(true);
    const third = await hit("u:1", policy);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });

  it("uses the shared Redis count when configured", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify([{ result: 3 }, { result: 1 }])));
    vi.stubGlobal("fetch", fetchMock);

    expect((await hit("u:1", policy)).allowed).toBe(false);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://redis.example/pipeline");
    expect(JSON.parse(init.body)[0]).toEqual(["INCR", expect.stringContaining("rl:test:u:1:")]);
  });

  it("falls back to memory when Redis fails, so an outage doesn't block anyone", async () => {
    vi.stubEnv("KV_REST_API_URL", "https://redis.example");
    vi.stubEnv("KV_REST_API_TOKEN", "token");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));

    expect((await hit("u:2", policy)).allowed).toBe(true);
  });
});
