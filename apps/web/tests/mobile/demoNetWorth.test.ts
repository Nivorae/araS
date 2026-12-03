import { afterEach, describe, it, expect, vi } from "vitest";
import { DemoEngine } from "../../../mobile/lib/demo/engine";

// Guest mode's chart must follow the server's getNetWorthHistory: a record is
// dated by its Taiwan calendar day, stored as that day's UTC midnight.
function engineAt(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
  return new DemoEngine(new Date(iso));
}

const cash = (createdAt: string) => ({
  name: "測試現金",
  topCategory: "流動資金",
  subCategory: "現金",
  value: 1000,
  createdAt,
});

describe("DemoEngine.netWorthHistory", () => {
  afterEach(() => vi.useRealTimers());

  it("counts a record dated today before 08:00 Taiwan time", () => {
    const engine = engineAt("2026-12-02T23:00:00Z"); // 07:00, 3 Dec in Taiwan
    const before = engine.netWorthHistory("6m").points.at(-1)!.netWorth;

    engine.createEntry(cash("2026-12-03"));

    const last = engine.netWorthHistory("6m").points.at(-1)!;
    expect(last.period).toBe("Dec");
    expect(last.netWorth - before).toBe(1000);
  });

  it("leaves a record dated tomorrow out", () => {
    const engine = engineAt("2026-12-02T23:00:00Z");
    const before = engine.netWorthHistory("6m").points.at(-1)!.netWorth;

    engine.createEntry(cash("2026-12-04"));

    expect(engine.netWorthHistory("6m").points.at(-1)!.netWorth).toBe(before);
  });

  it("opens the new month's point on Taiwan's 1st, dated now", () => {
    const engine = engineAt("2026-11-30T21:00:00Z"); // 05:00, 1 Dec in Taiwan

    const points = engine.netWorthHistory("6m").points;

    expect(points.map((p) => p.period)).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    expect(points.at(-1)!.date).toBe("2026-11-30T21:00:00.000Z");
  });
});
