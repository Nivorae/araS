import { describe, it, expect, vi } from "vitest";

// NetWorthChart.tsx is a React Native component; only its pure axis formatter is
// under test, so the native modules it touches at load time are stubbed by the
// mobile app's own install path (a bare "react-native" here would resolve from
// apps/web and miss the module apps/mobile actually imports).
vi.mock("../../../mobile/node_modules/react-native", () => ({
  StyleSheet: { create: <T>(styles: T) => styles },
}));
vi.mock("../../../mobile/node_modules/react-native-svg", () => ({ default: () => null }));

import { formatY } from "../../../mobile/components/NetWorthChart";
import { fmtY } from "../../../mobile/lib/retirement";

// The y-axis ticks sit at quarters of a 1 / 2 / 2.5 / 5 / 10 step. Rounding the
// labels to whole units printed a 1.5M line as "2M" right below the real 2M, and
// a 2.5M top line as "3M".
describe("NetWorthChart y-axis labels", () => {
  it("keeps the quarter ticks of a 2M axis distinct and exact", () => {
    expect([0, 500_000, 1_000_000, 1_500_000, 2_000_000].map(formatY)).toEqual([
      "0",
      "500k",
      "1M",
      "1.5M",
      "2M",
    ]);
  });

  it("labels a 2.5M axis by its real values", () => {
    expect([625_000, 1_250_000, 1_875_000, 2_500_000].map(formatY)).toEqual([
      "625k",
      "1.25M",
      "1.88M",
      "2.5M",
    ]);
  });

  it("stays sign-aware and leaves small values whole", () => {
    expect(formatY(-2_400_000)).toBe("-2.4M");
    expect(formatY(12_300)).toBe("12.3k");
    expect(formatY(500)).toBe("500");
  });
});

describe("retirement projection y-axis labels", () => {
  it("does not round a 1.5億 tick up to 2億", () => {
    expect([0, 50_000_000, 100_000_000, 150_000_000, 200_000_000].map(fmtY)).toEqual([
      "0",
      "5,000萬",
      "1億",
      "1.5億",
      "2億",
    ]);
    expect(fmtY(250_000_000)).toBe("2.5億");
  });
});
