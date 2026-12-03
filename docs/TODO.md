# 目前進度

> 這份文件取代記憶體裡的 `project_open_tasks_*` 系列。跟著 git 走、隨時可看，
> 不需要透過 Claude 對話才能存取。過時的段落請直接刪掉或改掉，不用保留歷史 ——
> 歷史交給 git log 和 CHANGELOG.md。

最後整理：2026-12-03

## 下一步

- **全專案稽核（程式碼完成、待上線，2026-12-03）** —— 分支 `fix/full-project-audit`，只在
  本機、還沒 push。它是從 `develop` 開的（不是 main），所以只能合回 develop。修了什麼看
  `git log develop..fix/full-project-audit`。需要原生 build 的三項另外放在
  `fix/native-light-mode-ipad-orientation`（淺色模式、iPad 鎖直向＋`requireFullScreen`、
  `eas.json` 拿掉個人 Apple ID），**下次送審時才合**：`eas.json` 也算進 fingerprint，先合會讓
  OTA 到不了現有的 1.6。送審前先在 EAS 設好 App Store Connect API Key（`apps/mobile/RELEASE.md`）。

  上線順序**不能反**：
  1. **先設 Vercel 環境變數（Production）**，名稱與取得方式見 `.env.example`：
     - `APP_STORE_API_KEY_ID`／`APP_STORE_API_ISSUER_ID`／`APP_STORE_API_PRIVATE_KEY`（＋已有的
       `APPLE_ROOT_CA_CERTS_BASE64`）：「回復購買」與購買後直接向 Apple 核對
       （`/api/entitlements/sync`）。沒設也能上線，只是退回等 Apple 通知的舊流程。
     - `REVENUECAT_SECRET_API_KEY`：刪帳號時一併刪 RevenueCat customer。沒設就跳過這步。
     - 選用：Upstash Redis（`UPSTASH_REDIS_REST_URL`／`_TOKEN`，或 Vercel 整合給的
       `KV_REST_API_URL`／`_TOKEN`），讓 rate limit 由所有 instance 共用計數；沒設時每個
       instance 各算各的（較寬鬆，但不會誤擋）。啟用的話隱私權政策 §4 要加上 Upstash。
  2. **部署後端／網頁**（`/create-pr` → develop → release PR → main）。新版 App 的「新增紀錄」
     改送 `delta`、貸款編輯改送 `balance`，舊後端不認識這兩個欄位會**默默忽略**（回 200 但
     餘額沒動），所以後端一定要先上。
  3. **再對正式庫套 migration**（Vercel build 不會跑 migration）：
     `20261203090000_tune_indexes`、`20261203090100_drop_user_id_migration`。後者 drop 掉
     `UserIdMigration`，一定要等不再讀它的新程式上線後才套。正式庫的連線字串只在當次指令
     指定，不要寫進 `.env`。
  4. 網頁上線後：Search Console 對 `/`、`/about`、`/privacy`、`/support`、`/terms` 要求建立
     索引，跑 `pnpm --filter @repo/web indexnow`；確認 `ara-s-web.vercel.app` 的頁面 308 到
     `arasasset.com`、`/api/*` 沒被轉址；開 `/sw.js` 確認預快取只剩 3 個 public 檔；手機上點
     `arasasset.com/terms` 應開 Safari 而不是 App（Apple 的 AASA CDN 有快取，可能要等一天）。
  5. **舊帳務資料**：修好的帳務 bug 只會阻止新的錯誤，正式庫裡已經算錯的不會自己變對。用
     `pnpm --filter @repo/web db:diagnose` 對正式庫跑一次（只讀，不寫入），看有哪些項目受影響
     再決定怎麼修。
  6. **再發 App OTA**（全部是 JS，`/mobile-release`）：fingerprint 應仍是 `83228e8…`（稽核分支
     最後一次確認沒變）；更新 `app.json` 的 `expo.extra.whatsNew`。1.5 以前的 binary 收不到
     OTA，它們送的 `value` 後端仍然接受。

  上線前要在真機（TestFlight 或 development build）看過的 App 改動 —— 這些只做過型別檢查與
  單元測試：
  - 理財規劃的淨資產改成跟首頁同一個數字（投資用市值、排除「納入圖表」關閉的項目），以前是成本
    價加總全部項目；資產損益頁的資產數字標成「資產（成本）」。首頁標題「Net Worth (TWD)」改成
    「淨資產（TWD）」。
  - 頂端浮動導覽列的留白從 60 改成 76pt（原本蓋住各分頁內容 8pt），三個分頁內容都往下移。
  - 登入頁改成單欄排版（大字體時按鈕不再撞到 logo）、資產詳情頁改成虛擬化清單、未儲存的表單
    離開前會確認、iOS「減少動態效果」開啟時動畫改成直接跳到結果。
  - 免費使用者點「新增保單」、「新增股利」、「再投資」會直接進付費牆，而不是填完才被擋。

  稽核發現但還沒處理的（被中斷的子代理沒做完，或只做了一部分；編號對應對話裡的稽核報告）：
  - **效能**：行情一檔一檔抓（網頁 M14、App M7），要做批次報價 API；網頁整個 store 訂閱讓
    常駐的大面板一起重繪（L4）；關著的面板和 recharts 仍在首屏 chunk（L5，部分）；App bundle
    帶整包 lucide 和 RevenueCat 的 web-billing UI（L8）。
  - **網頁無障礙／UX**：關掉的全螢幕頁仍可聚焦、焦點與 Esc 管理（M7，部分）；部分數字對比度
    （M9，部分）；長表單的錯誤訊息在最底下、不會朗讀（M13）；矮螢幕被固定高度裁切（L1）；
    大數字不會縮字（L2）；淨值圖切換區間不重設 tooltip、沒有文字替代與鍵盤操作（L8）；觸控目標
    < 44px（L9，部分）；沒有 `<form>`，Enter 不會送出（L10）；英文／解析錯誤直接顯示給使用者、
    401 沒處理（L11，部分）。
  - **App**：冷啟動沒網路時停在啟動畫面、沒有重試（M1）；較舊的回應可能蓋掉較新的資料（L2）；
    deep link 路徑對應剩下的部分（L3）；重裝 App 後 Keychain 裡的登入還在，但 App 鎖被關掉（L4）；
    登出／刪帳號後裝置上仍留有該帳號的理財規劃輸入、每月提醒與 RevenueCat 身分（L5）；Sentry
    沒有 source map、HTTP breadcrumb 帶著持股代號（L9）；`RELEASE.md` 描述的訂閱機制跟實際不同
    （L16）。App UI 的 33 項清單沒有逐項核對，已提交的涵蓋減少動態效果、字級上限、純圖示按鈕
    標籤、只靠顏色表示的選取狀態、離開確認與長列表虛擬化。
  - **隱私權政策**：沒寫 Supabase 資料所在區域。
  - **本機環境**：根目錄 `.env` 的 `NODE_ENV=development` 會讓本機 `next build` 失敗（要在指令
    前加 `NODE_ENV=production`）；repo 上一層資料夾有個多出來的 `package-lock.json`，讓 Next
    把 workspace root 判斷錯（build 時的警告）。

- **Storybook（進行中，2026-11-19）** —— 分支 `feature/storybook`，從 parity commit
  `61ba9b0` 開出（parity 已在 develop、還沒上 main，從 main 開會看不到那些元件）。
  已完成：`apps/web/.storybook/`（store 走 guest 模式載 demo.json、Tailwind 4）、
  `components/ui/*` 全部、`packages/ui` 的 Button/Card、finance 的 10 個元件、CI
  `Storybook Build` job。剩下：
  1. 還沒寫 stories 的元件：`AccountFormPage`、`InsuranceFormPage`、
     `InsuranceOverviewPage`、`RetirementPage`、`DividendSection`／`DividendForm`／
     `DividendOverview`、`ReinvestSheet`、`FxCalculatorSheet`、`StockPickerPage`、
     `AssetAllocationView`、`layout/BottomNav`。這些會直接打 `/api/*`
     （報價、股息、配置、Premium），要先加 fetch mock（例如 MSW）才看得到有資料的畫面。
     做法：MSW 當預設、登入狀態下跑，guest 只當其中一種變體；不要直接疊在現在的
     guest 模式上，不然登入後的程式分支還是看不到。用到 Clerk 的元件改用
     `sb.mock("@clerk/nextjs")`，並用同一個 session 參數同時決定 Clerk 和 `isGuest`。
  2. 可再考慮：`eslint-plugin-storybook`、`@storybook/addon-vitest`（把 stories 當元件測試跑）。
  3. `apps/web/tsconfig.json` 現在含 `.storybook/` 和 stories，`next build` 的 type-check
     會多載入 Storybook 型別（實測 tsc +3.8s、+130MB）。要省的話，拆出
     `tsconfig.storybook.json`，並用 `next.config.ts` 的 `typescript.tsconfigPath` 排除它們。

- **網頁版與手機版同步（進行中，2026-11-11）** —— 分支 `feature/web-mobile-parity`，
  已合進 develop（#179），還沒上 main。已移植：理財規劃模式、資產頁（市值、納入圖表規則、漩渦空狀態、
  排序、進場動畫）、新增流程（輪番卡、新增記錄／編輯帳戶／貸款編輯三種模式、依金額＋
  換匯計算機、pricePerShare）、詳情頁（交錯卡片、股息 2×2 卡、日曆選日期、台股紅漲綠跌）、
  資產損益頁（折線圖＋tooltip、分段切換動畫、台股／美股比例）、設定頁、保單總覽 3D 卡片、
  換帳號清快取。剩下：
  1. **登入狀態下實測**：這次只在訪客（demo 資料）模式下用瀏覽器看過，Premium、保單、
     股息、全域「+」都只有單元測試。
  2. 已刪除不再被引用的網頁獨有元件（2026-11-11）：`LoanDetailSheet`（攤還表／同步，
     貸款改走詳情頁）、`AmortizationTable`、`RecurrenceFormPage`、`AddItemActionSheet`、
     `AddPortfolioItemModal`、`AssetTreemap`、`FinanceCategoryCard`、`PnlChart`、
     `PortfolioSection`、`hooks/useExchangeRate.ts`。後端 `/api/loans/[id]/rate|sync`
     沒有 client 在用，已在稽核分支刪除；`/api/recurrences`、`/api/portfolio` 沒動（手機或
     資料流程仍可能用到）。
  3. 刻意沒搬：Face ID、記帳提醒、IAP 付費／管理訂閱、示範模式、OTA 更新內容（鈴鐺）。
     保單編輯在網頁是開全頁表單，手機是在放大的卡片裡直接編輯。

- **海外股票 + 安全審查修正 —— 已上線**（2026-10-05）。網頁端隨 release PR #171
  上 `main`，手機端 OTA（iOS update group `c5506a77`，runtime `83228e8`，只有 1.6 收得到）。
  規格：`docs/superpowers/specs/2026-10-02-overseas-stocks-design.md`。剩下：
  1. ~~更新行銷頁與 `llms.txt`~~ —— 2026-10-05 上線（#175、#176），已送 IndexNow；
     Search Console 對 `/`、`/about` 要求建立索引。
  2. **#162（RevenueCat 換帳號 logIn）沒做真機驗證**就上線了（使用者決定跳過）。
     之後若有人反映換帳號後 Premium 記錯人，從這裡查起。要驗證的話：preview build
     （Ad Hoc 描述檔 2026-10-05 已重做，含推播與 Associated Domains）會覆蓋手機上的
     正式版，用 Sandbox 測「A 登入 → 登出 → B 登入 → 購買 → Premium 給的是 B」。
  3. 安全審查仍未處理：Supabase Data API 開關（後台曾 `Failed to fetch`，換網路再關；
     RLS 已上線，即使沒關也讀不到資料）。`appleAccountToken` 不帶密鑰**刻意不改** ——
     改 HMAC 會讓現有訂閱者的續訂通知對不上。審查報告在
     `~/security-audit-skill/araS/run-1/`（repo 外）。
  - 新增資料表時，migration 要一併 `ENABLE ROW LEVEL SECURITY`（見 RLS
    migration 開頭註解）。

**1.6 已通過 Apple 審核並上線**（2026-10-05）。build 19（commit `30c89b6`，
runtime `83228e8`）。從現在的 `main`／`develop` 發的 OTA 只有 1.6 收得到，1.5 以前
的使用者要更新 App 才拿得到新東西。`fingerprint.config.js` 的規則已在 build 19 生效，
發 OTA 前照常更新 `whatsNew` 即可，不用再暫移設定檔。

- **真機驗證剩餘項目**（1.5 留下來的）—— Face ID 已確認正常（2026-09-18）。剩 Android
  指紋解鎖、通知點回首頁、Android `SUBSCRIPTIONS_SUPPORTED` 沒影響 iOS 付費流程。
- **B. Android 封閉測試** —— 使用者決定暫緩，先不處理（2026-09-18）。純
  Play Console 後台操作，不碰程式碼，細節仍留在下方備查。

## A. 1.5 iOS binary —— 已上線（2026-09-18）

build **17**（commit `9781a80`，version 1.5，SDK 57）建置成功並已 `eas submit`
上傳到 App Store Connect。1.4 之後連續六次失敗（build 11–16）的原因是兩個不同的問題：

1. **Install 階段掛在 sharp** —— EAS 預設建置映像在 1.4 之後換成
   `macos-tahoe-26.5-xcode-26.6`，sharp 的 install script 找不到預編譯檔、改從
   原始碼編譯然後死在 `Please add node-addon-api to your dependencies`。
2. **釘回舊映像會改成死在 Xcode** —— `expo-modules-jsi@57.1.0` 用了 `weak let`
   （Swift 6.2 語法），舊映像的 Xcode 26.0 編不過。**SDK 57 需要 Xcode 26.1+，
   所以釘舊映像這條路是死的**，只能用新映像並解決 sharp。

**解法**（commit `9781a80`）：`ignoredOptionalDependencies: [sharp]`。

⚠️ 兩個踩過的坑，之後遇到類似狀況別再走一遍：

- **`ignoredBuiltDependencies` / `neverBuiltDependencies` 在 EAS 上無效。**
  EAS 的 `pnpm install` 跑在「允許所有 build script」模式下（pnpm 10 預設應該
  擋下全部並印出 `Ignored build scripts`，但 log 裡一個都沒擋），黑名單會被蓋過去。
  `ignoredOptionalDependencies` 是**解析階段**的設定、直接寫進 lockfile，
  `--frozen-lockfile` 的安裝根本看不到那個套件，所以才有效。
- **光從 `apps/web/package.json` 移除 sharp 不夠** —— 它同時是 `next@15.5.18`
  的 optionalDependency，兩邊都要處理才會從 lockfile 消失。

sharp 全 repo 只有 `apps/web/scripts/gen-icons.mjs`（一次性產圖示）用得到，
重跑方式寫在那支檔案的開頭註解。Vercel 上 Next.js 的圖片最佳化用平台自己提供的
sharp，不受影響。

⚠️ `overrides` 與 `ignoredOptionalDependencies` 同時存在於 `package.json` 和
`pnpm-workspace.yaml`，**兩邊要一起改**：pnpm 10+ 只讀 workspace、pnpm 9 只讀
package.json，而本機的 `packageManager` 是 9.14.2、EAS 用的是 10.16.1。

### 1.5 真機驗證（要 TestFlight 或 development build）

- [x] Face ID 解鎖：正常
- [ ] Android 指紋解鎖
- [ ] 點通知回首頁。Expo Go 裡通知掛在 Expo Go 名下，完全滑掉時點擊只會開
      Expo Go 首頁，不是程式的問題
- [ ] Android 那組 `SUBSCRIPTIONS_SUPPORTED` 改動沒有影響 iOS 的付費流程
      （理論上 iOS 恆為 true、行為不變，但沒實機驗過）

### 1.6 —— 已上架（2026-10-05）

build **19**（commit `30c89b6`，runtime `83228e8`）。兩個送審時踩過的坑：

- build 18 失敗在 `CONFIGURE_EXPO_UPDATES`（本機與 EAS 的 fingerprint 不同），
  #154 修正，原因見 `/mobile-release` 的 gotchas
- `eas submit` 被 Apple 擋下（403 `REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED`，
  Developer Program 許可協議更新未接受），帳號持有人接受後約 10 分鐘才生效

iOS 最低版本 16.4 不用另外做：SDK 57 的 prebuild 範本已寫死 16.4，2026-10-01 從
build 17 的 IPA 讀到 `MinimumOSVersion = 16.4`，也就是 1.5 起就已經是 16.4。

### ⚠️ 事故記錄：2026-09-18 第一次 OTA 漏帶環境變數

SDK 57 之後第一次 `eas update` 直接踩上這個清單本來就列著、但因為 1.5 是走
native build 上架、升級以來沒發過 OTA 而一直沒補的坑：EAS 後台 production
環境變數是空的，`eas update --environment production` 打出的 bundle 沒有
`EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`，App 一啟動就拋錯（`app/_layout.tsx:86-90`
的 `if (!publishableKey) throw`）。已補上 6 個 `EXPO_PUBLIC_*` 變數
（`eas env:create production ...`，plaintext）並重發一次 OTA 蓋掉壞版本，
重發後已用 dry-run grep 確認 bundle 內容正常。

**之後每次 OTA 前都要做**：`eas env:list --environment production` 確認變數
還在（帳號設定被清或換專案時可能再次消失），發布指令的輸出開頭要看到
`Environment variables ... loaded from the "production" environment on EAS:`
列出全部變數名稱，而不是 `No environment variables ... found`。發完後務必
grep dist bundle 驗證關鍵字串（Clerk key 前綴、API URL host）真的有進去，
不能只看指令 exit code 0 就當作成功。

修完環境變數重發後，OTA 的 runtime version（fingerprint）跟已上架的 build 17
**還是對不上**——這是同一次事故裡的第二個獨立問題，比環境變數更根本：

1. **`app.json` 的 `extra`（含 `whatsNew`）預設會被算進 fingerprint。**
   `@expo/fingerprint` 的預設 `sourceSkips` 沒有排除 `extra`，所以只要照
   `/mobile-release`、`/git:changelog --ota` 教的方式在發 OTA 前順手更新
   `whatsNew` 文案，fingerprint 就一定會跟已經上架、用舊 `whatsNew` 內容建出來
   的 native binary 兜不起來——OTA 因此送不到任何人手上，而且完全沒有錯誤訊息。
   已加 `apps/mobile/fingerprint.config.js`（`sourceSkips:
["ExpoConfigExtraSection"]`）排除 `extra`，從 1.6（build 19）起生效。
   **不要刪這個檔案**——刪掉之後本機算出的 fingerprint 會跟 build 19 對不上。
2. **`apps/mobile/eas.json` 在 Windows 上被 `core.autocrlf` 轉成 CRLF**，但
   git 裡存的、EAS 雲端建置環境用的是 LF——這個檔案被當原始位元組算進
   fingerprint，換行符不同雜湊值就不同。已加 `.gitattributes` 強制這個檔案
   （與 `apps/mobile/.gitignore`）用 LF checkout。

**用官方指令驗證，不要自己手動比對**：`eas fingerprint:compare --build-id
<真正在架上的 build id> --environment production` 會直接告訴你本機現在的
fingerprint 跟指定 build 是否一致，比自己 grep bundle 猜測可靠。`eas
build:list --platform ios --limit 5 --json --non-interactive` 可以查到目前
上架 build 的 id 與它的 `runtimeVersion`（1.6 = build 19，runtime `83228e8`）。

## B. Android 首次上架 Google Play（純免費版）

決策：**首發不含訂閱付費**。後端零 Google Play 購買處理（`apps/web/services`
搜不到 androidpublisher / RTDN），訂閱驗證 100% 綁 Apple 的 App Store Server
Notifications，Android 要賣訂閱是獨立的一整塊工程。

程式端已完成：Android 沒有 RevenueCat key 時不再顯示 `PREVIEW_PLANS` 的假價格
（新增 `SUBSCRIPTIONS_SUPPORTED`，`lib/purchases.ts`，把「Expo Go 沒有原生模組」
和「這個平台根本沒商店」分開）；free 使用者不再看到升級卡片，**已是 Premium 的
仍然看得到**（權限綁 Clerk userId，在 iPhone 買過的人在 Android 也是 Premium）；
「管理訂閱」在 Android 改為說明用 Alert，不外連 Apple 訂閱頁（anti-steering）。

Play Console 端（**只能由你在後台做**）：

- [x] 建立應用程式、上傳第一支 `.aab`（versionCode 4、fingerprint runtime）、
      送出**封閉測試**（測試群組 `version1`，2026-09-01）
- [x] 商店資訊（素材、隱私權政策網址、資料安全性表單、內容分級、目標對象、
      廣告聲明）—— 2026-09-01 確認檢查清單已無待辦項
- [ ] **確認 ≥12 位測試者實際 opted-in** —— 門檻算的是真的點連結加入的人數，
      不是填進去的 email 數。權威位置：Play Console → 測試 → **正式版存取權**，
      那頁直接顯示「X / 12 位測試人員」與「Y / 14 天」的進度，不要用猜的
- [ ] 等封閉測試版本**通過 Google 審查並實際上線** —— 14 天是從測試者裝得到
      的那天起算，不是從按提交那天
- [ ] 連續維持 14 天
- [ ] 跑滿後在「正式版存取權」頁提出申請（一份獨立表單，問測試期間學到什麼）
- [ ] 通過後才能建立正式版並送正式審查

⚠️ **12 人算的是實際 opted-in 的帳號，不是你填進去的 email 數。** 2026-09-01
的實際狀態是「已加 email、0 名選擇參加」。對方必須用清單上那個 Google 帳號打開
「加入測試網址」並點成為測試人員，計數器才會動。算帳號不算裝置；中途退出人數
會掉。**內部測試（最多 100 人）不算數。**

規則適用範圍：只有 **2023-11-13 之後建立的個人開發者帳號**要跑這關；公司／組織
帳號（需 D-U-N-S）與更早的個人帳號都免除。若 Android 使用者湊不到 12 個，
改用組織帳號是唯一能跳過這 14 天的路。

之後才需要做（不阻塞首發）：

- [ ] 正式版上架後，把網站上「Android App 尚未上架」的說法改回來（2026-12-03 改的
      12 處，都在 `apps/web/`）：`app/page.tsx` 的 `operatingSystem`、`app/landing-faq.ts`
      Q1／Q7、`app/landing-content.tsx` Showcase 段、`app/about/page.tsx`、`public/llms*.txt`
- [ ] `eas.json` 的 `submit.production` 目前**只有 ios**。要用 `eas submit
--platform android` 自動送件，需要 Google Cloud service account JSON 並在
      Play Console 授權；首版手動上傳之後再補，可省下之後每次的手動步驟
- [ ] Android App Links：`app.json` 的 `android.intentFilters` 只有
      `ara-s-web.vercel.app`，沒有 `arasasset.com`（iOS 兩個都有）。要真正生效
      還需要在網站放 `/.well-known/assetlinks.json`，內容要填 **Play 應用程式
      簽署**的 SHA-256 指紋 —— 那個指紋要等第一次上傳到 Play 之後才拿得到，
      所以只能等首發完成再做
- [ ] Android 訂閱付費：Play Console 訂閱商品 + RevenueCat Android app/key +
      後端接 Google Play RTDN 與 androidpublisher 驗證 + `entitlements` 支援
      雙來源。在那之前 Android 免費使用者受 `FREE_ENTRY_LIMIT = 20` 限制且
      無解鎖途徑，保單／資產配置／股息同理

## 已完成但還沒放出來的功能

### 基金淨值 — 程式碼已上 production，入口關著

實機驗證通過（搜尋 → 綁定 → 取淨值 → 市值都正確），2026-08-28 決定先不對使用者
開放。開關是 `apps/mobile/lib/stockConstants.ts` 的 **`FUND_NAV_ENABLED`**
（現為 `false`）：關著時詳情頁沒有「獲取淨值／更新淨值」與「重新選擇基金」、
不抓淨值、已綁定的基金也不併入清單市值。

後端 `/api/funds/*`、服務層與 15 個測試都留著，`Entry.stockCode` 上綁好的代碼
也留著 —— 要放出來把旗標改成 `true` 即可，不需要重寫。資料源與四個實測踩到的
坑記在 `docs/superpowers/specs/2026-08-28-fund-nav-design.md`。

三條呼叫路徑全被旗標擋住：`useInvestmentMarketValues.ts:107`（`targets` 用
`isPriceable()` 過濾）、`entry/[id].tsx:326`（`if (!isFundEntry) return`）、
`FundPickerSheet` 搜尋（兩個開啟入口都在 `{isFundEntry && …}` 內，sheet 自身
effect 另有 `if (!visible) return`）。

## 網頁版 SEO / GEO

程式面**已全部完成並上 production**（GA4、JSON-LD `@graph`、BreadcrumbList、
`/about` 頁、可引用的事實句改寫、landing FAQ、`llms.txt` / `llms-full.txt`、
`Content-Signal` robots.txt、IndexNow、`softwareVersion`）。細節見 `CLAUDE.md`
的「Web SEO / GEO」段落——那裡列了所有必須同步的 SEO 介面。

`geo-reports/GEO-AUDIT-REPORT.md`：**50/100（2026-09-02）**。技術地基強
（SSR / robots 全開 / sitemap / 安全標頭），**剩下的天花板是 off-site 品牌權威，
改 code 到不了**。Google 搜不到 `arasasset.com` 不是壞掉、也已進索引，純粹是
排名問題：零外部連結、內容太薄、品牌詞「araS」撞 Aras Corp / 艾瑞斯資訊。

剩下的全是帳號類手工事項：

- [ ] Google Play 商店資訊「網站」欄填 `arasasset.com`（App Store 已填）
- [ ] 開一個 LinkedIn 或 FB 專頁 + 一個 Threads/IG，全部串進 `page.tsx` 的
      `SAME_AS`
- [ ] 投 Product Hunt + 1~2 個台灣 App 目錄
- [ ] 爭取 ≥1 篇第三方台灣理財 App 介紹提到 araS（塔科女子 / 蘋果仁 / vocus）
- [ ] 在 PTT Tech_Job / Dcard 理財 / Threads 發一篇真誠的「我做了這個」。Medium
      已發兩篇（2026-09-09 上架紀錄、09-10 退休問題，作者「Max」，都用「araS」並連回
      `arasasset.com`），已串進 founder 的 `sameAs` 與 `llms.txt`；之後新文章也一樣
      要加進 `llms.txt`／`llms-full.txt` 的「開發者文章」
- [ ] 之後每 1~2 週看 GSC 成效報表

## 技術債（不阻塞任何事）

- [ ] **`pnpm audit` 剩 3 個 high、0 critical**（2026-11-19：4 critical / 16 high →
      0 / 3；`next` 15.5.29、`@sentry/nextjs` 10.78、`overrides` 補 vite／tinypool／
      source-map-js／node-forge／compression）。剩下三個都是刻意不修：
  - `deepmerge-ts@7`：`prisma` 的傳遞依賴，要升 Prisma 7 這個大版本。
  - `zod@3.25.76`（GHSA-mrhx-c7xc-m3w5，修補版只有 zod 4）：web API 和 shared 直接用到。
    已在程式碼這邊擋：唯一接收陣列的請求 schema（保單 `coverage`）改用
    `boundedArray()`，超過長度就不再解析元素。之後新增任何接收陣列的 schema 都要用它；
    完整修法是升 zod 4。
  - `decode-uri-component@0.2.2`：手機 `expo-router` → `query-string@7` 的依賴，
    修補版 0.5.x 只有 ESM，`query-string@7` 用 `require` 載入，會直接壞掉。影響只是
    使用者自己的裝置解析 URL 時變慢，等 Expo 升級帶進來。

  稽核分支起這三個列在根目錄 `package.json` 的 `pnpm.auditConfig.ignoreGhsas`（理由與
  何時移除寫在 `docs/security/dependency-audit-exceptions.md`），CI 的 Security Scan 不再
  `continue-on-error`，出現新的 high／critical 就會擋下 build。

  `tinypool` 的 override 跨了大版本（1.x 沒有修補版），升 vitest 4 後就可以刪掉。完整
  audit 報告約 500MB，預設 heap 會 OOM，本機要加 `NODE_OPTIONS=--max-old-space-size=8192`
  （CI 已加）。

- [ ] **`@repo/ui` 的 Button 有變體沒有樣式**：`destructive`／`secondary`／`ghost`／
      `outline` 用到的 `destructive`、`secondary`、`accent` token 不在
      `app/globals.css` 的 `@theme` 裡，Storybook 的 `Shared UI/Button` 看得到這些
      變體沒有底色。目前網頁沒有任何地方 import `@repo/ui`，所以不影響使用者。
- [ ] **`NetWorthChart` 全部為負值時 y 軸刻度錯**：`niceCeil(0)` 回傳 1，所以
      `yMax = 1`，刻度偏離整數，畫面出現頂端「1」、`-1000k`（被截斷成 `-10…`），
      `-1.5M` 也被四捨五入成 `-1M`。用 Storybook 的 `Finance/NetWorthChart/Negative`
      就能重現。手機版是同一份移植過來的邏輯，可能也有這個問題。
- [ ] **示範模式有兩份計算實作**：後端若改了 `apps/web/services/*` 的計算邏輯，
      `apps/mobile/lib/demo/engine.ts` 要跟著改（見
      `docs/superpowers/specs/2026-09-30-demo-mode-design.md`）。

## 已評估、暫不執行

- **後端拆分到 Zeabur**：架構上可行（web 前端已經是乾淨的 HTTP 呼叫、沒有直接
  import service），但現階段不建議 —— 1.1 使用者的 API 位址寫死在 binary 裡
  拆不掉、App Store webhook 重新驗證成本高、訂閱才剛開始賣不宜同時搬家。若
  動機是「需要常駐運算」，中間路線是只把那部分放 Zeabur、主 API 留在 Vercel。
- **多幣別支援**、**CI 不會在 develop 上跑**、**Vercel Preview 部署 500**、
  **網頁版 premium/paywall UI**：四項都是刻意不修，理由寫在 `CLAUDE.md` 的
  「Known won't-fix / deliberate decisions」。
- **強制更新閘門（非 OTA）＋ App 內更新紀錄畫面**：2026-08-21 設計完成後決定
  不做。兩者都是使用者無感的基礎建設，現階段使用者規模小到「真的出事直接聯絡
  本人」比擋板還快；更新紀錄則幾乎沒人會看。設計文件已刪除，內容留在 git
  commit `0f37365`，若日後後端要做不相容變更再撿回來 —— 注意那時擋板已經來不及
  發給舊 binary，這個時間差是當初唯一的論據。

## 如何使用這份文件

- 完成的項目打勾就好，不用整段留著當「已完成紀錄」—— 那是 CHANGELOG.md 和 git
  log 的工作。
- 一個項目徹底做完（含 merge）就整段刪掉，不要移到「已完成」區塊累積。
- 新任務浮現就加進來，不用等我或你主動想到才補。
