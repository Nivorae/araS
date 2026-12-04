import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { APP_STORE_URL, OG_IMAGE, siteUrl } from "@/lib/site-url";
import {
  BRAND_DESCRIPTION,
  jsonLdGraph,
  organizationNode,
  organizationRef,
  webPageNode,
} from "@/lib/structured-data";
import { LANDING_FAQ } from "./landing-faq";
import { LandingContent } from "./landing-content";

const TITLE = "araS｜把資產、負債、投資都管在一個 App";
const DESCRIPTION = BRAND_DESCRIPTION;

// The App Store build version. tests/landing/public-site.test.tsx fails when it
// drifts from apps/mobile/app.json `expo.version`, so bump it with each release.
const SOFTWARE_VERSION = "1.6.1";

// Real app screens only (phone-3 is the launch promo graphic, not a screen).
const SCREENSHOTS = ["phone-2", "phone-4", "phone-5", "phone-1"].map(
  (name) => `${siteUrl}/landing/${name}.png`
);

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  keywords: [
    "araS",
    "araS 資產",
    "資產管理",
    "個人資產管理",
    "淨值",
    "記帳 App",
    "資產負債表",
    "投資組合追蹤（台股、美股、海外股票）",
    "退休規劃",
  ],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  // Safari's Smart App Banner: "Open" for people who have the app, "Get" otherwise.
  itunes: { appId: "6785747999" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/",
    siteName: "araS",
    images: [OG_IMAGE],
    locale: "zh_TW",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

const jsonLd = jsonLdGraph(
  organizationNode(),
  {
    "@type": "WebSite",
    "@id": `${siteUrl}/#website`,
    name: "araS",
    url: siteUrl,
    inLanguage: "zh-TW",
    publisher: organizationRef(),
  },
  {
    ...webPageNode({ path: "/", name: TITLE, description: DESCRIPTION }),
    about: organizationRef(),
  },
  {
    "@type": "SoftwareApplication",
    "@id": `${siteUrl}/#app`,
    name: "araS",
    description: DESCRIPTION,
    applicationCategory: "FinanceApplication",
    // No Android until the Play release ships — see docs/TODO.md §B.
    operatingSystem: "iOS, Web",
    softwareVersion: SOFTWARE_VERSION,
    inLanguage: "zh-TW",
    url: siteUrl,
    installUrl: APP_STORE_URL,
    screenshot: SCREENSHOTS,
    publisher: organizationRef(),
    // The free tier only. Premium's price is shown only inside the App Store,
    // so there is no published figure to put in a second Offer yet.
    offers: { "@type": "Offer", price: "0", priceCurrency: "TWD" },
  },
  {
    "@type": "FAQPage",
    "@id": `${siteUrl}/#faq`,
    mainEntity: LANDING_FAQ.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  }
);

export default function LandingPage() {
  return (
    <>
      <JsonLd data={jsonLd} />
      {/* The year is computed here, at prerender time, and handed to the client
          component; computing it in the browser would mismatch the cached
          HTML (and throw a hydration error) from each 1 January until the next deploy. */}
      <LandingContent year={new Date().getFullYear()} />
    </>
  );
}
