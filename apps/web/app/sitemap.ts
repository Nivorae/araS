import type { MetadataRoute } from "next";
import { PAGE_LAST_MODIFIED, pageUrl, type PublicPath } from "@/lib/structured-data";

type Entry = MetadataRoute.Sitemap[number];

const PAGES: { path: PublicPath; changeFrequency: Entry["changeFrequency"]; priority: number }[] = [
  { path: "/", changeFrequency: "monthly", priority: 1 },
  { path: "/about", changeFrequency: "monthly", priority: 0.6 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/support", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
];

// lastModified is each page's last real content change, not the build time —
// the same date the page's WebPage JSON-LD carries as dateModified. Bump it in
// PAGE_LAST_MODIFIED (lib/structured-data.ts) when a page changes.
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map(({ path, changeFrequency, priority }) => ({
    url: pageUrl(path),
    lastModified: PAGE_LAST_MODIFIED[path],
    changeFrequency,
    priority,
  }));
}
