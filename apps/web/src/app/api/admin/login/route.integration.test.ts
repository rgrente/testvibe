import { createClient, type Client } from "@libsql/client";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let directory: string;
let database: Client;
let POST: typeof import("./route").POST;

function loginRequest(forwardedFor: string, realIp: string, secret = "wrong") {
  return new Request("https://family.example/api/admin/login", {
    method: "POST",
    body: new URLSearchParams({ secret }),
    headers: {
      origin: "https://family.example",
      "x-forwarded-for": forwardedFor,
      "x-real-ip": realIp,
      "content-type": "application/x-www-form-urlencoded",
    },
  });
}

describe("POST /api/admin/login persistent rate limit", () => {
  beforeAll(async () => {
    directory = await mkdtemp(resolve(tmpdir(), "testvibe-login-route-"));
    const databasePath = resolve(directory, "login.db");
    database = createClient({ url: `file:${databasePath}` });
    await database.execute(`
      CREATE TABLE admin_session (
        token_hash text PRIMARY KEY NOT NULL,
        expires_at text NOT NULL,
        created_at text NOT NULL,
        revoked_at text
      );
    `);
    await database.execute(`
      CREATE TABLE login_rate_limit (
        fingerprint text PRIMARY KEY NOT NULL,
        failures integer NOT NULL,
        window_started_at text NOT NULL
      );
    `);
    process.env.DATABASE_URL = `file:${databasePath}`;
    process.env.ADMIN_SECRET = "configured-admin-value";
    process.env.ADMIN_ORIGIN = "https://family.example";
    process.env.ADMIN_TRUSTED_PROXY = "1";
    vi.resetModules();
    ({ POST } = await import("./route"));
  });

  beforeEach(async () => {
    vi.useRealTimers();
    await database.execute("delete from login_rate_limit");
    await database.execute("delete from admin_session");
  });

  afterAll(async () => {
    vi.useRealTimers();
    database.close();
    delete process.env.DATABASE_URL;
    delete process.env.ADMIN_SECRET;
    delete process.env.ADMIN_ORIGIN;
    delete process.env.ADMIN_TRUSTED_PROXY;
    await rm(directory, { recursive: true, force: true });
  });

  it("persists five failures per right-hand trusted address despite rotating spoofed headers and expires the window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await POST(loginRequest(`198.51.100.${attempt}, 203.0.113.8`, `198.51.100.${attempt}`))).status).toBe(303);
    }

    expect((await database.execute("select failures from login_rate_limit where fingerprint != 'global:admin-login'")).rows[0])
      .toMatchObject({ failures: 5 });
    expect((await database.execute("select failures from login_rate_limit where fingerprint = 'global:admin-login'")).rows[0])
      .toMatchObject({ failures: 5 });
    expect((await POST(loginRequest("198.51.100.99, 203.0.113.8", "192.0.2.44"))).status).toBe(429);
    expect((await POST(loginRequest("203.0.113.9", "192.0.2.44"))).status).toBe(303);

    vi.advanceTimersByTime(15 * 60 * 1000);
    expect((await POST(loginRequest("203.0.113.8", "192.0.2.44"))).status).toBe(303);
    expect((await database.execute("select failures from login_rate_limit order by failures desc limit 1")).rows[0])
      .toMatchObject({ failures: 1 });
  });

  it("blocks after 25 distributed failures and purges expired rate-limit windows and expired sessions", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    await database.execute({
      sql: "insert into login_rate_limit (fingerprint, failures, window_started_at) values (?, ?, ?)",
      args: ["stale-window", 5, "2026-01-01T11:45:00.000Z"],
    });
    await database.execute({
      sql: "insert into admin_session (token_hash, expires_at, created_at, revoked_at) values (?, ?, ?, ?)",
      args: ["expired-session", "2026-01-01T11:00:00.000Z", "2026-01-01T03:00:00.000Z", null],
    });

    for (let attempt = 0; attempt < 25; attempt += 1) {
      expect((await POST(loginRequest(`198.51.100.${attempt}`, `192.0.2.${attempt}`))).status).toBe(303);
    }
    expect((await database.execute("select * from login_rate_limit where fingerprint = 'stale-window'")).rows).toHaveLength(0);

    const blocked = await POST(loginRequest("203.0.113.200", "192.0.2.200", "configured-admin-value"));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("900");

    vi.advanceTimersByTime(15 * 60 * 1000);
    const login = await POST(loginRequest("203.0.113.200", "192.0.2.200", "configured-admin-value"));
    expect(login.status).toBe(303);
    expect((await database.execute("select token_hash from admin_session")).rows.map((row) => row.token_hash))
      .not.toContain("expired-session");
  });
});
