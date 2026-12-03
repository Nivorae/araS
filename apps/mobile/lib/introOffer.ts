import type { PurchasesIntroPrice } from "react-native-purchases";

// Apple guideline 3.1.2: when a plan has a free trial or introductory price,
// the paywall has to say how long it lasts and what it costs afterwards.

const UNITS: Record<string, string> = { DAY: "天", WEEK: "週", MONTH: "個月", YEAR: "年" };
// "每 1 個月" reads oddly; a single unit is just 每天／每週／每月／每年.
const SINGLE_UNIT: Record<string, string> = { DAY: "天", WEEK: "週", MONTH: "月", YEAR: "年" };

/**
 * One line describing an intro offer, e.g. 「免費試用 1 週，之後每年 NT$300」.
 *
 * `renewal` is how the regular price recurs (「每年」), or "" when unknown.
 * Null when the offer's period can't be read — better to show nothing than
 * terms that might be wrong.
 */
export function introOfferText(
  intro: Pick<
    PurchasesIntroPrice,
    "price" | "priceString" | "cycles" | "periodUnit" | "periodNumberOfUnits"
  >,
  regularPriceString: string,
  renewal: string
): string | null {
  const unit = UNITS[intro.periodUnit];
  if (!unit || !(intro.periodNumberOfUnits > 0) || !(intro.cycles > 0)) return null;
  const span = `${intro.periodNumberOfUnits * intro.cycles} ${unit}`;
  const after = `之後${renewal} ${regularPriceString}`;
  if (intro.price === 0) return `免費試用 ${span}，${after}`;
  if (intro.cycles === 1) return `前 ${span} ${intro.priceString}，${after}`;
  // Pay as you go: the intro price is charged every period for `cycles` periods.
  const every =
    intro.periodNumberOfUnits === 1
      ? `每${SINGLE_UNIT[intro.periodUnit]}`
      : `每 ${intro.periodNumberOfUnits} ${unit}`;
  return `前 ${span}${every} ${intro.priceString}，${after}`;
}
