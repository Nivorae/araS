import { afterEach, describe, it, expect, vi } from "vitest";
import {
  formatCurrency,
  formatNumber,
  formatPeriod,
  formatPeriodRange,
  formatPeriodWithYear,
  formatTWD,
  formatTWDSpoken,
} from "../../../mobile/lib/format";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("mobile money formatting", () => {
  it("pins the zh-TW locale and drops decimals", () => {
    expect(formatCurrency(1234.6)).toBe("$1,235");
    expect(formatCurrency(1234, "USD")).toBe("US$1,234");
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(1234.5678, 2)).toBe("1,234.57");
  });

  it("builds one Intl.NumberFormat per currency and reuses it", () => {
    const ctor = vi.spyOn(Intl, "NumberFormat");
    formatCurrency(1, "JPY");
    formatCurrency(2, "JPY");
    formatCurrency(3, "JPY");
    expect(ctor).toHaveBeenCalledTimes(1);
  });

  it("spells out NT$ with a real minus sign, and + only when asked", () => {
    expect(formatTWD(1234.4)).toBe("NT$ 1,234");
    expect(formatTWD(-1234)).toBe("−NT$ 1,234");
    expect(formatTWD(1234, { signed: true })).toBe("+NT$ 1,234");
    // Rounds to zero first, so a tiny negative never shows as "−NT$ 0".
    expect(formatTWD(-0.4, { signed: true })).toBe("NT$ 0");
  });

  it("gives VoiceOver the currency in words instead of a bare $", () => {
    expect(formatTWDSpoken(1234)).toBe("新台幣 1,234 元");
    expect(formatTWDSpoken(-56789.6)).toBe("負新台幣 56,790 元");
  });
});

// The server labels month buckets "Jan"…"Dec" and dates each by its exclusive
// end in UTC, so a bucket's year is the year of the instant before that end.
const month = (period: string, end: string) => ({ period, date: end });

describe("net-worth chart periods", () => {
  it("translates month labels and leaves year labels alone", () => {
    expect(formatPeriod("Jun")).toBe("6月");
    expect(formatPeriod("Dec")).toBe("12月");
    expect(formatPeriod("2026")).toBe("2026");
  });

  it("takes the year from the instant before the bucket's end", () => {
    // December 2026 ends at 2027-01-01T00:00Z.
    expect(formatPeriodWithYear(month("Dec", "2027-01-01T00:00:00.000Z"))).toBe("2026年12月");
    // The bucket in progress is dated now.
    expect(formatPeriodWithYear(month("Jun", "2026-06-15T08:30:00.000Z"))).toBe("2026年6月");
    expect(formatPeriodWithYear({ period: "2026", date: "2026-06-15T08:30:00.000Z" })).toBe("2026");
  });

  it("names the year once when the range stays inside it", () => {
    expect(
      formatPeriodRange(
        month("Jan", "2026-02-01T00:00:00.000Z"),
        month("Jun", "2026-06-15T08:30:00.000Z")
      )
    ).toBe("2026年1月 – 6月");
  });

  it("names both years when the range crosses one", () => {
    expect(
      formatPeriodRange(
        month("Jul", "2025-08-01T00:00:00.000Z"),
        month("Jun", "2026-06-15T08:30:00.000Z")
      )
    ).toBe("2025年7月 – 2026年6月");
  });

  it("joins year buckets and collapses a single point", () => {
    expect(
      formatPeriodRange(
        { period: "2019", date: "2020-01-01T00:00:00.000Z" },
        { period: "2026", date: "2026-06-15T08:30:00.000Z" }
      )
    ).toBe("2019 – 2026");
    const only = month("Jun", "2026-06-15T08:30:00.000Z");
    expect(formatPeriodRange(only, only)).toBe("2026年6月");
  });
});
