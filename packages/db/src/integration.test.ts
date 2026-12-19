import { execFileSync } from "node:child_process";
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, describe, expect, it } from "vitest";
import { auditGenealogyIntegrity, createDb } from "./index.js";
import { backupMigrationState, restoreMigrationState } from "./migration-backup.js";
import { adminSession, filiation, loginRateLimit, person, unionPartner, unions } from "./schema.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsFolder = resolve(packageRoot, "drizzle");
const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(resolve(tmpdir(), "testvibe-db-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, {
    recursive: true,
    force: true,
  })));
});

describe("SQLite/libSQL integration", () => {
  it("supports file access, CRUD, batches, transactions, rollbacks and cascades", async () => {
    const directory = await temporaryDirectory();
    const { db, client } = createDb(`file:${resolve(directory, "integration.db")}`);

    try {
      await migrate(db, { migrationsFolder });

      const [parent, child] = await db.batch([
        db.insert(person).values({ firstName: "Ada", lastName: "Lovelace" }).returning(),
        db.insert(person).values({ firstName: "Byron", lastName: "King" }).returning(),
      ]);
      expect(parent[0]?.id).toBeTypeOf("number");
      expect(child[0]?.id).toBeTypeOf("number");

      await db.transaction(async (tx) => {
        const [family] = await tx.insert(unions).values({ type: "mariage" }).returning();
        await tx.insert(unionPartner).values([
          { unionId: family.id, personId: parent[0]!.id },
          { unionId: family.id, personId: child[0]!.id },
        ]);
        await tx.insert(filiation).values({
          parentId: parent[0]!.id,
          childId: child[0]!.id,
          role: "biologique",
        });
      });

      await expect(db.transaction(async (tx) => {
        await tx.insert(person).values({ firstName: "Should", lastName: "Rollback" });
        throw new Error("rollback requested");
      })).rejects.toThrow("rollback requested");
      expect(await db.select().from(person).where(eq(person.firstName, "Should"))).toHaveLength(0);

      await db.update(person).set({ birthName: "Byron" }).where(eq(person.id, child[0]!.id));
      expect((await db.select().from(person).where(eq(person.id, child[0]!.id)))[0]?.birthName)
        .toBe("Byron");

      await db.delete(person).where(eq(person.id, parent[0]!.id));
      expect(await db.select().from(filiation)).toHaveLength(0);
      expect(await db.select().from(unionPartner).where(eq(unionPartner.personId, parent[0]!.id)))
        .toHaveLength(0);
    } finally {
      client.close();
    }
  });

  it("opens and re-migrates a copied existing database without losing data", async () => {
    const directory = await temporaryDirectory();
    const originalPath = resolve(directory, "original.db");
    const copiedPath = resolve(directory, "copied.db");
    const original = createDb(`file:${originalPath}`);

    await migrate(original.db, { migrationsFolder });
    await original.db.insert(person).values({ firstName: "Existing", lastName: "Record" });
    original.client.close();
    await cp(originalPath, copiedPath);

    const copied = createDb(`file:${copiedPath}`);
    try {
      await migrate(copied.db, { migrationsFolder });
      expect(await copied.db.select().from(person)).toMatchObject([
        { firstName: "Existing", lastName: "Record" },
      ]);
    } finally {
      copied.client.close();
    }
  });

  it("enforces filiation integrity on INSERT and UPDATE and uses every foreign-key index", async () => {
    const directory = await temporaryDirectory();
    const instance = createDb(`file:${resolve(directory, "integrity.db")}`);
    try {
      await migrate(instance.db, { migrationsFolder });
      await instance.client.execute("insert into person (first_name, last_name) values ('A', 'Test'), ('B', 'Test'), ('C', 'Test'), ('D', 'Test'), ('E', 'Test')");
      await expect(instance.client.execute("insert into filiation (parent_id, child_id, role) values (1, 1, 'biologique')")).rejects.toThrow();
      await instance.client.execute("insert into filiation (parent_id, child_id, role) values (1, 2, 'biologique')");
      await expect(instance.client.execute("insert into filiation (parent_id, child_id, role) values (1, 2, 'adopte')")).rejects.toThrow();
      await instance.client.execute("insert into filiation (parent_id, child_id, role) values (2, 3, 'biologique')");
      await expect(instance.client.execute("insert into filiation (parent_id, child_id, role) values (3, 1, 'biologique')")).rejects.toThrow();
      await expect(instance.client.execute("insert into filiation (parent_id, child_id, role) values (999, 1, 'biologique')")).rejects.toThrow();
      await instance.client.execute("insert into filiation (parent_id, child_id, role) values (4, 5, 'biologique')");
      await expect(instance.client.execute("update filiation set child_id = parent_id where id = 3")).rejects.toThrow();
      await expect(instance.client.execute("update filiation set parent_id = 1, child_id = 2 where id = 3")).rejects.toThrow();
      await expect(instance.client.execute("update filiation set parent_id = 3, child_id = 1 where id = 3")).rejects.toThrow();
      await expect(instance.client.execute("update filiation set parent_id = 999 where id = 3")).rejects.toThrow();
      await expect(instance.client.execute("update filiation set child_id = 999 where id = 3")).rejects.toThrow();
      expect((await instance.client.execute("select parent_id, child_id from filiation where id = 3")).rows)
        .toMatchObject([{ parent_id: 4, child_id: 5 }]);

      const expectedPlans = [
        ["select * from filiation where parent_id = 1", "filiation_parent_idx"],
        ["select * from filiation where child_id = 2", "filiation_child_idx"],
        ["select * from event where person_id = 1", "event_person_idx"],
        ["select * from event where union_id = 1", "event_union_idx"],
        ["select * from media where person_id = 1", "media_person_idx"],
        ["select * from media where event_id = 1", "media_event_idx"],
        ["select * from media where filename = 'fixture.jpg'", "media_filename_idx"],
        ["select * from union_partner where person_id = 1", "union_partner_person_idx"],
      ] as const;
      for (const [query, indexName] of expectedPlans) {
        const plan = await instance.client.execute(`explain query plan ${query}`);
        expect(plan.rows.map((row) => String(row.detail)).join(" ")).toContain(indexName);
      }
    } finally {
      instance.client.close();
    }
  });

  it("audits incompatible legacy rows before migration without mutating them", async () => {
    const directory = await temporaryDirectory();
    const legacyMigrations = resolve(directory, "migrations-0008");
    await cp(migrationsFolder, legacyMigrations, { recursive: true });
    await rm(resolve(legacyMigrations, "0009_fine_gressill.sql"));
    await rm(resolve(legacyMigrations, "meta/0009_snapshot.json"));
    const journalPath = resolve(legacyMigrations, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: Array<{ idx: number }> };
    journal.entries = journal.entries.filter(({ idx }) => idx <= 8);
    await writeFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    const instance = createDb(`file:${resolve(directory, "legacy-invalid.db")}`);
    try {
      await migrate(instance.db, { migrationsFolder: legacyMigrations });
      await instance.client.execute("pragma foreign_keys = off");
      await instance.client.execute("insert into person (id, first_name, last_name) values (1, 'A', 'Test'), (2, 'B', 'Test')");
      await instance.client.execute("insert into filiation (id, parent_id, child_id, role) values (10, 1, 1, 'biologique'), (11, 1, 2, 'biologique'), (12, 1, 2, 'adopte'), (13, 2, 1, 'biologique'), (14, 999, 2, 'biologique'), (15, 1, 999, 'biologique')");
      expect(await auditGenealogyIntegrity(instance.client)).toEqual(expect.arrayContaining([
        { kind: "missing-parent", ids: [14] },
        { kind: "missing-child", ids: [15] },
        { kind: "self-link", ids: [10] },
        { kind: "duplicate-pair", ids: [11, 12] },
        { kind: "cycle", ids: expect.arrayContaining([10, 11, 12, 13]) },
      ]));
      await expect(migrate(instance.db, { migrationsFolder })).rejects.toThrow();
      expect((await instance.client.execute("select id from filiation order by id")).rows.map((row) => Number(row.id)))
        .toEqual([10, 11, 12, 13, 14, 15]);
      expect((await instance.client.execute("select name from sqlite_master where type = 'index' and name = 'filiation_parent_child_unique'")).rows)
        .toHaveLength(0);
    } finally {
      instance.client.close();
    }
  });

  it("restores the exact pre-genealogy backup, reapplies migration, and rolls back safely", async () => {
    const directory = await temporaryDirectory();
    const legacyMigrations = resolve(directory, "migrations-0008-compatible");
    const databasePath = resolve(directory, "legacy-compatible.db");
    const uploadsPath = resolve(directory, "uploads");
    const backupPath = resolve(directory, "pre-genealogy-backup");
    const fixtureBytes = new Uint8Array([0, 17, 128, 255]);
    await cp(migrationsFolder, legacyMigrations, { recursive: true });
    await rm(resolve(legacyMigrations, "0009_fine_gressill.sql"));
    await rm(resolve(legacyMigrations, "meta/0009_snapshot.json"));
    const journalPath = resolve(legacyMigrations, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: Array<{ idx: number }> };
    journal.entries = journal.entries.filter(({ idx }) => idx <= 8);
    await writeFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    await mkdir(uploadsPath);
    await writeFile(resolve(uploadsPath, "fixture.bin"), fixtureBytes);

    const legacy = createDb(`file:${databasePath}`);
    await migrate(legacy.db, { migrationsFolder: legacyMigrations });
    await legacy.client.execute("insert into person (id, first_name, last_name) values (1, 'A', 'Test'), (2, 'B', 'Test')");
    await legacy.client.execute("insert into filiation (id, parent_id, child_id, role) values (10, 1, 2, 'biologique')");
    legacy.client.close();
    const databaseBytesBefore = await readFile(databasePath);
    await backupMigrationState({ databasePath, uploadsPath, backupPath });

    const upgraded = createDb(`file:${databasePath}`);
    await migrate(upgraded.db, { migrationsFolder });
    expect((await upgraded.client.execute("pragma index_list(filiation)")).rows.length).toBeGreaterThan(0);
    upgraded.client.close();
    await writeFile(resolve(uploadsPath, "fixture.bin"), new Uint8Array([9]));

    await restoreMigrationState({ databasePath, uploadsPath, backupPath });
    expect(await readFile(databasePath)).toEqual(databaseBytesBefore);
    expect(await readFile(resolve(uploadsPath, "fixture.bin"))).toEqual(Buffer.from(fixtureBytes));

    const restored = createDb(`file:${databasePath}`);
    expect((await restored.client.execute("select id, parent_id, child_id from filiation")).rows)
      .toMatchObject([{ id: 10, parent_id: 1, child_id: 2 }]);
    expect((await restored.client.execute("pragma index_list(filiation)")).rows).toHaveLength(0);
    restored.client.close();

    const reapplied = createDb(`file:${databasePath}`);
    try {
      await migrate(reapplied.db, { migrationsFolder });
      expect((await reapplied.client.execute("select id, parent_id, child_id from filiation")).rows)
        .toMatchObject([{ id: 10, parent_id: 1, child_id: 2 }]);
      expect((await reapplied.client.execute("pragma index_list(filiation)")).rows.length).toBeGreaterThan(0);
      const rollback = await readFile(resolve(packageRoot, "drizzle/rollback/0009_genealogy_integrity.sql"), "utf8");
      for (const statement of rollback.split(";")) if (statement.trim()) await reapplied.db.run(sql.raw(statement));
      expect((await reapplied.client.execute("select id, parent_id, child_id from filiation")).rows)
        .toMatchObject([{ id: 10, parent_id: 1, child_id: 2 }]);
      expect((await reapplied.client.execute("pragma index_list(filiation)")).rows).toHaveLength(0);
    } finally {
      reapplied.client.close();
    }
  });

  it("migrates and rolls back admin security tables without changing genealogy data", async () => {
    const directory = await temporaryDirectory();
    const preSecurityMigrations = resolve(directory, "migrations-0005");
    await cp(migrationsFolder, preSecurityMigrations, { recursive: true });
    await rm(resolve(preSecurityMigrations, "0006_violet_mikhail_rasputin.sql"));
    await rm(resolve(preSecurityMigrations, "meta/0006_snapshot.json"));
    const journalPath = resolve(preSecurityMigrations, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
      entries: Array<{ idx: number }>;
    };
    journal.entries = journal.entries.filter(({ idx }) => idx <= 5);
    await writeFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    const instance = createDb(`file:${resolve(directory, "security.db")}`);

    try {
      await migrate(instance.db, { migrationsFolder: preSecurityMigrations });
      await instance.client.execute("insert into person (first_name, last_name) values ('Existing', 'Record')");
      const before = await instance.client.execute(
        "select name from sqlite_master where type = 'table' and name in ('admin_session', 'login_rate_limit')",
      );
      expect(before.rows).toHaveLength(0);

      await migrate(instance.db, { migrationsFolder });
      await instance.db.insert(adminSession).values({
        tokenHash: "opaque-token-hash",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        createdAt: new Date().toISOString(),
      });
      await instance.db.insert(loginRateLimit).values({
        fingerprint: "client-hmac",
        failures: 1,
        windowStartedAt: new Date().toISOString(),
      });
      const upgraded = await instance.client.execute(
        "select name from sqlite_master where type = 'table' and name in ('admin_session', 'login_rate_limit')",
      );
      expect(upgraded.rows).toHaveLength(2);

      const rollback = await readFile(resolve(packageRoot, "drizzle/rollback/0006_admin_security.sql"), "utf8");
      for (const statement of rollback.split(";")) {
        if (statement.trim()) await instance.db.run(sql.raw(statement));
      }

      expect((await instance.client.execute("select first_name, last_name from person")).rows).toMatchObject([
        { first_name: "Existing", last_name: "Record" },
      ]);
      const tables = await instance.client.execute(
        "select name from sqlite_master where type = 'table' and name in ('admin_session', 'login_rate_limit')",
      );
      expect(tables.rows).toHaveLength(0);
    } finally {
      instance.client.close();
    }
  });

  it("migrates and rolls back privacy columns without losing existing records", async () => {
    const directory = await temporaryDirectory();
    const prePrivacyMigrations = resolve(directory, "migrations-0006");
    await cp(migrationsFolder, prePrivacyMigrations, { recursive: true });
    await rm(resolve(prePrivacyMigrations, "0007_nostalgic_pride.sql"));
    await rm(resolve(prePrivacyMigrations, "meta/0007_snapshot.json"));
    const journalPath = resolve(prePrivacyMigrations, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: Array<{ idx: number }> };
    journal.entries = journal.entries.filter(({ idx }) => idx <= 6);
    await writeFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    const instance = createDb(`file:${resolve(directory, "privacy.db")}`);

    try {
      await migrate(instance.db, { migrationsFolder: prePrivacyMigrations });
      await instance.client.execute("insert into person (first_name, last_name) values ('Existing', 'Record')");
      await instance.client.execute("insert into event (person_id, type) values (1, 'libre')");
      await instance.client.execute("insert into media (person_id, filename, original_name, mime_type, size, created_at) values (1, 'fixture.pdf', 'fixture.pdf', 'application/pdf', 10, '2026-08-31')");
      await migrate(instance.db, { migrationsFolder });
      const upgraded = await instance.client.execute("select first_name, living_status, visibility from person");
      expect(upgraded.rows).toMatchObject([{ first_name: "Existing", living_status: null, visibility: "public" }]);
      expect((await instance.client.execute("select count(*) as count from event")).rows[0]?.count).toBe(1);
      expect((await instance.client.execute("select count(*) as count from media")).rows[0]?.count).toBe(1);

      const rollback = await readFile(resolve(packageRoot, "drizzle/rollback/0007_living_privacy.sql"), "utf8");
      for (const statement of rollback.split(";")) {
        if (statement.trim()) await instance.db.run(sql.raw(statement));
      }
      const restored = await instance.client.execute("select first_name, last_name from person");
      expect(restored.rows).toMatchObject([{ first_name: "Existing", last_name: "Record" }]);
      const columns = await instance.client.execute("pragma table_info(person)");
      expect(columns.rows.map((row) => row.name)).not.toContain("visibility");
    } finally {
      instance.client.close();
    }
  });

  it("backfills person visibility idempotently, defaults future rows to public, and rolls back the default", async () => {
    const directory = await temporaryDirectory();
    const preDefaultMigrations = resolve(directory, "migrations-0007");
    await cp(migrationsFolder, preDefaultMigrations, { recursive: true });
    await rm(resolve(preDefaultMigrations, "0008_clever_swordsman.sql"));
    await rm(resolve(preDefaultMigrations, "meta/0008_snapshot.json"));
    const journalPath = resolve(preDefaultMigrations, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: Array<{ idx: number }> };
    journal.entries = journal.entries.filter(({ idx }) => idx <= 7);
    await writeFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    const instance = createDb(`file:${resolve(directory, "person-default.db")}`);
    try {
      await migrate(instance.db, { migrationsFolder: preDefaultMigrations });
      await instance.client.execute("insert into person (first_name, last_name, visibility) values ('Existing', 'Null', NULL), ('Explicit', 'Family', 'family'), ('Explicit', 'Private', 'private')");
      await migrate(instance.db, { migrationsFolder });
      await migrate(instance.db, { migrationsFolder });
      await instance.client.execute("insert into person (first_name, last_name) values ('Future', 'Record')");
      const upgraded = await instance.client.execute("select first_name, last_name, visibility from person order by id");
      expect(upgraded.rows).toMatchObject([
        { first_name: "Existing", last_name: "Null", visibility: "public" },
        { first_name: "Explicit", last_name: "Family", visibility: "family" },
        { first_name: "Explicit", last_name: "Private", visibility: "private" },
        { first_name: "Future", last_name: "Record", visibility: "public" },
      ]);

      const rollback = await readFile(resolve(packageRoot, "drizzle/rollback/0008_public_person_visibility.sql"), "utf8");
      for (const statement of rollback.split(";")) {
        if (statement.trim()) await instance.db.run(sql.raw(statement));
      }
      const columns = await instance.client.execute("pragma table_info(person)");
      expect(columns.rows.find((row) => row.name === "visibility")?.dflt_value).toBeNull();
      expect((await instance.client.execute("select visibility from person order by id")).rows)
        .toMatchObject([{ visibility: "public" }, { visibility: "family" }, { visibility: "private" }, { visibility: "public" }]);
    } finally {
      instance.client.close();
    }
  });

  it("restores database records and upload bytes from a migration backup", async () => {
    const directory = await temporaryDirectory();
    const databasePath = resolve(directory, "privacy.db");
    const uploadsPath = resolve(directory, "uploads");
    const backupPath = resolve(directory, "backup");
    const fixtureBytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    await mkdir(uploadsPath);
    await writeFile(resolve(uploadsPath, "fixture.bin"), fixtureBytes);

    const before = createDb(`file:${databasePath}`);
    await migrate(before.db, { migrationsFolder });
    await before.db.insert(person).values({ firstName: "Backup", lastName: "Fixture" });
    before.client.close();

    await backupMigrationState({ databasePath, uploadsPath, backupPath });

    const changed = createDb(`file:${databasePath}`);
    await changed.db.delete(person);
    changed.client.close();
    await writeFile(resolve(uploadsPath, "fixture.bin"), new Uint8Array([9, 9, 9]));
    await writeFile(resolve(uploadsPath, "unexpected.bin"), new Uint8Array([8]));

    await restoreMigrationState({ databasePath, uploadsPath, backupPath });

    const restored = createDb(`file:${databasePath}`);
    try {
      expect(await restored.db.select().from(person)).toMatchObject([
        { firstName: "Backup", lastName: "Fixture" },
      ]);
      expect(await readFile(resolve(uploadsPath, "fixture.bin"))).toEqual(Buffer.from(fixtureBytes));
      await expect(readFile(resolve(uploadsPath, "unexpected.bin"))).rejects.toThrow();
    } finally {
      restored.client.close();
    }
  });

  it("applies WAL, busy_timeout, and foreign_keys pragmas lazily and across transaction rotations", async () => {
    const directory = await temporaryDirectory();
    const databasePath = resolve(directory, "pragmas.db");
    const unusedPath = resolve(directory, "never-opened.db");

    const unused = createDb(`file:${unusedPath}`);
    await expect(access(unusedPath)).rejects.toThrow();
    unused.client.close();
    await expect(access(unusedPath)).rejects.toThrow();

    const instance = createDb(`file:${databasePath}`);
    try {
      await expect(access(databasePath)).rejects.toThrow();
      await migrate(instance.db, { migrationsFolder });
      await expect(access(databasePath)).resolves.toBeUndefined();

      expect((await instance.client.execute("PRAGMA foreign_keys")).rows[0]?.foreign_keys).toBe(1);
      expect(String((await instance.client.execute("PRAGMA journal_mode")).rows[0]?.journal_mode).toLowerCase()).toBe("wal");
      expect((await instance.client.execute("PRAGMA busy_timeout")).rows[0]?.timeout).toBe(5000);

      await instance.db.transaction(async (tx) => {
        expect((await tx.all<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`))[0]?.foreign_keys).toBe(1);
        expect((await tx.all<{ timeout: number }>(sql`PRAGMA busy_timeout`))[0]?.timeout).toBe(5000);
        const [parent] = await tx.insert(person).values({ firstName: "Tx1", lastName: "Parent" }).returning();
        const [child] = await tx.insert(person).values({ firstName: "Tx1", lastName: "Child" }).returning();
        await tx.insert(filiation).values({ parentId: parent!.id, childId: child!.id, role: "biologique" });
        await expect(tx.insert(filiation).values({ parentId: 9999, childId: child!.id, role: "biologique" })).rejects.toThrow();
        await tx.delete(person).where(eq(person.id, parent!.id));
        expect(await tx.select().from(filiation)).toHaveLength(0);
      });

      // After @libsql/client rotates its underlying connection on transaction(),
      // pragmas and FK enforcement must still be active on subsequent calls.
      expect((await instance.client.execute("PRAGMA foreign_keys")).rows[0]?.foreign_keys).toBe(1);
      expect((await instance.client.execute("PRAGMA busy_timeout")).rows[0]?.timeout).toBe(5000);

      await instance.db.transaction(async (tx) => {
        expect((await tx.all<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`))[0]?.foreign_keys).toBe(1);
        expect((await tx.all<{ timeout: number }>(sql`PRAGMA busy_timeout`))[0]?.timeout).toBe(5000);
        const [parent] = await tx.insert(person).values({ firstName: "Tx2", lastName: "Parent" }).returning();
        const [child] = await tx.insert(person).values({ firstName: "Tx2", lastName: "Child" }).returning();
        await tx.insert(filiation).values({ parentId: parent!.id, childId: child!.id, role: "biologique" });
        await expect(tx.insert(filiation).values({ parentId: 9999, childId: child!.id, role: "biologique" })).rejects.toThrow();
        await tx.delete(person).where(eq(person.id, parent!.id));
        expect(await tx.select().from(filiation)).toHaveLength(0);
      });
    } finally {
      instance.client.close();
    }
  });

  it("migrates and rolls back media_filename_idx without losing media rows", async () => {
    const directory = await temporaryDirectory();
    const preIndexMigrations = resolve(directory, "migrations-0009");
    await cp(migrationsFolder, preIndexMigrations, { recursive: true });
    await rm(resolve(preIndexMigrations, "0010_green_white_tiger.sql"));
    await rm(resolve(preIndexMigrations, "meta/0010_snapshot.json"));
    const journalPath = resolve(preIndexMigrations, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
      entries: Array<{ idx: number }>;
    };
    journal.entries = journal.entries.filter(({ idx }) => idx <= 9);
    await writeFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`);

    const databasePath = resolve(directory, "media-idx.db");
    const instance = createDb(`file:${databasePath}`);
    try {
      await migrate(instance.db, { migrationsFolder: preIndexMigrations });
      await instance.client.execute("insert into person (id, first_name, last_name) values (1, 'Ada', 'Lovelace')");
      await instance.client.execute("insert into media (person_id, filename, original_name, mime_type, size, created_at) values (1, 'portrait.jpg', 'portrait.jpg', 'image/jpeg', 12, '2026-12-19')");
      const beforePlan = await instance.client.execute("explain query plan select * from media where filename = 'portrait.jpg'");
      expect(beforePlan.rows.map((row) => String(row.detail)).join(" ")).not.toContain("media_filename_idx");

      await migrate(instance.db, { migrationsFolder });
      const afterPlan = await instance.client.execute("explain query plan select * from media where filename = 'portrait.jpg'");
      expect(afterPlan.rows.map((row) => String(row.detail)).join(" ")).toContain("media_filename_idx");
      expect((await instance.client.execute("select filename from media")).rows).toMatchObject([{ filename: "portrait.jpg" }]);
    } finally {
      instance.client.close();
    }

    const rollbackInstance = createDb(`file:${databasePath}`);
    try {
      const rollback = await readFile(resolve(packageRoot, "drizzle/rollback/0010_media_filename_index.sql"), "utf8");
      for (const statement of rollback.split(";")) {
        if (statement.trim()) await rollbackInstance.db.run(sql.raw(statement));
      }
      const rolledBackPlan = await rollbackInstance.client.execute("explain query plan select * from media where filename = 'portrait.jpg'");
      expect(rolledBackPlan.rows.map((row) => String(row.detail)).join(" ")).not.toContain("media_filename_idx");
      expect((await rollbackInstance.client.execute("select filename from media")).rows).toMatchObject([{ filename: "portrait.jpg" }]);
    } finally {
      rollbackInstance.client.close();
    }
  });

  it("generates no migration for the unchanged schema", async () => {
    const before = await migrationContents();
    const executable = resolve(packageRoot, "node_modules/.bin/drizzle-kit");
    const output = execFileSync(executable, ["generate"], {
      cwd: packageRoot,
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: ":memory:" },
    });

    expect(output).toContain("No schema changes, nothing to migrate");
    expect(await migrationContents()).toEqual(before);
  });
});

async function migrationContents(): Promise<Record<string, string>> {
  const files = (await readdir(migrationsFolder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => resolve(entry.parentPath, entry.name))
    .sort();
  return Object.fromEntries(await Promise.all(files.map(async (file) => [
    file.slice(migrationsFolder.length + 1),
    await readFile(file, "utf8"),
  ])));
}
