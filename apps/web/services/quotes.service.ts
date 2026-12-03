import type { Quote } from "@repo/shared";
import { fetchWithRetry } from "@/lib/fetch-with-timeout";
import { fetchCryptoList } from "./crypto-list.service";

interface YahooChartMeta {
  regularMarketPrice: number;
  currency: string;
  symbol: string;
}

interface YahooChartResponse {
  chart: {
    result: Array<{ meta: YahooChartMeta }> | null;
    error: unknown;
  };
}

// Cached via Next.js Data Cache (shared across serverless instances) so that
// many users requesting the same symbol within the window collapse into one
// upstream request.
const QUOTE_CACHE_SECONDS = 30;

// Yahoo's chart API is undocumented/unofficial (no key, no SLA) — a fallback
// below covers plain US tickers and crypto. Everything else (TW listings, other
// exchanges, FX pairs, futures, indices) has no free equivalent and stays
// Yahoo-only.
function isCrypto(symbol: string): boolean {
  return symbol.endsWith("-USD");
}
// A US listing as Yahoo spells it: letters and digits, with "-" for share
// classes (BRK-B). Any exchange suffix (2330.TWO, 7203.T, VOD.L), index (^TWII)
// or "=" pair belongs to another market. Finnhub's quote carries no currency
// and its free tier covers US listings only, so sending those to it labelled a
// yen or pound price as USD.
function isUsTicker(symbol: string): boolean {
  return /^[A-Z][A-Z0-9-]{0,9}$/.test(symbol);
}

// Every distinct symbol string is its own upstream fetch and Data Cache entry,
// so callers may only pass ticker-shaped strings, upper-cased so case variants
// share one cache key. Covers TW (2330.TW, 00933B.TWO), US (BRK-B), crypto
// (BTC-USD), FX (USDTWD=X), futures (GC=F) and indices (^TWII).
const SYMBOL_PATTERN = /^[A-Z0-9.^=-]{1,20}$/;

export function normalizeSymbol(raw: string | null | undefined): string | null {
  const symbol = raw?.trim().toUpperCase() ?? "";
  return SYMBOL_PATTERN.test(symbol) ? symbol : null;
}

// Yahoo quotes some markets in the minor unit (London in pence, Johannesburg in
// cents, Tel Aviv in agorot). Clients look up `<currency>TWD=X`, which has no
// pair for a minor unit — so convert here, once, before any client sees it.
// Case-sensitive on purpose: "GBp" is pence, "GBP" is pounds.
const MINOR_UNITS: Record<string, string> = {
  GBp: "GBP",
  GBX: "GBP",
  ZAc: "ZAR",
  ILA: "ILS",
};

export function normalizeQuoteCurrency(
  price: number,
  currency: string
): { price: number; currency: string } {
  const major = MINOR_UNITS[currency];
  return major ? { price: price / 100, currency: major } : { price, currency };
}

export class QuotesService {
  async fetchQuote(symbol: string): Promise<Quote> {
    try {
      return await this.fetchFromYahoo(symbol);
    } catch (yahooError) {
      const fallback = await this.fetchFallback(symbol);
      if (fallback) return fallback;
      throw yahooError;
    }
  }

  private async fetchFromYahoo(symbol: string): Promise<Quote> {
    const quote = await this.fetchYahooChart(symbol);
    if (quote) return { ...quote, symbol };

    // TWSE (.TW) and Taipei Exchange / OTC (.TWO) are separate listings on
    // Yahoo, and our symbol builder can't tell which one a code belongs to
    // (e.g. OTC-only bond ETFs) — retry there before giving up.
    if (symbol.endsWith(".TW")) {
      const otcQuote = await this.fetchYahooChart(`${symbol.slice(0, -".TW".length)}.TWO`);
      if (otcQuote) return { ...otcQuote, symbol };
    }

    throw new Error(`No data found for symbol ${symbol}`);
  }

  // Returns null for a 404 (symbol not found on this listing) so the caller
  // can try an alternate suffix; throws for any other non-OK status.
  private async fetchYahooChart(symbol: string): Promise<Quote | null> {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;

    const response = await fetchWithRetry(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      next: { revalidate: QUOTE_CACHE_SECONDS },
    });

    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Yahoo Finance returned ${response.status} for ${symbol}`);
    }

    const data = (await response.json()) as YahooChartResponse;
    const result = data?.chart?.result?.[0];
    if (!result?.meta) return null;

    return {
      symbol,
      ...normalizeQuoteCurrency(result.meta.regularMarketPrice, result.meta.currency),
    };
  }

  private async fetchFallback(symbol: string): Promise<Quote | null> {
    if (isCrypto(symbol)) return this.fetchFromCoinGecko(symbol);
    if (isUsTicker(symbol)) return this.fetchFromFinnhub(symbol);
    return null;
  }

  private async fetchFromFinnhub(symbol: string): Promise<Quote | null> {
    const apiKey = process.env.FINNHUB_API_KEY;
    if (!apiKey) return null;

    try {
      // The key goes in a header, not the query string, so it stays out of
      // fetch logs, Sentry breadcrumbs and Data Cache keys.
      const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}`;
      const response = await fetchWithRetry(url, {
        headers: { "X-Finnhub-Token": apiKey },
        next: { revalidate: QUOTE_CACHE_SECONDS },
      });
      if (!response.ok) return null;

      const data = (await response.json()) as { c?: number };
      if (!data.c || data.c <= 0) return null;

      return { symbol, price: data.c, currency: "USD" };
    } catch {
      return null;
    }
  }

  private async fetchFromCoinGecko(symbol: string): Promise<Quote | null> {
    const code = symbol.slice(0, -"-USD".length).toLowerCase();
    const list = await fetchCryptoList();
    const match = list.find((c) => c.code.toLowerCase() === code);
    if (!match) return null;

    try {
      const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(match.id)}&vs_currencies=usd`;
      const response = await fetchWithRetry(url, { next: { revalidate: QUOTE_CACHE_SECONDS } });
      if (!response.ok) return null;

      const data = (await response.json()) as Record<string, { usd?: number }>;
      const price = data[match.id]?.usd;
      if (!price) return null;

      return { symbol, price, currency: "USD" };
    } catch {
      return null;
    }
  }
}

export const quotesService = new QuotesService();
