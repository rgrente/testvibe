/**
 * Opérations CRUD pures pour l'entité Person.
 * Aucune dépendance à Next.js/apps-web : uniquement Drizzle via
 * `@testvibe/db` (type `Database`).
 */
import { eq, inArray, or } from "drizzle-orm";
import { person, event, filiation, media, unionPartner, unions, type Database } from "@testvibe/db";
import type { Person, PersonInput, EventType } from "./types.js";
import { NotFoundError, ValidationError } from "./errors.js";
import { runTransaction } from "./transaction.js";
import { isChronologicalFamilyDatePair, parseFamilyDateInput } from "./family-date-input.js";
import {
  quarantineMediaFiles,
  restoreQuarantinedMediaFiles,
  unlinkQuarantinedMediaFiles,
  type DeleteMediaFilesOptions,
} from "./media.js";

function normalizeDateField(value: string | null | undefined, fieldName: string): string | null {
  const parsed = parseFamilyDateInput(value);
  if (!parsed.ok) {
    throw new ValidationError(`${fieldName} invalide : ${value}`);
  }
  return parsed.value;
}

function normalizeAndAssertValidPersonInput(input: PersonInput): {
  birthDate: string | null;
  deathDate: string | null;
} {
  if (!input.firstName || input.firstName.trim().length === 0) {
    throw new ValidationError("Le prénom (firstName) est requis.");
  }
  if (!input.lastName || input.lastName.trim().length === 0) {
    throw new ValidationError("Le nom (lastName) est requis.");
  }
  const birthDate = normalizeDateField(input.birthDate, "birthDate");
  const deathDate = normalizeDateField(input.deathDate, "deathDate");
  if (!isChronologicalFamilyDatePair(birthDate, deathDate)) {
    throw new ValidationError("deathDate ne peut pas être antérieure à birthDate.");
  }
  if (input.livingStatus != null && !["living", "deceased"].includes(input.livingStatus)) {
    throw new ValidationError(`livingStatus invalide : ${input.livingStatus}`);
  }
  if (input.visibility != null && !["public", "family", "private"].includes(input.visibility)) {
    throw new ValidationError(`visibility invalide : ${input.visibility}`);
  }
  return { birthDate, deathDate };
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

/**
 * Synchronisation naissance/décès (choix d'architecture : vit dans person.ts,
 * car il est déclenché à la création/maJ d'une Person — la source canonique de
 * la date — et non dans event.ts, pour éviter tout doublon manuel).
 *
 * Garantit pour chaque `birthDate`/`deathDate` présent exactement UN événement
 * `naissance`/`décès` rangé `event` pour cette Person (idempotent) :
 * - aucun événement du type → création avec `eventDate` = date de la Person ;
 * - événement existant → mise à jour de sa date si écart (la date affichée de
 *   l'événement suit toujours la source canonique Person) ;
 * - jamais de doublon par (person, type), même si un événement manuel du même
 *   type existait déjà.
 * Une Person sans date ⇒ aucun événement auto. Aucune suppression automatique :
 * un événement préexistant (avec un lieu saisi en admin) reste intact.
 */
export async function syncBiographicalEvents(
  db: Database,
  personId: number,
  birthDate: string | null,
  deathDate: string | null,
  options?: { clearedTypes?: ReadonlySet<"naissance" | "décès"> },
): Promise<void> {
  const typed: Array<{ type: "naissance" | "décès"; date: string | null }> = [
    { type: "naissance", date: birthDate },
    { type: "décès", date: deathDate },
  ];

  const existingRows = await db.select().from(event).where(eq(event.personId, personId));
  const byType = new Map<EventType, (typeof event.$inferSelect)[]>();
  for (const row of existingRows) {
    const type = row.type as EventType;
    const arr = byType.get(type) ?? [];
    arr.push(row);
    byType.set(type, arr);
  }

  for (const { type, date } of typed) {
    const matches = byType.get(type) ?? [];
    if (!date) {
      if (!options?.clearedTypes?.has(type)) continue;
      for (const row of matches) {
        const attachedMedia = await db
          .select({ id: media.id })
          .from(media)
          .where(eq(media.eventId, row.id))
          .limit(1);
        const isUnenrichedStub =
          !row.place &&
          !row.description &&
          !row.label &&
          row.unionId == null &&
          row.latitude == null &&
          row.longitude == null &&
          attachedMedia.length === 0;
        if (isUnenrichedStub) {
          await db.delete(event).where(eq(event.id, row.id));
        } else if (row.eventDate !== null) {
          await db.update(event).set({ eventDate: null }).where(eq(event.id, row.id));
        }
      }
      continue;
    }
    if (matches.length === 0) {
      await db.insert(event).values({
        personId,
        type,
        label: null,
        eventDate: date,
        description: null,
        unionId: null,
        place: null,
        latitude: null,
        longitude: null,
      });
    } else if (matches[0].eventDate !== date) {
      await db.update(event).set({ eventDate: date }).where(eq(event.id, matches[0].id));
    }
  }
}

/** Internal transaction-aware primitive used by composite operations. */
export async function createPersonInTransaction(db: Database, input: PersonInput): Promise<Person> {
  const { birthDate, deathDate } = normalizeAndAssertValidPersonInput(input);
  const [row] = await db
    .insert(person)
    .values({
      firstName: input.firstName,
      lastName: input.lastName,
      birthName: input.birthName?.trim() || null,
      birthDate,
      deathDate,
      gender: input.gender ?? null,
      livingStatus: input.livingStatus ?? null,
      visibility: input.visibility === undefined ? "public" : input.visibility,
    })
    .returning();
  await syncBiographicalEvents(db, row.id, birthDate, deathDate);
  return toPerson(row);
}

export async function createPerson(db: Database, input: PersonInput): Promise<Person> {
  return runTransaction(db, (transactionalDb) => createPersonInTransaction(transactionalDb, input));
}

export async function getPersonById(db: Database, id: number): Promise<Person> {
  const [row] = await db.select().from(person).where(eq(person.id, id));
  if (!row) {
    throw new NotFoundError("Person", id);
  }
  return toPerson(row);
}

export async function listPersons(db: Database): Promise<Person[]> {
  const rows = await db.select().from(person);
  return rows.map(toPerson);
}

export async function updatePerson(
  db: Database,
  id: number,
  input: Partial<PersonInput>,
): Promise<Person> {
  return runTransaction(db, async (transactionalDb) => {
    const existing = await getPersonById(transactionalDb, id);
    const merged: PersonInput = {
      firstName: input.firstName ?? existing.firstName,
      lastName: input.lastName ?? existing.lastName,
      birthName: input.birthName !== undefined ? input.birthName?.trim() || null : existing.birthName,
      birthDate: input.birthDate !== undefined ? input.birthDate : existing.birthDate,
      deathDate: input.deathDate !== undefined ? input.deathDate : existing.deathDate,
      gender: input.gender !== undefined ? input.gender : existing.gender,
      livingStatus: input.livingStatus !== undefined ? input.livingStatus : existing.livingStatus,
      visibility: input.visibility !== undefined ? input.visibility : existing.visibility,
    };
    const { birthDate, deathDate } = normalizeAndAssertValidPersonInput(merged);
    const clearedTypes = new Set<"naissance" | "décès">();
    if (existing.birthDate !== null && birthDate === null) clearedTypes.add("naissance");
    if (existing.deathDate !== null && deathDate === null) clearedTypes.add("décès");

    const [row] = await transactionalDb.update(person).set({
      firstName: merged.firstName,
      lastName: merged.lastName,
      birthName: merged.birthName?.trim() || null,
      birthDate,
      deathDate,
      gender: merged.gender ?? null,
      livingStatus: merged.livingStatus ?? null,
      visibility: merged.visibility ?? null,
    }).where(eq(person.id, id)).returning();
    await syncBiographicalEvents(transactionalDb, row.id, birthDate, deathDate, { clearedTypes });
    return toPerson(row);
  });
}

export async function deletePerson(
  db: Database,
  id: number,
  options?: DeleteMediaFilesOptions,
): Promise<void> {
  await getPersonById(db, id); // lève NotFoundError si absent

  const personEvents = await db
    .select({ id: event.id })
    .from(event)
    .where(eq(event.personId, id));
  const preEventIds = personEvents.map((row) => row.id);
  const mediaRows = await db
    .select({ id: media.id, filename: media.filename })
    .from(media)
    .where(
      preEventIds.length > 0
        ? or(eq(media.personId, id), inArray(media.eventId, preEventIds))
        : eq(media.personId, id),
    );

  const staged = await quarantineMediaFiles(mediaRows, options?.uploadDir);
  try {
    await runTransaction(db, async (tx) => {
      const txEvents = await tx
        .select({ id: event.id })
        .from(event)
        .where(eq(event.personId, id));
      const txEventIds = txEvents.map((row) => row.id);

      await tx.delete(media).where(eq(media.personId, id));
      if (txEventIds.length > 0) {
        await tx.delete(media).where(inArray(media.eventId, txEventIds));
      }
      await tx.delete(event).where(eq(event.personId, id));
      await tx.delete(filiation).where(or(eq(filiation.parentId, id), eq(filiation.childId, id)));
      await tx.delete(unionPartner).where(eq(unionPartner.personId, id));

      const allUnions = await tx.select({ id: unions.id }).from(unions);
      const remainingPartners = await tx.select({ unionId: unionPartner.unionId }).from(unionPartner);
      const occupiedUnionIds = new Set(remainingPartners.map((row) => row.unionId));
      const orphanUnionIds = allUnions
        .map((row) => row.id)
        .filter((unionId) => !occupiedUnionIds.has(unionId));
      if (orphanUnionIds.length > 0) {
        await tx.update(event).set({ unionId: null }).where(inArray(event.unionId, orphanUnionIds));
        await tx.delete(unions).where(inArray(unions.id, orphanUnionIds));
      }

      await tx.delete(person).where(eq(person.id, id));
    });
  } catch (error) {
    await restoreQuarantinedMediaFiles(staged);
    throw error;
  }

  await unlinkQuarantinedMediaFiles(staged);
}
