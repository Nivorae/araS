import { describe, it, expect } from "vitest";
import { introOfferText } from "../../../mobile/lib/introOffer";

type Intro = Parameters<typeof introOfferText>[0];

const intro = (over: Partial<Intro>): Intro => ({
  price: 0,
  priceString: "NT$0",
  cycles: 1,
  periodUnit: "WEEK",
  periodNumberOfUnits: 1,
  ...over,
});

// Apple guideline 3.1.2: the paywall must say how long the offer lasts and
// what it costs afterwards.
describe("introOfferText", () => {
  it("describes a free trial", () => {
    expect(introOfferText(intro({}), "NT$300", "每年")).toBe("免費試用 1 週，之後每年 NT$300");
    expect(
      introOfferText(intro({ periodUnit: "DAY", periodNumberOfUnits: 3 }), "NT$30", "每月")
    ).toBe("免費試用 3 天，之後每月 NT$30");
  });

  it("describes a pay-up-front offer as one price for the whole span", () => {
    expect(
      introOfferText(
        intro({ price: 90, priceString: "NT$90", periodUnit: "MONTH", periodNumberOfUnits: 3 }),
        "NT$300",
        "每年"
      )
    ).toBe("前 3 個月 NT$90，之後每年 NT$300");
  });

  it("describes a pay-as-you-go offer per period", () => {
    expect(
      introOfferText(
        intro({ price: 10, priceString: "NT$10", cycles: 3, periodUnit: "MONTH" }),
        "NT$30",
        "每月"
      )
    ).toBe("前 3 個月每月 NT$10，之後每月 NT$30");
    expect(
      introOfferText(
        intro({ price: 10, priceString: "NT$10", cycles: 2, periodNumberOfUnits: 2 }),
        "NT$30",
        "每月"
      )
    ).toBe("前 4 週每 2 週 NT$10，之後每月 NT$30");
  });

  it("still states the price when the renewal period is unknown", () => {
    expect(introOfferText(intro({}), "NT$300", "")).toBe("免費試用 1 週，之後 NT$300");
  });

  it("shows nothing rather than terms it can't read", () => {
    expect(introOfferText(intro({ periodUnit: "UNKNOWN" }), "NT$300", "每年")).toBeNull();
    expect(introOfferText(intro({ periodNumberOfUnits: 0 }), "NT$300", "每年")).toBeNull();
    expect(introOfferText(intro({ cycles: 0 }), "NT$300", "每年")).toBeNull();
  });
});
