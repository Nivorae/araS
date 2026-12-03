import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import type { ApiSuccess, ApiError, PaginationMeta } from "@repo/shared";
import { BadRequestError } from "@/lib/read-json";

export function ok<T>(data: T, status = 200, meta?: PaginationMeta): NextResponse {
  const body: ApiSuccess<T> = {
    success: true,
    data,
    timestamp: new Date().toISOString(),
  };
  if (meta) body.meta = meta;
  return NextResponse.json(body, { status });
}

export function err(code: string, message: string, status = 400, details?: unknown): NextResponse {
  const error: { code: string; message: string; details?: unknown } = { code, message };
  if (details !== undefined) error.details = details;
  const body: ApiError = {
    success: false,
    error,
    timestamp: new Date().toISOString(),
  };
  return NextResponse.json(body, { status });
}

// Schemas give zh-TW messages for the mistakes a user can make; zod's own
// defaults are English developer text, so those fall back to a generic line.
const CJK = /[㐀-鿿]/;
function validationMessage(e: ZodError): string {
  const first = e.issues[0]?.message;
  return first && CJK.test(first) ? first : "資料格式不正確";
}

// Database errors a client request can cause on its own (a race with a delete,
// a duplicate, a value the column can't hold). Answered as 4xx and kept out of
// Sentry, so a scripted client can't flood the error quota with them.
const CLIENT_DB_ERRORS: Record<string, [code: string, message: string, status: number]> = {
  P2000: ["VALIDATION_ERROR", "資料長度超過上限", 400],
  P2002: ["CONFLICT", "資料重複", 409],
  P2020: ["VALIDATION_ERROR", "數值超出範圍", 400],
  P2025: ["NOT_FOUND", "資料不存在或已被刪除", 404],
};

export function handleError(e: unknown): NextResponse {
  if (e instanceof BadRequestError) {
    return err(e.code, e.message, e.status);
  }
  if (e instanceof ZodError) {
    return err("VALIDATION_ERROR", validationMessage(e), 400, e.flatten());
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError && CLIENT_DB_ERRORS[e.code]) {
    const [code, message, status] = CLIENT_DB_ERRORS[e.code]!;
    return err(code, message, status);
  }
  Sentry.captureException(e);
  const message =
    process.env.NODE_ENV === "production"
      ? "Internal server error"
      : e instanceof Error
        ? e.message
        : String(e);
  return err("INTERNAL_ERROR", message, 500);
}
