import withPWAInit from "@ducanh2912/next-pwa";
import { withSentryConfig } from "@sentry/nextjs";

const withPWA = withPWAInit({
  dest: "public",
  cacheOnFrontEndNav: false,
  disable: process.env.NODE_ENV === "development",
  // Every file in public/ is precached by default, so each first-time visitor
  // (marketing page included) downloaded ~11 MB of raw landing shots and logos
  // the page never requests — it uses /_next/image variants. The first entry
  // is next-pwa's own default, which this option replaces rather than extends.
  publicExcludes: [
    "!noprecache/**/*",
    "!landing/**/*",
    "!banks/**/*",
    "!insurance/**/*",
    "!wallets/**/*",
    "!*.txt",
  ],
  workboxOptions: {
    runtimeCaching: [
      {
        urlPattern: /^https?:\/\/[^/]+\/api\/(loans|transactions|entries|portfolio|recurrences).*/,
        handler: "NetworkOnly",
      },
      {
        urlPattern: /^https?:\/\/[^/]+\/api\/(stocks|exchange-rate|cathaylife-rates).*/,
        handler: "StaleWhileRevalidate",
        options: { cacheName: "public-data", expiration: { maxAgeSeconds: 300 } },
      },
    ],
  },
});

// Hosts are listed per directive so a future XSS or a compromised third-party
// script can't send data, or load an image carrying it, anywhere else.
// Development adds what only `next dev` and Clerk's development instance need
// (eval for fast refresh, HMR websockets, *.clerk.accounts.dev).
function contentSecurityPolicy(dev: boolean): string {
  const clerkDev = dev ? " https://*.clerk.accounts.dev" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://clerk.arasasset.com https://clerk-telemetry.com${clerkDev} https://challenges.cloudflare.com https://www.googletagmanager.com`,
    "style-src 'self' 'unsafe-inline'",
    // Clerk avatars and provider icons, plus GA's pixel fallback. Everything
    // else (logos, landing shots) is served from this origin.
    "img-src 'self' data: blob: https://img.clerk.com https://www.googletagmanager.com https://*.google-analytics.com",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""} https://openapi.twse.com.tw https://clerk.arasasset.com https://clerk.com${clerkDev} https://clerk-telemetry.com https://img.clerk.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com`,
    "frame-src https://clerk.arasasset.com https://challenges.cloudflare.com",
    "frame-ancestors 'none'",
    "worker-src blob: 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

// ara-s-web.vercel.app served a full duplicate of the site. It is also the
// app's API host (EXPO_PUBLIC_API_URL) and one of its associated domains, so
// only pages move: /api/* must stay (a cross-origin redirect drops the
// Authorization header and every installed app would stop working), and
// /.well-known/* must stay (Apple refuses an apple-app-site-association that
// redirects).
const LEGACY_HOST = "ara-s-web.vercel.app";
const CANONICAL_ORIGIN = "https://arasasset.com";

const nextConfig = {
  experimental: {
    taint: true,
  },
  async redirects() {
    return [
      {
        source: "/:path((?!api/|\\.well-known/).*)",
        has: [{ type: "host" as const, value: LEGACY_HOST }],
        destination: `${CANONICAL_ORIGIN}/:path`,
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy(process.env.NODE_ENV === "development"),
          },
        ],
      },
      {
        // Every route that returns one user's data. Public market-data proxies
        // set their own caching.
        source:
          "/api/(loans|transactions|entries|portfolio|recurrences|dividends|insurances|entitlements|account)/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "Vary", value: "Cookie, Authorization" },
        ],
      },
      {
        // No file extension, so Next.js can't infer the MIME type — Apple
        // requires this served as application/json (no redirects allowed).
        source: "/.well-known/apple-app-site-association",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
    ];
  },
};

// No-ops (with a console warning) when org/project/authToken are unset — safe
// to deploy before Sentry is configured.
export default withSentryConfig(withPWA(nextConfig), {
  ...(process.env.SENTRY_ORG ? { org: process.env.SENTRY_ORG } : {}),
  ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
  ...(process.env.SENTRY_AUTH_TOKEN ? { authToken: process.env.SENTRY_AUTH_TOKEN } : {}),
  silent: true,
  webpack: { treeshake: { removeDebugLogging: true } },
  // Session Replay isn't used; keep its code out of every page's bundle.
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
    excludeReplayWorker: true,
  },
});
