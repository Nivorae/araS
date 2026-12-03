import { describe, it, expect } from "vitest";
import { formatThousands, toHalfWidth, toIntegerDigits } from "../../lib/format";

describe("toHalfWidth", () => {
  it("turns full-width IME digits, point and minus into ASCII", () => {
    expect(toHalfWidth("１２３．４５")).toBe("123.45");
    expect(toHalfWidth("－５００")).toBe("-500");
  });

  it("leaves ASCII input alone", () => {
    expect(toHalfWidth("1,234.5")).toBe("1,234.5");
  });
});

describe("toIntegerDigits", () => {
  it("keeps full-width digits instead of silently dropping them", () => {
    expect(toIntegerDigits("１，２３４")).toBe("1234");
  });

  it("keeps a full-width leading minus", () => {
    expect(toIntegerDigits("－３００")).toBe("-300");
  });

  it("still strips separators and decimals", () => {
    expect(toIntegerDigits("NT$ 1,234.9")).toBe("12349");
  });
});

describe("formatThousands", () => {
  it("groups the digits toIntegerDigits produces", () => {
    expect(formatThousands(toIntegerDigits("１２３４５６７"))).toBe("1,234,567");
    expect(formatThousands("-1234")).toBe("-1,234");
  });
});
