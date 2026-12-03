/**
 * Landing-page FAQ. Single source shared by the visible `<Faq>` section
 * (landing-content.tsx) and the `FAQPage` JSON-LD (page.tsx) so the structured
 * data always matches the rendered text — a Google requirement for FAQ rich
 * results. Answers are plain text (no markup): the JSON-LD needs them raw and
 * the UI renders them as-is. public/llms-full.txt repeats every answer word for
 * word (a test checks it), so change both together.
 */
export interface FaqItem {
  q: string;
  a: string;
}

export const LANDING_FAQ: FaqItem[] = [
  {
    q: "araS 是什麼？",
    a: "araS 是一款個人資產管理工具，把資產、負債、收支交易、投資組合、保險與退休規劃整合在同一個介面，即時計算並呈現你的淨值全貌。提供 iOS App 與網頁版（arasasset.com）；Android App 尚未上架，Android 使用者可直接使用網頁版。",
  },
  {
    q: "araS 免費嗎？",
    a: "是，araS 可以免費使用。免費版可建立最多 20 筆資產或負債項目；需要更多額度與進階功能時，可訂閱 Premium 方案。",
  },
  {
    q: "Premium 訂閱包含什麼？如何取消？",
    a: "Premium 解除 20 筆資產或負債的上限，並開啟保單管理、資產配置分析、股息紀錄與再投資，以及退休頁的「理財規劃」模式。目前只能在 iOS App 內透過 Apple App Store 訂閱，可選擇月繳或年繳，實際價格以 App 內顯示為準；訂閱後用同一個帳號登入網頁版，也會自動套用 Premium。還沒訂閱前，可以先在 iOS App 的「示範模式」用範例資料試用所有 Premium 功能。訂閱會自動續訂，你可以隨時在裝置的「App Store 帳戶設定」中關閉自動續訂，於當期結束後生效。",
  },
  {
    q: "要怎麼登入？需要設定密碼嗎？",
    a: "araS 透過 Google 或 LINE 帳號一鍵登入，iOS App 另可用 Apple 帳號登入，不需要另外設定或記憶密碼。",
  },
  {
    q: "我的財務資料安全嗎？",
    a: "你的資料以 HTTPS 加密連線傳輸，並且僅與你的帳號關聯，只有你本人能存取。我們不會販售你的個人資料，也不會用於廣告追蹤。",
  },
  {
    q: "可以用 Face ID 鎖住 App 嗎？",
    a: "可以。iOS App 支援 Face ID 或 Touch ID 解鎖：在「設定」開啟後，每次打開 App，或離開超過 1 分鐘再回來，都需要先解鎖，辨識失敗時可改用手機密碼。辨識由 iOS 在手機上完成，araS 不會取得你的臉部或指紋資料。",
  },
  {
    q: "可以管理哪些類型的資產？",
    a: "現金、銀行存款、數位錢包（LINE Pay、街口支付、Apple Pay）、股票與基金、加密貨幣、貴金屬、不動產、車輛與應收款都能記錄；負債包含貸款與信用卡；保單也能集中管理（Premium）。每個帳戶都能記下收入、支出與帳戶之間的轉帳。美股、海外股票（英股、港股、日股等）、加密貨幣與貴金屬等非台幣資產，會在顯示時自動換算成新台幣。",
  },
  {
    q: "可以記錄股票股利、計算殖利率嗎？",
    a: "可以，這是 Premium 功能。每檔股票都能登錄領到的股利，選擇是否入帳到指定的流動資金帳戶，也能一鍵再投資回同一檔股票；股息總覽會彙整當年股息、殖利率與明細。網頁版與 iOS App 都能使用。",
  },
  {
    q: "網頁版和手機 App 的資料會同步嗎？",
    a: "會。網頁版與 iOS App 共用同一個帳號與同一份資料，在任一裝置登入後都會即時同步。Face ID 解鎖、每月記帳提醒、示範模式與 Premium 訂閱目前只在 iOS App 提供。",
  },
  {
    q: "要怎麼刪除我的帳號與資料？",
    a: "登入後在 App 內點選「設定」→「刪除帳號」並確認，帳號與所有相關資料會立即永久刪除、無法復原。有訂閱 Premium 的話，刪除帳號不會取消 Apple 的訂閱，請先在「App Store 帳戶設定」中取消。若你無法登入 App，也可以寄信到 milk88084@gmail.com，主旨註明「刪除帳號」，並使用註冊時的電子郵件來信。",
  },
];
