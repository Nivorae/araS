import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site-nav";

export const metadata: Metadata = {
  title: "找不到頁面",
  // Next.js already emits <meta name="robots" content="noindex"> on every 404.
  // null drops the root layout's "noindex, nofollow" so there is one robots tag.
  robots: null,
};

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-6 py-16 text-center text-[#1c1c1e]">
        <p className="text-sm font-semibold tracking-wide text-[#6b6b70]">404</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">找不到這個頁面</h1>
        <p className="mt-3 leading-relaxed text-neutral-700">
          你要找的頁面可能已經移除、改名，或網址有誤。
        </p>
        <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
          <Link
            href="/"
            className="rounded-full bg-[#374254] px-6 py-3 text-sm font-semibold text-white transition-transform hover:scale-[1.03] active:scale-95"
          >
            回到首頁
          </Link>
          <Link
            href="/support"
            className="rounded-full px-6 py-3 text-sm font-semibold text-[#374254] underline"
          >
            支援與聯絡
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
