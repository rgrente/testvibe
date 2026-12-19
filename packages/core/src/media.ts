/**
 * Opérations CRUD pour l'entité Media (photos, documents).
 * Un média est associé à une Person (optionnel) et/ou un Event (optionnel).
 * Le fichier physique est stocké sur le système de fichiers local par l'appelant ;
 * ce module gère uniquement les métadonnées en base.
 */
import { rename, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { eq, inArray } from "drizzle-orm";
import { event, media, person, unionPartner, type Database } from "@testvibe/db";
import type { Media, MediaInput, Person, Visibility } from "./types.js";
import { NotFoundError, ValidationError } from "./errors.js";
import {
  effectiveVisibility,
  isVisibleToAudience,
  strictestVisibility,
  type LivingPolicyOptions,
} from "./privacy.js";

export interface DeleteMediaFilesOptions {
  /** Répertoire contenant les fichiers physiques médias. */
  uploadDir?: string;
}

export interface StagedMediaDeletion {
  id: number;
  filename: string;
  originalPath: string;
  quarantinePath: string;
}

function isSafeMediaFilename(filename: string): boolean {
  return basename(filename) === filename && /^[a-zA-Z0-9._-]+$/.test(filename);
}

/**
 * Phase 1 de la suppression atomique : déplace les fichiers physiques en
 * quarantaine `.deleting-<id>-<filename>`. Ignore ENOENT (fichier déjà absent)
 * et restaure les fichiers déjà déplacés en cas d'erreur disque non-ENOENT.
 */
export async function quarantineMediaFiles(
  rows: ReadonlyArray<{ id: number; filename: string }>,
  uploadDir?: string,
): Promise<StagedMediaDeletion[]> {
  if (!uploadDir) return [];
  const seen = new Set<number>();
  const staged: StagedMediaDeletion[] = [];
  for (const row of rows) {
    if (seen.has(row.id) || !isSafeMediaFilename(row.filename)) continue;
    seen.add(row.id);
    const originalPath = join(uploadDir, row.filename);
    const quarantinePath = join(uploadDir, `.deleting-${row.id}-${row.filename}`);
    try {
      await rename(originalPath, quarantinePath);
      staged.push({ id: row.id, filename: row.filename, originalPath, quarantinePath });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        continue;
      }
      await restoreQuarantinedMediaFiles(staged);
      throw error;
    }
  }
  return staged;
}

/**
 * Rollback : restaure au mieux les fichiers mis en quarantaine vers leur nom
 * d'origine (jusqu'à 3 tentatives par fichier). Tout résidu reste récupérable
 * par `recoverMediaArtifacts`.
 */
export async function restoreQuarantinedMediaFiles(
  staged: ReadonlyArray<StagedMediaDeletion>,
): Promise<void> {
  for (const item of [...staged].reverse()) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await rename(item.quarantinePath, item.originalPath);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") break;
      }
    }
  }
}

/**
 * Phase 3 post-commit : supprime définitivement les fichiers en quarantaine.
 * Ignore ENOENT et toute erreur transitoire de unlink (le prochain passage de
 * `recoverMediaArtifacts` les nettoiera puisque la ligne DB n'existe plus).
 */
export async function unlinkQuarantinedMediaFiles(
  staged: ReadonlyArray<StagedMediaDeletion>,
): Promise<void> {
  for (const item of staged) {
    try {
      await unlink(item.quarantinePath);
    } catch {
      // Déjà absent ou sera nettoyé au prochain passage de recoverMediaArtifacts.
    }
  }
}

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "application/pdf",
];

const MAX_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

function assertValidMediaInput(input: MediaInput): void {
  if (!input.filename || input.filename.trim().length === 0) {
    throw new ValidationError("filename est requis.");
  }
  if (!input.originalName || input.originalName.trim().length === 0) {
    throw new ValidationError("originalName est requis.");
  }
  if (!ALLOWED_MIME_TYPES.includes(input.mimeType)) {
    throw new ValidationError(
      `mimeType non supporté : ${input.mimeType}. Types acceptés : ${ALLOWED_MIME_TYPES.join(", ")}`,
    );
  }
  if (input.size <= 0 || input.size > MAX_SIZE_BYTES) {
    throw new ValidationError(`size invalide : ${input.size} (max ${MAX_SIZE_BYTES} octets).`);
  }
  if (input.personId == null && input.eventId == null) {
    throw new ValidationError("Un média doit être associé à une Person ou un Event.");
  }
  if (input.visibility != null && !["public", "family", "private"].includes(input.visibility)) {
    throw new ValidationError(`visibility invalide : ${input.visibility}`);
  }
}

function toMedia(row: typeof media.$inferSelect): Media {
  return {
    id: row.id,
    personId: row.personId ?? null,
    eventId: row.eventId ?? null,
    filename: row.filename,
    originalName: row.originalName,
    mimeType: row.mimeType,
    size: row.size,
    createdAt: row.createdAt,
    visibility: row.visibility,
  };
}

export async function createMedia(db: Database, input: MediaInput): Promise<Media> {
  assertValidMediaInput(input);
  const [row] = await db
    .insert(media)
    .values({
      personId: input.personId ?? null,
      eventId: input.eventId ?? null,
      filename: input.filename,
      originalName: input.originalName,
      mimeType: input.mimeType,
      size: input.size,
      createdAt: new Date().toISOString(),
      visibility: input.visibility ?? null,
    })
    .returning();
  return toMedia(row);
}

export async function getMediaById(db: Database, id: number): Promise<Media> {
  const [row] = await db.select().from(media).where(eq(media.id, id));
  if (!row) {
    throw new NotFoundError("Media", id);
  }
  return toMedia(row);
}

function toPerson(row: typeof person.$inferSelect): Person {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    birthName: row.birthName,
    birthDate: row.birthDate,
    deathDate: row.deathDate,
    gender: row.gender,
    livingStatus: row.livingStatus,
    visibility: row.visibility,
  };
}

export async function getMediaByFilename(db: Database, filename: string): Promise<Media> {
  const [row] = await db.select().from(media).where(eq(media.filename, filename));
  if (!row) throw new NotFoundError("Media", filename);
  return toMedia(row);
}

/**
 * Resolves media visibility using direct indexed point queries on `media`,
 * `person`, `event`, and `union_partner` instead of a full-database
 * `privacyView()` scan. Enforces exact `strictestVisibility` inheritance.
 */
export async function getVisibleMediaByFilename(
  db: Database,
  filename: string,
  audience: Visibility = "public",
  options: LivingPolicyOptions = {},
): Promise<Media> {
  const [row] = await db.select().from(media).where(eq(media.filename, filename));
  if (!row) throw new NotFoundError("Media", filename);

  const linked: Visibility[] = [];
  if (row.personId != null) {
    const [personRow] = await db.select().from(person).where(eq(person.id, row.personId));
    if (personRow) {
      linked.push(effectiveVisibility(toPerson(personRow), options));
    }
  }
  if (row.eventId != null) {
    const [eventRow] = await db.select().from(event).where(eq(event.id, row.eventId));
    if (eventRow) {
      const linkedPersonIds = new Set<number>([eventRow.personId]);
      if (eventRow.unionId != null) {
        const partners = await db
          .select({ personId: unionPartner.personId })
          .from(unionPartner)
          .where(eq(unionPartner.unionId, eventRow.unionId));
        for (const partner of partners) {
          linkedPersonIds.add(partner.personId);
        }
      }
      const personRows = await db
        .select()
        .from(person)
        .where(inArray(person.id, [...linkedPersonIds]));
      const eventPersonVisibilities = personRows.map((p) => effectiveVisibility(toPerson(p), options));
      linked.push(
        eventPersonVisibilities.length === 0
          ? "private"
          : strictestVisibility([eventRow.visibility ?? "public", ...eventPersonVisibilities]),
      );
    }
  }

  if (linked.length === 0) throw new NotFoundError("Media", filename);
  const required = strictestVisibility([row.visibility ?? "public", ...linked]);
  if (!isVisibleToAudience(required, audience)) {
    throw new NotFoundError("Media", filename);
  }
  return toMedia(row);
}

export async function listMediaByPerson(db: Database, personId: number): Promise<Media[]> {
  const rows = await db.select().from(media).where(eq(media.personId, personId));
  return rows.map(toMedia);
}

export async function listMediaByEvent(db: Database, eventId: number): Promise<Media[]> {
  const rows = await db.select().from(media).where(eq(media.eventId, eventId));
  return rows.map(toMedia);
}

export async function listAllMedia(db: Database): Promise<Media[]> {
  return (await db.select().from(media)).map(toMedia);
}

export async function deleteMedia(db: Database, id: number): Promise<void> {
  await getMediaById(db, id);
  await db.delete(media).where(eq(media.id, id));
}
