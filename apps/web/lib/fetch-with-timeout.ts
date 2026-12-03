const DEFAULT_TIMEOUT_MS = 5000;
// Market-data answers are a few KB; the big public files (TDCC ~8 MB, the SEC
// ticker list) pass their own cap.
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

export class UpstreamTooLargeError extends Error {
  constructor(url: string, bytes: number) {
    super(`Upstream response too large (${bytes} bytes) from ${new URL(url).host}`);
    this.name = "UpstreamTooLargeError";
  }
}

export interface FetchLimits {
  timeoutMs?: number | undefined;
  maxBytes?: number | undefined;
}

// The deadline covers reading the body too, not just the headers: the timer is
// deliberately not cleared when fetch() resolves, so an upstream that answers
// at once and then trickles its body can't hold the instance until maxDuration.
// Aborting after the body has been read is a no-op.
//
// maxBytes counts the decoded body as it arrives. A declared content-length
// alone isn't enough: chunked responses don't send one, and for a compressed
// response it is the compressed size (TPEx's 5 MB list arrives as ~450 KB).
export async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMsOrLimits: number | FetchLimits = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const limits =
    typeof timeoutMsOrLimits === "number" ? { timeoutMs: timeoutMsOrLimits } : timeoutMsOrLimits;
  const timeoutMs = limits.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = limits.maxBytes ?? DEFAULT_MAX_BYTES;

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: ctl.signal });
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }

  const declared = Number(res.headers.get("content-length"));
  if (declared > maxBytes) {
    clearTimeout(timer);
    ctl.abort();
    throw new UpstreamTooLargeError(url, declared);
  }
  if (!res.body) return res;

  let received = 0;
  const capped = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > maxBytes) {
          ctl.abort();
          controller.error(new UpstreamTooLargeError(url, received));
          return;
        }
        controller.enqueue(chunk);
      },
      flush() {
        clearTimeout(timer);
      },
    })
  );
  return new Response(capped, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Retries a transient (429/5xx) upstream response after a short delay. Client
// errors (4xx other than 429) are returned as-is on the first attempt — only
// rate-limiting and server-side failures are worth retrying.
export async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  options?: { retries?: number; delayMs?: number } & FetchLimits
): Promise<Response> {
  const retries = options?.retries ?? 1;
  const delayMs = options?.delayMs ?? 300;
  const limits = { timeoutMs: options?.timeoutMs, maxBytes: options?.maxBytes };

  let response = await fetchWithTimeout(url, init, limits);
  for (let attempt = 0; attempt < retries && RETRYABLE_STATUSES.has(response.status); attempt++) {
    await sleep(delayMs * (attempt + 1));
    response = await fetchWithTimeout(url, init, limits);
  }
  return response;
}
