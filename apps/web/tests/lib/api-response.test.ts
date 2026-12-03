import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";
import { Prisma } from "@prisma/client";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import * as Sentry from "@sentry/nextjs";
import { handleError } from "../../lib/api-response";

const known = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("db", { code, clientVersion: "test" });

describe("handleError", () => {
  beforeEach(() => vi.clearAllMocks());

  it("answers a validation error with the schema's zh-TW message", async () => {
    const r = z.object({ amount: z.number().positive("金額必須大於 0") }).safeParse({ amount: -1 });
    const res = handleError(r.error);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.error).toMatchObject({ code: "VALIDATION_ERROR", message: "金額必須大於 0" });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("falls back to a generic zh-TW line for zod's English defaults", async () => {
    const r = z.object({ amount: z.number() }).safeParse({ amount: "x" });
    const body = await handleError(r.error).json();

    expect(body.error.message).toBe("資料格式不正確");
  });

  it.each([
    ["P2002", 409, "CONFLICT"],
    ["P2025", 404, "NOT_FOUND"],
    ["P2020", 400, "VALIDATION_ERROR"],
  ])("maps Prisma %s to %i without reporting it", async (code, status, apiCode) => {
    const res = handleError(known(code));

    expect(res.status).toBe(status);
    expect((await res.json()).error.code).toBe(apiCode);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("reports anything else as a 500", async () => {
    const res = handleError(known("P1001"));

    expect(res.status).toBe(500);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
