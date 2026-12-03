import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

// lastModified is each page's last real content change, not the build time:
// a value that moves on every deploy tells Google nothing, so it stops reading
// it. Bump a page's date when its visible copy or structured data changes.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: siteUrl, lastModified: "2026-12-03", changeFrequency: "monthly", priority: 1 },
    {
      url: `${siteUrl}/about`,
      lastModified: "2026-12-03",
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteUrl}/privacy`,
      lastModified: "2026-12-03",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${siteUrl}/support`,
      lastModified: "2026-12-03",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${siteUrl}/terms`,
      lastModified: "2026-12-03",
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
