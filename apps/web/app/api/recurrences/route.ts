import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { CreateRecurrenceSchema } from "@repo/shared";
import { recurrencesService, RecurrenceLimitError } from "@/services/recurrences.service";
import { ok, err, handleError } from "@/lib/api-response";
import { readJson } from "@/lib/read-json";
import { logSecurityEvent } from "@/lib/security-log";

export async function GET(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      logSecurityEvent({ type: "auth_fail", resource: "/api/recurrences" });
      return err("UNAUTHORIZED", "Authentication required", 401);
    }
    const entryId = req.nextUrl.searchParams.get("entryId") ?? undefined;
    const items = await recurrencesService.list(userId, entryId);
    return ok(items);
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      logSecurityEvent({ type: "auth_fail", resource: "/api/recurrences" });
      return err("UNAUTHORIZED", "Authentication required", 401);
    }
    const data = CreateRecurrenceSchema.parse(await readJson(req));
    const item = await recurrencesService.create(data, userId);
    if (!item) {
      logSecurityEvent({ type: "ownership_violation", userId, resource: "/api/recurrences" });
      return err("NOT_FOUND", "Entry not found", 404);
    }
    return ok(item, 201);
  } catch (e) {
    if (e instanceof RecurrenceLimitError) {
      return err("RECURRENCE_LIMIT_REACHED", "已達定期收支的數量上限", 403);
    }
    return handleError(e);
  }
}
