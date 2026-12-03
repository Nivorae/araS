// Read/write "YYYY-MM-DD" via local date parts, never `toISOString()` — that
// converts a LOCAL date/midnight to UTC, which lands on the PREVIOUS day for
// a positive-offset timezone (e.g. Taiwan, UTC+8). Every date picker in the
// app (EntryForm, InsuranceForm, LoanFormFields, DividendForm, entry
// transfer) reads/writes dates through these three functions so the fix
// lives in one place.
//
// Accepts a full ISO datetime too: the API returns saved dates that way
// ("2024-03-15T00:00:00.000Z"), and a date-only value is stored at UTC
// midnight, so its first 10 characters are the saved date. Splitting the whole
// string left the day as NaN, and every loan/insurance edit form showed today.
export function parseISODate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

export function toISODate(d: Date): string {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

/**
 * Moves a timestamp to another local day ("YYYY-MM-DD") but keeps its local
 * time of day, so a re-dated record keeps its place among the records made
 * alongside it — sending the bare date would stamp it at UTC midnight instead.
 * Capped at now: a record can't be dated after the moment it is edited.
 */
export function moveToLocalDate(iso: string, isoDate: string): string {
  const original = new Date(iso);
  const moved = parseISODate(isoDate);
  moved.setHours(
    original.getHours(),
    original.getMinutes(),
    original.getSeconds(),
    original.getMilliseconds()
  );
  return new Date(Math.min(moved.getTime(), Date.now())).toISOString();
}

export function formatDisplayDate(s: string): string {
  if (!s) return "選擇日期";
  const d = parseISODate(s);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}
