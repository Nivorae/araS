import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { fetchWithRetry } from "@/lib/fetch-with-timeout";
import { mergeExchangeStocks } from "./mergeExchangeStocks";
import { logSecurityEvent } from "@/lib/security-log";

// TWSE: all securities traded today (stocks + equity ETFs + bond ETFs listed on TWSE)
const TWSE_ALL = "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL";
// TWSE: better Chinese short names for listed companies
const TWSE_COMPANIES = "https://openapi.twse.com.tw/v1/opendata/t187ap03_L";
// TPEx (OTC/上櫃): covers bond ETFs (e.g. 00933B) and OTC-listed stocks absent from TWSE
const TPEX_ALL = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes";

// Shared across all serverless instances via Next.js Data Cache (a module-level
// variable would not be — each cold instance has its own memory).
const CACHE_SECONDS = 60 * 60; // 1 hour
// TPEx's list is ~5 MB decoded and growing; the TWSE company file ~1.3 MB.
const MAX_SOURCE_BYTES = 16 * 1024 * 1024;

async function fetchJSON(url: string): Promise<Record<string, string>[]> {
  try {
    const res = await fetchWithRetry(
      url,
      { next: { revalidate: CACHE_SECONDS } },
      { maxBytes: MAX_SOURCE_BYTES }
    );
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}

type StockList = ReturnType<typeof mergeExchangeStocks>;

// The Data Cache refuses items over 2 MB, so the TPEx file was downloaded again
// on every request, and all three were re-merged each time. The finished list
// is kept per instance instead — only when every source answered, so a
// momentary upstream failure isn't served for an hour.
let built: { at: number; list: StockList } | null = null;

async function buildList(): Promise<StockList> {
  if (built && Date.now() - built.at < CACHE_SECONDS * 1000) return built.list;

  const [allSecurities, companies, tpexSecurities] = await Promise.all([
    fetchJSON(TWSE_ALL),
    fetchJSON(TWSE_COMPANIES),
    fetchJSON(TPEX_ALL),
  ]);

  const nameMap = new Map<string, string>();
  for (const item of companies) {
    const code = item["公司代號"]?.trim();
    const name = (item["公司簡稱"] ?? item["公司名稱"])?.trim();
    if (code && name) nameMap.set(code, name);
  }

  const list = mergeExchangeStocks(allSecurities, tpexSecurities, nameMap);
  if (allSecurities.length > 0 && companies.length > 0 && tpexSecurities.length > 0) {
    built = { at: Date.now(), list };
  }
  return list;
}

export async function GET() {
  const { userId } = await auth();
  if (!userId) {
    logSecurityEvent({ type: "auth_fail", resource: "/api/stocks/tw" });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await buildList());
  } catch {
    return NextResponse.json({ error: "Failed to fetch" }, { status: 502 });
  }
}
