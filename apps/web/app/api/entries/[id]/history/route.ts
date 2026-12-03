import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { entriesService } from "@/services/entries.service";
import { ok, err, handleError } from "@/lib/api-response";
import { logSecurityEvent } from "@/lib/security-log";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = await auth();
    if (!userId) {
      logSecurityEvent({ type: "auth_fail", resource: "/api/entries/[id]/history" });
      return err("UNAUTHORIZED", "Unauthorized", 401);
    }
    const { id } = await params;
    const found = await entriesService.findByIdWithHistory(id, userId);
    if (!found) {
      logSecurityEvent({ type: "ownership_violation", userId, resource: `entries/${id}/history` });
      return err("NOT_FOUND", "Entry not found", 404);
    }

    const { entry: existing } = found;
    let { history } = found;

    if (history.length === 0 && existing.value !== 0) {
      // Legacy entry from before history existed. The service re-checks under
      // a lock, so a concurrent request may have created the row first — then
      // re-read rather than show an empty list.
      const created = await entriesService.ensureInitialHistory(id, userId);
      history = created
        ? [created]
        : ((await entriesService.findByIdWithHistory(id, userId))?.history ?? []);
    }

    return ok(history);
  } catch (e) {
    return handleError(e);
  }
}
