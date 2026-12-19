import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, statfs, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  db as defaultDb,
  event,
  filiation,
  media,
  person,
  unionPartner,
  unions,
  type Database,
} from "@testvibe/db";
import {
  genealogyOperationCoordinator,
  type OperationCoordinator,
} from "./operation-coordinator.js";

const FORMAT = "testvibe-backup";
const CURRENT_MAJOR = 1;
const CURRENT_MINOR = 2;
const CURRENT_VERSION = `${CURRENT_MAJOR}.${CURRENT_MINOR}`;
const INSERT_BATCH_SIZE = 250;
const STAGING_PREFIX = ".restore-staging-";
const ROLLBACK_PREFIX = ".restore-rollback-";
const TABLE_NAMES = ["person", "unions", "union_partner", "filiation", "event", "media"] as const;
type TableName = (typeof TABLE_NAMES)[number];

type BackupTables = {
  person: Array<typeof person.$inferSelect>;
  unions: Array<typeof unions.$inferSelect>;
  union_partner: Array<typeof unionPartner.$inferSelect>;
  filiation: Array<typeof filiation.$inferSelect>;
  event: Array<typeof event.$inferSelect>;
  media: Array<typeof media.$inferSelect>;
};

type ArchiveEntry = { path: string; size: number; sha256: string };
type BackupManifest = {
  format: typeof FORMAT;
  version: string;
  createdAt: string;
  tableCounts: Record<TableName, number>;
  mediaFiles: number;
  totalBytes: number;
  missingMediaFiles?: string[];
};
type BackupEnvelope = {
  manifest: BackupManifest;
  entries: ArchiveEntry[];
  files: Record<string, string>;
};
type BackupHeader = {
  manifest: BackupManifest;
  entries: ArchiveEntry[];
};
type BackupPlan = {
  manifest: BackupManifest;
  entries: ArchiveEntry[];
  tablesContent: Buffer;
  includedMediaFilenames: string[];
  missingMediaFiles: string[];
};

export type BackupValidationReport = {
  valid: true;
  formatVersion: string;
  mediaFiles: number;
  totalBytes: number;
  tableCounts: Record<TableName, number>;
};

function checksum(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function safeArchivePath(path: string): boolean {
  return path === "data/tables.json" || (
    path.startsWith("media/")
    && basename(path) === path.slice("media/".length)
    && !path.includes("..")
    && path.length > "media/".length
  );
}

function isInternalRestoreDir(name: string): boolean {
  return name.startsWith(STAGING_PREFIX) || name.startsWith(ROLLBACK_PREFIX);
}

async function readTables(db: Database): Promise<BackupTables> {
  const [persons, unionRows, partners, filiations, events, mediaRows] = await Promise.all([
    db.select().from(person),
    db.select().from(unions),
    db.select().from(unionPartner),
    db.select().from(filiation),
    db.select().from(event),
    db.select().from(media),
  ]);
  return {
    person: persons,
    unions: unionRows,
    union_partner: partners,
    filiation: filiations,
    event: events,
    media: mediaRows,
  };
}

function validateLogicalDatabase(tables: BackupTables): void {
  const raw = tables as unknown as Record<TableName, Array<Record<string, unknown>>>;
  const validId = (value: unknown) => Number.isInteger(value) && Number(value) > 0;
  const unique = (values: unknown[]) => new Set(values).size === values.length;
  const visibility = (value: unknown) => value == null || ["public", "family", "private"].includes(String(value));
  const idTables = ["person", "unions", "filiation", "event", "media"] as const;
  if (idTables.some((name) => raw[name].some((row) => !row || !validId(row.id)) || !unique(raw[name].map((row) => row.id)))) {
    throw new Error("Invalid logical database: duplicate or invalid identifier.");
  }

  const personIds = new Set(raw.person.map((row) => row.id));
  const unionIds = new Set(raw.unions.map((row) => row.id));
  const eventIds = new Set(raw.event.map((row) => row.id));
  if (raw.person.some((row) => typeof row.firstName !== "string" || typeof row.lastName !== "string" || !visibility(row.visibility))) {
    throw new Error("Invalid logical database: invalid person.");
  }
  if (raw.unions.some((row) => !["mariage", "pacs", "libre"].includes(String(row.type)))) {
    throw new Error("Invalid logical database: invalid union.");
  }

  const partnerKeys = raw.union_partner.map((row) => `${String(row.unionId)}:${String(row.personId)}`);
  if (
    !unique(partnerKeys)
    || raw.union_partner.some((row) => !unionIds.has(row.unionId) || !personIds.has(row.personId))
  ) throw new Error("Invalid logical database: invalid union partner.");

  const filiationKeys = raw.filiation.map((row) => `${String(row.parentId)}:${String(row.childId)}`);
  if (
    !unique(filiationKeys)
    || raw.filiation.some((row) => (
      !personIds.has(row.parentId)
      || !personIds.has(row.childId)
      || row.parentId === row.childId
      || !["biologique", "adopte", "beau-parent"].includes(String(row.role))
    ))
  ) throw new Error("Invalid logical database: invalid filiation.");

  if (raw.event.some((row) => (
    !personIds.has(row.personId)
    || (row.unionId != null && !unionIds.has(row.unionId))
    || !["naissance", "décès", "mariage", "résidence", "libre"].includes(String(row.type))
    || !visibility(row.visibility)
  ))) throw new Error("Invalid logical database: invalid event.");

  if (raw.media.some((row) => {
    const attachedToPerson = row.personId != null;
    const attachedToEvent = row.eventId != null;
    return (
      attachedToPerson === attachedToEvent
      || (attachedToPerson && !personIds.has(row.personId))
      || (attachedToEvent && !eventIds.has(row.eventId))
      || typeof row.filename !== "string"
      || typeof row.originalName !== "string"
      || typeof row.mimeType !== "string"
      || !Number.isInteger(row.size)
      || Number(row.size) < 0
      || typeof row.createdAt !== "string"
      || !visibility(row.visibility)
    );
  })) throw new Error("Invalid logical database: invalid media.");
}

async function prepareBackupPlan(
  db: Database,
  uploadDir: string,
  now: Date,
  options: { allowMissingMedia: boolean },
): Promise<BackupPlan> {
  const tables = await readTables(db);
  const tablesContent = Buffer.from(JSON.stringify(tables));
  const entries: ArchiveEntry[] = [
    { path: "data/tables.json", size: tablesContent.length, sha256: checksum(tablesContent) },
  ];

  const seen = new Set<string>();
  const includedMediaFilenames: string[] = [];
  const missingMediaFiles: string[] = [];

  for (const row of tables.media) {
    if (!safeArchivePath(`media/${row.filename}`) || seen.has(row.filename)) {
      if (options.allowMissingMedia) {
        missingMediaFiles.push(row.filename);
        continue;
      }
      throw new Error(`Unsafe or duplicate media filename: ${row.filename}`);
    }
    seen.add(row.filename);

    let content: Buffer;
    try {
      content = await readFile(join(uploadDir, row.filename));
    } catch (error) {
      if (options.allowMissingMedia && (error as NodeJS.ErrnoException).code === "ENOENT") {
        missingMediaFiles.push(row.filename);
        continue;
      }
      throw error;
    }

    if (content.length !== row.size) {
      if (options.allowMissingMedia) {
        missingMediaFiles.push(row.filename);
        continue;
      }
      throw new Error(`Media size mismatch: ${row.filename}`);
    }

    entries.push({
      path: `media/${row.filename}`,
      size: content.length,
      sha256: checksum(content),
    });
    includedMediaFilenames.push(row.filename);
  }

  const tableCounts = Object.fromEntries(
    TABLE_NAMES.map((name) => [name, tables[name].length]),
  ) as Record<TableName, number>;
  const totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  const manifest: BackupManifest = {
    format: FORMAT,
    version: CURRENT_VERSION,
    createdAt: now.toISOString(),
    tableCounts,
    mediaFiles: includedMediaFilenames.length,
    totalBytes,
    ...(missingMediaFiles.length > 0 ? { missingMediaFiles } : {}),
  };
  return { manifest, entries, tablesContent, includedMediaFilenames, missingMediaFiles };
}

async function* emitBackupNdjsonLines(
  plan: BackupPlan,
  uploadDir: string,
): AsyncGenerator<string, void, undefined> {
  yield `${JSON.stringify({ manifest: plan.manifest, entries: plan.entries })}\n`;
  yield `${JSON.stringify({ path: "data/tables.json", data: plan.tablesContent.toString("base64") })}\n`;
  for (const filename of plan.includedMediaFilenames) {
    const content = await readFile(join(uploadDir, filename));
    yield `${JSON.stringify({ path: `media/${filename}`, data: content.toString("base64") })}\n`;
  }
}

async function createBackupUnlocked(db: Database, uploadDir: string, now: Date): Promise<Buffer> {
  const plan = await prepareBackupPlan(db, uploadDir, now, { allowMissingMedia: false });
  const chunks: Buffer[] = [];
  for await (const line of emitBackupNdjsonLines(plan, uploadDir)) {
    chunks.push(Buffer.from(line, "utf8"));
  }
  return Buffer.concat(chunks);
}

async function writeSafetyBackupUnlocked(
  db: Database,
  uploadDir: string,
  safetyBackupPath: string,
  now: Date,
): Promise<{ missingMediaFiles: string[] }> {
  const plan = await prepareBackupPlan(db, uploadDir, now, { allowMissingMedia: true });
  const handle = await open(safetyBackupPath, "wx");
  try {
    for await (const line of emitBackupNdjsonLines(plan, uploadDir)) {
      await handle.write(line, undefined, "utf8");
    }
  } catch (error) {
    await handle.close().catch(() => undefined);
    await rm(safetyBackupPath, { force: true }).catch(() => undefined);
    throw error;
  }
  await handle.close();
  return { missingMediaFiles: plan.missingMediaFiles };
}

export async function createBackup(
  db: Database,
  uploadDir: string,
  now = new Date(),
  coordinator: OperationCoordinator = genealogyOperationCoordinator,
): Promise<Buffer> {
  return coordinator.runExclusive(() => createBackupUnlocked(db, uploadDir, now));
}

export async function createBackupStream(
  db: Database,
  uploadDir: string,
  now = new Date(),
  coordinator: OperationCoordinator = genealogyOperationCoordinator,
): Promise<ReadableStream<Uint8Array>> {
  let resolveReady!: (stream: ReadableStream<Uint8Array>) => void;
  let rejectReady!: (error: unknown) => void;
  let settled = false;
  const ready = new Promise<ReadableStream<Uint8Array>>((resolve, reject) => {
    resolveReady = (stream) => {
      if (!settled) {
        settled = true;
        resolve(stream);
      }
    };
    rejectReady = (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    };
  });

  void coordinator.runExclusive(async () => {
    const plan = await prepareBackupPlan(db, uploadDir, now, { allowMissingMedia: false });
    const encoder = new TextEncoder();
    const iterator = emitBackupNdjsonLines(plan, uploadDir);
    let resolveDone!: () => void;
    let finished = false;
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    const finish = () => {
      if (!finished) {
        finished = true;
        resolveDone();
      }
    };

    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const step = await iterator.next();
          if (step.done) {
            controller.close();
            finish();
            return;
          }
          controller.enqueue(encoder.encode(step.value));
        } catch (error) {
          controller.error(error);
          finish();
        }
      },
      async cancel() {
        try {
          await iterator.return?.(undefined);
        } finally {
          finish();
        }
      },
    });

    resolveReady(stream);
    await done;
  }).catch((error) => {
    rejectReady(error);
  });

  return ready;
}

function validateManifestAndEntries(
  manifest: BackupManifest | undefined,
  entries: ArchiveEntry[] | undefined,
): Map<string, ArchiveEntry> {
  if (manifest?.format !== FORMAT) throw new Error("Incompatible backup format.");
  if (!/^\d+\.\d+$/.test(manifest.version)) throw new Error("Incompatible backup version.");
  const [majorText, minorText] = manifest.version.split(".");
  const major = Number(majorText);
  const minor = Number(minorText);
  if (major !== CURRENT_MAJOR || !Number.isInteger(minor) || minor > CURRENT_MINOR || minor < 0) {
    throw new Error("Incompatible or future backup version.");
  }
  if (!Array.isArray(entries)) throw new Error("Incomplete backup archive.");

  const expectedEntries = new Map<string, ArchiveEntry>();
  for (const entry of entries) {
    if (!entry || typeof entry.path !== "string" || !safeArchivePath(entry.path) || expectedEntries.has(entry.path)) {
      throw new Error("Dangerous or duplicate archive path.");
    }
    expectedEntries.set(entry.path, entry);
  }
  return expectedEntries;
}

function finalizeDecodedArchive(
  manifest: BackupManifest,
  expectedEntries: Map<string, ArchiveEntry>,
  seenPaths: Set<string>,
  totalBytes: number,
  tables: BackupTables | null,
  mediaPaths: Set<string>,
): BackupTables {
  for (const path of expectedEntries.keys()) {
    if (!seenPaths.has(path)) throw new Error(`Missing archive entry: ${path}`);
  }
  if (totalBytes !== manifest.totalBytes) throw new Error("Archive total size mismatch.");
  if (!tables) throw new Error("Missing logical database.");
  for (const name of TABLE_NAMES) {
    if (!Array.isArray(tables[name]) || tables[name].length !== manifest.tableCounts[name]) {
      throw new Error(`Invalid table count: ${name}`);
    }
  }
  validateLogicalDatabase(tables);
  if (
    mediaPaths.size !== manifest.mediaFiles
    || tables.media.some((row) => !mediaPaths.has(row.filename))
    || mediaPaths.size !== tables.media.length
  ) {
    throw new Error("Missing or unreferenced media file.");
  }
  return tables;
}

function readLineWithoutCr(buffer: Buffer, start: number, end: number): string {
  const effectiveEnd = end > start && buffer[end - 1] === 0x0d ? end - 1 : end;
  return buffer.subarray(start, effectiveEnd).toString("utf8");
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function decodeAndStreamArchive(
  archive: Buffer,
  onMediaEntry?: (filename: string, content: Buffer) => Promise<void>,
): Promise<{ manifest: BackupManifest; tables: BackupTables }> {
  const firstNewline = archive.indexOf(0x0a);
  const firstLineEnd = firstNewline >= 0 ? firstNewline : archive.length;
  const firstLine = readLineWithoutCr(archive, 0, firstLineEnd);

  let parsedFirst: unknown = null;
  let firstLineParsed = false;
  if (firstLine.trim().length > 0) {
    try {
      parsedFirst = JSON.parse(firstLine);
      firstLineParsed = true;
    } catch {
      firstLineParsed = false;
    }
  }

  // NDJSON v1.2 path: header line has manifest + entries and no embedded files map.
  if (
    firstLineParsed
    && isObjectRecord(parsedFirst)
    && "manifest" in parsedFirst
    && "entries" in parsedFirst
    && !("files" in parsedFirst)
  ) {
    const header = parsedFirst as unknown as BackupHeader;
    const expectedEntries = validateManifestAndEntries(header.manifest, header.entries);
    const seenPaths = new Set<string>();
    const mediaPaths = new Set<string>();
    let totalBytes = 0;
    let tables: BackupTables | null = null;

    let offset = firstNewline >= 0 ? firstNewline + 1 : archive.length;
    while (offset < archive.length) {
      const nextNewline = archive.indexOf(0x0a, offset);
      const lineEnd = nextNewline >= 0 ? nextNewline : archive.length;
      const lineText = readLineWithoutCr(archive, offset, lineEnd);
      offset = nextNewline >= 0 ? nextNewline + 1 : archive.length;
      if (lineText.trim().length === 0) continue;

      let record: unknown;
      try {
        record = JSON.parse(lineText);
      } catch {
        throw new Error("Backup archive is truncated or malformed.");
      }
      if (
        !isObjectRecord(record)
        || typeof record.path !== "string"
        || typeof record.data !== "string"
      ) {
        throw new Error("Incomplete backup archive.");
      }
      const entry = expectedEntries.get(record.path);
      if (!entry) throw new Error("Unmanifested archive entry.");
      if (seenPaths.has(record.path)) throw new Error("Dangerous or duplicate archive path.");
      seenPaths.add(record.path);

      const content = Buffer.from(record.data, "base64");
      if (content.length !== entry.size || checksum(content) !== entry.sha256) {
        throw new Error(`Checksum or size mismatch: ${entry.path}`);
      }
      totalBytes += content.length;

      if (record.path === "data/tables.json") {
        try {
          tables = JSON.parse(content.toString("utf8")) as BackupTables;
        } catch {
          throw new Error("Invalid logical database.");
        }
      } else {
        const filename = record.path.slice("media/".length);
        mediaPaths.add(filename);
        if (onMediaEntry) {
          await onMediaEntry(filename, content);
        }
      }
    }

    const validatedTables = finalizeDecodedArchive(
      header.manifest,
      expectedEntries,
      seenPaths,
      totalBytes,
      tables,
      mediaPaths,
    );
    return { manifest: header.manifest, tables: validatedTables };
  }

  // Legacy single-JSON path (v1.0 / v1.1).
  let envelope: BackupEnvelope;
  try {
    envelope = (firstLineParsed && firstNewline < 0
      ? parsedFirst
      : JSON.parse(archive.toString("utf8"))) as BackupEnvelope;
  } catch {
    throw new Error("Backup archive is truncated or malformed.");
  }
  const expectedEntries = validateManifestAndEntries(envelope?.manifest, envelope?.entries);
  if (!isObjectRecord(envelope?.files)) throw new Error("Incomplete backup archive.");

  const seenPaths = new Set<string>();
  const mediaPaths = new Set<string>();
  const decodedMedia: Array<{ filename: string; content: Buffer }> = [];
  let totalBytes = 0;
  let tables: BackupTables | null = null;

  for (const entry of expectedEntries.values()) {
    const encoded = envelope.files[entry.path];
    if (typeof encoded !== "string") throw new Error(`Missing archive entry: ${entry.path}`);
    seenPaths.add(entry.path);
    const content = Buffer.from(encoded, "base64");
    if (content.length !== entry.size || checksum(content) !== entry.sha256) {
      throw new Error(`Checksum or size mismatch: ${entry.path}`);
    }
    totalBytes += content.length;
    if (entry.path === "data/tables.json") {
      try {
        tables = JSON.parse(content.toString("utf8")) as BackupTables;
      } catch {
        throw new Error("Invalid logical database.");
      }
    } else {
      const filename = entry.path.slice("media/".length);
      mediaPaths.add(filename);
      if (onMediaEntry) decodedMedia.push({ filename, content });
    }
  }
  if (Object.keys(envelope.files).some((path) => !expectedEntries.has(path))) {
    throw new Error("Unmanifested archive entry.");
  }

  const validatedTables = finalizeDecodedArchive(
    envelope.manifest,
    expectedEntries,
    seenPaths,
    totalBytes,
    tables,
    mediaPaths,
  );
  if (onMediaEntry) {
    for (const item of decodedMedia) {
      await onMediaEntry(item.filename, item.content);
    }
  }
  return { manifest: envelope.manifest, tables: validatedTables };
}

export async function validateBackup(
  archive: Buffer,
  options: { availableBytes?: number } = {},
): Promise<BackupValidationReport> {
  const { manifest } = await decodeAndStreamArchive(archive);
  if (options.availableBytes !== undefined && manifest.totalBytes * 2 > options.availableBytes) {
    throw new Error("Insufficient disk space for staging and safety backup.");
  }
  return {
    valid: true,
    formatVersion: manifest.version,
    mediaFiles: manifest.mediaFiles,
    totalBytes: manifest.totalBytes,
    tableCounts: manifest.tableCounts,
  };
}

type RestoreOptions = {
  safetyDir: string;
  confirm: string;
  availableBytes?: number;
  failpoint?: "after-staging" | "after-current-media-moved" | "after-media-switch" | "rollback-cleanup-failure";
  coordinator?: OperationCoordinator;
  onPhase?: (phase: "after-staging" | "after-current-media-moved" | "after-media-switch") => Promise<void>;
};

async function insertInBatches<T>(
  insertBatch: (batch: T[]) => Promise<unknown>,
  rows: T[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    await insertBatch(rows.slice(i, i + INSERT_BATCH_SIZE));
  }
}

async function replaceTables(db: Database, tables: BackupTables): Promise<void> {
  await db.delete(media);
  await db.delete(event);
  await db.delete(filiation);
  await db.delete(unionPartner);
  await db.delete(unions);
  await db.delete(person);
  if (tables.person.length) await insertInBatches((batch) => db.insert(person).values(batch), tables.person);
  if (tables.unions.length) await insertInBatches((batch) => db.insert(unions).values(batch), tables.unions);
  if (tables.union_partner.length) {
    await insertInBatches((batch) => db.insert(unionPartner).values(batch), tables.union_partner);
  }
  if (tables.filiation.length) {
    await insertInBatches((batch) => db.insert(filiation).values(batch), tables.filiation);
  }
  if (tables.event.length) await insertInBatches((batch) => db.insert(event).values(batch), tables.event);
  if (tables.media.length) await insertInBatches((batch) => db.insert(media).values(batch), tables.media);
}

export async function restoreBackup(
  db: Database,
  uploadDir: string,
  archive: Buffer,
  options: RestoreOptions,
): Promise<{
  safetyBackupPath: string;
  report: BackupValidationReport;
  cleanupPending: boolean;
  rollbackPath?: string;
  safetyMissingMediaFiles: string[];
}> {
  if (options.confirm !== "REPLACE") throw new Error("Strong replacement confirmation is required.");
  const coordinator = options.coordinator ?? genealogyOperationCoordinator;
  return coordinator.runExclusive(async () => {
    const report = await validateBackup(archive, { availableBytes: options.availableBytes });
    await mkdir(uploadDir, { recursive: true });
    await mkdir(options.safetyDir, { recursive: true });

    const safetyBackupPath = join(
      options.safetyDir,
      `testvibe-safety-${Date.now()}-${randomUUID()}.ndjson`,
    );
    const { missingMediaFiles: safetyMissingMediaFiles } = await writeSafetyBackupUnlocked(
      db,
      uploadDir,
      safetyBackupPath,
      new Date(),
    );

    // Clean stale staging dirs from prior pre-commit crashes inside uploadDir.
    for (const entryName of await readdir(uploadDir)) {
      if (entryName.startsWith(STAGING_PREFIX)) {
        await rm(join(uploadDir, entryName), { recursive: true, force: true });
      }
    }

    const runId = randomUUID();
    const stagingDir = join(uploadDir, `${STAGING_PREFIX}${runId}`);
    const rollbackDir = join(uploadDir, `${ROLLBACK_PREFIX}${runId}`);
    await mkdir(stagingDir);

    let currentMediaMoved = false;
    const installedFiles: string[] = [];
    try {
      const { tables } = await decodeAndStreamArchive(archive, async (filename, content) => {
        await writeFile(join(stagingDir, filename), content, { flag: "wx" });
      });

      await options.onPhase?.("after-staging");
      if (options.failpoint === "after-staging") throw new Error("Restore failpoint after-staging.");

      await db.transaction(async (tx) => {
        await replaceTables(tx as unknown as Database, tables);
        await mkdir(rollbackDir);
        currentMediaMoved = true;

        for (const entryName of await readdir(uploadDir)) {
          if (isInternalRestoreDir(entryName)) continue;
          await backupFileOps.rename(join(uploadDir, entryName), join(rollbackDir, entryName));
        }
        await options.onPhase?.("after-current-media-moved");
        if (options.failpoint === "after-current-media-moved") {
          throw new Error("Restore failpoint after-current-media-moved.");
        }

        for (const stagedName of await readdir(stagingDir)) {
          await backupFileOps.rename(join(stagingDir, stagedName), join(uploadDir, stagedName));
          installedFiles.push(stagedName);
        }
        await rm(stagingDir, { recursive: true, force: true });

        await options.onPhase?.("after-media-switch");
        if (options.failpoint === "after-media-switch") {
          throw new Error("Restore failpoint after-media-switch.");
        }
      });
    } catch (error) {
      for (const installedName of installedFiles) {
        await rm(join(uploadDir, installedName), { recursive: true, force: true });
      }
      if (currentMediaMoved) {
        try {
          for (const entryName of await readdir(rollbackDir)) {
            await backupFileOps.rename(join(rollbackDir, entryName), join(uploadDir, entryName));
          }
        } finally {
          await rm(rollbackDir, { recursive: true, force: true });
        }
      }
      await rm(stagingDir, { recursive: true, force: true });
      throw error;
    }

    try {
      if (options.failpoint === "rollback-cleanup-failure") {
        throw new Error("Restore failpoint rollback-cleanup-failure.");
      }
      await rm(rollbackDir, { recursive: true, force: true });
      return { safetyBackupPath, report, cleanupPending: false, safetyMissingMediaFiles };
    } catch {
      return {
        safetyBackupPath,
        report,
        cleanupPending: true,
        rollbackPath: rollbackDir,
        safetyMissingMediaFiles,
      };
    }
  });
}

type AdminRestoreOptions = {
  mode: "validate" | "replace";
  confirm?: string;
};

function configuredBackupPaths() {
  const uploadDir = process.env.UPLOAD_DIR ?? join(process.cwd(), "uploads");
  const safetyDir = process.env.BACKUP_DIR ?? join(process.cwd(), "backups");
  return { uploadDir, safetyDir };
}

export const backupFileOps = {
  async availableBytes(path: string): Promise<number> {
    const stats = await statfs(path);
    return Number(stats.bavail) * Number(stats.bsize);
  },
  async rename(oldPath: string, newPath: string): Promise<void> {
    await rename(oldPath, newPath);
  },
};

export async function adminCreateBackup(): Promise<Buffer> {
  const { uploadDir } = configuredBackupPaths();
  return createBackup(defaultDb, uploadDir);
}

export async function adminCreateBackupStream(): Promise<ReadableStream<Uint8Array>> {
  const { uploadDir } = configuredBackupPaths();
  return createBackupStream(defaultDb, uploadDir);
}

export async function adminRestoreBackup(
  archive: Buffer,
  options: AdminRestoreOptions,
): Promise<BackupValidationReport | Awaited<ReturnType<typeof restoreBackup>>> {
  const { uploadDir, safetyDir } = configuredBackupPaths();
  await mkdir(uploadDir, { recursive: true });
  const uploadBytes = await backupFileOps.availableBytes(uploadDir);
  if (options.mode === "validate") {
    return validateBackup(archive, { availableBytes: uploadBytes });
  }
  await mkdir(safetyDir, { recursive: true });
  const availableBytes = safetyDir === uploadDir
    ? uploadBytes
    : Math.min(uploadBytes, await backupFileOps.availableBytes(safetyDir));
  return restoreBackup(defaultDb, uploadDir, archive, {
    safetyDir,
    confirm: options.confirm ?? "",
    availableBytes,
  });
}
