import { afterEach, describe, expect, it, vi } from "vitest";
import { clerkOptionsFor } from "../../lib/clerk-options";

describe("clerkOptionsFor", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("checks the azp of browser (cookie) sessions against the site's origins", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://arasasset.com/");
    const opts = clerkOptionsFor(new Request("https://arasasset.com/api/entries"));
    expect(opts.authorizedParties).toEqual(
      expect.arrayContaining(["https://arasasset.com", "https://www.arasasset.com"])
    );
  });

  it("never applies the check to the app's Bearer tokens", () => {
    const req = new Request("https://ara-s-web.vercel.app/api/entries", {
      headers: { Authorization: "Bearer token" },
    });
    expect(clerkOptionsFor(req)).toEqual({});
  });
});
