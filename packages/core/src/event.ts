/**
 * Opérations CRUD pour l'entité Event (événements biographiques).
 * Liés à une Person (obligatoire) et optionnellement à une Union.
 */
import { eq } from "drizzle-orm";
import { event, media, type Database } from "@testvibe/db";
import type { Event, EventInput, FamilyTimelineItem } from "./types.js";
import { NotFoundError, ValidationError } from "./errors.js";
import { listPersons } from "./person.js";
import { normalizePlace, assertValidCoordinates } from "./geo.js";
import { listCanonicalFamilyFacts } from "./projection.js";
import { familyDateInputInterval, parseFamilyDateInput } from "./family-date-input.js";
import {
  quarantineMediaFiles,
  restoreQuarantinedMediaFiles,
  unlinkQuarantinedMediaFiles,
  type DeleteMediaFilesOptions,
} from "./media.js";
import { runTransaction } from "./transaction.js";

function normalizeAndAssertValidEventInput(input: EventInput): { eventDate: string | null } {
  if (!input.personId || input.personId <= 0) {
    throw new ValidationError("personId est requis et doit être > 0.");
  }
  const validTypes = ["naissance", "décès", "mariage", "résidence", "libre"] as const;
  if (!validTypes.includes(input.type as (typeof validTypes)[number])) {
    throw new ValidationError(`type invalide : ${input.type}`);
  }
  const parsedDate = parseFamilyDateInput(input.eventDate);
  if (!parsedDate.ok) {
    throw new ValidationError(`eventDate invalide : ${input.eventDate}`);
  }
  assertValidCoordinates(input.latitude, input.longitude);
  if (input.latitude != null && !input.place?.trim()) {
    throw new ValidationError("place est requis lorsque des coordonnées sont renseignées.");
  }
  if (input.visibility != null && !["public", "family", "private"].includes(input.visibility)) {
    throw new ValidationError(`visibility invalide : ${input.visibility}`);
  }
  return { eventDate: parsedDate.value };
}

function toEvent(row: typeof event.$inferSelect): Event {
  return {
    id: row.id,
    personId: row.personId,
    unionId: row.unionId ?? null,
    type: row.type as Event["type"],
    label: row.label ?? null,
    eventDate: row.eventDate ?? null,
    description: row.description ?? null,
    place: row.place ?? null,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    visibility: row.visibility,
  };
}

export async function createEvent(db: Database, input: EventInput): Promise<Event> {
  const { eventDate } = normalizeAndAssertValidEventInput(input);
  const [row] = await db
    .insert(event)
    .values({
      personId: input.personId,
      unionId: input.unionId ?? null,
      type: input.type,
      label: input.label ?? null,
      eventDate,
      description: input.description ?? null,
      place: normalizePlace(input.place),
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      visibility: input.visibility ?? null,
    })
    .returning();
  return toEvent(row);
}

export async function getEventById(db: Database, id: number): Promise<Event> {
  const [row] = await db.select().from(event).where(eq(event.id, id));
  if (!row) {
    throw new NotFoundError("Event", id);
  }
  return toEvent(row);
}

export async function listEventsByPerson(db: Database, personId: number): Promise<Event[]> {
  const rows = await db.select().from(event).where(eq(event.personId, personId));
  // Sort chronologically (nulls last)
  rows.sort((a, b) => {
    const da = familyDateInputInterval(a.eventDate)?.start ?? Infinity;
    const db2 = familyDateInputInterval(b.eventDate)?.start ?? Infinity;
    return da - db2;
  });
  return rows.map(toEvent);
}

export async function listAllEvents(db: Database): Promise<Event[]> {
  const rows = await db.select().from(event);
  return rows.map(toEvent);
}

/**
 * Charge les événements ainsi que les dates de naissance et de décès portées
 * par les personnes, puis les trie chronologiquement. Un événement métier déjà
 * présent pour le même fait biographique n'est pas dupliqué, quelle que soit
 * la précision de sa date ; la date portée par Person reste la référence affichée.
 * Les dates absentes ou inexploitables restent présentes à la fin de la liste.
 */
export async function listFamilyTimeline(db: Database): Promise<FamilyTimelineItem[]> {
  const [facts, persons] = await Promise.all([listCanonicalFamilyFacts(db), listPersons(db)]);
  const personsById = new Map(persons.map((person) => [person.id, person]));
  return facts.flatMap((fact) => fact.personIds.flatMap((personId) => {
    const person = personsById.get(personId);
    if (!person) return [];
    return [{
      key: fact.identity,
      event: {
        type: fact.category,
        label: fact.label,
        eventDate: fact.date,
        description: fact.description,
      },
      person,
    }];
  }));
}

export async function updateEvent(
  db: Database,
  id: number,
  input: Partial<EventInput>,
): Promise<Event> {
  const existing = await getEventById(db, id);
  const merged: EventInput = {
    personId: input.personId ?? existing.personId,
    unionId: input.unionId !== undefined ? input.unionId : existing.unionId,
    type: input.type ?? existing.type,
    label: input.label !== undefined ? input.label : existing.label,
    eventDate: input.eventDate !== undefined ? input.eventDate : existing.eventDate,
    description: input.description !== undefined ? input.description : existing.description,
    place: input.place !== undefined ? normalizePlace(input.place) : existing.place,
    latitude: input.latitude !== undefined ? input.latitude : existing.latitude,
    longitude: input.longitude !== undefined ? input.longitude : existing.longitude,
    visibility: input.visibility !== undefined ? input.visibility : existing.visibility,
  };
  const { eventDate } = normalizeAndAssertValidEventInput(merged);
  const [row] = await db
    .update(event)
    .set({
      personId: merged.personId,
      unionId: merged.unionId ?? null,
      type: merged.type,
      label: merged.label ?? null,
      eventDate,
      description: merged.description ?? null,
      place: merged.place ?? null,
      latitude: merged.latitude ?? null,
      longitude: merged.longitude ?? null,
      visibility: merged.visibility ?? null,
    })
    .where(eq(event.id, id))
    .returning();
  return toEvent(row);
}

export async function deleteEvent(
  db: Database,
  id: number,
  options?: DeleteMediaFilesOptions,
): Promise<void> {
  await getEventById(db, id);
  const mediaRows = await db
    .select({ id: media.id, filename: media.filename })
    .from(media)
    .where(eq(media.eventId, id));

  const staged = await quarantineMediaFiles(mediaRows, options?.uploadDir);
  try {
    await runTransaction(db, async (tx) => {
      await tx.delete(media).where(eq(media.eventId, id));
      await tx.delete(event).where(eq(event.id, id));
    });
  } catch (error) {
    await restoreQuarantinedMediaFiles(staged);
    throw error;
  }

  await unlinkQuarantinedMediaFiles(staged);
}

/**
 * Retourne les événements géolocalisés (avec latitude ET longitude) destinés
 * à la carte publique. Conserve uniquement les événements ayant à la fois des
 * coordonnées et un lieu.
 */
export async function listMapLocations(
  db: Database,
  persons?: import("./types.js").Person[],
): Promise<{ event: Event; person: import("./types.js").Person }[]> {
  const [allPersons, allEvents] = await Promise.all([
    persons ?? listPersons(db),
    listAllEvents(db),
  ]);
  const personsById = new Map(allPersons.map((p) => [p.id, p]));
  return allEvents
    .filter((ev) => {
      // Doit avoir des coordonnées
      if (ev.latitude == null || ev.longitude == null) return false;
      // Doit avoir une place
      if (!ev.place) return false;
      return true;
    })
    .map((ev) => {
      const person = personsById.get(ev.personId)!;
      return { event: ev, person };
    });
}
