import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { CreateTransactionSchema } from "@repo/shared";
import { transactionsService } from "@/services/transactions.service";
import { ok, err, handleError } from "@/lib/api-response";
import { readJson } from "@/lib/read-json";
import { logSecurityEvent } from "@/lib/security-log";

// A malformed month used to fall back silently to every transaction.
const ListQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month 需為 YYYY-MM")
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      logSecurityEvent({ type: "auth_fail", resource: "/api/transactions" });
      return err("UNAUTHORIZED", "Authentication required", 401);
    }
    const { month } = ListQuerySchema.parse({
      month: req.nextUrl.searchParams.get("month") ?? undefined,
    });
    const items = await transactionsService.list(userId, month);
    return ok(items);
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      logSecurityEvent({ type: "auth_fail", resource: "/api/transactions" });
      return err("UNAUTHORIZED", "Authentication required", 401);
    }
    const data = CreateTransactionSchema.parse(await readJson(req));
    const item = await transactionsService.create(data, userId);
    return ok(item, 201);
  } catch (e) {
    return handleError(e);
  }
}
