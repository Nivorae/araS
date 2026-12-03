import type { FaqItem } from "../landing-faq";

/**
 * Support-only questions, rendered by /support's 常見問題 section and marked up
 * as its FAQPage, so the markup always matches the page. The general ones (what
 * araS is, login, data safety, account deletion) are marked up once, on the
 * homepage: Google wants a Q&A that appears on several pages marked up on one
 * of them only. public/llms-full.txt repeats every answer word for word (a test
 * checks it), so change both together.
 */
export const SUPPORT_FAQ: FaqItem[] = [
  {
    q: "換了新手機，Premium 要怎麼恢復？",
    a: "Premium 跟著你的 araS 帳號，不是跟著手機：在新手機用原本的帳號（Apple、Google 或 LINE）登入就會自動恢復，不需要重新購買。若登入後仍顯示免費版，可以在 iOS App 的「設定」點「升級 Premium」，再點「回復購買」，並確認手機登入的是當初購買時使用的 Apple ID；還是無法恢復的話，請來信告訴我們。",
  },
  {
    q: "可以在網頁版訂閱 Premium 嗎？",
    a: "目前不行。Premium 只能在 iOS App 內透過 Apple App Store 訂閱，網頁版沒有付費頁面；在 iOS App 訂閱後，用同一個帳號登入網頁版，Premium 功能就會自動開啟。",
  },
  {
    q: "訂閱可以退款嗎？",
    a: "Premium 透過 Apple App Store 付款，退款依 Apple 的政策辦理，araS 無法直接處理退款。如需退款，請到 Apple 的「回報問題」網站（reportaproblem.apple.com）提出申請。",
  },
  {
    q: "回報問題時要提供哪些資訊？",
    a: "來信時請附上你使用的裝置型號與 iOS 版本（使用網頁版的話，請附上瀏覽器名稱），以及問題發生的步驟與畫面截圖，能幫助我們更快找到原因。",
  },
];
