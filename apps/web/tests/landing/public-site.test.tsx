import "@testing-library/jest-dom";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import LandingPage from "../../app/page";
import AboutPage, { metadata as aboutMetadata } from "../../app/about/page";
import PrivacyPage, { metadata as privacyMetadata } from "../../app/privacy/page";
import SupportPage, { metadata as supportMetadata } from "../../app/support/page";
import TermsPage, { metadata as termsMetadata } from "../../app/terms/page";
import NotFound from "../../app/not-found";
import sitemap from "../../app/sitemap";
import { LANDING_FAQ } from "../../app/landing-faq";
import { SUPPORT_FAQ } from "../../app/support/support-faq";
import { APP_STORE_URL, OG_IMAGE } from "../../lib/site-url";

// The public pages render outside ClerkProvider (it lives in
// app/(app)/layout.tsx), so a Clerk hook on one of them would throw in the
// browser. Make it throw here too.
vi.mock("@clerk/nextjs", () => {
  const outsideProvider = () => {
    throw new Error("public pages render without ClerkProvider");
  };
  return { useAuth: outsideProvider, useUser: outsideProvider, useClerk: outsideProvider };
});

vi.mock("next/image", () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) => (
    <img src={src} alt={alt} className={className} />
  ),
}));

const PUBLIC_DIR = path.resolve(__dirname, "../../public");

const readJson = (fromHere: string) =>
  JSON.parse(readFileSync(path.resolve(__dirname, fromHere), "utf8")) as Record<string, unknown>;

// A space between two CJK characters or CJK punctuation: what a line break
// inside a JSX text block renders as (e.g. "不動產、 貸款"). AI engines quote it.
const STRAY_SPACE =
  /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef] +[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;

const visibleText = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

type JsonLdNode = Record<string, unknown>;

/** Every node in the page's JSON-LD scripts, @graph documents flattened. */
const jsonLdNodes = (html: string): JsonLdNode[] =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
    const doc = JSON.parse(m[1]!) as JsonLdNode & { "@graph"?: JsonLdNode[] };
    return doc["@graph"] ?? [doc];
  });

const sitemapDate = (route: string) =>
  sitemap().find((entry) => new URL(entry.url).pathname === route)?.lastModified;

describe("homepage", () => {
  const renderHome = () => renderToStaticMarkup(<LandingPage />);

  it("states the version that is live on the App Store", () => {
    const app = jsonLdNodes(renderHome()).find((n) => n["@type"] === "SoftwareApplication");
    const mobile = readJson("../../../mobile/app.json") as { expo: { version: string } };
    expect(app?.softwareVersion).toBe(mobile.expo.version);
  });

  it("loads without Clerk: no provider in the root layout, 網頁版 goes to /welcome", () => {
    const rootLayout = readFileSync(path.resolve(__dirname, "../../app/layout.tsx"), "utf8");
    expect(rootLayout).not.toMatch(/@clerk\//);
    expect(renderHome()).toMatch(/<a [^>]*href="\/welcome"[^>]*>網頁版<\/a>/);
  });

  it("server-renders everything visible, nothing at opacity 0 waiting for JavaScript", () => {
    const html = renderHome();
    expect(html).toContain("掌握你的每一分資產");
    expect(html).not.toMatch(/opacity:\s*0[;"]/);
  });

  it("has no stray spaces between Chinese characters", () => {
    expect(visibleText(renderHome())).not.toMatch(STRAY_SPACE);
  });

  it("gives every screenshot its own alt text", () => {
    const altsBySrc = new Map<string, Set<string>>();
    for (const [, src, alt] of renderHome().matchAll(
      /<img src="(\/landing\/[^"]+)" alt="([^"]*)"/g
    )) {
      altsBySrc.set(src!, (altsBySrc.get(src!) ?? new Set()).add(alt!));
    }
    expect(altsBySrc.size).toBe(9); // 5 phone shots + 4 situation photos
    const alts = [...altsBySrc.values()].map((set) => [...set]);
    // One alt per image wherever it repeats, and no two images share one.
    for (const set of alts) expect(set).toHaveLength(1);
    expect(new Set(alts.flat()).size).toBe(altsBySrc.size);
    expect(alts.flat()).not.toContain("");
  });

  it("anchors the visible FAQ where its FAQPage @id points", () => {
    const html = renderHome();
    const faq = jsonLdNodes(html).find((n) => n["@type"] === "FAQPage");
    expect(String(faq?.["@id"])).toMatch(/\/#faq$/);
    expect(html).toContain('id="faq"');
  });
});

describe.each([
  { route: "/about", Page: AboutPage, metadata: aboutMetadata },
  { route: "/privacy", Page: PrivacyPage, metadata: privacyMetadata },
  { route: "/support", Page: SupportPage, metadata: supportMetadata },
  { route: "/terms", Page: TermsPage, metadata: termsMetadata },
])("$route", ({ route, Page, metadata }) => {
  it("has its own Open Graph and Twitter card", () => {
    expect(metadata.openGraph).toMatchObject({
      url: route,
      images: [expect.objectContaining({ width: 1200, height: 630 })],
    });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
  });

  it("has no stray spaces between Chinese characters", () => {
    expect(visibleText(renderToStaticMarkup(<Page />))).not.toMatch(STRAY_SPACE);
  });
});

describe.each([
  { route: "/about", Page: AboutPage },
  { route: "/privacy", Page: PrivacyPage },
  { route: "/support", Page: SupportPage },
  { route: "/terms", Page: TermsPage },
])("$route navigation", ({ route, Page }) => {
  it("links home, to the other public pages and to the App Store", () => {
    const { container } = render(<Page />);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    for (const href of ["/", "/about", "/privacy", "/terms", "/support", APP_STORE_URL]) {
      expect(hrefs, href).toContain(href);
    }
  });

  it("shows a breadcrumb that matches its BreadcrumbList", () => {
    const html = renderToStaticMarkup(<Page />);
    const list = jsonLdNodes(html).find((n) => n["@type"] === "BreadcrumbList") as {
      itemListElement: { name: string }[];
    };
    render(<Page />);
    const crumbs = screen.getByRole("navigation", { name: "頁面位置" });
    expect(crumbs.textContent?.replace(/›/g, "")).toBe(
      list.itemListElement.map((item) => item.name).join("")
    );
  });

  it("dates its WebPage node like the sitemap does", () => {
    const page = jsonLdNodes(renderToStaticMarkup(<Page />)).find((n) =>
      String(n["@id"]).endsWith(`${route}#webpage`)
    );
    expect(page?.dateModified).toBe(sitemapDate(route));
  });
});

describe("/about structured data", () => {
  it("carries the Organization its AboutPage and founder point at", () => {
    const nodes = jsonLdNodes(renderToStaticMarkup(<AboutPage />));
    const org = nodes.find((n) => n["@type"] === "Organization");
    const about = nodes.find((n) => n["@type"] === "AboutPage");
    const person = nodes.find((n) => n["@type"] === "Person");
    expect(org?.["@id"]).toBeDefined();
    expect(about?.mainEntity).toEqual({ "@id": org?.["@id"] });
    expect(person?.worksFor).toEqual({ "@id": org?.["@id"] });
  });
});

describe("/support FAQ", () => {
  const supportFaq = () => {
    const html = renderToStaticMarkup(<SupportPage />);
    const faq = jsonLdNodes(html).find((n) => n["@type"] === "FAQPage") as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    return { text: visibleText(html), questions: faq.mainEntity };
  };

  it("marks up exactly the questions and answers the page shows", () => {
    const { text, questions } = supportFaq();
    expect(questions.length).toBeGreaterThan(0);
    for (const { name, acceptedAnswer } of questions) {
      expect(text).toContain(name);
      expect(text).toContain(acceptedAnswer.text);
    }
  });

  it("doesn't mark up a Q&A the homepage FAQPage already has", () => {
    const homeQuestions = new Set(LANDING_FAQ.map(({ q }) => q));
    const homeAnswers = new Set(LANDING_FAQ.map(({ a }) => a));
    for (const { name, acceptedAnswer } of supportFaq().questions) {
      expect(homeQuestions.has(name), name).toBe(false);
      expect(homeAnswers.has(acceptedAnswer.text), name).toBe(false);
    }
  });
});

describe("llms-full.txt", () => {
  it("repeats every homepage and /support FAQ word for word", () => {
    // A Windows checkout may turn the file's line endings into CRLF.
    const llmsFull = readFileSync(path.join(PUBLIC_DIR, "llms-full.txt"), "utf8").replace(
      /\r\n/g,
      "\n"
    );
    for (const { q, a } of [...LANDING_FAQ, ...SUPPORT_FAQ]) {
      expect(llmsFull, q).toContain(`### ${q}\n\n${a}\n`);
    }
  });
});

describe("share image", () => {
  it("is a light file that exists at the advertised path", () => {
    expect(statSync(path.join(PUBLIC_DIR, OG_IMAGE.url)).size).toBeLessThan(150_000);
  });
});

describe("manifest.json", () => {
  const manifest = readJson("../../public/manifest.json") as {
    start_url: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };

  // PNG stores width and height as big-endian uint32s at bytes 16 and 20 (IHDR).
  const pngSize = (src: string) => {
    const png = readFileSync(path.join(PUBLIC_DIR, src));
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };

  it("declares each icon at its real size", () => {
    for (const icon of manifest.icons) expect(pngSize(icon.src), icon.src).toBe(icon.sizes);
  });

  it("keeps the any and maskable icons separate, with a 192px and a 512px icon", () => {
    expect(
      manifest.icons.every((icon) => !/any.+maskable|maskable.+any/.test(icon.purpose ?? ""))
    ).toBe(true);
    const any = manifest.icons.filter((icon) => (icon.purpose ?? "any") === "any");
    expect(any.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
  });

  it("opens the installed app at the web app entry, not the marketing page", () => {
    expect(manifest.start_url).toMatch(/^\/welcome/);
  });
});

describe("sitemap", () => {
  it("dates each page by its last content change, not the build time", () => {
    for (const { lastModified } of sitemap()) expect(lastModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("apple-app-site-association", () => {
  it("keeps every public page but / out of the iOS app's universal links", () => {
    const aasa = readJson("../../public/.well-known/apple-app-site-association") as {
      applinks: { details: { paths: string[] }[] };
    };
    const paths = aasa.applinks.details[0]!.paths;
    const routes = sitemap()
      .map((entry) => new URL(entry.url).pathname)
      .filter((route) => route !== "/");
    for (const route of routes) {
      // Apple stops at the first match, so a NOT rule after "*" never applies.
      expect(paths.indexOf(`NOT ${route}`), route).toBeGreaterThan(-1);
      expect(paths.indexOf(`NOT ${route}`), route).toBeLessThan(paths.indexOf("*"));
    }
  });
});

describe("not-found page", () => {
  it("answers in Chinese and links back home and to the App Store", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("找不到這個頁面");
    expect(screen.getByRole("link", { name: "回到首頁" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "下載 araS iOS App" })).toHaveAttribute(
      "href",
      APP_STORE_URL
    );
  });
});
