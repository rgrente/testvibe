import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestState = vi.hoisted(() => ({
  cookie: "opaque",
  origin: "https://family.example",
  host: "family.example",
  validSession: true,
}));

vi.mock("@testvibe/core", () => ({ adminVerifySession: vi.fn(async (token?: string) => Boolean(token) && requestState.validSession) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((destination: string) => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  }),
}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => (requestState.cookie ? { value: requestState.cookie } : undefined) })),
  headers: vi.fn(async () => new Headers({
    origin: requestState.origin,
    host: requestState.host,
    "x-forwarded-host": requestState.host,
  })),
}));

import {
  authorizeAdminReadRequest,
  authorizeMutationRequest,
  requireAdminMutation,
  requireAdminSession,
  resolveCanonicalAdminOrigin,
  trustedClientAddress,
} from "./session";

describe("Server Action mutation origin", () => {
  beforeEach(() => {
    process.env.ADMIN_ORIGIN = "https://family.example";
    delete process.env.ADMIN_TRUSTED_PROXY;
    requestState.cookie = "opaque";
    requestState.origin = "https://family.example";
    requestState.host = "family.example";
    requestState.validSession = true;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects an absent or invalid session before evaluating the mutation origin", async () => {
    requestState.validSession = false;
    await expect(requireAdminMutation()).rejects.toThrow("Unauthorized");
  });

  it("accepts the configured canonical origin", async () => {
    await expect(requireAdminMutation()).resolves.toBeUndefined();
  });

  it("rejects matching spoofed Host and Origin headers", async () => {
    requestState.origin = "https://evil.example";
    requestState.host = "evil.example";
    await expect(requireAdminMutation()).rejects.toThrow("Forbidden");
  });

  it("fails closed when no canonical origin is configured", async () => {
    delete process.env.ADMIN_ORIGIN;
    await expect(requireAdminMutation()).rejects.toThrow("Forbidden");
  });

  it("permits loopback fallback in development only when origin matches host", async () => {
    delete process.env.ADMIN_ORIGIN;
    vi.stubEnv("NODE_ENV", "development");
    requestState.origin = "http://localhost:3000";
    requestState.host = "localhost:3000";
    await expect(requireAdminMutation()).resolves.toBeUndefined();

    requestState.origin = "http://localhost:3001";
    await expect(requireAdminMutation()).rejects.toThrow("Forbidden");

    vi.stubEnv("NODE_ENV", "production");
    requestState.origin = "http://localhost:3000";
    await expect(requireAdminMutation()).rejects.toThrow("Forbidden");
  });
});

describe("resolveCanonicalAdminOrigin", () => {
  beforeEach(() => {
    delete process.env.ADMIN_ORIGIN;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns normalized origin for valid HTTP/HTTPS ADMIN_ORIGIN and fails closed otherwise", () => {
    process.env.ADMIN_ORIGIN = "https://family.example/some/path";
    expect(resolveCanonicalAdminOrigin("http://localhost:3000")).toBe("https://family.example");

    process.env.ADMIN_ORIGIN = "javascript:alert(1)";
    expect(resolveCanonicalAdminOrigin("http://localhost:3000")).toBeNull();

    process.env.ADMIN_ORIGIN = "not a url";
    vi.stubEnv("NODE_ENV", "development");
    expect(resolveCanonicalAdminOrigin("http://localhost:3000")).toBeNull();
  });

  it("allows loopback fallback only in NODE_ENV=development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(resolveCanonicalAdminOrigin("http://localhost:3000/api/admin/login")).toBe("http://localhost:3000");
    expect(resolveCanonicalAdminOrigin("http://127.0.0.1:3000/api/admin/login")).toBe("http://127.0.0.1:3000");
    expect(resolveCanonicalAdminOrigin("http://[::1]:3000/api/admin/login")).toBe("http://[::1]:3000");
    expect(resolveCanonicalAdminOrigin("https://family.example/api/admin/login")).toBeNull();

    vi.stubEnv("NODE_ENV", "production");
    expect(resolveCanonicalAdminOrigin("http://localhost:3000/api/admin/login")).toBeNull();

    vi.stubEnv("NODE_ENV", "test");
    expect(resolveCanonicalAdminOrigin("http://localhost:3000/api/admin/login")).toBeNull();
  });
});

describe("authorizeMutationRequest", () => {
  beforeEach(() => {
    process.env.ADMIN_ORIGIN = "https://family.example";
    requestState.validSession = true;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts a valid session and canonical origin even when internal request URL differs", async () => {
    const request = new Request("http://internal.svc:3000/admin/backup/restore", {
      method: "POST",
      headers: {
        cookie: "admin_session=opaque",
        origin: "https://family.example",
      },
    });
    expect(await authorizeMutationRequest(request)).toBeNull();
  });

  it("returns 401 when session cookie is missing or invalid", async () => {
    requestState.validSession = false;
    const request = new Request("https://family.example/admin/backup/restore", {
      method: "POST",
      headers: {
        cookie: "admin_session=invalid",
        origin: "https://family.example",
      },
    });
    expect(await authorizeMutationRequest(request)).toBe(401);
  });

  it("returns 403 for spoofed Host and Origin matching request.url when ADMIN_ORIGIN differs", async () => {
    const request = new Request("https://evil.example/admin/backup/restore", {
      method: "POST",
      headers: {
        cookie: "admin_session=opaque",
        origin: "https://evil.example",
        host: "evil.example",
      },
    });
    expect(await authorizeMutationRequest(request)).toBe(403);
  });

  it("fails closed with 403 when ADMIN_ORIGIN is missing outside development", async () => {
    delete process.env.ADMIN_ORIGIN;
    vi.stubEnv("NODE_ENV", "production");
    const request = new Request("http://localhost:3000/admin/backup/restore", {
      method: "POST",
      headers: {
        cookie: "admin_session=opaque",
        origin: "http://localhost:3000",
      },
    });
    expect(await authorizeMutationRequest(request)).toBe(403);
  });

  it("allows loopback fallback in development when ADMIN_ORIGIN is unset", async () => {
    delete process.env.ADMIN_ORIGIN;
    vi.stubEnv("NODE_ENV", "development");
    const request = new Request("http://localhost:3000/admin/backup/restore", {
      method: "POST",
      headers: {
        cookie: "admin_session=opaque",
        origin: "http://localhost:3000",
      },
    });
    expect(await authorizeMutationRequest(request)).toBeNull();
  });
});

describe("authorizeAdminReadRequest and requireAdminSession", () => {
  beforeEach(() => {
    requestState.cookie = "opaque";
    requestState.validSession = true;
  });

  it("authorizes read requests only with a valid session cookie", async () => {
    expect(await authorizeAdminReadRequest(new Request("https://family.example/admin/gedcom/export", {
      headers: { cookie: "admin_session=opaque" },
    }))).toBeNull();

    expect(await authorizeAdminReadRequest(new Request("https://family.example/admin/gedcom/export"))).toBe(401);

    requestState.validSession = false;
    expect(await authorizeAdminReadRequest(new Request("https://family.example/admin/gedcom/export", {
      headers: { cookie: "admin_session=opaque" },
    }))).toBe(401);
  });

  it("redirects unauthenticated RSC session checks to /admin/login", async () => {
    await expect(requireAdminSession()).resolves.toBeUndefined();

    requestState.validSession = false;
    await expect(requireAdminSession()).rejects.toThrow("NEXT_REDIRECT:/admin/login");
  });
});

describe("trustedClientAddress", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete process.env.ADMIN_TRUSTED_PROXY;
  });

  it("extracts the right-hand trusted proxy hop and defeats client-prepended XFF spoofing", () => {
    process.env.ADMIN_TRUSTED_PROXY = "1";
    const singleHop = new Request("https://family.example/api/admin/login", {
      headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.8" },
    });
    expect(trustedClientAddress(singleHop)).toBe("203.0.113.8");

    const ipv6 = new Request("https://family.example/api/admin/login", {
      headers: { "x-forwarded-for": "198.51.100.1, 2001:db8::42" },
    });
    expect(trustedClientAddress(ipv6)).toBe("2001:db8::42");

    process.env.ADMIN_TRUSTED_PROXY = "2";
    const twoHops = new Request("https://family.example/api/admin/login", {
      headers: { "x-forwarded-for": "198.51.100.99, 203.0.113.8, 10.0.0.1" },
    });
    expect(trustedClientAddress(twoHops)).toBe("203.0.113.8");

    const tooFewHops = new Request("https://family.example/api/admin/login", {
      headers: { "x-forwarded-for": "203.0.113.8" },
    });
    expect(trustedClientAddress(tooFewHops)).toBeNull();
  });

  it("fails closed on invalid IPs or malformed ADMIN_TRUSTED_PROXY values", () => {
    process.env.ADMIN_TRUSTED_PROXY = "1";
    expect(trustedClientAddress(new Request("https://family.example/api/admin/login", {
      headers: { "x-forwarded-for": "not-an-ip" },
    }))).toBeNull();

    process.env.ADMIN_TRUSTED_PROXY = "abc";
    expect(trustedClientAddress(new Request("http://localhost:3000/api/admin/login", {
      headers: { "x-forwarded-for": "203.0.113.8" },
    }))).toBeNull();

    process.env.ADMIN_TRUSTED_PROXY = "-1";
    expect(trustedClientAddress(new Request("http://localhost:3000/api/admin/login"))).toBeNull();
  });

  it("falls back to 127.0.0.1 only on loopback in NODE_ENV=development when proxy is unset or 0", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(trustedClientAddress(new Request("http://localhost:3000/api/admin/login"))).toBe("127.0.0.1");

    process.env.ADMIN_TRUSTED_PROXY = "0";
    expect(trustedClientAddress(new Request("http://0.0.0.0:3000/api/admin/login", {
      headers: { origin: "http://127.0.0.1:3000" },
    }))).toBe("127.0.0.1");
    expect(trustedClientAddress(new Request("https://family.example/api/admin/login"))).toBeNull();

    vi.stubEnv("NODE_ENV", "production");
    expect(trustedClientAddress(new Request("http://localhost:3000/api/admin/login"))).toBeNull();

    vi.stubEnv("NODE_ENV", "test");
    expect(trustedClientAddress(new Request("http://localhost:3000/api/admin/login"))).toBeNull();
  });
});
