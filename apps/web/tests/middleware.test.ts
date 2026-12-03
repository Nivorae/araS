import { beforeEach, describe, it, expect, vi } from "vitest";

// Capture the handler passed to clerkMiddleware so it can be invoked directly;
// createRouteMatcher stays real so the protected-path list is what's tested.
vi.mock("@clerk/nextjs/server", async () => {
  const actual =
    await vi.importActual<typeof import("@clerk/nextjs/server")>("@clerk/nextjs/server");
  return { ...actual, clerkMiddleware: (handler: unknown) => handler };
});

import { NextRequest } from "next/server";
import middleware from "../middleware";
import { POLICIES, resetRateLimitMemory } from "../lib/rate-limit";

type Auth = (() => Promise<{ userId: string | null }>) & { protect: () => Promise<unknown> };
type Handler = (auth: Auth, req: NextRequest) => Promise<Response | undefined>;
const handler = middleware as unknown as Handler;

// Clerk's auth.protect() is async: it rejects with a Next.js not-found error for
// a signed-out request. clerkMiddleware only turns that into a 404 if the
// handler's own promise rejects, i.e. if the handler awaits protect().
function signedOut() {
  return Object.assign(vi.fn().mockResolvedValue({ userId: null }), {
    protect: vi.fn().mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;404")),
  });
}

function signedIn(userId: string) {
  return Object.assign(vi.fn().mockResolvedValue({ userId }), {
    protect: vi.fn().mockResolvedValue(undefined),
  });
}

beforeEach(() => resetRateLimitMemory());

describe("middleware", () => {
  it.each([
    "/api/stocks/price?symbol=AAPL",
    "/api/stocks/dividend?symbol=AAPL",
    "/api/stocks/tw",
    "/api/stocks/us",
    "/api/stocks/crypto",
    "/api/exchange-rate",
    "/api/cathaylife-rates",
    "/api/quotes/AAPL",
    "/api/funds/search?q=x",
  ])("rejects a signed-out request to %s", async (path) => {
    const auth = signedOut();
    await expect(handler(auth, new NextRequest(`http://localhost${path}`))).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK"
    );
    expect(auth.protect).toHaveBeenCalledOnce();
  });

  it("does not protect routes outside the proxy list", async () => {
    const auth = signedOut();
    await expect(
      handler(auth, new NextRequest("http://localhost/api/health"))
    ).resolves.toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it("sends a signed-in visitor from /welcome on to the app", async () => {
    const res = await handler(signedIn("user_a"), new NextRequest("http://localhost/welcome"));

    expect(res?.status).toBe(307);
    expect(res?.headers.get("location")).toBe("http://localhost/assets");
  });

  it("shows /welcome to a signed-out visitor", async () => {
    await expect(
      handler(signedOut(), new NextRequest("http://localhost/welcome"))
    ).resolves.toBeUndefined();
  });

  it("answers 429 with the standard envelope once a user's write budget is spent", async () => {
    const auth = signedIn("user_writer");
    const req = () => new NextRequest("http://localhost/api/transactions", { method: "POST" });
    for (let i = 0; i < POLICIES.write.limit; i++) {
      expect(await handler(auth, req())).toBeUndefined();
    }

    const res = await handler(auth, req());
    expect(res?.status).toBe(429);
    expect(res?.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(await res?.json()).toMatchObject({
      success: false,
      error: { code: "RATE_LIMITED", message: "操作太頻繁，請稍後再試" },
    });
  });

  it("counts each user separately", async () => {
    const req = () => new NextRequest("http://localhost/api/transactions", { method: "POST" });
    const first = signedIn("user_a");
    for (let i = 0; i < POLICIES.write.limit; i++) await handler(first, req());
    expect((await handler(first, req()))?.status).toBe(429);

    expect(await handler(signedIn("user_b"), req())).toBeUndefined();
  });

  it("never limits Apple's webhook deliveries", async () => {
    const auth = signedOut();
    const req = () =>
      new NextRequest("http://localhost/api/webhooks/app-store-notifications", { method: "POST" });
    for (let i = 0; i < POLICIES.write.limit + 5; i++) {
      expect(await handler(auth, req())).toBeUndefined();
    }
  });
});
