/**
 * Opérations CRUD pures pour l'entité Union (couple), incluant la
 * gestion de la table de jonction `union_partner` (personnes liées).
 */
import { eq, inArray } from "drizzle-orm";
import { unions, unionPartner, person, type Database } from "@testvibe/db";
import type { Union, UnionInput } from "./types.js";
import { NotFoundError, ValidationError } from "./errors.js";
import { normalizePlace, assertValidCoordinates } from "./geo.js";
import { runTransaction } from "./transaction.js";
import { isChronologicalFamilyDatePair, parseFamilyDateInput } from "./family-date-input.js";

function normalizeDateField(value: string | null | undefined, fieldName: string): string | null {
  const parsed = parseFamilyDateInput(value);
  if (!parsed.ok) {
    throw new ValidationError(`${fieldName} invalide : ${value}`);
  }
  return parsed.value;
}

async function assertPersonsExist(db: Database, personIds: number[]): Promise<void> {
  const uniqueIds = [...new Set(personIds)];
  const existingIds = new Set<number>();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const rows = await db
      .select({ id: person.id })
      .from(person)
      .where(inArray(person.id, chunk));
    for (const row of rows) {
      existingIds.add(row.id);
    }
  }
  for (const id of personIds) {
    if (!existingIds.has(id)) {
      throw new ValidationError(`personIds fait référence à une Person inexistante : ${id}`);
    }
  }
}

function normalizeAndAssertValidUnionInput(input: UnionInput): {
  startDate: string | null;
  endDate: string | null;
} {
  if (!Array.isArray(input.personIds) || input.personIds.length === 0) {
    throw new ValidationError("Une Union doit référencer au moins une Person (personIds).");
  }
  if (new Set(input.personIds).size !== input.personIds.length) {
    throw new ValidationError("personIds contient des doublons.");
  }
  const startDate = normalizeDateField(input.startDate, "startDate");
  const endDate = normalizeDateField(input.endDate, "endDate");
  if (input.type != null && !["mariage", "pacs", "libre"].includes(input.type)) {
    throw new ValidationError(`type d'union invalide : ${input.type}`);
  }
  assertValidCoordinates(input.latitude, input.longitude);
  if (input.latitude != null && !input.place?.trim()) {
    throw new ValidationError("place est requis lorsque des coordonnées sont renseignées.");
  }
  if (!isChronologicalFamilyDatePair(startDate, endDate)) {
    throw new ValidationError("endDate ne peut pas être antérieure à startDate.");
  }
  return { startDate, endDate };
}

async function loadUnion(db: Database, id: number): Promise<Union> {
  const [row] = await db.select().from(unions).where(eq(unions.id, id));
  if (!row) {
    throw new NotFoundError("Union", id);
  }
  const partners = await db
    .select()
    .from(unionPartner)
    .where(eq(unionPartner.unionId, id));
  return {
    id: row.id,
    type: row.type,
    startDate: row.startDate,
    endDate: row.endDate,
    place: row.place,
    latitude: row.latitude,
    longitude: row.longitude,
    personIds: partners.map((p) => p.personId),
  };
}

/** Internal transaction-aware primitive used by composite operations. */
export async function createUnionInTransaction(db: Database, input: UnionInput): Promise<Union> {
  const { startDate, endDate } = normalizeAndAssertValidUnionInput(input);
  await assertPersonsExist(db, input.personIds);
  const [row] = await db.insert(unions).values({
    type: input.type ?? "libre",
    startDate,
    endDate,
    place: normalizePlace(input.place),
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
  }).returning();
  await db.insert(unionPartner).values(
    input.personIds.map((personId) => ({ unionId: row.id, personId })),
  );
  return loadUnion(db, row.id);
}

export async function createUnion(db: Database, input: UnionInput): Promise<Union> {
  return runTransaction(db, (transactionalDb) => createUnionInTransaction(transactionalDb, input));
}

export async function getUnionById(db: Database, id: number): Promise<Union> {
  return loadUnion(db, id);
}

export async function listUnions(db: Database): Promise<Union[]> {
  const unionRows = await db.select().from(unions);
  if (unionRows.length === 0) return [];
  const partnerRows = await db.select().from(unionPartner);
  const partnersByUnion = new Map<number, number[]>();
  for (const partner of partnerRows) {
    const list = partnersByUnion.get(partner.unionId);
    if (list) {
      list.push(partner.personId);
    } else {
      partnersByUnion.set(partner.unionId, [partner.personId]);
    }
  }
  return unionRows.map((row) => ({
    id: row.id,
    type: row.type,
    startDate: row.startDate,
    endDate: row.endDate,
    place: row.place,
    latitude: row.latitude,
    longitude: row.longitude,
    personIds: partnersByUnion.get(row.id) ?? [],
  }));
}

export async function updateUnion(
  db: Database,
  id: number,
  input: Partial<UnionInput>,
): Promise<Union> {
  return runTransaction(db, async (transactionalDb) => {
    const existing = await loadUnion(transactionalDb, id);
    const merged: UnionInput = {
    type: input.type !== undefined ? input.type : existing.type,
    startDate: input.startDate !== undefined ? input.startDate : existing.startDate,
    endDate: input.endDate !== undefined ? input.endDate : existing.endDate,
    place: input.place !== undefined ? input.place : existing.place,
    latitude: input.latitude !== undefined ? input.latitude : existing.latitude,
    longitude: input.longitude !== undefined ? input.longitude : existing.longitude,
    personIds: input.personIds ?? existing.personIds,
    };
    const { startDate, endDate } = normalizeAndAssertValidUnionInput(merged);
    await assertPersonsExist(transactionalDb, merged.personIds);

    await transactionalDb
    .update(unions)
    .set({
      type: merged.type ?? "libre",
      startDate,
      endDate,
      place: normalizePlace(merged.place),
      latitude: merged.latitude ?? null,
      longitude: merged.longitude ?? null,
    })
    .where(eq(unions.id, id));

  if (input.personIds !== undefined) {
      await transactionalDb.delete(unionPartner).where(eq(unionPartner.unionId, id));
      await transactionalDb.insert(unionPartner).values(
        merged.personIds.map((personId) => ({ unionId: id, personId })),
      );
    }

    return loadUnion(transactionalDb, id);
  });
}

export async function deleteUnion(db: Database, id: number): Promise<void> {
  await loadUnion(db, id); // lève NotFoundError si absent
  await db.delete(unionPartner).where(eq(unionPartner.unionId, id));
  await db.delete(unions).where(eq(unions.id, id));
}
