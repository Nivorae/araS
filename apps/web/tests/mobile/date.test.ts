import { describe, it, expect, vi, afterEach } from "vitest";
import { moveToLocalDate, parseISODate, toISODate } from "../../../mobile/lib/date";

// Expected values are built from local-time Date parts, so these hold in any
// timezone the suite runs in.
describe("mobile date helpers", () => {
  afterEach(() => vi.useRealTimers());

  it("reads the calendar day of a date-only string and of a full ISO datetime", () => {
    expect(parseISODate("2024-03-15")).toEqual(new Date(2024, 2, 15));
    // The API returns saved dates as UTC midnight; the day must not drift or become NaN.
    expect(parseISODate("2024-03-15T00:00:00.000Z")).toEqual(new Date(2024, 2, 15));
    expect(toISODate(parseISODate("2024-03-15T00:00:00.000Z"))).toBe("2024-03-15");
  });

  it("moves a timestamp to another day and keeps its local time of day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 30, 12, 0));
    const original = new Date(2026, 8, 15, 14, 30, 5, 250).toISOString();
    expect(moveToLocalDate(original, "2026-09-10")).toBe(
      new Date(2026, 8, 10, 14, 30, 5, 250).toISOString()
    );
  });

  it("never dates a record after now", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 30, 9, 0));
    const lateEvening = new Date(2026, 8, 20, 23, 0).toISOString();
    expect(moveToLocalDate(lateEvening, "2026-09-30")).toBe(
      new Date(2026, 8, 30, 9, 0).toISOString()
    );
  });
});
