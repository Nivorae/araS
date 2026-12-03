// Free-plan asset-entry cap. A non-premium user may hold at most this many
// Entry rows; creating the next one is blocked (existing rows untouched).
//
// Set from the premium-tier spec (2026-07-20): only 1 existing user was above
// 20, and 15 would have caught 4 core users.
//
// It was temporarily raised to 100_000 between 2026-08-03 and the 1.2 launch,
// because merging develop into main put this cap live against the 1.1 binary
// users had installed — a build with no purchase flow at all — which would have
// hard-blocked anyone at the cap with no way to upgrade. 1.2 ships the paywall,
// so that reason is gone.
//
// Note this value is not only a server-side gate: apps/mobile's paywall
// interpolates it into its first selling point ("免費版上限 N 筆"), so changing
// it rewrites user-facing copy in the App. Ship a mobile OTA alongside any
// change here, or the App will advertise the wrong number.
export const FREE_ENTRY_LIMIT = 20;

// Upper bounds on user-written text in the write schemas (finance.ts), so one
// account can't fill the shared database with arbitrarily large strings.
// Generous on purpose — well above any real asset, fund or insurer name.
export const MAX_NAME_LENGTH = 100;
export const MAX_LABEL_LENGTH = 50;
export const MAX_CODE_LENGTH = 30;
export const MAX_NOTE_LENGTH = 200;
// ISO timestamps are 24 chars; leaves room for offsets without allowing junk.
export const MAX_DATE_LENGTH = 40;

// Largest magnitude accepted for any amount or unit count. Far above any real
// personal balance, below Number.MAX_SAFE_INTEGER, and well inside the
// DECIMAL(65,30) columns — so an absurd value is a 400 at the schema rather
// than a database error (a 500 plus a Sentry event) at write time.
export const MAX_AMOUNT = 1e15;

// 50 years. Every loan calculation walks the schedule month by month, so an
// unbounded term (2^31 months) let one request exhaust the server's memory.
export const MAX_LOAN_TERM_MONTHS = 600;

// A recurrence's startDate may be back-dated at most this far. process()
// back-fills every missed run, so this bounds how many rows one call writes
// (≈53 for the most frequent schedule, WEEKLY).
export const MAX_RECURRENCE_BACKDATE_DAYS = 366;
