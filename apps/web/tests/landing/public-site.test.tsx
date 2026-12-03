import "@testing-library/jest-dom";
import { readFileSync } from "node:fs";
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

vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ isSignedIn: false }) }));

vi.mock("next/image", () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) => (
    <img src={src} alt={alt} className={className} />
  ),
}));

const readJson = (fromHere: string) =>
  JSON.parse(readFileSync(path.resolve(__dirname, fromHere), "utf8")) as Record<string, unknown>;

// A space between two CJK characters or CJK punctuation: what a line break
// inside a JSX text block renders as (e.g. "不動產、 貸款"). AI engines quote it.
const STRAY_SPACE =
  /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef] +[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;

const visibleText = (html: string) =>
  html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, "");

describe("homepage", () => {
  const renderHome = () => renderToStaticMarkup(<LandingPage />);

  it("states the version that is live on the App Store", () => {
    const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(renderHome());
    const graph = (JSON.parse(ld![1]!) as { "@graph": Record<string, unknown>[] })["@graph"];
    const app = graph.find((node) => node["@type"] === "SoftwareApplication");
    const mobile = readJson("../../../mobile/app.json") as { expo: { version: string } };
    expect(app?.softwareVersion).toBe(mobile.expo.version);
  });

  it("server-renders the hero visible, not at opacity 0 waiting for hydration", () => {
    const html = renderHome();
    const hero = html.slice(html.indexOf("<main>"), html.indexOf("</section>"));
    expect(hero).toContain("掌握你的每一分資產");
    expect(hero).not.toMatch(/opacity:\s*0[;"]/);
  });

  it("has no stray spaces between Chinese characters", () => {
    expect(visibleText(renderHome())).not.toMatch(STRAY_SPACE);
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
      images: [expect.objectContaining({ url: "/landing/og-image.png" })],
    });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
  });

  it("has no stray spaces between Chinese characters", () => {
    expect(visibleText(renderToStaticMarkup(<Page />))).not.toMatch(STRAY_SPACE);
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
  it("answers in Chinese and links back home", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("找不到這個頁面");
    expect(screen.getByRole("link", { name: "回到首頁" })).toHaveAttribute("href", "/");
  });
});
