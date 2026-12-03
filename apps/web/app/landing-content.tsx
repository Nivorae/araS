"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { useAuth } from "@clerk/nextjs";
import {
  Wallet,
  Scale,
  ArrowLeftRight,
  PieChart,
  Umbrella,
  TrendingUp,
  LineChart,
  LogIn,
  Lock,
  Download,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-nav";
import { APP_STORE_URL } from "@/lib/site-url";
import { LANDING_FAQ } from "./landing-faq";
import styles from "./landing.module.css";

/* -------------------------------------------------------------------------- */
/*  Config                                                                     */
/* -------------------------------------------------------------------------- */

interface Shot {
  src: string;
  alt: string;
}

// 五支手機的截圖插槽（apps/web/public/landing/）。找不到檔案時會回退成占位畫面。
// 每張圖各寫各的 alt：同一句 alt 重複 15 次，螢幕閱讀器和搜尋引擎都分不出差別。
const PHONE_SHOTS: Shot[] = [
  {
    src: "/landing/phone-1.png",
    alt: "araS 新增帳戶畫面：流動資金、負債、投資、固定資產與應收款分類",
  },
  { src: "/landing/phone-2.png", alt: "araS 資產總覽：新台幣淨資產與五大分類卡片" },
  { src: "/landing/phone-3.png", alt: "araS 上架宣傳圖：App 圖示與 App Store 下載標章" },
  { src: "/landing/phone-4.png", alt: "araS 退休計劃：目標達成率、退休缺口與財務自由預測" },
  { src: "/landing/phone-5.png", alt: "araS 投資損益：資產與負債對照及每月走勢圖" },
];

// 情境照（16:9），在 Showcase 區塊不規則地夾在手機兩側。
const SITUATION_SHOTS: Shot[] = [
  {
    src: "/landing/situation-1.png",
    alt: "araS 的介面卡片：資產分類、投資損益、新增帳戶與最近交易",
  },
  { src: "/landing/situation-2.png", alt: "書桌上攤著帳單與手寫收支筆記，一旁用 araS 整理資產" },
  {
    src: "/landing/situation-3.png",
    alt: "手機立在展示座上顯示 araS 退休計劃，旁邊是透明小豬撲滿",
  },
  {
    src: "/landing/situation-4.png",
    alt: "手機上的 araS 淨資產總覽，周圍是固定資產、投資與最近交易卡片",
  },
];

interface Feature {
  icon: LucideIcon;
  title: string;
  desc: string;
}

const FEATURES: Feature[] = [
  { icon: Wallet, title: "淨資產總覽", desc: "一眼看清總資產與淨值" },
  { icon: Scale, title: "資產與負債", desc: "分類管理每一筆進出" },
  { icon: ArrowLeftRight, title: "交易紀錄", desc: "記錄收入、支出與轉帳，帳戶餘額自動更新" },
  { icon: PieChart, title: "投資組合", desc: "追蹤台股、美股與海外股票的持股與報酬" },
  { icon: Umbrella, title: "保險保障", desc: "集中管理所有保單資訊（Premium）" },
  { icon: TrendingUp, title: "退休規劃", desc: "預估未來，提早準備" },
];

const HIGHLIGHTS: Feature[] = [
  {
    icon: LineChart,
    title: "即時淨值總覽",
    desc: "資產、負債與投資即時彙整成一個清楚的淨值數字，隨時掌握全貌。",
  },
  {
    icon: LogIn,
    title: "一鍵安全登入",
    desc: "支援 Google 與 LINE 登入，免記密碼，開啟就能用。",
  },
  {
    icon: Lock,
    title: "資料私密加密",
    desc: "全程 HTTPS 加密傳輸，資料僅與你的帳號關聯，只有你能存取。",
  },
];

/* -------------------------------------------------------------------------- */
/*  Phone frame                                                                */
/* -------------------------------------------------------------------------- */

function PhoneFrame({
  shot,
  width = 240,
  priority = false,
}: {
  shot?: Shot | undefined;
  width?: number;
  priority?: boolean;
}) {
  const [errored, setErrored] = useState(false);
  const showImg = shot && !errored;

  return (
    <div
      style={{
        width,
        aspectRatio: "9 / 19.3",
        background: "#0b0b0f",
        borderRadius: width * 0.16,
        padding: width * 0.03,
        boxShadow: "0 30px 60px -18px rgba(15,20,35,0.4)",
      }}
    >
      <div
        className="relative h-full w-full overflow-hidden"
        style={{ borderRadius: width * 0.13, background: "#e9e9ef" }}
      >
        {/* notch */}
        <div
          className="absolute left-1/2 z-10 -translate-x-1/2"
          style={{
            top: width * 0.03,
            width: "34%",
            height: width * 0.075,
            background: "#0b0b0f",
            borderRadius: 999,
          }}
        />
        {showImg ? (
          <Image
            src={shot.src}
            alt={shot.alt}
            fill
            sizes="248px"
            priority={priority}
            onError={() => setErrored(true)}
            className="object-cover"
          />
        ) : (
          <div
            className="flex h-full w-full flex-col items-center justify-center gap-2 text-center"
            style={{
              background: "linear-gradient(160deg, #374254 0%, #0e1424 100%)",
            }}
          >
            <span className="text-xs font-medium tracking-wide text-white/70">araS</span>
            <span className="text-[11px] text-white/45">畫面截圖</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Situation image card                                                       */
/* -------------------------------------------------------------------------- */

function SituationCard({
  shot,
  width,
  rotate = 0,
  fluid = false,
  className = "",
  style,
  floatAmount = 14,
  floatDuration = 6,
  floatDelay = 0,
}: {
  shot?: Shot | undefined;
  width?: number;
  rotate?: number;
  fluid?: boolean;
  className?: string;
  style?: CSSProperties;
  floatAmount?: number;
  floatDuration?: number;
  floatDelay?: number;
}) {
  if (!shot) return null;
  return (
    // 外層：滾入時的進場；內層：持續上下漂浮 + 輕微擺動，各張以不同週期／延遲錯開。
    // 兩者都是 CSS（landing.module.css），所以分在兩層、各自的 transform 不會互相覆蓋。
    <div className={`${styles.pop} ${className}`} style={style}>
      <div
        className={`overflow-hidden rounded-[20px] border border-black/[0.05] bg-white shadow-[0_26px_60px_-22px_rgba(15,20,35,0.4)] ${styles.float}`}
        style={
          {
            width: fluid ? "100%" : width,
            rotate: `${rotate}deg`,
            "--float-amount": `${floatAmount}px`,
            "--float-duration": `${floatDuration}s`,
            "--float-delay": `${floatDelay}s`,
          } as CSSProperties
        }
      >
        <div className="relative w-full" style={{ aspectRatio: "16 / 9" }}>
          <Image
            src={shot.src}
            alt={shot.alt}
            fill
            sizes="(max-width: 1024px) 45vw, 320px"
            className="object-cover"
          />
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function LandingContent({ year }: { year: number }) {
  return (
    // overflow-x-clip, not -hidden: "hidden" makes this div a scroll container,
    // which the sticky header would then stick to instead of the viewport.
    <div className="min-h-screen overflow-x-clip bg-white text-[#1c1c1e]">
      <NavBar />
      <main>
        <Hero />
        <Showcase />
        <Highlights />
        <Faq />
        <CtaBand />
      </main>
      <SiteFooter year={year} />
    </div>
  );
}

/* --------------------------------- Nav ------------------------------------ */

function NavBar() {
  const { isSignedIn } = useAuth();
  return <SiteHeader webAppHref={isSignedIn ? "/assets" : "/welcome"} />;
}

/* -------------------------------- Hero ------------------------------------ */

// 扇形排開的手機：中間最大最高、往兩側縮小下沉
const HERO_PHONES = [
  { width: 168, y: 76, z: 10, show: "hidden xl:block" },
  { width: 204, y: 34, z: 20, show: "hidden md:block" },
  { width: 248, y: 0, z: 30, show: "block" },
  { width: 204, y: 34, z: 20, show: "hidden md:block" },
  { width: 168, y: 76, z: 10, show: "hidden xl:block" },
];

// No entrance animation up here: the headline, CTA and centre phone (the LCP
// image) must be visible in the server HTML, not wait for anything to run.
function Hero() {
  return (
    <section className="relative overflow-hidden">
      {/* 背景柔光 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px]"
        style={{
          background: "linear-gradient(180deg, #eef1f6 0%, #f7f8fa 55%, #ffffff 100%)",
        }}
      />

      <div className="relative mx-auto max-w-6xl px-5 pt-14 pb-4 text-center sm:px-8 sm:pt-20">
        <div className="mb-6 flex justify-center">
          {/* alt="" — the h1 right below already starts with the brand name. */}
          <Image
            src="/icons/icon.svg"
            alt=""
            width={72}
            height={72}
            priority
            className="rounded-[18px] shadow-[0_10px_30px_rgba(55,66,84,0.28)]"
          />
        </div>

        <h1 className="mx-auto max-w-3xl text-4xl leading-[1.1] font-extrabold tracking-tight text-[#1c1c1e] sm:text-6xl">
          {/* Keyword-bearing brand text for crawlers/screen readers; the
              visible headline stays purely aspirational. */}
          <span className="sr-only">araS 個人資產管理工具 — </span>
          掌握你的每一分資產
        </h1>

        <p className="mx-auto mt-5 max-w-xl text-base text-[#6b6b70] sm:text-lg">
          araS 是一款個人資產管理工具，把現金、股票、加密貨幣、不動產、貸款與保單
          <br className="hidden sm:block" />
          整合在同一個介面，即時計算你的新台幣淨值。
        </p>

        <div className="mt-8 flex flex-col items-center gap-3">
          <a
            href={APP_STORE_URL}
            className="inline-flex items-center gap-2 rounded-full bg-[#374254] px-7 py-3.5 text-base font-semibold text-white shadow-[0_10px_24px_rgba(55,66,84,0.3)] transition-transform hover:scale-[1.03] active:scale-95"
          >
            <Download size={18} strokeWidth={2.5} />
            免費下載使用
          </a>
          <p className="text-sm text-[#6b6b70]">Apple／Google／LINE 一鍵登入・資料加密保護</p>
        </div>
      </div>

      {/* 手機扇形 */}
      <div className="relative mx-auto mt-6 flex max-w-6xl items-start justify-center px-5 pb-16 sm:px-8">
        {HERO_PHONES.map((p, i) => (
          <div
            key={i}
            className={p.show}
            style={{ marginTop: p.y, zIndex: p.z, marginInline: -14 }}
          >
            <PhoneFrame shot={PHONE_SHOTS[i]} width={p.width} priority={i === 2} />
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------ Showcase ---------------------------------- */

function Showcase() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
      <div className={`mx-auto max-w-2xl text-center ${styles.reveal}`}>
        <h2 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
          一個 App，管理你的全部財務
        </h2>
        <p className="mx-auto mt-4 max-w-lg text-base text-[#6b6b70] sm:text-lg">
          從日常收支到長期規劃，araS 內建你需要的每一個模組，不必再切換多個工具。提供 iOS App
          與網頁版，Android 使用者可直接使用網頁版；用 Google 或 LINE 帳號登入（iOS App 另可用
          Apple），免記密碼。
        </p>
      </div>

      {/* 桌面：不規則情境圖左右各兩張夾著手機 */}
      <div className="relative mt-16 hidden h-[600px] lg:block">
        {/* 左側兩張 */}
        <SituationCard
          shot={SITUATION_SHOTS[0]}
          width={304}
          rotate={-5}
          className="absolute z-10"
          style={{ left: 0, top: 24 }}
          floatAmount={16}
          floatDuration={6}
          floatDelay={0}
        />
        <SituationCard
          shot={SITUATION_SHOTS[2]}
          width={264}
          rotate={4}
          className="absolute z-20"
          style={{ left: 132, top: 316 }}
          floatAmount={12}
          floatDuration={7.2}
          floatDelay={1.2}
        />

        {/* 右側兩張 */}
        <SituationCard
          shot={SITUATION_SHOTS[3]}
          width={288}
          rotate={5}
          className="absolute z-10"
          style={{ right: 0, top: 48 }}
          floatAmount={14}
          floatDuration={6.6}
          floatDelay={0.6}
        />
        <SituationCard
          shot={SITUATION_SHOTS[1]}
          width={304}
          rotate={-4}
          className="absolute z-20"
          style={{ right: 80, top: 322 }}
          floatAmount={18}
          floatDuration={7.8}
          floatDelay={1.8}
        />

        {/* 中間手機 */}
        <div className={`absolute top-8 left-1/2 z-30 -translate-x-1/2 ${styles.pop}`}>
          <PhoneFrame shot={PHONE_SHOTS[2]} width={248} />
        </div>
      </div>

      {/* 手機／平板：手機在上，情境圖不規則兩欄排列 */}
      <div className="mt-14 flex flex-col items-center gap-12 lg:hidden">
        <div className={styles.pop}>
          <PhoneFrame shot={PHONE_SHOTS[2]} width={220} />
        </div>
        <div className="grid w-full max-w-xl grid-cols-2 gap-4 sm:gap-5">
          <SituationCard
            shot={SITUATION_SHOTS[0]}
            fluid
            rotate={-3}
            className="mt-5"
            floatAmount={10}
            floatDuration={6}
            floatDelay={0}
          />
          <SituationCard
            shot={SITUATION_SHOTS[1]}
            fluid
            rotate={3}
            floatAmount={12}
            floatDuration={7.2}
            floatDelay={1.2}
          />
          <SituationCard
            shot={SITUATION_SHOTS[2]}
            fluid
            rotate={2}
            floatAmount={12}
            floatDuration={6.6}
            floatDelay={0.6}
          />
          <SituationCard
            shot={SITUATION_SHOTS[3]}
            fluid
            rotate={-2}
            className="-mt-5"
            floatAmount={10}
            floatDuration={7.8}
            floatDelay={1.8}
          />
        </div>
      </div>

      {/* 功能模組一覽 */}
      <div className="mx-auto mt-20 grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <FeatureCard key={f.title} feature={f} />
        ))}
      </div>
    </section>
  );
}

function FeatureCard({ feature }: { feature: Feature }) {
  const Icon = feature.icon;
  return (
    <div
      className={`flex items-center gap-3.5 rounded-2xl border border-black/[0.06] bg-white p-4 shadow-[0_8px_24px_rgba(15,20,35,0.06)] ${styles.pop}`}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#374254]/8 text-[#374254]">
        <Icon size={22} strokeWidth={2} />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold text-[#1c1c1e]">{feature.title}</span>
        <span className="block text-[13px] text-[#6b6b70]">{feature.desc}</span>
      </span>
    </div>
  );
}

/* ----------------------------- Highlights --------------------------------- */

function Highlights() {
  return (
    <section className="bg-[#f7f8fa] py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <h2
          className={`mx-auto max-w-2xl text-center text-3xl font-extrabold tracking-tight sm:text-4xl ${styles.reveal}`}
        >
          安心、直覺，為你而設計
        </h2>

        <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-3">
          {HIGHLIGHTS.map((h) => {
            const Icon = h.icon;
            return (
              <div
                key={h.title}
                className={`rounded-3xl border border-black/[0.06] bg-white p-7 shadow-[0_8px_28px_rgba(15,20,35,0.05)] ${styles.pop}`}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#374254] text-white">
                  <Icon size={24} strokeWidth={2} />
                </span>
                <h3 className="mt-5 text-lg font-bold text-[#1c1c1e]">{h.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[#6b6b70]">{h.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* --------------------------------- FAQ ---------------------------------- */

// id="faq" matches the FAQPage @id in page.tsx; /support links here.
function Faq() {
  return (
    <section id="faq" className="mx-auto max-w-3xl px-5 py-20 sm:px-8 sm:py-28">
      <h2
        className={`text-center text-3xl font-extrabold tracking-tight sm:text-4xl ${styles.reveal}`}
      >
        常見問題
      </h2>

      <div className="mt-12 divide-y divide-black/[0.08] border-y border-black/[0.08]">
        {LANDING_FAQ.map(({ q, a }) => (
          <details key={q} className={`group py-5 ${styles.reveal}`}>
            <summary className="flex cursor-pointer items-center justify-between gap-4 text-[17px] font-semibold text-[#1c1c1e] [&::-webkit-details-marker]:hidden">
              {q}
              <span className="shrink-0 text-[#8e8e93] transition-transform duration-200 group-open:rotate-45">
                <Plus size={20} strokeWidth={2.5} />
              </span>
            </summary>
            <p className="mt-3 text-[15px] leading-relaxed text-[#6b6b70]">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------ CTA band ---------------------------------- */

function CtaBand() {
  return (
    <section className="px-5 py-20 sm:px-8 sm:py-24">
      <div
        className={`relative mx-auto max-w-5xl overflow-hidden rounded-[32px] px-8 py-16 text-center sm:py-20 ${styles.reveal}`}
        style={{ background: "linear-gradient(150deg, #1a2233 0%, #0e1424 100%)" }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full opacity-40 blur-3xl"
          style={{ background: "radial-gradient(circle, #66788e 0%, transparent 70%)" }}
        />
        <h2 className="relative text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
          開始掌握你的財務全貌
        </h2>
        <p className="relative mx-auto mt-4 max-w-md text-base text-white/60 sm:text-lg">
          免費下載 araS，幾分鐘就能建立屬於你的資產總覽。
        </p>
        <a
          href={APP_STORE_URL}
          className="relative mt-8 inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-base font-semibold text-[#0e1424] transition-transform hover:scale-[1.03] active:scale-95"
        >
          <Download size={18} strokeWidth={2.5} />
          立即下載
        </a>
      </div>
    </section>
  );
}
