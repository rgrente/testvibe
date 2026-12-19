import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, describe, expect, it } from "vitest";
import { auditNonCanonicalDates, createDb } from "./index.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsFolder = resolve(packageRoot, "drizzle");
const tsxExecutable = resolve(packageRoot, "node_modules/.bin/tsx");
const cliPath = resolve(packageRoot, "src/date-audit-cli.ts");
const temporaryDirectories: string[] = [];

async function tempDbUrl(name = "audit.db"): Promise<string> {
  const dir = await mkdtemp(resolve(tmpdir(), "testvibe-date-audit-"));
  temporaryDirectories.push(dir);
  return `file:${resolve(dir, name)}`;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((dir) => rm(dir, {
    recursive: true,
    force: true,
  })));
});

describe("auditNonCanonicalDates (read-only)", () => {
  it("reports clean=true when all dates are canonical and chronological", async () => {
    const url = await tempDbUrl("clean.db");
    const { db, client } = createDb(url);
    try {
      await migrate(db, { migrationsFolder });
      await client.execute(
        "INSERT INTO person (id, first_name, last_name, birth_date, death_date) VALUES (1, 'Ada', 'Lovelace', '1815-12-10', '1852-11-27'), (2, 'Jean', 'Partiel', '1884', '1956-04'), (3, 'Luc', 'Leap', '2024-02-29', NULL)",
      );
      await client.execute(
        "INSERT INTO unions (id, type, start_date, end_date) VALUES (1, 'mariage', '1835', '1852-11')",
      );
      await client.execute(
        "INSERT INTO event (id, person_id, type, event_date) VALUES (1, 1, 'résidence', '1840-06')",
      );

      const report = await auditNonCanonicalDates(client);
      expect(report).toEqual({ clean: true, issueCount: 0, issues: [] });
    } finally {
      client.close();
    }
  });

  it("classifies legacy non-canonical, ambiguous, invalid, unparseable, and inverted dates without mutating SQLite", async () => {
    const url = await tempDbUrl("dirty.db");
    const { db, client } = createDb(url);
    try {
      await migrate(db, { migrationsFolder });
      await client.execute(
        "INSERT INTO person (id, first_name, last_name, birth_date, death_date) VALUES " +
          "(1, 'Unpadded', 'Iso', '1956-4-1', '1956-4'), " +
          "(2, 'Slash', 'Dates', '12/04/1956', '25/04/1956'), " +
          "(3, 'Invalid', 'Calendar', '2023-02-30', '1956-04-31'), " +
          "(4, 'Free', 'Text', 'March 1850', '04/1956'), " +
          "(5, 'Inverted', 'Range', '1980-05-01', '1970-01-01'), " +
          "(6, 'Us', 'Slash', '04/25/1956', '   '), " +
          "(7, 'Bad', 'Month', '1956-13', '0000')",
      );
      await client.execute(
        "INSERT INTO unions (id, type, start_date, end_date) VALUES (10, 'mariage', '2000-06', '2000-05')",
      );
      await client.execute(
        "INSERT INTO event (id, person_id, type, event_date) VALUES (20, 1, 'libre', '12/04/1956'), (21, 1, 'libre', 'vers 1900')",
      );

      const snapshotBefore = {
        person: (await client.execute("SELECT * FROM person ORDER BY id")).rows,
        unions: (await client.execute("SELECT * FROM unions ORDER BY id")).rows,
        event: (await client.execute("SELECT * FROM event ORDER BY id")).rows,
      };

      const report = await auditNonCanonicalDates(client);

      expect(report.clean).toBe(false);
      expect(report.issueCount).toBe(report.issues.length);
      expect(report.issues).toEqual(expect.arrayContaining([
        { table: "person", rowId: 1, column: "birth_date", rawValue: "1956-4-1", kind: "normalizable", suggestedCanonical: "1956-04-01" },
        { table: "person", rowId: 1, column: "death_date", rawValue: "1956-4", kind: "normalizable", suggestedCanonical: "1956-04" },
        { table: "person", rowId: 2, column: "birth_date", rawValue: "12/04/1956", kind: "ambiguous_slash_date", suggestedCanonical: null },
        { table: "person", rowId: 2, column: "death_date", rawValue: "25/04/1956", kind: "normalizable", suggestedCanonical: "1956-04-25" },
        { table: "person", rowId: 3, column: "birth_date", rawValue: "2023-02-30", kind: "invalid_calendar", suggestedCanonical: null },
        { table: "person", rowId: 3, column: "death_date", rawValue: "1956-04-31", kind: "invalid_calendar", suggestedCanonical: null },
        { table: "person", rowId: 4, column: "birth_date", rawValue: "March 1850", kind: "unparseable", suggestedCanonical: null },
        { table: "person", rowId: 4, column: "death_date", rawValue: "04/1956", kind: "normalizable", suggestedCanonical: "1956-04" },
        { table: "person", rowId: 5, column: "birth_date..death_date", rawValue: "1980-05-01 .. 1970-01-01", kind: "inverted_range", suggestedCanonical: null },
        { table: "person", rowId: 6, column: "birth_date", rawValue: "04/25/1956", kind: "ambiguous_slash_date", suggestedCanonical: null },
        { table: "person", rowId: 6, column: "death_date", rawValue: "   ", kind: "unparseable", suggestedCanonical: null },
        { table: "person", rowId: 7, column: "birth_date", rawValue: "1956-13", kind: "invalid_calendar", suggestedCanonical: null },
        { table: "person", rowId: 7, column: "death_date", rawValue: "0000", kind: "invalid_calendar", suggestedCanonical: null },
        { table: "unions", rowId: 10, column: "start_date..end_date", rawValue: "2000-06 .. 2000-05", kind: "inverted_range", suggestedCanonical: null },
        { table: "event", rowId: 20, column: "event_date", rawValue: "12/04/1956", kind: "ambiguous_slash_date", suggestedCanonical: null },
        { table: "event", rowId: 21, column: "event_date", rawValue: "vers 1900", kind: "unparseable", suggestedCanonical: null },
      ]));
      expect(report.issueCount).toBe(16);

      const snapshotAfter = {
        person: (await client.execute("SELECT * FROM person ORDER BY id")).rows,
        unions: (await client.execute("SELECT * FROM unions ORDER BY id")).rows,
        event: (await client.execute("SELECT * FROM event ORDER BY id")).rows,
      };
      expect(snapshotAfter).toEqual(snapshotBefore);
    } finally {
      client.close();
    }
  });

  it("supports CLI execution with exit code 0 normally and 1 with --strict on dirty DBs", async () => {
    const cleanUrl = await tempDbUrl("cli-clean.db");
    const dirtyUrl = await tempDbUrl("cli-dirty.db");

    const clean = createDb(cleanUrl);
    await migrate(clean.db, { migrationsFolder });
    clean.client.close();

    const dirty = createDb(dirtyUrl);
    await migrate(dirty.db, { migrationsFolder });
    await dirty.client.execute("INSERT INTO person (first_name, last_name, birth_date) VALUES ('Bad', 'Date', '2023-02-30')");
    dirty.client.close();

    const cleanOut = JSON.parse(execFileSync(tsxExecutable, [cliPath, "--strict", "--url", cleanUrl], {
      cwd: packageRoot,
      encoding: "utf8",
    }));
    expect(cleanOut).toEqual({ clean: true, issueCount: 0, issues: [] });

    const dirtyOut = JSON.parse(execFileSync(tsxExecutable, [cliPath, "--url", dirtyUrl], {
      cwd: packageRoot,
      encoding: "utf8",
    }));
    expect(dirtyOut.clean).toBe(false);
    expect(dirtyOut.issueCount).toBe(1);

    let failedStatus: number | undefined;
    let failedStdout = "";
    try {
      execFileSync(tsxExecutable, [cliPath, "--strict", "--url", dirtyUrl], {
        cwd: packageRoot,
        encoding: "utf8",
      });
    } catch (error) {
      failedStatus = (error as { status?: number }).status;
      failedStdout = String((error as { stdout?: string }).stdout ?? "");
    }
    expect(failedStatus).toBe(1);
    expect(JSON.parse(failedStdout).issueCount).toBe(1);
  });
});
