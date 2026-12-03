// Formatters are cached: building an Intl.NumberFormat is the expensive part of
// Intl on Hermes, and these run for every row, card total and tooltip. The
// locale is always pinned to zh-TW — `toLocaleString()` without one follows the
// phone's region, so a German-region phone would print 1.234 instead of 1,234.
const currencyFormatters = new Map<string, Intl.NumberFormat>();
const numberFormatters = new Map<number, Intl.NumberFormat>();

export function formatCurrency(amount: number, currency = "TWD"): string {
  let formatter = currencyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat("zh-TW", {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    currencyFormatters.set(currency, formatter);
  }
  return formatter.format(amount);
}

/** Thousands-separated number, e.g. 1234.5678 -> "1,234.57" (2 decimals). */
export function formatNumber(value: number, maximumFractionDigits = 0): string {
  let formatter = numberFormatters.get(maximumFractionDigits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("zh-TW", { maximumFractionDigits });
    numberFormatters.set(maximumFractionDigits, formatter);
  }
  return formatter.format(value);
}

/**
 * "NT$ 1,234" — the spelled-out form, for amounts shown next to a foreign
 * currency (FX, dividends, reinvest) where a bare "$" would be ambiguous.
 * `signed` adds "+" to positive amounts; negatives always get "−".
 */
export function formatTWD(amount: number, { signed = false } = {}): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? "−" : signed && rounded > 0 ? "+" : "";
  return `${sign}NT$ ${formatNumber(Math.abs(rounded))}`;
}

/**
 * An amount as VoiceOver should say it: "新台幣 1,234 元". Read from the
 * visible "$1,234" the zh-TW voice may say 美元, and "−" may be skipped.
 */
export function formatTWDSpoken(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded < 0 ? "負" : ""}新台幣 ${formatNumber(Math.abs(rounded))} 元`;
}

// ─── Net-worth chart periods ───────────────────────────────────────────────
// The server labels month buckets "Jan"…"Dec" (yearly buckets "2026") and
// dates each bucket by its exclusive end, in UTC — or by now, for the bucket
// still in progress. The app shows them in zh-TW.
const MONTH_ABBRS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

interface ChartPeriod {
  period: string;
  date: string;
}

/** 1-based month of a month bucket's label, or null for a year bucket. */
function bucketMonth(period: string): number | null {
  const index = MONTH_ABBRS.indexOf(period);
  return index < 0 ? null : index + 1;
}

/** The UTC year a bucket covers: the instant before its end. */
function bucketYear(date: string): number | null {
  const end = Date.parse(date);
  return Number.isFinite(end) ? new Date(end - 1).getUTCFullYear() : null;
}

/** Axis label: "6月" for a month bucket, "2026" for a year bucket. */
export function formatPeriod(period: string): string {
  const month = bucketMonth(period);
  return month === null ? period : `${month}月`;
}

/** Tooltip label: "2026年6月" for a month bucket, "2026" for a year bucket. */
export function formatPeriodWithYear(point: ChartPeriod): string {
  const month = bucketMonth(point.period);
  if (month === null) return point.period;
  const year = bucketYear(point.date);
  return year === null ? `${month}月` : `${year}年${month}月`;
}

/** A chart's span: "2026年1月 – 6月", "2025年7月 – 2026年6月", "2019 – 2026". */
export function formatPeriodRange(first: ChartPeriod, last: ChartPeriod): string {
  const from = formatPeriodWithYear(first);
  const to = formatPeriodWithYear(last);
  if (from === to) return from;
  const sameYear =
    bucketMonth(first.period) !== null &&
    bucketMonth(last.period) !== null &&
    bucketYear(first.date) === bucketYear(last.date);
  return `${from} – ${sameYear ? formatPeriod(last.period) : to}`;
}

export function formatPercent(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

// ─── Integer-with-thousands input ──────────────────────────────────────────
// Strips decimals and non-digit characters as the user types, keeping at most
// one leading "-" for negative adjustments, so the underlying value is always
// a clean integer string ready for parseInt.
export function toIntegerDigits(raw: string): string {
  const negative = raw.trim().startsWith("-");
  const digits = raw.replace(/[^0-9]/g, "");
  return (negative ? "-" : "") + digits;
}

// Renders an integer digit string (from toIntegerDigits) with comma
// separators for display, e.g. "1234567" -> "1,234,567".
export function formatThousands(digits: string): string {
  if (!digits) return "";
  const negative = digits.startsWith("-");
  const abs = negative ? digits.slice(1) : digits;
  const withCommas = abs.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (negative ? "-" : "") + withCommas;
}
