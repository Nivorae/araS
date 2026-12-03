/**
 * The site's canonical origin, with any trailing slash removed.
 *
 * `robots.ts` and `sitemap.ts` build URLs by string concatenation, so a
 * `NEXT_PUBLIC_APP_URL` that ends in "/" (which Vercel's env editor happily
 * accepts) would emit `https://arasasset.com//sitemap.xml`. Normalising once
 * here keeps that impossible rather than relying on whoever edits the env var.
 */
export const siteUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  ""
);

/** The iOS app on the App Store: the slug-less TW form (Apple redirects it to the canonical URL). */
export const APP_STORE_URL = "https://apps.apple.com/tw/app/id6785747999";

/**
 * The share image for every public page (Open Graph and Twitter). A JPEG of
 * ~45 KB: LINE, Facebook and Threads fetch it for every link preview, and the
 * PNG it replaces is 600 KB. Relative, so metadataBase makes it absolute.
 */
export const OG_IMAGE = {
  url: "/landing/og-image.jpg",
  width: 1200,
  height: 630,
  alt: "araS 個人資產管理工具",
};
