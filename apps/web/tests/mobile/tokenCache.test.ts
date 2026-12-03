import { beforeEach, describe, it, expect, vi } from "vitest";

const DEVICE_ONLY = 7;

// An in-memory keychain that behaves like expo-secure-store on iOS: writing to
// an existing item replaces its value but keeps its accessibility class.
const keychain = vi.hoisted(() => new Map<string, { value: string; accessible?: number }>());
const SecureStore = vi.hoisted(() => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 7,
  getItemAsync: vi.fn(async (key: string) => keychain.get(key)?.value ?? null),
  setItemAsync: vi.fn(
    async (key: string, value: string, options?: { keychainAccessible?: number }) => {
      const existing = keychain.get(key);
      const accessible = existing ? existing.accessible : options?.keychainAccessible;
      keychain.set(key, accessible === undefined ? { value } : { value, accessible });
    }
  ),
  deleteItemAsync: vi.fn(async (key: string) => {
    keychain.delete(key);
  }),
}));
vi.mock("../../../mobile/node_modules/expo-secure-store", () => SecureStore);

const KEY = "__clerk_client_jwt";
const LEGACY = `${KEY}__pk_test_abc`;
const DEVICE = `${KEY}__pk_test_abc__device`;

async function load() {
  vi.resetModules();
  vi.stubEnv("EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_abc");
  return (await import("../../../mobile/lib/tokenCache")).tokenCache;
}

// The Clerk client token must stay on this phone: the default keychain class
// puts it in backups and restores it onto other devices, signed in.
describe("tokenCache", () => {
  beforeEach(() => {
    keychain.clear();
    vi.clearAllMocks();
  });

  it("saves the token as a device-only keychain item", async () => {
    const cache = await load();

    await cache.saveToken(KEY, "jwt-1");

    expect(keychain.get(DEVICE)).toEqual({ value: "jwt-1", accessible: DEVICE_ONLY });
  });

  it("moves a token saved under the default class to a device-only item", async () => {
    keychain.set(LEGACY, { value: "jwt-old" });
    const cache = await load();

    expect(await cache.getToken(KEY)).toBe("jwt-old");

    expect(keychain.get(DEVICE)).toEqual({ value: "jwt-old", accessible: DEVICE_ONLY });
    expect(keychain.has(LEGACY)).toBe(false);
  });

  it("reads the device-only item first and clears both on sign-out", async () => {
    keychain.set(LEGACY, { value: "jwt-old" });
    keychain.set(DEVICE, { value: "jwt-new", accessible: DEVICE_ONLY });
    const cache = await load();

    expect(await cache.getToken(KEY)).toBe("jwt-new");

    cache.clearToken?.(KEY);
    await vi.waitFor(() => expect(keychain.size).toBe(0));
  });

  it("answers null when nothing is stored", async () => {
    const cache = await load();

    expect(await cache.getToken(KEY)).toBeNull();
  });
});
