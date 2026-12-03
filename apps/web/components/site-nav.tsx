import Image from "next/image";
import Link from "next/link";
import { Download } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { APP_STORE_URL } from "@/lib/site-url";
import { breadcrumbJsonLd, type Crumb } from "@/lib/structured-data";

/*
 * The header, footer, breadcrumb and download block shared by the public
 * marketing pages. No hooks, Clerk or motion: on the sub-pages they render as
 * Server Components, and the landing (a Client Component) renders them inside
 * its own tree.
 */

const NAV_LINK =
  "rounded-full px-3 py-2 text-sm font-medium whitespace-nowrap text-[#6b6b70] transition-colors hover:text-[#1c1c1e]";
const FOOTER_LINK = "transition-colors hover:text-[#1c1c1e]";

/** Sticky top bar: logo (home), 隱私政策, 網頁版 and the App Store download. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-black/5 bg-white/80 backdrop-blur-xl">
      <nav
        aria-label="主選單"
        className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8"
      >
        <Link href="/" className="flex items-center gap-2 text-[#1c1c1e]">
          {/* alt="" because the brand name is the text right next to it. */}
          <Image src="/icons/icon.svg" alt="" width={30} height={30} className="rounded-lg" />
          <span className="text-lg font-bold tracking-tight">araS</span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Hidden on phones (it's in the footer): with all three links the
              row needs ~360px and the CJK labels break mid-word below that. */}
          <Link href="/privacy" className={`hidden sm:block ${NAV_LINK}`}>
            隱私政策
          </Link>
          {/* Signed-in visitors are sent on to /assets by middleware.ts. */}
          <Link href="/welcome" className={NAV_LINK}>
            網頁版
          </Link>
          <a
            href={APP_STORE_URL}
            aria-label="下載 araS iOS App"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#374254] px-4 py-2 text-sm font-semibold whitespace-nowrap text-white transition-transform hover:scale-[1.03] active:scale-95"
          >
            <Download size={15} strokeWidth={2.5} aria-hidden />
            下載
          </a>
        </div>
      </nav>
    </header>
  );
}

/**
 * Pass `year` from a Client Component: the default is computed where this
 * renders, and in the browser that would disagree with the prerendered HTML
 * from each 1 January until the next deploy.
 */
export function SiteFooter({ year = new Date().getFullYear() }: { year?: number }) {
  return (
    <footer className="border-t border-black/5 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 sm:flex-row sm:px-8">
        <div className="flex items-center gap-2">
          <Image src="/icons/icon.svg" alt="" width={22} height={22} className="rounded-md" />
          <span className="text-sm font-semibold text-[#1c1c1e]">araS</span>
          <span className="text-sm text-[#6b6b70]">個人資產管理工具</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-[#6b6b70]">
          <nav
            aria-label="網站資訊"
            className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
          >
            <Link href="/about" className={FOOTER_LINK}>
              關於
            </Link>
            <Link href="/privacy" className={FOOTER_LINK}>
              隱私政策
            </Link>
            <Link href="/terms" className={FOOTER_LINK}>
              使用條款
            </Link>
            <Link href="/support" className={FOOTER_LINK}>
              支援
            </Link>
          </nav>
          <span>© {year} araS</span>
        </div>
      </div>
    </footer>
  );
}

/**
 * The visible breadcrumb and its BreadcrumbList JSON-LD, built from one trail
 * so the two can't disagree. Pass the trail after 首頁, e.g.
 * `[{ name: "使用條款", path: "/terms" }]`; the last crumb is the current page.
 */
export function SiteBreadcrumb({ trail }: { trail: Crumb[] }) {
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trail)} />
      <nav aria-label="頁面位置" className="text-sm text-[#6b6b70]">
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <li>
            <Link href="/" className={FOOTER_LINK}>
              首頁
            </Link>
          </li>
          {trail.map((crumb, i) => (
            <li key={crumb.path} className="flex items-center gap-x-2">
              <span aria-hidden>›</span>
              {i === trail.length - 1 ? (
                <span aria-current="page" className="text-[#1c1c1e]">
                  {crumb.name}
                </span>
              ) : (
                <Link href={crumb.path} className={FOOTER_LINK}>
                  {crumb.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
    </>
  );
}

/** Closing call to action on the sub-pages: the iOS App, or the web version. */
export function SiteDownloadCta() {
  return (
    <section className="mt-12 rounded-3xl bg-[#f7f8fa] px-6 py-8 text-center">
      <h2 className="text-xl font-semibold text-[#1c1c1e]">開始使用 araS</h2>
      <p className="mt-2 leading-relaxed text-[#6b6b70]">
        iOS App 可在 App Store 免費下載；沒有 iPhone 也可以直接使用網頁版。
      </p>
      <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <a
          href={APP_STORE_URL}
          className="inline-flex items-center gap-2 rounded-full bg-[#374254] px-6 py-3 text-sm font-semibold text-white transition-transform hover:scale-[1.03] active:scale-95"
        >
          <Download size={16} strokeWidth={2.5} aria-hidden />
          下載 iOS App
        </a>
        <Link
          href="/welcome"
          className="rounded-full px-6 py-3 text-sm font-semibold text-[#374254] underline"
        >
          使用網頁版
        </Link>
      </div>
    </section>
  );
}
