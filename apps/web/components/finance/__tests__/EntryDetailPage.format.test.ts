import { describe, it, expect } from "vitest";
import { formatValueDigits } from "../EntryDetailPage";

describe("formatValueDigits (detail-page header, NT$ drawn separately)", () => {
  it("drops the currency prefix", () => {
    expect(formatValueDigits(1234567)).toBe("1,234,567");
  });

  it("puts the minus in front of the digits, with no stray $", () => {
    expect(formatValueDigits(-1000)).toBe("-1,000");
  });

  it("doesn't show a minus for an amount that rounds to zero", () => {
    expect(formatValueDigits(-0.4)).toBe("0");
  });
});
