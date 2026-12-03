import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchWithTimeout, UpstreamTooLargeError } from "@/lib/fetch-with-timeout";

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

// A body delivered in chunks with no content-length, like a chunked or
// compressed upstream response.
function chunkedResponse(chunks: number[], headers: Record<string, string> = {}) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const size of chunks) controller.enqueue(new Uint8Array(size));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers });
}

function serve(response: Response) {
  global.fetch = vi.fn(async () => response) as unknown as typeof fetch;
}

describe("fetchWithTimeout", () => {
  it("refuses a declared content-length over the cap without reading the body", async () => {
    serve(chunkedResponse([10], { "content-length": "5000" }));

    await expect(
      fetchWithTimeout("https://example.test/big", undefined, { maxBytes: 1000 })
    ).rejects.toBeInstanceOf(UpstreamTooLargeError);
  });

  it("stops a body without content-length once it passes the cap", async () => {
    serve(chunkedResponse([600, 600]));

    const res = await fetchWithTimeout("https://example.test/chunked", undefined, {
      maxBytes: 1000,
    });

    await expect(res.arrayBuffer()).rejects.toBeInstanceOf(UpstreamTooLargeError);
  });

  it("passes a body within the cap through with its status and headers", async () => {
    serve(chunkedResponse([400, 400], { "x-upstream": "yes" }));

    const res = await fetchWithTimeout("https://example.test/ok", undefined, { maxBytes: 1000 });

    expect(res.status).toBe(200);
    expect(res.headers.get("x-upstream")).toBe("yes");
    expect((await res.arrayBuffer()).byteLength).toBe(800);
  });

  it("still accepts a bare timeout as the third argument", async () => {
    serve(chunkedResponse([10]));

    const res = await fetchWithTimeout("https://example.test/legacy", undefined, 1000);

    expect((await res.arrayBuffer()).byteLength).toBe(10);
  });
});
