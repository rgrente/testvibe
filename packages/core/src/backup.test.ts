import { mkdtemp, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { adminSession, event, filiation, loginRateLimit, media, person, unionPartner, unions } from "@testvibe/db";
import { createTestDb } from "./test-utils.js";
import {
  adminRestoreBackup,
  backupFileOps,
  createBackup,
  createBackupStream,
  restoreBackup,
  validateBackup,
} from "./backup.js";
import { createOperationCoordinator } from "./operation-coordinator.js";

const dirs: string[] = [];
async function tempDir() {
  const directory = await mkdtemp(join(tmpdir(), "testvibe-backup-"));
  dirs.push(directory);
  return directory;
}
afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(dirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function seedComplete(db: Awaited<ReturnType<typeof createTestDb>>, uploads: string) {
  await db.insert(person).values({ id: 7, firstName: "Ada", lastName: "Lovelace", livingStatus: "deceased", visibility: "family" });
  await db.insert(person).values({ id: 8, firstName: "Charles", lastName: "Babbage" });
  await db.insert(unions).values({ id: 4, type: "libre", place: "London", latitude: 51.5, longitude: -0.1 });
  await db.insert(unionPartner).values([{ unionId: 4, personId: 7 }, { unionId: 4, personId: 8 }]);
  await db.insert(filiation).values({ id: 3, parentId: 7, childId: 8, role: "biologique" });
  await db.insert(event).values({ id: 5, personId: 7, type: "résidence", place: "London", latitude: 51.5, longitude: -0.1, visibility: "private" });
  await db.insert(media).values({ id: 2, personId: 7, filename: "portrait.png", originalName: "portrait.png", mimeType: "image/png", size: 4, createdAt: "2026-01-01T00:00:00.000Z", visibility: "family" });
  await db.insert(adminSession).values({ tokenHash: "secret-session", expiresAt: "2099-01-01", createdAt: "2026-01-01" });
  await db.insert(loginRateLimit).values({ fingerprint: "secret-rate", failures: 2, windowStartedAt: "2026-01-01" });
  await writeFile(join(uploads, "portrait.png"), Buffer.from([1, 2, 3, 4]));
}

function parseNdjson(archive: Buffer) {
  const lines = archive.toString("utf8").trim().split("\n");
  const header = JSON.parse(lines[0]);
  const records = lines.slice(1).map((line) => JSON.parse(line) as { path: string; data: string });
  return { header, records };
}

function toLegacyJsonEnvelope(archive: Buffer, version: string) {
  const { header, records } = parseNdjson(archive);
  const files: Record<string, string> = {};
  for (const record of records) files[record.path] = record.data;
  return Buffer.from(JSON.stringify({
    manifest: { ...header.manifest, version },
    entries: header.entries,
    files,
  }));
}

function rewriteTables(archive: Buffer, mutate: (tables: Record<string, Array<Record<string, unknown>>>) => void) {
  const { header, records } = parseNdjson(archive);
  const tablesRecord = records.find((record) => record.path === "data/tables.json")!;
  const tables = JSON.parse(Buffer.from(tablesRecord.data, "base64").toString("utf8"));
  mutate(tables);
  const content = Buffer.from(JSON.stringify(tables));
  tablesRecord.data = content.toString("base64");
  const entry = header.entries.find((candidate: { path: string }) => candidate.path === "data/tables.json");
  entry.size = content.length;
  entry.sha256 = createHash("sha256").update(content).digest("hex");
  for (const name of Object.keys(header.manifest.tableCounts)) {
    header.manifest.tableCounts[name] = tables[name].length;
  }
  header.manifest.totalBytes = header.entries.reduce((sum: number, candidate: { size: number }) => sum + candidate.size, 0);
  return Buffer.from(`${[JSON.stringify(header), ...records.map((r) => JSON.stringify(r))].join("\n")}\n`);
}

async function readStreamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

describe("complete backup and restore", () => {
  it("waits for a coordinated genealogy mutation before reading database and media", async () => {
    const db = await createTestDb();
    const uploads = await tempDir();
    const coordinator = createOperationCoordinator();
    let mutationReady!: () => void;
    const mutationStarted = new Promise<void>((resolve) => { mutationReady = resolve; });
    let finishMutation!: () => void;
    const mayFinish = new Promise<void>((resolve) => { finishMutation = resolve; });

    const mutation = coordinator.runExclusive(async () => {
      await db.insert(person).values({ id: 1, firstName: "Coherent", lastName: "Snapshot" });
      await db.insert(media).values({
        id: 1,
        personId: 1,
        filename: "coherent.txt",
        originalName: "coherent.txt",
        mimeType: "text/plain",
        size: 8,
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      mutationReady();
      await mayFinish;
      await writeFile(join(uploads, "coherent.txt"), "coherent");
    });
    await mutationStarted;

    let backupFinished = false;
    const backup = createBackup(db, uploads, new Date(), coordinator).then((archive) => {
      backupFinished = true;
      return archive;
    });
    await Promise.resolve();
    expect(backupFinished).toBe(false);
    finishMutation();
    await mutation;
    await expect(validateBackup(await backup)).resolves.toMatchObject({ formatVersion: "1.2", mediaFiles: 1 });
  });

  it("round-trips every genealogy table and media byte in v1.2 NDJSON while excluding operational secrets", async () => {
    const source = await createTestDb();
    const target = await createTestDb();
    const sourceUploads = await tempDir();
    const targetUploads = await tempDir();
    const safetyDir = await tempDir();
    await seedComplete(source, sourceUploads);
    await target.insert(person).values({ id: 99, firstName: "Old", lastName: "State" });

    const archive = await createBackup(source, sourceUploads, new Date("2026-08-31T12:00:00.000Z"));
    const text = archive.toString("utf8");
    expect(text).not.toContain("secret-session");
    expect(text).not.toContain("secret-rate");
    expect(text.trim().split("\n")).toHaveLength(3); // header + tables + 1 media file

    const report = await validateBackup(archive);
    expect(report).toMatchObject({ formatVersion: "1.2", mediaFiles: 1, valid: true });

    const result = await restoreBackup(target, targetUploads, archive, { safetyDir, confirm: "REPLACE" });
    expect(result.safetyBackupPath).toContain(safetyDir);
    expect(result.safetyMissingMediaFiles).toEqual([]);
    expect(await target.select().from(person)).toEqual(await source.select().from(person));
    expect(await target.select().from(unions)).toEqual(await source.select().from(unions));
    expect(await target.select().from(unionPartner)).toEqual(await source.select().from(unionPartner));
    expect(await target.select().from(filiation)).toEqual(await source.select().from(filiation));
    expect(await target.select().from(event)).toEqual(await source.select().from(event));
    expect(await target.select().from(media)).toEqual(await source.select().from(media));
    expect(await readFile(join(targetUploads, "portrait.png"))).toEqual(Buffer.from([1, 2, 3, 4]));
    expect((await readdir(safetyDir)).length).toBe(1);
  });

  it("streams v1.2 NDJSON archives, rejects missing media before stream start, and releases lock on cancel", async () => {
    const db = await createTestDb();
    const uploads = await tempDir();
    const coordinator = createOperationCoordinator();
    await seedComplete(db, uploads);

    const stream = await createBackupStream(db, uploads, new Date("2026-08-31T12:00:00.000Z"), coordinator);
    const streamed = await readStreamToBuffer(stream);
    await expect(validateBackup(streamed)).resolves.toMatchObject({ formatVersion: "1.2", mediaFiles: 1 });
    await expect(coordinator.runExclusive(async () => "unlocked")).resolves.toBe("unlocked");

    // Cancelling mid-stream still releases coordinator lock
    const cancelledStream = await createBackupStream(db, uploads, new Date(), coordinator);
    const reader = cancelledStream.getReader();
    await reader.read();
    await reader.cancel();
    await expect(coordinator.runExclusive(async () => "unlocked-after-cancel")).resolves.toBe("unlocked-after-cancel");

    // Missing media fails immediately before returning a stream and unlocks coordinator
    await unlink(join(uploads, "portrait.png"));
    await expect(createBackupStream(db, uploads, new Date(), coordinator)).rejects.toThrow();
    await expect(coordinator.runExclusive(async () => "unlocked-after-error")).resolves.toBe("unlocked-after-error");
  });

  it("rejects corruption, dangerous paths, missing media, insufficient space, and future versions before mutation", async () => {
    const db = await createTestDb();
    const uploads = await tempDir();
    await seedComplete(db, uploads);
    const archive = await createBackup(db, uploads);
    const original = await db.select().from(person);
    const { header, records } = parseNdjson(archive);

    const invalidArchives = [
      Buffer.from(archive.subarray(0, archive.length - 3)),
      Buffer.from(`${JSON.stringify({ ...header, manifest: { ...header.manifest, version: "2.0" } })}\n`),
      Buffer.from(`${JSON.stringify({ ...header, entries: [...header.entries, { ...header.entries[0], path: "../escape" }] })}\n`),
      Buffer.from(`${JSON.stringify(header)}\n`),
      Buffer.from(`${JSON.stringify(header)}\n${JSON.stringify(records[0])}\n`),
    ];
    for (const invalid of invalidArchives) await expect(validateBackup(invalid)).rejects.toThrow();
    await expect(validateBackup(archive, { availableBytes: 1 })).rejects.toThrow(/space/i);
    expect(await db.select().from(person)).toEqual(original);
  });

  it("rejects duplicate identifiers and dangling genealogy references with valid checksums", async () => {
    const db = await createTestDb();
    const uploads = await tempDir();
    await seedComplete(db, uploads);
    const archive = await createBackup(db, uploads);
    const duplicatePerson = rewriteTables(archive, (tables) => tables.person.push({ ...tables.person[0] }));
    const danglingEvent = rewriteTables(archive, (tables) => { tables.event[0].personId = 999; });

    await expect(validateBackup(duplicatePerson)).rejects.toThrow(/logical database/i);
    await expect(validateBackup(danglingEvent)).rejects.toThrow(/logical database/i);
  });

  it("restores legacy v1.0 and v1.1 JSON archives and rejects future v1.3 and v2.0 versions", async () => {
    const source = await createTestDb();
    const sourceUploads = await tempDir();
    await seedComplete(source, sourceUploads);
    const ndjson = await createBackup(source, sourceUploads);
    expect(parseNdjson(ndjson).header.manifest.version).toBe("1.2");

    for (const legacyVersion of ["1.0", "1.1"]) {
      const target = await createTestDb();
      const targetUploads = await tempDir();
      const safetyDir = await tempDir();
      const legacy = toLegacyJsonEnvelope(ndjson, legacyVersion);
      const report = await validateBackup(legacy);
      expect(report.formatVersion).toBe(legacyVersion);
      await restoreBackup(target, targetUploads, legacy, { safetyDir, confirm: "REPLACE" });
      expect(await target.select().from(person)).toEqual(await source.select().from(person));
      expect(await readFile(join(targetUploads, "portrait.png"))).toEqual(Buffer.from([1, 2, 3, 4]));
    }

    const futureMinor = toLegacyJsonEnvelope(ndjson, "1.3");
    const futureMajor = toLegacyJsonEnvelope(ndjson, "2.0");
    await expect(validateBackup(futureMinor)).rejects.toThrow(/future/i);
    await expect(validateBackup(futureMajor)).rejects.toThrow(/future|incompatible/i);
  });

  it("probes statfs on uploadDir (not dirname(uploadDir)) during admin validate and replace", async () => {
    const db = await createTestDb();
    const uploads = await tempDir();
    const safetyDir = await tempDir();
    await seedComplete(db, uploads);
    const archive = await createBackup(db, uploads);

    const prevUploadDir = process.env.UPLOAD_DIR;
    const prevBackupDir = process.env.BACKUP_DIR;
    const originalAvailableBytes = backupFileOps.availableBytes;
    const probedPaths: string[] = [];
    process.env.UPLOAD_DIR = uploads;
    process.env.BACKUP_DIR = safetyDir;
    backupFileOps.availableBytes = async (path: string) => {
      probedPaths.push(path);
      return 1;
    };
    try {
      await expect(adminRestoreBackup(archive, { mode: "validate" })).rejects.toThrow(/space/i);
      expect(probedPaths).toContain(uploads);
      expect(probedPaths).not.toContain(dirname(uploads));

      probedPaths.length = 0;
      await expect(adminRestoreBackup(archive, { mode: "replace", confirm: "REPLACE" })).rejects.toThrow(/space/i);
      expect(probedPaths).toContain(uploads);
      expect(probedPaths).toContain(safetyDir);
      expect(probedPaths).not.toContain(dirname(uploads));
    } finally {
      backupFileOps.availableBytes = originalAvailableBytes;
      if (prevUploadDir === undefined) delete process.env.UPLOAD_DIR;
      else process.env.UPLOAD_DIR = prevUploadDir;
      if (prevBackupDir === undefined) delete process.env.BACKUP_DIR;
      else process.env.BACKUP_DIR = prevBackupDir;
    }
  });

  it("succeeds and rolls back without renaming uploadDir (mounted volume EBUSY simulation)", async () => {
    const source = await createTestDb();
    const sourceUploads = await tempDir();
    await seedComplete(source, sourceUploads);
    const archive = await createBackup(source, sourceUploads);

    const originalRename = backupFileOps.rename;
    const runWithMountedVolumeGuard = async (targetUploads: string, fn: () => Promise<void>) => {
      const prefix = targetUploads.endsWith(sep) ? targetUploads : `${targetUploads}${sep}`;
      backupFileOps.rename = async (oldPath: string, newPath: string) => {
        if (
          oldPath === targetUploads
          || newPath === targetUploads
          || !oldPath.startsWith(prefix)
          || !newPath.startsWith(prefix)
        ) {
          const err = new Error(`EBUSY: mountpoint rename forbidden (${oldPath} -> ${newPath})`) as NodeJS.ErrnoException;
          err.code = "EBUSY";
          throw err;
        }
        return originalRename(oldPath, newPath);
      };
      try {
        await fn();
      } finally {
        backupFileOps.rename = originalRename;
      }
    };

    // Full restore succeeds intra-UPLOAD_DIR
    const target = await createTestDb();
    const targetUploads = await tempDir();
    const safetyDir = await tempDir();
    await target.insert(person).values({ id: 99, firstName: "Old", lastName: "State" });
    await writeFile(join(targetUploads, "old.txt"), "old");

    await runWithMountedVolumeGuard(targetUploads, async () => {
      const result = await restoreBackup(target, targetUploads, archive, { safetyDir, confirm: "REPLACE" });
      expect(result.cleanupPending).toBe(false);
    });
    expect((await target.select().from(person)).map((row) => row.id)).toEqual([7, 8]);
    expect(await readFile(join(targetUploads, "portrait.png"))).toEqual(Buffer.from([1, 2, 3, 4]));
    expect(await readdir(targetUploads)).toEqual(["portrait.png"]);

    // Rollbacks also stay strictly intra-UPLOAD_DIR
    for (const failpoint of ["after-current-media-moved", "after-media-switch"] as const) {
      const rollbackTarget = await createTestDb();
      const rollbackUploads = await tempDir();
      const rollbackSafety = await tempDir();
      await rollbackTarget.insert(person).values({ id: 99, firstName: "Old", lastName: "State" });
      await writeFile(join(rollbackUploads, "old.txt"), "old");

      await runWithMountedVolumeGuard(rollbackUploads, async () => {
        await expect(restoreBackup(rollbackTarget, rollbackUploads, archive, {
          safetyDir: rollbackSafety,
          confirm: "REPLACE",
          failpoint,
        })).rejects.toThrow(/failpoint/);
      });
      expect((await rollbackTarget.select().from(person)).map((row) => row.id)).toEqual([99]);
      expect(await readFile(join(rollbackUploads, "old.txt"), "utf8")).toBe("old");
      expect(await readdir(rollbackUploads)).toEqual(["old.txt"]);
    }
  });

  it("tolerates missing or corrupted media files during pre-restore safety backup while keeping createBackup strict", async () => {
    const source = await createTestDb();
    const target = await createTestDb();
    const sourceUploads = await tempDir();
    const targetUploads = await tempDir();
    const safetyDir = await tempDir();
    await seedComplete(source, sourceUploads);
    const healthyArchive = await createBackup(source, sourceUploads);

    // Target DB references a missing file and a truncated/corrupted file on disk.
    await target.insert(person).values({ id: 50, firstName: "Damaged", lastName: "State" });
    await target.insert(media).values([
      { id: 10, personId: 50, filename: "missing.jpg", originalName: "missing.jpg", mimeType: "image/jpeg", size: 100, createdAt: "2026-01-01T00:00:00.000Z" },
      { id: 11, personId: 50, filename: "truncated.jpg", originalName: "truncated.jpg", mimeType: "image/jpeg", size: 100, createdAt: "2026-01-01T00:00:00.000Z" },
      { id: 12, personId: 50, filename: "intact.txt", originalName: "intact.txt", mimeType: "text/plain", size: 2, createdAt: "2026-01-01T00:00:00.000Z" },
    ]);
    await writeFile(join(targetUploads, "truncated.jpg"), "bad");
    await writeFile(join(targetUploads, "intact.txt"), "ok");

    // Normal createBackup remains strict!
    await expect(createBackup(target, targetUploads)).rejects.toThrow();

    // Disaster-recovery restore succeeds and records missing/corrupted files in safety manifest.
    const result = await restoreBackup(target, targetUploads, healthyArchive, { safetyDir, confirm: "REPLACE" });
    expect(result.safetyMissingMediaFiles).toEqual(["missing.jpg", "truncated.jpg"]);
    const safetyContent = await readFile(result.safetyBackupPath);
    const safetyParsed = parseNdjson(safetyContent);
    expect(safetyParsed.header.manifest.missingMediaFiles).toEqual(["missing.jpg", "truncated.jpg"]);
    expect(safetyParsed.header.manifest.mediaFiles).toBe(1);
    expect((await target.select().from(person)).map((row) => row.id)).toEqual([7, 8]);
    expect(await readFile(join(targetUploads, "portrait.png"))).toEqual(Buffer.from([1, 2, 3, 4]));
  });

  it("restores more than 250 rows in chunks without exceeding SQLite bind limits", async () => {
    const source = await createTestDb();
    const target = await createTestDb();
    const sourceUploads = await tempDir();
    const targetUploads = await tempDir();
    const safetyDir = await tempDir();

    const batch = Array.from({ length: 300 }, (_, idx) => ({
      id: idx + 1,
      firstName: `Person${idx + 1}`,
      lastName: "Batch",
    }));
    await source.insert(person).values(batch);

    const archive = await createBackup(source, sourceUploads);
    await restoreBackup(target, targetUploads, archive, { safetyDir, confirm: "REPLACE" });
    expect((await target.select().from(person))).toHaveLength(300);
  });

  it.each(["after-staging", "after-current-media-moved", "after-media-switch"] as const)(
    "validation is write-free and failure at %s rolls database and media back while retaining safety backup",
    async (failpoint) => {
    const source = await createTestDb();
    const target = await createTestDb();
    const sourceUploads = await tempDir();
    const targetUploads = await tempDir();
    const safetyDir = await tempDir();
    await seedComplete(source, sourceUploads);
    await target.insert(person).values({ id: 99, firstName: "Old", lastName: "State" });
    await writeFile(join(targetUploads, "old.txt"), "old");
    const archive = await createBackup(source, sourceUploads);

    await validateBackup(archive);
    const coordinator = createOperationCoordinator();
    await expect(restoreBackup(target, targetUploads, archive, {
      safetyDir,
      confirm: "REPLACE",
      failpoint,
      coordinator,
    })).rejects.toThrow(/failpoint/);
    expect((await target.select().from(person)).map((row) => row.id)).toEqual([99]);
    expect(await readFile(join(targetUploads, "old.txt"), "utf8")).toBe("old");
    expect((await readdir(safetyDir)).length).toBe(1);
    await expect(coordinator.runExclusive(async () => "released")).resolves.toBe("released");
  });

  it("keeps committed database and media together when rollback cleanup fails", async () => {
    const source = await createTestDb();
    const target = await createTestDb();
    const sourceUploads = await tempDir();
    const targetUploads = await tempDir();
    const safetyDir = await tempDir();
    await seedComplete(source, sourceUploads);
    await target.insert(person).values({ id: 99, firstName: "Old", lastName: "State" });
    await writeFile(join(targetUploads, "old.txt"), "old");

    const archive = await createBackup(source, sourceUploads);
    const result = await restoreBackup(target, targetUploads, archive, {
      safetyDir,
      confirm: "REPLACE",
      failpoint: "rollback-cleanup-failure",
    });

    expect(result.cleanupPending).toBe(true);
    expect(result.rollbackPath).toContain(".restore-rollback-");
    expect((await target.select().from(person)).map((row) => row.id)).toEqual([7, 8]);
    expect(await readFile(join(targetUploads, "portrait.png"))).toEqual(Buffer.from([1, 2, 3, 4]));
    expect((await readdir(safetyDir)).length).toBe(1);
  });

  it("keeps mutations queued until restoration completes and releases the coordinator", async () => {
    const source = await createTestDb();
    const target = await createTestDb();
    const sourceUploads = await tempDir();
    const targetUploads = await tempDir();
    const safetyDir = await tempDir();
    const coordinator = createOperationCoordinator();
    await seedComplete(source, sourceUploads);
    await target.insert(person).values({ id: 99, firstName: "Old", lastName: "State" });
    const archive = await createBackup(source, sourceUploads);
    let staged!: () => void;
    const stagingReached = new Promise<void>((resolve) => { staged = resolve; });
    let continueRestore!: () => void;
    const mayContinue = new Promise<void>((resolve) => { continueRestore = resolve; });

    const restoration = restoreBackup(target, targetUploads, archive, {
      safetyDir,
      confirm: "REPLACE",
      coordinator,
      onPhase: async (phase) => {
        if (phase === "after-staging") {
          staged();
          await mayContinue;
        }
      },
    });
    await stagingReached;
    let mutationStarted = false;
    const mutation = coordinator.runExclusive(async () => {
      mutationStarted = true;
      await target.insert(person).values({ id: 100, firstName: "After", lastName: "Restore" });
    });
    await Promise.resolve();
    expect(mutationStarted).toBe(false);
    continueRestore();
    await restoration;
    await mutation;
    expect(mutationStarted).toBe(true);
    expect((await target.select().from(person)).map((row) => row.id)).toEqual([7, 8, 100]);
  });
});
