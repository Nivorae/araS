// Every write route takes a small JSON object. Anything far bigger is a
// mistake or abuse, and capping it before parsing also keeps zod from walking
// a multi-megabyte array (GHSA-mrhx-c7xc-m3w5 is about exactly that).
export const MAX_JSON_BODY_BYTES = 64 * 1024;

// A request the client got wrong on its own: answered as 4xx by handleError()
// and kept out of Sentry, so a scripted client can't spend the error quota.
export class BadRequestError extends Error {
  constructor(
    message: string,
    readonly code = "INVALID_JSON",
    readonly status = 400
  ) {
    super(message);
    this.name = "BadRequestError";
  }
}

const tooLarge = () => new BadRequestError("資料量太大", "PAYLOAD_TOO_LARGE", 413);

async function readTextLimited(req: Request, maxBytes: number): Promise<string> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// Replaces `await req.json()` in route handlers. A body that isn't JSON used to
// surface as a SyntaxError, which handleError() can't tell apart from an
// upstream `res.json()` failing — so it was a 500 and a Sentry event.
export async function readJson(req: Request, maxBytes = MAX_JSON_BODY_BYTES): Promise<unknown> {
  const declared = Number(req.headers.get("content-length"));
  if (declared > maxBytes) throw tooLarge();

  const text = await readTextLimited(req, maxBytes);
  if (text.trim() === "") throw new BadRequestError("缺少資料");
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequestError("資料格式不正確");
  }
}
