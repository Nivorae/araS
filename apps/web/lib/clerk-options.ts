// Options for clerkMiddleware, resolved per request.

// Origins allowed to have minted a browser session token (its `azp` claim).
// Guards against a session cookie leaking to, or being minted on, another
// origin — e.g. a future or dangling *.arasasset.com subdomain.
export function authorizedParties(): string[] {
  const parties = new Set(["https://arasasset.com", "https://www.arasasset.com"]);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    try {
      parties.add(new URL(appUrl).origin);
    } catch {
      // A malformed value adds nothing; the fixed origins still apply.
    }
  }
  if (process.env.NODE_ENV !== "production") parties.add("http://localhost:3000");
  return [...parties];
}

// Only browser (cookie) sessions are checked. The app sends a Bearer token
// minted without an Origin, so it carries no `azp` and Clerk would skip the
// check anyway — leaving those requests out makes sure a token that does carry
// one can't lock every installed app out.
export function clerkOptionsFor(req: Request): { authorizedParties?: string[] } {
  return req.headers.has("authorization") ? {} : { authorizedParties: authorizedParties() };
}
