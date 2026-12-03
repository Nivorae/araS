import { describe, it, expect } from "vitest";
import { CATEGORIES, textOnColor } from "../categoryConfig";

describe("textOnColor", () => {
  it("puts dark text on the pale liability colour", () => {
    expect(textOnColor("#C7C7D4")).toBe("#1c1c1e");
    expect(textOnColor("#c7c7d4")).toBe("#1c1c1e");
  });

  it("keeps white on the darker category colours", () => {
    expect(textOnColor("#66788E")).toBe("#ffffff");
    expect(textOnColor("#374254")).toBe("#ffffff");
    expect(textOnColor("#0e1424")).toBe("#ffffff");
  });

  it("agrees with every category's own textColor", () => {
    for (const c of CATEGORIES) expect(textOnColor(c.color)).toBe(c.textColor);
  });
});
