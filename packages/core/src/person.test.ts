import { describe, it, expect, beforeEach } from "vitest";
import { mkdtemp, rm, writeFile, access, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "@testvibe/db";
import { unions, unionPartner } from "@testvibe/db";
import { createTestDb, genealogyState } from "./test-utils.js";
import { createPerson, getPersonById, listPersons, updatePerson, deletePerson } from "./person.js";
import { createEvent, listEventsByPerson, getEventById } from "./event.js";
import { createMedia, listMediaByPerson, listMediaByEvent } from "./media.js";
import { createUnion, getUnionById } from "./union.js";
import { listCanonicalFamilyFacts } from "./projection.js";
import { NotFoundError, ValidationError } from "./errors.js";
import { eq, sql } from "drizzle-orm";

describe("Person CRUD", () => {
  let db: Database;

  beforeEach(async () => {
    db = await createTestDb();
  });

  it("crée une Person nominale et la relit par id", async () => {
    const created = await createPerson(db, {
      firstName: "Ada",
      lastName: "Lovelace",
      birthDate: "1815-12-10",
    });
    expect(created.id).toBeGreaterThan(0);
    expect(created.firstName).toBe("Ada");
    expect(created.deathDate).toBeNull();

    const fetched = await getPersonById(db, created.id);
    expect(fetched).toEqual(created);
  });

  it("liste toutes les Person créées", async () => {
    await createPerson(db, { firstName: "Ada", lastName: "Lovelace" });
    await createPerson(db, { firstName: "Alan", lastName: "Turing" });
    const all = await listPersons(db);
    expect(all).toHaveLength(2);
    expect(all.map((p) => p.firstName).sort()).toEqual(["Ada", "Alan"]);
  });

  it("met à jour une Person existante (mise à jour partielle)", async () => {
    const created = await createPerson(db, { firstName: "Ada", lastName: "Lovelace" });
    const updated = await updatePerson(db, created.id, { deathDate: "1852-11-27" });
    expect(updated.deathDate).toBe("1852-11-27");
    expect(updated.firstName).toBe("Ada"); // inchangé
  });

  it("persiste puis efface un nom de naissance optionnel", async () => {
    const created = await createPerson(db, {
      firstName: "Simone",
      lastName: "Signoret",
      birthName: "Kaminker",
    });
    expect(created.birthName).toBe("Kaminker");
    expect((await getPersonById(db, created.id)).birthName).toBe("Kaminker");
    expect((await updatePerson(db, created.id, { birthName: null })).birthName).toBeNull();
  });

  it("normalise un nom de naissance vide en valeur absente", async () => {
    const created = await createPerson(db, {
      firstName: "Marie",
      lastName: "Curie",
      birthName: "   ",
    });
    expect(created.birthName).toBeNull();
  });

  it("persiste et valide le statut de vie et la visibilité", async () => {
    const created = await createPerson(db, {
      firstName: "Marie",
      lastName: "Curie",
      livingStatus: "deceased",
      visibility: "private",
    });
    expect(created).toMatchObject({ livingStatus: "deceased", visibility: "private" });
    await expect(createPerson(db, {
      firstName: "Valeur",
      lastName: "Invalide",
      livingStatus: "unknown" as never,
    })).rejects.toBeInstanceOf(ValidationError);
    await expect(updatePerson(db, created.id, { visibility: "shared" as never }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("rend publique par défaut une Person sans visibilité explicite et préserve null explicite", async () => {
    const created = await createPerson(db, { firstName: "Publique", lastName: "Défaut" });
    expect(created.visibility).toBe("public");
    const automatic = await createPerson(db, { firstName: "Auto", lastName: "Null", visibility: null });
    expect(automatic.visibility).toBeNull();
  });

  it("supprime une Person existante", async () => {
    const created = await createPerson(db, { firstName: "Ada", lastName: "Lovelace" });
    await deletePerson(db, created.id);
    await expect(getPersonById(db, created.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejette la lecture d'une Person inexistante (NotFoundError)", async () => {
    await expect(getPersonById(db, 9999)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejette la création sans firstName (ValidationError)", async () => {
    await expect(
      createPerson(db, { firstName: "", lastName: "Lovelace" }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejette une deathDate antérieure à birthDate (ValidationError)", async () => {
    await expect(
      createPerson(db, {
        firstName: "Ada",
        lastName: "Lovelace",
        birthDate: "1900-01-01",
        deathDate: "1899-01-01",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("accepte et normalise les dates partielles et françaises, valide les intervalles intra-annuels et rejette les dates impossibles", async () => {
    const partial = await createPerson(db, {
      firstName: "Jean",
      lastName: "Partiel",
      birthDate: "1884",
      deathDate: "04/1956",
    });
    expect(partial.birthDate).toBe("1884");
    expect(partial.deathDate).toBe("1956-04");

    const sameYear = await createPerson(db, {
      firstName: "Léa",
      lastName: "MemeAnnee",
      birthDate: "1954",
      deathDate: "10/03/1954",
    });
    expect(sameYear.birthDate).toBe("1954");
    expect(sameYear.deathDate).toBe("1954-03-10");

    const leap = await createPerson(db, {
      firstName: "Luc",
      lastName: "Bissextile",
      birthDate: "2024-02-29",
    });
    expect(leap.birthDate).toBe("2024-02-29");

    for (const invalidDate of ["1956-13", "1956-04-31", "2023-02-29", "May 1990"]) {
      await expect(
        createPerson(db, { firstName: "Bad", lastName: "Date", birthDate: invalidDate }),
      ).rejects.toBeInstanceOf(ValidationError);
    }

    await expect(
      createPerson(db, {
        firstName: "Inversé",
        lastName: "Mois",
        birthDate: "1954-06",
        deathDate: "1954-05",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("Auto-sync naissance/décès (syncBiographicalEvents)", () => {
  let db: Database;

  beforeEach(async () => {
    db = await createTestDb();
  });

  it.each(["naissance", "décès"] as const)(
    "annule exactement la création si l'écriture de l'événement %s échoue",
    async (eventType) => {
    const before = await genealogyState(db);
    await db.run(sql.raw(`CREATE TRIGGER fail_person_event BEFORE INSERT ON event
      WHEN NEW.type = '${eventType}' BEGIN SELECT RAISE(FAIL, 'échec événement'); END`));
    await expect(createPerson(db, {
      firstName: "Atomic",
      lastName: "Create",
      birthDate: "2000-01-01",
      deathDate: "2020-01-01",
    })).rejects.toThrow();
    expect(await genealogyState(db)).toEqual(before);
    },
  );

  it.each(["naissance", "décès"] as const)(
    "annule exactement la mise à jour si l'écriture de l'événement %s échoue",
    async (eventType) => {
    const created = await createPerson(db, {
      firstName: "Atomic",
      lastName: "Update",
      birthDate: "2000-01-01",
      deathDate: "2020-01-01",
    });
    const before = await genealogyState(db);
    await db.run(sql.raw(`CREATE TRIGGER fail_person_event_update BEFORE UPDATE ON event
      WHEN NEW.type = '${eventType}' BEGIN SELECT RAISE(FAIL, 'échec événement'); END`));
    await expect(updatePerson(db, created.id, {
      birthDate: "2001-01-01",
      deathDate: "2021-01-01",
    })).rejects.toThrow();
    expect(await genealogyState(db)).toEqual(before);
    },
  );

  it("crée automatiquement un événement naissance et décès pour une Person datée", async () => {
    const person = await createPerson(db, {
      firstName: "Ada",
      lastName: "Lovelace",
      birthDate: "1815-12-10",
      deathDate: "1852-11-27",
    });

    const events = await listEventsByPerson(db, person.id);
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.type).sort()).toEqual(["décès", "naissance"]);
    const birth = events.find((e) => e.type === "naissance");
    const death = events.find((e) => e.type === "décès");
    expect(birth?.eventDate).toBe("1815-12-10");
    expect(death?.eventDate).toBe("1852-11-27");
  });

  it("ne crée aucun événement pour une Person sans date", async () => {
    const person = await createPerson(db, { firstName: "Diane", lastName: "X" });
    expect(await listEventsByPerson(db, person.id)).toHaveLength(0);
  });

  it("ne crée qu'un seul événement si une date seule est présente", async () => {
    const person = await createPerson(db, {
      firstName: "Alan",
      lastName: "Turing",
      birthDate: "1912-06-23",
    });
    const events = await listEventsByPerson(db, person.id);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("naissance");
  });

  it("synchronise la date de l'événement quand la Person est mise à jour (idempotent, sans doublon)", async () => {
    const person = await createPerson(db, {
      firstName: "Ada",
      lastName: "Lovelace",
      birthDate: "1815-12-10",
    });
    expect(await listEventsByPerson(db, person.id)).toHaveLength(1);

    // Mise à jour de la date de naissance → l'événement suit, sans doublon.
    await updatePerson(db, person.id, { birthDate: "1815-12-12" });
    const events = await listEventsByPerson(db, person.id);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("naissance");
    expect(events[0].eventDate).toBe("1815-12-12");
  });

  it("crée l'événement lorsqu'une date est ajoutée à une Person sans date", async () => {
    const person = await createPerson(db, { firstName: "Marie", lastName: "Curie" });
    expect(await listEventsByPerson(db, person.id)).toHaveLength(0);

    await updatePerson(db, person.id, { deathDate: "1934-07-04" });
    const events = await listEventsByPerson(db, person.id);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("décès");
    expect(events[0].eventDate).toBe("1934-07-04");
  });

  it("ne duplique pas quand un événement manuel du même type existe déjà", async () => {
    const person = await createPerson(db, { firstName: "Ada", lastName: "Lovelace" });
    // Un événement naissance manuel (saisi en admin) préexiste, sans date Person.
    await createEvent(db, { personId: person.id, type: "naissance", place: "Londres" });
    expect((await listEventsByPerson(db, person.id)).filter((e) => e.type === "naissance")).toHaveLength(1);

    // On renseigne ensuite la date de naissance : l'auto-sync doit mettre à jour
    // l'événement existant, jamais en créer un second.
    await updatePerson(db, person.id, { birthDate: "1815-12-10" });
    const naissances = (await listEventsByPerson(db, person.id)).filter(
      (e) => e.type === "naissance",
    );
    expect(naissances).toHaveLength(1);
    expect(naissances[0].eventDate).toBe("1815-12-10");
    expect(naissances[0].place).toBe("Londres"); // le lieu saisi est conservé
  });

  it("supprime un stub auto non enrichi lorsque birthDate est effacée à null", async () => {
    const person = await createPerson(db, {
      firstName: "Marie",
      lastName: "Effacée",
      birthDate: "1890",
    });
    expect(await listEventsByPerson(db, person.id)).toHaveLength(1);

    await updatePerson(db, person.id, { birthDate: null });
    expect(await listEventsByPerson(db, person.id)).toHaveLength(0);
    const facts = await listCanonicalFamilyFacts(db);
    expect(facts.filter((f) => f.personIds.includes(person.id))).toHaveLength(0);
  });

  it("efface eventDate sur un événement enrichi ou portant un média lors de la suppression de birthDate", async () => {
    const person = await createPerson(db, {
      firstName: "Claire",
      lastName: "Enrichie",
      birthDate: "1890",
      deathDate: "1960",
    });
    const events = await listEventsByPerson(db, person.id);
    const birthEvent = events.find((e) => e.type === "naissance")!;
    const deathEvent = events.find((e) => e.type === "décès")!;
    // Enrichit la naissance avec un lieu
    await db.update((await import("@testvibe/db")).event).set({ place: "Rennes" }).where(eq((await import("@testvibe/db")).event.id, birthEvent.id));
    // Attache un média au décès
    await createMedia(db, {
      eventId: deathEvent.id,
      filename: "deces.png",
      originalName: "deces.png",
      mimeType: "image/png",
      size: 42,
    });

    await updatePerson(db, person.id, { birthDate: null, deathDate: null });

    const updatedBirth = await getEventById(db, birthEvent.id);
    expect(updatedBirth.eventDate).toBeNull();
    expect(updatedBirth.place).toBe("Rennes");

    const updatedDeath = await getEventById(db, deathEvent.id);
    expect(updatedDeath.eventDate).toBeNull();
    expect(await listMediaByEvent(db, deathEvent.id)).toHaveLength(1);

    const facts = await listCanonicalFamilyFacts(db);
    const birthFact = facts.find((f) => f.identity === `person:${person.id}:naissance`);
    expect(birthFact?.date).toBeNull();
    expect(birthFact?.place).toBe("Rennes");
  });

  it("ne touche pas un événement manuel quand aucune date n'est effacée", async () => {
    const person = await createPerson(db, { firstName: "Paul", lastName: "SansDate" });
    await createEvent(db, { personId: person.id, type: "naissance", eventDate: "1920" });

    await updatePerson(db, person.id, { firstName: "Paul-Henri" });
    const events = await listEventsByPerson(db, person.id);
    expect(events).toHaveLength(1);
    expect(events[0].eventDate).toBe("1920");
  });
});

describe("deletePerson — purge physique médias & unions orphelines", () => {
  let db: Database;
  let uploadDir: string;

  beforeEach(async () => {
    db = await createTestDb();
    uploadDir = await mkdtemp(join(tmpdir(), "testvibe-person-media-"));
  });

  it("purge les fichiers directs et d'événements, tolère ENOENT et supprime uniquement les unions orphelines", async () => {
    try {
      const target = await createPerson(db, { firstName: "Alice", lastName: "Delete" });
      const survivor = await createPerson(db, { firstName: "Bob", lastName: "Keep" });
      const other = await createPerson(db, { firstName: "Eve", lastName: "Third" });

      const ev = await createEvent(db, { personId: target.id, type: "libre", label: "Doc" });
      const directFile = "direct-1.png";
      const eventFile = "event-1.png";
      const missingFile = "already-gone.png";
      await writeFile(join(uploadDir, directFile), "img-direct");
      await writeFile(join(uploadDir, eventFile), "img-event");

      await createMedia(db, {
        personId: target.id,
        filename: directFile,
        originalName: directFile,
        mimeType: "image/png",
        size: 10,
      });
      await createMedia(db, {
        eventId: ev.id,
        filename: eventFile,
        originalName: eventFile,
        mimeType: "image/png",
        size: 9,
      });
      await createMedia(db, {
        personId: target.id,
        filename: missingFile,
        originalName: missingFile,
        mimeType: "image/png",
        size: 5,
      });

      const soloUnion = await createUnion(db, { type: "libre", personIds: [target.id] });
      const sharedUnion = await createUnion(db, { type: "mariage", personIds: [target.id, survivor.id] });
      const thirdEvent = await createEvent(db, {
        personId: other.id,
        unionId: soloUnion.id,
        type: "libre",
        label: "Lien",
      });

      await deletePerson(db, target.id, { uploadDir });

      await expect(getPersonById(db, target.id)).rejects.toBeInstanceOf(NotFoundError);
      expect(await listMediaByPerson(db, target.id)).toHaveLength(0);
      expect(await listMediaByEvent(db, ev.id)).toHaveLength(0);
      expect(await readdir(uploadDir)).toEqual([]);

      await expect(getUnionById(db, soloUnion.id)).rejects.toBeInstanceOf(NotFoundError);
      expect((await getEventById(db, thirdEvent.id)).unionId).toBeNull();

      const remainingShared = await getUnionById(db, sharedUnion.id);
      expect(remainingShared.personIds).toEqual([survivor.id]);
      expect(await db.select().from(unions).where(eq(unions.id, sharedUnion.id))).toHaveLength(1);
      expect(await db.select().from(unionPartner).where(eq(unionPartner.unionId, sharedUnion.id))).toHaveLength(1);
    } finally {
      await rm(uploadDir, { recursive: true, force: true });
    }
  });

  it("restaure les fichiers en quarantaine si la transaction SQLite échoue", async () => {
    try {
      const target = await createPerson(db, { firstName: "Rollback", lastName: "Person" });
      const filename = "keep-on-fail.png";
      await writeFile(join(uploadDir, filename), "content");
      await createMedia(db, {
        personId: target.id,
        filename,
        originalName: filename,
        mimeType: "image/png",
        size: 7,
      });

      const before = await genealogyState(db);
      await db.run(sql.raw("CREATE TRIGGER fail_person_delete BEFORE DELETE ON person BEGIN SELECT RAISE(FAIL, 'boom'); END"));

      await expect(deletePerson(db, target.id, { uploadDir })).rejects.toThrow();

      await expect(access(join(uploadDir, filename))).resolves.toBeUndefined();
      expect(await readdir(uploadDir)).toEqual([filename]);
      expect(await genealogyState(db)).toEqual(before);
    } finally {
      await rm(uploadDir, { recursive: true, force: true });
    }
  });
});
