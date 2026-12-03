import { prisma } from "@/lib/prisma";
import { ok, err, handleError } from "@/lib/api-response";

// Unauthenticated, so the database probe is shared: at most one `SELECT 1` per
// instance every 30 s (5 s after a failure, so recovery shows quickly) instead
// of one per request. Without this it was the cheapest way for anyone to make
// every instance open pooler connections. Middleware also rate-limits it.
const OK_TTL_MS = 30_000;
const FAIL_TTL_MS = 5_000;

let last: { at: number; failed: boolean } | null = null;
let inflight: Promise<unknown> | null = null;

export async function GET() {
  if (last && Date.now() - last.at < (last.failed ? FAIL_TTL_MS : OK_TTL_MS)) {
    // A cached failure answers without another Sentry event for the same outage.
    return last.failed
      ? err("INTERNAL_ERROR", "Database unavailable", 500)
      : ok({ status: "healthy", timestamp: new Date().toISOString() });
  }

  inflight ??= prisma.$queryRaw`SELECT 1`.finally(() => {
    inflight = null;
  });
  try {
    await inflight;
    last = { at: Date.now(), failed: false };
    return ok({ status: "healthy", timestamp: new Date().toISOString() });
  } catch (e) {
    last = { at: Date.now(), failed: true };
    return handleError(e);
  }
}
