import { adminSession, createDb, loginRateLimit } from "@testvibe/db";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createAdminSession,
  GLOBAL_LOGIN_FINGERPRINT,
  isGlobalLoginRateLimited,
  isLoginRateLimited,
  MAX_GLOBAL_LOGIN_FAILURES,
  purgeExpiredAdminSecurityRecords,
  recordGlobalLoginFailure,
  recordLoginFailure,
  resetLoginFailures,
  revokeAdminSession,
  verifyAdminSession,
} from "./admin-security.js";

const clients: Array<{ close(): void }> = [];
const temporaryDirectories: string[] = [];

async function securityDb() {
  const directory = await mkdtemp(join(tmpdir(), "testvibe-admin-security-"));
  temporaryDirectories.push(directory);
  const instance = createDb(`file:${join(directory, "security.db")}`);
  clients.push(instance.client);
  await instance.db.run(sql`create table admin_session (
    token_hash text primary key not null,
    expires_at text not null,
    created_at text not null,
    revoked_at text
  )`);
  await instance.db.run(sql`create table login_rate_limit (
    fingerprint text primary key not null,
    failures integer not null,
    window_started_at text not null
  )`);
  return instance.db;
}

afterEach(async () => {
  clients.splice(0).forEach((client) => client.close());
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("admin security persistence", () => {
  it("accepts only the newest opaque unexpired and unrevoked session", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T00:00:00.000Z");
    const first = await createAdminSession(db, now, () => Buffer.alloc(32, 1));
    const second = await createAdminSession(db, now, () => Buffer.alloc(32, 2));

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await verifyAdminSession(db, first, now)).toBe(false);
    expect(await verifyAdminSession(db, second, now)).toBe(true);
    expect(await verifyAdminSession(db, second, new Date(now.getTime() + 8 * 60 * 60 * 1000))).toBe(false);

    await revokeAdminSession(db, second, now);
    expect(await verifyAdminSession(db, second, now)).toBe(false);
  });

  it("keeps exactly one valid session when logins rotate concurrently", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T00:00:00.000Z");
    let entropy = 0;
    const tokens = await Promise.all(Array.from({ length: 5 }, () =>
      createAdminSession(db, now, () => Buffer.alloc(32, entropy += 1))));

    const validity = await Promise.all(tokens.map((token) => verifyAdminSession(db, token, now)));
    expect(validity.filter(Boolean)).toHaveLength(1);
  });

  it("blocks after five failures for fifteen minutes and can reset on success", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T00:00:00.000Z");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await isLoginRateLimited(db, "client-hmac", now)).toBe(false);
      await recordLoginFailure(db, "client-hmac", now);
    }
    expect(await isLoginRateLimited(db, "client-hmac", now)).toBe(true);
    expect(await isLoginRateLimited(db, "client-hmac", new Date(now.getTime() + 15 * 60 * 1000))).toBe(false);

    await resetLoginFailures(db, "client-hmac");
    expect(await isLoginRateLimited(db, "client-hmac", now)).toBe(false);
  });

  it("counts every concurrent login failure atomically", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T00:00:00.000Z");
    await Promise.all(Array.from({ length: 5 }, () => recordLoginFailure(db, "client-hmac", now)));
    expect(await isLoginRateLimited(db, "client-hmac", now)).toBe(true);
  });

  it("enforces the global login rate limit independently of per-client resets", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T00:00:00.000Z");
    for (let attempt = 0; attempt < MAX_GLOBAL_LOGIN_FAILURES - 1; attempt += 1) {
      await recordGlobalLoginFailure(db, now);
    }
    expect(await isGlobalLoginRateLimited(db, now)).toBe(false);

    await resetLoginFailures(db, "client-hmac");
    await recordGlobalLoginFailure(db, now);
    expect(await isGlobalLoginRateLimited(db, now)).toBe(true);
    expect(await isGlobalLoginRateLimited(db, new Date(now.getTime() + 15 * 60 * 1000))).toBe(false);
  });

  it("purges expired and stale-revoked sessions opportunistically on createAdminSession", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T12:00:00.000Z");
    await db.insert(adminSession).values([
      {
        tokenHash: "expired-hash",
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-01-01T12:00:00.000Z",
        revokedAt: null,
      },
      {
        tokenHash: "stale-revoked-hash",
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-01-01T20:00:00.000Z",
        revokedAt: "2026-01-01T11:00:00.000Z",
      },
      {
        tokenHash: "recent-revoked-hash",
        createdAt: "2026-01-01T10:00:00.000Z",
        expiresAt: "2026-01-01T20:00:00.000Z",
        revokedAt: "2026-01-01T11:30:00.000Z",
      },
    ]);

    const token = await createAdminSession(db, now, () => Buffer.alloc(32, 9));
    expect(await verifyAdminSession(db, token, now)).toBe(true);
    const remaining = (await db.select().from(adminSession)).map((row) => row.tokenHash);
    expect(remaining).not.toContain("expired-hash");
    expect(remaining).not.toContain("stale-revoked-hash");
    expect(remaining).toContain("recent-revoked-hash");
    expect(remaining).toHaveLength(2);
  });

  it("purges expired rate-limit windows opportunistically on recordLoginFailure", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T12:00:00.000Z");
    await db.insert(loginRateLimit).values([
      {
        fingerprint: "expired-window",
        failures: 5,
        windowStartedAt: "2026-01-01T11:45:00.000Z",
      },
      {
        fingerprint: "active-window",
        failures: 2,
        windowStartedAt: "2026-01-01T11:50:00.000Z",
      },
    ]);

    await recordLoginFailure(db, "new-client", now);
    const remaining = (await db.select().from(loginRateLimit)).map((row) => row.fingerprint);
    expect(remaining).not.toContain("expired-window");
    expect(remaining).toEqual(expect.arrayContaining(["active-window", "new-client"]));
  });

  it("purges expired sessions and rate-limit records via purgeExpiredAdminSecurityRecords", async () => {
    const db = await securityDb();
    const now = new Date("2026-01-01T12:00:00.000Z");
    await db.insert(adminSession).values([
      {
        tokenHash: "expired-hash",
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-01-01T08:00:00.000Z",
        revokedAt: null,
      },
      {
        tokenHash: "stale-revoked-hash",
        createdAt: "2026-01-01T00:00:00.000Z",
        expiresAt: "2026-01-01T18:00:00.000Z",
        revokedAt: "2026-01-01T10:59:59.000Z",
      },
      {
        tokenHash: "active-hash",
        createdAt: "2026-01-01T11:00:00.000Z",
        expiresAt: "2026-01-01T19:00:00.000Z",
        revokedAt: null,
      },
    ]);
    await db.insert(loginRateLimit).values([
      {
        fingerprint: "stale-fp",
        failures: 5,
        windowStartedAt: "2026-01-01T11:44:59.000Z",
      },
      {
        fingerprint: GLOBAL_LOGIN_FINGERPRINT,
        failures: 10,
        windowStartedAt: "2026-01-01T11:55:00.000Z",
      },
    ]);

    await purgeExpiredAdminSecurityRecords(db, now);
    expect((await db.select().from(adminSession)).map((row) => row.tokenHash)).toEqual(["active-hash"]);
    expect((await db.select().from(loginRateLimit)).map((row) => row.fingerprint)).toEqual([GLOBAL_LOGIN_FINGERPRINT]);
  });
});
