import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { clerkOptionsFor } from "@/lib/clerk-options";
import { clientIp, hit, policyFor, rateLimitedResponse } from "@/lib/rate-limit";

const isProtectedProxy = createRouteMatcher([
  "/api/stocks(.*)",
  "/api/exchange-rate(.*)",
  "/api/cathaylife-rates(.*)",
  "/api/quotes(.*)",
  "/api/funds(.*)",
]);

// auth.protect() is async — it must be awaited, or its rejection escapes
// clerkMiddleware and the signed-out request is let through.
export default clerkMiddleware(async (auth, req) => {
  if (isProtectedProxy(req)) await auth.protect();

  const policy = policyFor(req.nextUrl.pathname, req.method);
  if (!policy) return undefined;
  const { userId } = await auth();
  const identity = userId ? `u:${userId}` : `ip:${clientIp(req.headers)}`;
  const result = await hit(identity, policy);
  return result.allowed ? undefined : rateLimitedResponse(result.retryAfterSec);
}, clerkOptionsFor);

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
