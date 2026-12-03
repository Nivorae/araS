import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakePrisma, type FakePrisma } from "../helpers/fake-prisma";

const h = vi.hoisted(() => {
  const state = { fake: null as unknown as { client: Record<string, unknown> } };
  return {
    state,
    prisma: new Proxy({}, { get: (_t, key) => state.fake.client[key as string] }),
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }));
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn() }));
vi.mock("@/lib/security-log", () => ({ logSecurityEvent: vi.fn() }));
vi.mock("@/services/entitlements.service", () => ({
  entitlementsService: { isPremium: vi.fn() },
}));

import { auth } from "@clerk/nextjs/server";
import { PUT } from "../../app/api/entries/[id]/route";

let fake: FakePrisma;

function put(id: string, body: unknown) {
  const req = new NextRequest(`http://localhost/api/entries/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  return PUT(req, { params: Promise.resolve({ id }) });
}

describe("PUT /api/entries/[id]", () => {
  let id: string;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({ userId: "user_1" } as never);
    fake = createFakePrisma();
    h.state.fake = fake;
    const entry = fake.seedEntry({
      userId: "user_1",
      name: "現金",
      topCategory: "流動資金",
      subCategory: "現金",
      value: 1000,
    });
    fake.seedHistory({ entryId: entry.id, delta: 1000, balance: 1000 });
    id = entry.id as string;
  });

  it("persists includeInChart:false from a basic-info edit", async () => {
    const res = await put(id, { name: "現金", includeInChart: false });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.includeInChart).toBe(false);
    expect(fake.tables.entry![0]!.includeInChart).toBe(false);
    expect(fake.ledger(id)).toHaveLength(1);
  });

  it("accepts a balance of 0", async () => {
    const res = await put(id, { value: 0 });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.value).toBe(0);
    expect(fake.ledger(id)).toEqual([
      [1000, 1000],
      [-1000, 0],
    ]);
  });

  it("rejects a negative balance with 400", async () => {
    const res = await put(id, { value: -1 });

    expect(res.status).toBe(400);
    expect(fake.value(id)).toBe(1000);
  });

  it("answers an overdrawing record with 400 and its reason, not a 500", async () => {
    const res = await put(id, { delta: -1500 });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error).toMatchObject({
      code: "INSUFFICIENT_BALANCE",
      message: "支出金額超過目前餘額",
    });
    expect(fake.value(id)).toBe(1000);
  });

  it("returns 404 for another user's entry", async () => {
    vi.mocked(auth).mockResolvedValue({ userId: "user_2" } as never);

    const res = await put(id, { value: 5 });

    expect(res.status).toBe(404);
    expect(fake.value(id)).toBe(1000);
  });
});
