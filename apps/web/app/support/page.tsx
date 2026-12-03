import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/json-ld";
import { SiteBreadcrumb, SiteDownloadCta, SiteFooter, SiteHeader } from "@/components/site-nav";
import { OG_IMAGE } from "@/lib/site-url";
import { CONTACT_EMAIL, faqPageJsonLd, jsonLdGraph, webPageNode } from "@/lib/structured-data";
import { SUPPORT_FAQ } from "./support-faq";

const TITLE = "支援與聯絡";
const DESCRIPTION =
  "araS 個人資產管理工具的使用支援與聯絡方式：換手機後恢復 Premium、網頁版訂閱、退款、刪除帳號與回報問題。";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/support" },
  robots: { index: true, follow: true },
  openGraph: {
    title: `${TITLE}｜araS`,
    description: DESCRIPTION,
    url: "/support",
    siteName: "araS",
    images: [OG_IMAGE],
    locale: "zh_TW",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `${TITLE}｜araS`,
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export default function SupportPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-6 pt-8 pb-12 text-[#1c1c1e] md:px-10 md:pt-10 md:pb-16">
        <SiteBreadcrumb trail={[{ name: TITLE, path: "/support" }]} />
        <JsonLd
          data={jsonLdGraph(
            webPageNode({ path: "/support", name: `${TITLE}｜araS`, description: DESCRIPTION })
          )}
        />
        <JsonLd data={faqPageJsonLd(SUPPORT_FAQ)} />

        <h1 className="mt-6 text-3xl font-bold tracking-tight">{TITLE}</h1>
        <p className="mt-2 text-neutral-600">
          感謝你使用
          araS。若你在使用上遇到問題、有功能建議，或需要協助，歡迎透過以下方式與我們聯繫。
        </p>

        <Section title="聯絡我們">
          <p>我們會儘快回覆你的來信。請寄信至：</p>
          <p className="mt-2">
            <a className="font-medium text-[#374254] underline" href={`mailto:${CONTACT_EMAIL}`}>
              {CONTACT_EMAIL}
            </a>
          </p>
        </Section>

        <Section title="常見問題">
          {SUPPORT_FAQ.map(({ q, a }) => (
            <div key={q}>
              <h3 className="mt-4 font-semibold">{q}</h3>
              <p className="mt-1">{a}</p>
            </div>
          ))}
          <p className="pt-4">
            araS 是什麼、如何登入、資料是否安全等其他問題，請見
            <Link className="text-[#374254] underline" href="/#faq">
              首頁的常見問題
            </Link>
            。
          </p>
        </Section>

        {/* Kept on this page in full, without FAQ markup (the homepage marks the
            same Q&A up): this is the account-deletion help page. */}
        <Section title="刪除帳號與資料">
          <p>
            最快的方式是直接在 App 內操作：登入後點選導覽列的<strong>設定</strong>，選擇
            <strong>刪除帳號</strong>
            並確認，帳號與所有相關資料會立即永久刪除，無法復原。
          </p>
          <p>
            {
              "有訂閱 Premium 的話，刪除帳號不會取消 Apple 的訂閱，請先在「App Store 帳戶設定」中取消。"
            }
          </p>
          <p>
            {
              "若你無法登入 App，也可以請我們代為刪除：請寄信至上方電子郵件，主旨註明「刪除帳號」，並使用你註冊時的電子郵件來信。我們會在收到請求後的合理期間內，永久刪除你的帳號與所有相關資料。"
            }
          </p>
        </Section>

        <SiteDownloadCta />
      </main>
      <SiteFooter />
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-2 space-y-2 leading-relaxed text-neutral-700">{children}</div>
    </section>
  );
}
