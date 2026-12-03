import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReinvestSheet } from "../ReinvestSheet";

const quote = (body: unknown) => ({ json: async () => body }) as Response;

describe("ReinvestSheet", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("prefills a foreign holding's price in TWD and shows how it was converted", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(quote({ price: 150.12, currency: "USD" }))
        .mockResolvedValueOnce(quote({ price: 32.1 }))
    );
    render(
      <ReinvestSheet
        open
        dividendId="d1"
        dividendAmount={1000}
        entryName="Apple"
        subCategory="美股"
        stockCode="AAPL"
        bankName={null}
        onClose={() => {}}
        onDone={() => {}}
      />
    );

    // The backend divides the TWD amount by this price, so it must be TWD —
    // labelled "USD", people typed the dollar price and booked ~32× the units.
    expect(await screen.findByDisplayValue("4818.85")).toBeInTheDocument();
    expect(screen.getByText(/買入價格（TWD）/)).toBeInTheDocument();
    expect(screen.getByText("現價 USD 150.12 × 匯率 32.1")).toBeInTheDocument();
  });
});
