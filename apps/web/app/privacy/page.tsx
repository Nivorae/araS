import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { SiteBreadcrumb, SiteFooter, SiteHeader } from "@/components/site-nav";
import { OG_IMAGE } from "@/lib/site-url";
import { jsonLdGraph, webPageNode } from "@/lib/structured-data";

const TITLE = "隱私權政策";
const DESCRIPTION =
  "araS 個人資產管理工具的隱私權政策：我們蒐集哪些資料、如何使用與保護，以及你的權利。";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/privacy" },
  robots: { index: true, follow: true },
  openGraph: {
    title: `${TITLE}｜araS`,
    description: DESCRIPTION,
    url: "/privacy",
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

const LAST_UPDATED = "2026 年 12 月 3 日";
const CONTACT_EMAIL = "milk88084@gmail.com";

export default function PrivacyPolicyPage() {
  return (
    <>
      <SiteHeader />
      <PrivacyPolicy />
      <SiteFooter />
    </>
  );
}

function PrivacyPolicy() {
  return (
    <main className="mx-auto max-w-3xl px-6 pt-8 pb-12 text-[#1c1c1e] md:px-10 md:pt-10 md:pb-16">
      <SiteBreadcrumb trail={[{ name: TITLE, path: "/privacy" }]} />
      <JsonLd
        data={jsonLdGraph(
          webPageNode({ path: "/privacy", name: `${TITLE}｜araS`, description: DESCRIPTION })
        )}
      />

      <h1 className="mt-6 text-3xl font-bold tracking-tight">隱私權政策</h1>
      <p className="mt-2 text-sm text-neutral-500">最後更新日期：{LAST_UPDATED}</p>

      <Section title="1. 我們是誰">
        <p>
          araS（以下稱「本服務」）是一款個人資產管理工具，包含 iOS App 與網站
          arasasset.com，協助您記錄與檢視自己的資產、負債、收支、投資、保險與退休規劃。本服務由個人開發者
          KO CHUAN LI
          經營（以下稱「我們」），我們即是依《個人資料保護法》蒐集、處理及利用您個人資料的一方。
        </p>
        <p>
          本政策說明我們蒐集哪些資料、為了什麼目的、交給哪些服務商處理、保存多久，以及您可以行使的權利。使用本服務前，請您詳閱本政策。
        </p>
      </Section>

      <Section title="2. 蒐集的資料與目的">
        <h3 className="mt-4 font-semibold">2.1 帳號資料</h3>
        <p>
          您以 Apple、Google 或 LINE
          登入時，我們透過身分驗證服務商取得並儲存您的電子郵件地址、顯示名稱、大頭貼與帳號識別碼，用來建立帳號、驗證身分與提供客服。我們
          <strong>不會</strong>取得或儲存您的第三方帳號密碼。
        </p>
        <h3 className="mt-4 font-semibold">2.2 您記錄的財務資料</h3>
        <p>
          您自行輸入的資產與負債項目、收支紀錄、投資持股與股利、貸款條件、保單內容（保險公司、被保險人姓名、保障與保費等）及退休規劃參數。這些資料只用於為您計算與顯示，僅與您的帳號關聯，只有您本人能存取。
        </p>
        <h3 className="mt-4 font-semibold">2.3 訂閱資料</h3>
        <p>
          您訂閱 Premium 時，付款由 Apple 處理，我們<strong>不會</strong>
          取得您的信用卡或付款資訊；我們只保存訂閱方案、狀態、到期日與 Apple
          的交易編號，用來判斷您能使用哪些功能。
        </p>
        <h3 className="mt-4 font-semibold">2.4 技術與使用資料</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>伺服器紀錄：連線時間、IP 位址與請求內容，用於維運、防止濫用與資安調查。</li>
          <li>
            錯誤報告：App 或網站發生錯誤時，會送出錯誤訊息、裝置與系統版本等技術資訊，用來修正問題。
          </li>
          <li>
            App 使用統計：App
            會以一組存在您裝置上的匿名識別碼，記錄功能使用情形（例如開啟了哪個畫面），這組識別碼
            <strong>不會</strong>與您的帳號或電子郵件連結。
          </li>
          <li>網站流量統計：網站以 Google Analytics 統計瀏覽情形，詳見第 5 節。</li>
        </ul>
        <h3 className="mt-4 font-semibold">2.5 蒐集目的與資料類別</h3>
        <p>依《個人資料保護法之特定目的及個人資料之類別》：</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            特定目的：契約、類似契約或其他法律關係事務（〇六九）、消費者、客戶管理與服務（〇九〇）、資（通）訊服務（一三五）、資（通）訊與資料庫管理（一三六）、調查、統計與研究分析（一五七）。
          </li>
          <li>
            資料類別：辨識個人者（C001）、收入、所得、資產與投資（C081）、負債與支出（C082）、貸款（C084）、保險細節（C088）。
          </li>
        </ul>
        <p>
          我們<strong>不會</strong>將您的資料用於投放廣告，<strong>不會</strong>
          販售或出租您的個人資料，也不會以您的資料進行自動化的信用評分或決策。
        </p>
      </Section>

      <Section title="3. 利用的期間、地區、對象與方式">
        <ul className="list-disc space-y-1 pl-5">
          <li>期間：自您建立帳號起，至您刪除帳號為止；法令另有保存規定者，依其規定。</li>
          <li>地區：台灣，以及第 4 節服務商處理資料的所在地區（主要為日本與美國）。</li>
          <li>
            對象：我們，以及第 4
            節所列、受我們委託處理資料的服務商；除依法令或主管機關要求外，不會提供給其他第三人。
          </li>
          <li>方式：在提供本服務所必要的範圍內，以電子方式自動或人工處理與利用。</li>
        </ul>
      </Section>

      <Section title="4. 委託處理的服務商">
        <p>本服務仰賴下列服務商運作，它們僅能依我們的委託處理資料，並受各自的隱私權政策規範：</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <strong>Clerk</strong>（美國）：登入與帳號管理。
          </li>
          <li>
            <strong>Supabase</strong>：資料庫，儲存您的帳號與財務資料。
          </li>
          <li>
            <strong>Vercel</strong>（日本東京）：網站與 API 伺服器，處理伺服器紀錄。
          </li>
          <li>
            <strong>Sentry</strong>（美國）：錯誤報告。
          </li>
          <li>
            <strong>PostHog</strong>（美國）：App 匿名使用統計。
          </li>
          <li>
            <strong>Google Analytics</strong>（美國）：網站流量統計。
          </li>
          <li>
            <strong>Apple</strong>、<strong>RevenueCat</strong>
            （美國）：App 內購買的付款與訂閱狀態管理。RevenueCat
            只會收到一組由帳號識別碼推導出的代碼，不會收到您的電子郵件或姓名。
          </li>
          <li>
            <strong>Expo</strong>（美國）：App 的更新檔下載。
          </li>
          <li>
            <strong>市場資料來源</strong>
            ：為顯示股價、匯率、基金淨值等資訊，伺服器會向公開的市場資料供應商查詢，查詢內容只有商品代號，
            <strong>不包含</strong>您的任何個人資料。
          </li>
        </ul>
      </Section>

      <Section title="5. Cookie 與類似技術">
        <p>
          網站使用維持登入所必需的 Cookie；正式網站另使用 Google Analytics 的 Cookie
          統計瀏覽情形，並已關閉 Google
          信號與廣告個人化功能，資料不會用於廣告。您可以在瀏覽器設定中封鎖或刪除 Cookie，或安裝
          Google 提供的 Google Analytics 停用外掛程式；封鎖必要 Cookie 會使您無法登入網站。
        </p>
        <p>
          App
          會在您的裝置上保存登入狀態、偏好設定與上述匿名識別碼；您登出時，裝置上的帳號資料會一併清除。
        </p>
      </Section>

      <Section title="6. 跨境傳輸">
        <p>
          第 4
          節的服務商在台灣境外處理資料，因此您的個人資料會傳輸至日本、美國等地。我們只選用採取存取控制與傳輸加密等安全措施的服務商，且不會將資料傳輸至主管機關依法限制的國家或地區。
        </p>
      </Section>

      <Section title="7. 資料安全">
        <p>
          所有傳輸皆以 HTTPS
          加密；資料庫啟用存取控制，每一筆查詢都以您的帳號識別碼隔離，確保您只能存取自己的資料。App
          可開啟 Face ID／Touch ID 鎖定，生物辨識由 iOS 在您的裝置上完成，我們<strong>不會</strong>
          取得您的生物特徵資料；App
          切換到背景時也會遮住畫面上的金額。儘管我們採取合理的技術與管理措施，仍無法保證任何網路傳輸或儲存方式百分之百安全。
        </p>
      </Section>

      <Section title="8. 保存與刪除">
        <p>
          您可以隨時在 App
          的「設定」→「刪除帳號」，或網站的「更多」→「刪除帳號」，永久刪除帳號。刪除會立即移除您的帳號、所有財務紀錄、訂閱紀錄，以及
          RevenueCat 中的訂閱資料，且無法復原。
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            刪除帳號<strong>不會</strong>取消 Apple 的訂閱，請先在 iPhone 的「設定」→ Apple 帳號
            →「訂閱項目」取消，以免繼續扣款。
          </li>
          <li>Apple 依其規定保存的購買紀錄不在我們的控制範圍內。</li>
          <li>
            伺服器紀錄、錯誤報告與統計資料不會在刪除帳號時逐筆移除，而是依各服務商的保存期限自動刪除；App
            使用統計本來就不與您的帳號連結。
          </li>
        </ul>
      </Section>

      <Section title="9. 您的權利">
        <p>依《個人資料保護法》第 3 條，您可以就您的個人資料行使下列權利：</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>查詢或請求閱覽。</li>
          <li>請求製給複製本。</li>
          <li>請求補充或更正。</li>
          <li>請求停止蒐集、處理或利用。</li>
          <li>請求刪除。</li>
        </ul>
        <p className="mt-3">
          您記錄的財務資料可以直接在 App 或網站上查看、修改與刪除，也可以依第 8
          節自行刪除帳號。其他請求請以下方電子郵件與我們聯繫，我們會在確認您的身分後，於法定期間內處理：查詢、閱覽與製給複製本為
          15 日內，補充、更正、停止蒐集處理利用與刪除為 30 日內；如需延長，會以書面告知原因。
        </p>
      </Section>

      <Section title="10. 不提供資料的影響">
        <p>
          您可以自由選擇是否提供個人資料。登入所需的帳號資料是使用本服務的必要條件，未提供將無法建立帳號；財務資料由您自行決定是否記錄，未記錄的部分本服務就無法為您計算與顯示。
        </p>
        <p>若您記錄他人的資料（例如家人保單上的被保險人姓名），請確認您已取得對方同意。</p>
      </Section>

      <Section title="11. 兒童隱私">
        <p>
          本服務並非針對未滿 13
          歲之兒童設計，我們不會在知情的情況下蒐集兒童的個人資料；若您認為兒童向我們提供了個人資料，請與我們聯繫，我們將儘速移除。未成年人訂閱付費方案，應先取得法定代理人同意。
        </p>
      </Section>

      <Section title="12. 政策變更">
        <p>
          我們可能因法令或服務內容調整而更新本政策，更新後會公布於本頁並修改上方的「最後更新日期」；如有影響您權益的重大變更，我們會另在
          App 或網站上通知。
        </p>
      </Section>

      <Section title="13. 聯絡我們">
        <p>若您對本政策有任何疑問，或希望行使您的權利，歡迎透過電子郵件與我們聯繫：</p>
        <p className="mt-2">
          <a className="font-medium text-[#374254] underline" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
        </p>
      </Section>
    </main>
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
