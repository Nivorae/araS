import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/services/crypto-list.service", () => ({
  fetchCryptoList: vi.fn(),
}));

import { fetchCryptoList } from "@/services/crypto-list.service";
import { QuotesService, normalizeQuoteCurrency } from "../../services/quotes.service";

// fetchWithTimeout reads content-length before handing the response over.
function jsonResponse(body: unknown, ok = true, status = ok ? 200 : 500) {
  return { ok, status, headers: new Headers(), json: async () => body } as Response;
}

function yahooResponse(ok: boolean, body?: unknown, status = ok ? 200 : 500) {
  return jsonResponse(body, ok, status);
}

describe("QuotesService.fetchQuote", () => {
  const originalFetch = global.fetch;
  const originalFinnhubKey = process.env.FINNHUB_API_KEY;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    vi.mocked(fetchCryptoList).mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env.FINNHUB_API_KEY = originalFinnhubKey;
  });

  it("returns the Yahoo quote when Yahoo succeeds", async () => {
    fetchMock.mockResolvedValue(
      yahooResponse(true, {
        chart: { result: [{ meta: { regularMarketPrice: 100, currency: "USD" } }] },
      })
    );

    const quote = await new QuotesService().fetchQuote("AAPL");

    expect(quote).toEqual({ symbol: "AAPL", price: 100, currency: "USD" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rethrows the Yahoo error for a TW symbol without attempting a fallback", async () => {
    // 500 is retryable, so Yahoo is called twice (attempt + 1 retry) before giving up.
    fetchMock.mockResolvedValue(yahooResponse(false));

    await expect(new QuotesService().fetchQuote("2330.TW")).rejects.toThrow(
      "Yahoo Finance returned 500 for 2330.TW"
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rethrows the Yahoo error for a US ticker when FINNHUB_API_KEY is unset", async () => {
    delete process.env.FINNHUB_API_KEY;
    fetchMock.mockResolvedValue(yahooResponse(false));

    await expect(new QuotesService().fetchQuote("AAPL")).rejects.toThrow(
      "Yahoo Finance returned 500 for AAPL"
    );
    // Yahoo retried once; Finnhub short-circuits without a fetch call since no key is set.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to Finnhub for a US ticker when Yahoo fails", async () => {
    process.env.FINNHUB_API_KEY = "test-key";
    fetchMock
      .mockResolvedValueOnce(yahooResponse(false)) // Yahoo attempt
      .mockResolvedValueOnce(yahooResponse(false)) // Yahoo retry
      .mockResolvedValueOnce(jsonResponse({ c: 250 }));

    const quote = await new QuotesService().fetchQuote("AAPL");

    expect(quote).toEqual({ symbol: "AAPL", price: 250, currency: "USD" });
    const [finnhubUrl, init] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(finnhubUrl).toContain("finnhub.io");
    expect(finnhubUrl).not.toContain("test-key");
    expect(init.headers).toMatchObject({ "X-Finnhub-Token": "test-key" });
  });

  it.each(["7203.T", "VOD.L", "00933B.TWO", "^TWII", "USDTWD=X"])(
    "never asks Finnhub, which only knows US prices, for %s",
    async (symbol) => {
      process.env.FINNHUB_API_KEY = "test-key";
      fetchMock.mockResolvedValue(yahooResponse(false));

      await expect(new QuotesService().fetchQuote(symbol)).rejects.toThrow("Yahoo Finance");
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes("finnhub.io"))).toBe(false);
    }
  );

  it("still asks Finnhub for a US share class like BRK-B", async () => {
    process.env.FINNHUB_API_KEY = "test-key";
    fetchMock
      .mockResolvedValueOnce(yahooResponse(false))
      .mockResolvedValueOnce(yahooResponse(false))
      .mockResolvedValueOnce(jsonResponse({ c: 470 }));

    expect(await new QuotesService().fetchQuote("BRK-B")).toEqual({
      symbol: "BRK-B",
      price: 470,
      currency: "USD",
    });
  });

  it("falls back to CoinGecko for a crypto symbol when Yahoo fails", async () => {
    vi.mocked(fetchCryptoList).mockResolvedValue([{ code: "BTC", name: "Bitcoin", id: "bitcoin" }]);
    fetchMock
      .mockResolvedValueOnce(yahooResponse(false)) // Yahoo attempt
      .mockResolvedValueOnce(yahooResponse(false)) // Yahoo retry
      .mockResolvedValueOnce(jsonResponse({ bitcoin: { usd: 60000 } }));

    const quote = await new QuotesService().fetchQuote("BTC-USD");

    expect(quote).toEqual({ symbol: "BTC-USD", price: 60000, currency: "USD" });
    const [coinGeckoUrl] = fetchMock.mock.calls[2] as [string];
    expect(coinGeckoUrl).toContain("coingecko.com");
  });

  it("rethrows the Yahoo error for a crypto symbol with no CoinGecko match", async () => {
    vi.mocked(fetchCryptoList).mockResolvedValue([]);
    fetchMock.mockResolvedValue(yahooResponse(false));

    await expect(new QuotesService().fetchQuote("ZZZZ-USD")).rejects.toThrow(
      "Yahoo Finance returned 500 for ZZZZ-USD"
    );
  });

  it("falls back to the .TWO (Taipei Exchange) listing when a .TW symbol 404s", async () => {
    fetchMock
      .mockResolvedValueOnce(yahooResponse(false, undefined, 404)) // .TW: not found
      .mockResolvedValueOnce(
        yahooResponse(true, {
          chart: { result: [{ meta: { regularMarketPrice: 15.91, currency: "TWD" } }] },
        })
      ); // .TWO: found

    const quote = await new QuotesService().fetchQuote("00933B.TW");

    expect(quote).toEqual({ symbol: "00933B.TW", price: 15.91, currency: "TWD" });
    const [, otcUrl] = fetchMock.mock.calls.map((call) => call[0] as string);
    expect(otcUrl).toContain("00933B.TWO");
  });

  it("returns 'no data' (not a 502) when both .TW and .TWO 404", async () => {
    fetchMock.mockResolvedValue(yahooResponse(false, undefined, 404));

    await expect(new QuotesService().fetchQuote("BOGUS.TW")).rejects.toThrow(
      "No data found for symbol BOGUS.TW"
    );
    expect(fetchMock).toHaveBeenCalledTimes(2); // .TW then .TWO, no retries (404 isn't retryable)
  });

  it("rethrows the Yahoo error when the result is missing meta", async () => {
    fetchMock.mockResolvedValue(yahooResponse(true, { chart: { result: [{}] } }));

    await expect(new QuotesService().fetchQuote("AAPL")).rejects.toThrow(
      "No data found for symbol AAPL"
    );
  });

  it("converts a pence quote to pounds before returning it", async () => {
    fetchMock.mockResolvedValue(
      yahooResponse(true, {
        chart: { result: [{ meta: { regularMarketPrice: 4500, currency: "GBp" } }] },
      })
    );

    const quote = await new QuotesService().fetchQuote("VUSA.L");

    expect(quote).toEqual({ symbol: "VUSA.L", price: 45, currency: "GBP" });
  });
});

describe("normalizeQuoteCurrency", () => {
  it.each([
    [4500, "GBp", 45, "GBP"],
    [4500, "GBX", 45, "GBP"],
    [12000, "ZAc", 120, "ZAR"],
    [3000, "ILA", 30, "ILS"],
  ])("converts %d %s to %d %s", (price, currency, expectedPrice, expectedCurrency) => {
    expect(normalizeQuoteCurrency(price, currency)).toEqual({
      price: expectedPrice,
      currency: expectedCurrency,
    });
  });

  it.each(["GBP", "USD", "TWD", "HKD"])("leaves %s untouched", (currency) => {
    expect(normalizeQuoteCurrency(45, currency)).toEqual({ price: 45, currency });
  });
});
