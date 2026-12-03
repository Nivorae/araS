import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { ok, err, handleError } from "@/lib/api-response";
import { readJson } from "@/lib/read-json";
import { logSecurityEvent } from "@/lib/security-log";
import { syncEntitlement } from "@/services/entitlement-sync.service";

// StoreKit transaction ids are decimal strings. A handful per Apple ID at most;
// each one costs up to two App Store Server API calls.
const SyncSchema = z.object({
  transactionIds: z
    .array(z.string().regex(/^\d{1,32}$/, "交易編號格式不正確"))
    .max(10, "交易編號太多")
    .default([]),
});

// Called by the app after 回復購買 and right after a purchase: checks the
// user's subscription with Apple directly instead of waiting for (or after
// having missed) the App Store server notification.
export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      logSecurityEvent({ type: "auth_fail", resource: "/api/entitlements/sync" });
      return err("UNAUTHORIZED", "Unauthorized", 401);
    }
    const { transactionIds } = SyncSchema.parse(await readJson(req));
    return ok(await syncEntitlement(userId, [...new Set(transactionIds)]));
  } catch (e) {
    return handleError(e);
  }
}
