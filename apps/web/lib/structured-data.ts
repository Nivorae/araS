import { APP_STORE_URL, siteUrl } from "./site-url";

/** The contact address on every public page and in the Organization node. */
export const CONTACT_EMAIL = "milk88084@gmail.com";

/**
 * The one-sentence brand description: the homepage meta description and the
 * Organization node's description, wherever that node is rendered.
 */
export const BRAND_DESCRIPTION =
  "araS 個人資產管理工具，將資產、負債、投資、保險與退休規劃整合在一個乾淨俐落的介面，即時掌握你的淨值全貌。";

/**
 * External profiles for entity disambiguation ("araS" collides with Aras Corp /
 * 艾瑞斯資訊 in search). Add the Play Store + any social profiles here as they
 * go live — keep them in sync with the download link in components/site-nav.tsx.
 */
export const ORGANIZATION_SAME_AS = [APP_STORE_URL];

/**
 * The founder's own profiles, for the Person node (`/#founder`) on both the
 * homepage graph and /about. Personal accounts go here, not in the
 * Organization's sameAs. The Medium byline is "Max", hence the alternateName.
 */
export const FOUNDER_ALTERNATE_NAME = "Max";
export const FOUNDER_SAME_AS = ["https://medium.com/@dearno.3"];

/**
 * Each public page's last real content change (visible copy or structured
 * data), as YYYY-MM-DD. The sitemap's lastmod and each page's
 * WebPage.dateModified both read it. Bump a page's date when you change that
 * page: a value that moves on every deploy tells Google nothing, so it stops
 * reading it.
 */
export const PAGE_LAST_MODIFIED = {
  "/": "2026-12-03",
  "/about": "2026-12-03",
  "/privacy": "2026-12-03",
  "/support": "2026-12-03",
  "/terms": "2026-12-03",
} as const;

export type PublicPath = keyof typeof PAGE_LAST_MODIFIED;

/** Absolute URL of a public page; the home page has no trailing slash. */
export const pageUrl = (path: string) => (path === "/" ? siteUrl : `${siteUrl}${path}`);

const ORGANIZATION_ID = `${siteUrl}/#organization`;
const WEBSITE_ID = `${siteUrl}/#website`;

export function founderNode() {
  return {
    "@type": "Person",
    "@id": `${siteUrl}/#founder`,
    name: "KO CHUAN LI",
    alternateName: FOUNDER_ALTERNATE_NAME,
    jobTitle: "前端工程師",
    sameAs: FOUNDER_SAME_AS,
  };
}

export function organizationNode() {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: "araS",
    alternateName: ["araS 資產", "araS 資產管理工具", "arasasset"],
    description: BRAND_DESCRIPTION,
    url: siteUrl,
    logo: `${siteUrl}/icons/app-icon.png`,
    email: CONTACT_EMAIL,
    foundingDate: "2026",
    founder: founderNode(),
    sameAs: ORGANIZATION_SAME_AS,
  };
}

/** `{ "@id": … }` reference to the Organization node. */
export const organizationRef = () => ({ "@id": ORGANIZATION_ID });

/**
 * The page node for one public page, dated from PAGE_LAST_MODIFIED. It names
 * its WebSite inline rather than by @id alone: Google doesn't resolve @id
 * references to nodes that only exist on another page.
 */
export function webPageNode({
  path,
  name,
  description,
  type = "WebPage",
}: {
  path: PublicPath;
  name: string;
  description: string;
  type?: "WebPage" | "AboutPage";
}) {
  const url = pageUrl(path);
  return {
    "@type": type,
    "@id": `${path === "/" ? `${siteUrl}/` : url}#webpage`,
    url,
    name,
    description,
    inLanguage: "zh-TW",
    isPartOf: { "@type": "WebSite", "@id": WEBSITE_ID, name: "araS", url: siteUrl },
    dateModified: PAGE_LAST_MODIFIED[path],
  };
}

/** Wraps nodes into one JSON-LD document for `<JsonLd>`. */
export function jsonLdGraph(...nodes: Record<string, unknown>[]) {
  return { "@context": "https://schema.org", "@graph": nodes };
}

export interface Crumb {
  /** Visible label. */
  name: string;
  /** Path from the site root, e.g. "/support". Use "/" for the home crumb. */
  path: string;
}

/**
 * BreadcrumbList JSON-LD for a sub-page. Pass the trail *after* the home page —
 * the "首頁" crumb is prepended automatically. `<SiteBreadcrumb>`
 * (components/site-nav.tsx) renders this together with the visible breadcrumb.
 */
export function breadcrumbJsonLd(trail: Crumb[]) {
  const items: Crumb[] = [{ name: "首頁", path: "/" }, ...trail];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: pageUrl(c.path),
    })),
  };
}

/**
 * FAQPage JSON-LD from a list of question/answer pairs. Answers must be the same
 * plain text shown on the page (Google requires markup to match visible content).
 */
export function faqPageJsonLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  };
}
