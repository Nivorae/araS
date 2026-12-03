import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { CreateLoanSchema } from "@repo/shared";
import { loansService } from "@/services/loans.service";
import { EntryLimitError } from "@/services/entries.service";
import { ok, err, handleError } from "@/lib/api-response";
import { readJson } from "@/lib/read-json";
import { logSecurityEvent } from "@/lib/security-log";

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      logSecurityEvent({ type: "auth_fail", resource: "/api/loans" });
      return err("UNAUTHORIZED", "Authentication required", 401);
    }
    const data = CreateLoanSchema.parse(await readJson(req));
    const result = await loansService.create(data, userId);
    return ok(result, 201);
  } catch (e) {
    if (e instanceof EntryLimitError) {
      return err("ENTRY_LIMIT_REACHED", "已達免費方案的資產筆數上限", 403);
    }
    return handleError(e);
  }
}
