/**
 * Tests GEDCOM — import/export (Phase 4, tâche #23).
 *
 * Couvre :
 * 1. Import d'un fichier GEDCOM valide multi-générations
 * 2. Rejet d'un fichier GEDCOM malformé (aucune donnée partielle insérée)
 * 3. Aller-retour import→export→import sans perte de données clés
 */
import { describe, it, expect, beforeEach } from "vitest";
import type { Database } from "@testvibe/db";
import { createTestDb, genealogyState } from "./test-utils.js";
import { importGedcom, exportGedcom } from "./gedcom.js";
import { createPerson, listPersons } from "./person.js";
import { listUnions } from "./union.js";
import { listFiliations } from "./filiation.js";
import { listAllEvents, listFamilyTimeline } from "./event.js";
import { anniversariesForDate } from "./anniversary.js";
import { ValidationError } from "./errors.js";
import { sql } from "drizzle-orm";

// ─── Fixture GEDCOM multi-générations ────────────────────────────────────────
//
// Structure :
//   Henri MARTIN (I1) + Marie DUPONT (I2) → Louis MARTIN (I3)
//   Louis MARTIN (I3) + Jeanne BERNARD (I4) → Sophie MARTIN (I5)
//
// Soit 2 unions et 2 filiations (père → enfant dans chaque union),
// couvrant plusieurs générations.
const VALID_GEDCOM = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Henri /MARTIN/
1 SEX M
1 BIRT
2 DATE 15 MAR 1940
2 PLAC Paris, France
0 @I2@ INDI
1 NAME Marie /DUPONT/
1 NAME Marie /DURAND/
2 TYPE birth
1 SEX F
1 BIRT
2 DATE 20 JUN 1945
1 DEAT
2 DATE 10 NOV 2020
2 PLAC Lyon, France
1 EVEN
2 TYPE Déménagement
2 DATE 15 JAN 1970
2 PLAC Bordeaux, France
0 @I3@ INDI
1 NAME Louis /MARTIN/
1 SEX M
1 BIRT
2 DATE 5 APR 1968
0 @I4@ INDI
1 NAME Jeanne /BERNARD/
1 SEX F
1 BIRT
2 DATE 12 SEP 1970
0 @I5@ INDI
1 NAME Sophie /MARTIN/
1 SEX F
1 BIRT
2 DATE 22 JAN 1995
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 10 JUN 1965
2 PLAC Mairie de Paris
1 CHIL @I3@
0 @F2@ FAM
1 HUSB @I3@
1 WIFE @I4@
1 MARR
2 DATE 15 MAY 1992
1 CHIL @I5@
0 TRLR
`;

// GEDCOM malformé : record INDI sans tag NAME valide + FAM référençant un
// individu inexistant — les parseurs robustes doivent détecter l'incohérence.
const MALFORMED_GEDCOM = `0 HEAD
1 GEDC
THIS IS NOT VALID GEDCOM AT ALL
NO LEVEL NUMBERS HERE
&&&%%%
0 TRLR
`;

function genealogyGedcom(edges: Array<[string, string]>): string {
  const people = ["I1", "I2", "I3"].map((xref) =>
    `0 @${xref}@ INDI\n1 NAME ${xref} /TEST/`,
  );
  const families = edges.map(([parent, child], index) =>
    `0 @F${index + 1}@ FAM\n1 HUSB @${parent}@\n1 CHIL @${child}@`,
  );
  return ["0 HEAD", ...people, ...families, "0 TRLR", ""].join("\n");
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("importGedcom", () => {
  let db: Database;

  beforeEach(async () => {
    db = await createTestDb();
  });

  it("importe un fichier GEDCOM multi-générations et crée les Person/Union/Filiation", async () => {
    await importGedcom(db, VALID_GEDCOM);

    const persons = await listPersons(db);
    expect(persons).toHaveLength(5);

    // Vérifie noms et prénoms
    const names = persons.map((p) => `${p.firstName} ${p.lastName}`).sort();
    expect(names).toContain("Henri MARTIN");
    expect(names).toContain("Marie DUPONT");
    expect(names).toContain("Louis MARTIN");
    expect(names).toContain("Jeanne BERNARD");
    expect(names).toContain("Sophie MARTIN");

    // Vérifie dates de naissance
    const henri = persons.find((p) => p.firstName === "Henri");
    expect(henri?.birthDate).toBe("1940-03-15");
    const marie = persons.find((p) => p.firstName === "Marie");
    expect(marie?.deathDate).toBe("2020-11-10");

    // Vérifie genre
    expect(henri?.gender).toBe("M");
    expect(marie?.gender).toBe("F");
    expect(marie?.birthName).toBe("DURAND");
    expect(persons.every((person) => person.visibility === "public")).toBe(true);

    // Vérifie unions (2 familles)
    const unions = await listUnions(db);
    expect(unions).toHaveLength(2);

    // Vérifie filiations : I3 fils de I1 et I2, I5 fils de I3 et I4
    const filiations = await listFiliations(db);
    expect(filiations).toHaveLength(4); // 2 familles × 2 parents = 4 filiations

    const childIds = filiations.map((f) => f.childId);
    const louiPerson = persons.find((p) => p.firstName === "Louis")!;
    const sophiePerson = persons.find((p) => p.firstName === "Sophie")!;
    expect(childIds).toContain(louiPerson.id);
    expect(childIds).toContain(sophiePerson.id);
  });

  it("est atomique : aucune donnée insérée en cas de GEDCOM malformé", async () => {
    await expect(importGedcom(db, MALFORMED_GEDCOM)).rejects.toBeInstanceOf(ValidationError);

    // Aucune donnée partielle ne doit exister
    const persons = await listPersons(db);
    expect(persons).toHaveLength(0);
    const unions = await listUnions(db);
    expect(unions).toHaveLength(0);
    const filiations = await listFiliations(db);
    expect(filiations).toHaveLength(0);
  });

  it.each([
    ["auto-filiation", genealogyGedcom([["I1", "I1"]])],
    ["doublon de paire", genealogyGedcom([["I1", "I2"], ["I1", "I2"]])],
    ["cycle direct", genealogyGedcom([["I1", "I2"], ["I2", "I1"]])],
    ["cycle indirect", genealogyGedcom([["I1", "I2"], ["I2", "I3"], ["I3", "I1"]])],
    ["référence absente", genealogyGedcom([["I9", "I1"]])],
  ])("rejette %s sans modifier l'état initial", async (_name, gedcom) => {
    await createPerson(db, { firstName: "Existing", lastName: "Record" });
    const before = await genealogyState(db);
    await expect(importGedcom(db, gedcom)).rejects.toBeInstanceOf(ValidationError);
    expect(await genealogyState(db)).toEqual(before);
  });

  it.each([
    ["personne", "BEFORE INSERT ON person"],
    ["lieu d'événement", "BEFORE UPDATE ON event WHEN NEW.type = 'naissance'"],
    ["événement individuel", "BEFORE INSERT ON event WHEN NEW.type = 'libre'"],
    ["union", "BEFORE INSERT ON unions"],
    ["partenaires", "BEFORE INSERT ON union_partner"],
    ["événement familial", "BEFORE INSERT ON event WHEN NEW.type = 'mariage'"],
    ["filiation", "BEFORE INSERT ON filiation"],
  ])("annule exactement l'import à l'étape %s", async (_step, triggerBoundary) => {
    await createPerson(db, { firstName: "Existing", lastName: "Record" });
    const before = await genealogyState(db);
    await db.run(sql.raw(`CREATE TRIGGER fail_gedcom_step ${triggerBoundary}
      BEGIN SELECT RAISE(FAIL, 'échec GEDCOM injecté'); END`));

    await expect(importGedcom(db, VALID_GEDCOM)).rejects.toThrow();

    expect(await genealogyState(db)).toEqual(before);
  });

  it("preserve le libellé d'un EVEN porté par 2 TYPE, et retombe sur 1 EVEN sinon", async () => {
    // 2 TYPE doit primer sur une éventuelle valeur de 1 EVEN.
    const withType = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Henri /MARTIN/
1 SEX M
1 EVEN Fallback
2 TYPE Déménagement
2 PLAC Bordeaux, France
0 TRLR
`;
    await importGedcom(db, withType);
    let events = await listAllEvents(db);
    const typeEv = events.find((e) => e.type === "libre" && e.place === "Bordeaux, France");
    expect(typeEv?.label).toBe("Déménagement");

    // Sans 2 TYPE, la valeur portée par 1 EVEN sert de libellé (fallback).
    const withoutType = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I2@ INDI
1 NAME Marie /DUPONT/
1 SEX F
1 EVEN Voyage à Rome
2 PLAC Rome, Italie
0 TRLR
`;
    await importGedcom(db, withoutType);
    events = await listAllEvents(db);
    const fallbackEv = events.find((e) => e.type === "libre" && e.place === "Rome, Italie");
    expect(fallbackEv?.label).toBe("Voyage à Rome");
  });

  it("préserve la précision des dates partielles sans créer de faux anniversaire", async () => {
    const partialDates = `0 HEAD
0 @I1@ INDI
1 NAME Année /SEULE/
1 BIRT
2 DATE 1980
0 @I2@ INDI
1 NAME Mois /SEUL/
1 BIRT
2 DATE AUG 1990
1 EVEN
2 TYPE Voyage
2 DATE AUG 2010
2 PLAC Paris
0 TRLR
`;

    await importGedcom(db, partialDates);

    const persons = await listPersons(db);
    expect(persons.find((person) => person.firstName === "Année")?.birthDate).toBe("1980");
    expect(persons.find((person) => person.firstName === "Mois")?.birthDate).toBe("1990-08");
    expect((await listAllEvents(db)).find((event) => event.label === "Voyage")?.eventDate).toBe("2010-08");
    expect(anniversariesForDate(await listFamilyTimeline(db), "2026-08-01")).toEqual([]);

    const exported = await exportGedcom(db);
    expect(exported).toContain("2 DATE 1980");
    expect(exported.match(/2 DATE AUG 1990/g)).toHaveLength(1);
    expect(exported.match(/2 DATE AUG 2010/g)).toHaveLength(1);
  });

  it("préserve RESI comme résidence explicite à l'aller-retour", async () => {
    const residenceGedcom = `0 HEAD
0 @I1@ INDI
1 NAME Alice /MARTIN/
1 RESI
2 DATE MAR 2005
2 PLAC Lyon, France
0 TRLR
`;

    await importGedcom(db, residenceGedcom);
    expect(await listAllEvents(db)).toMatchObject([
      { type: "résidence", label: null, eventDate: "2005-03", place: "Lyon, France" },
    ]);

    const exported = await exportGedcom(db);
    expect(exported).toContain("1 RESI\n2 DATE MAR 2005\n2 PLAC Lyon, France");
    expect(exported).not.toContain("2 TYPE Résidence");

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    expect(await listAllEvents(db2)).toMatchObject([
      { type: "résidence", label: null, eventDate: "2005-03", place: "Lyon, France" },
    ]);
  });

  it("rejette un GEDCOM vide (sans individus ni familles)", async () => {
    const emptyGedcom = "0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 TRLR\n";
    await expect(importGedcom(db, emptyGedcom)).rejects.toBeInstanceOf(ValidationError);
    const persons = await listPersons(db);
    expect(persons).toHaveLength(0);
  });
});

describe("exportGedcom", () => {
  let db: Database;

  beforeEach(async () => {
    db = await createTestDb();
  });

  it("génère un fichier GEDCOM non vide après import", async () => {
    await importGedcom(db, VALID_GEDCOM);
    const ged = await exportGedcom(db);
    expect(ged).toContain("0 HEAD");
    expect(ged).toContain("0 TRLR");
    expect(ged).toContain("INDI");
    expect(ged).toContain("FAM");
    expect(ged).toContain("MARTIN");
    expect(ged).toContain("DUPONT");
    expect(ged).toContain("1 NAME Marie /DURAND/\n2 TYPE birth");
  });

  it("aller-retour import→export→import : pas de perte de données clés", async () => {
    // Import initial
    await importGedcom(db, VALID_GEDCOM);
    const personsAfterFirstImport = await listPersons(db);
    const unionsAfterFirstImport = await listUnions(db);
    const filiationsAfterFirstImport = await listFiliations(db);
    const moveAfterFirstImport = (await listAllEvents(db)).find(
      (event) => event.type === "libre" && event.place === "Bordeaux, France",
    );
    expect(moveAfterFirstImport).toMatchObject({
      label: "Déménagement",
      eventDate: "1970-01-15",
      place: "Bordeaux, France",
    });

    // Export
    const exported = await exportGedcom(db);
    expect(exported).toContain("1 EVEN\n2 TYPE Déménagement\n2 DATE 15 JAN 1970\n2 PLAC Bordeaux, France");

    // Second import dans une base fraîche
    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    const personsAfterSecondImport = await listPersons(db2);
    const unionsAfterSecondImport = await listUnions(db2);
    const filiationsAfterSecondImport = await listFiliations(db2);
    const moveAfterSecondImport = (await listAllEvents(db2)).find(
      (event) => event.type === "libre" && event.place === "Bordeaux, France",
    );
    expect(moveAfterSecondImport).toMatchObject({
      label: "Déménagement",
      eventDate: "1970-01-15",
      place: "Bordeaux, France",
    });

    // Vérifie la préservation des données clés (noms, dates, liens)
    expect(personsAfterSecondImport).toHaveLength(personsAfterFirstImport.length);
    expect(unionsAfterSecondImport).toHaveLength(unionsAfterFirstImport.length);
    expect(filiationsAfterSecondImport).toHaveLength(filiationsAfterFirstImport.length);

    const names1 = personsAfterFirstImport.map((p) => `${p.firstName} ${p.lastName}`).sort();
    const names2 = personsAfterSecondImport.map((p) => `${p.firstName} ${p.lastName}`).sort();
    expect(names2).toEqual(names1);

    // Dates clés préservées
    const henri1 = personsAfterFirstImport.find((p) => p.firstName === "Henri");
    const henri2 = personsAfterSecondImport.find((p) => p.firstName === "Henri");
    expect(henri2?.birthDate).toBe(henri1?.birthDate);
    const marie2 = personsAfterSecondImport.find((p) => p.firstName === "Marie");
    expect(marie2?.lastName).toBe("DUPONT");
    expect(marie2?.birthName).toBe("DURAND");
  });

  it("préserve le lieu propre à chaque mariage quand une personne a plusieurs unions", async () => {
    const multipleMarriages = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Alex /MARTIN/
0 @I2@ INDI
1 NAME Camille /DUPONT/
0 @I3@ INDI
1 NAME Sam /BERNARD/
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 1 JAN 1980
2 PLAC Paris
0 @F2@ FAM
1 HUSB @I1@
1 WIFE @I3@
1 MARR
2 DATE 2 FEB 1990
2 PLAC Lyon
0 TRLR
`;

    await importGedcom(db, multipleMarriages);
    const importedMarriageEvents = (await listAllEvents(db)).filter(
      (event) => event.type === "mariage",
    );
    expect(importedMarriageEvents).toHaveLength(4);
    expect(importedMarriageEvents.every((event) => event.unionId !== null)).toBe(true);
    expect(new Set(importedMarriageEvents.map((event) => event.unionId)).size).toBe(2);

    const exported = await exportGedcom(db);
    expect(exported).toMatch(/0 @F1@ FAM[\s\S]*?2 PLAC Paris/);
    expect(exported).toMatch(/0 @F2@ FAM[\s\S]*?2 PLAC Lyon/);

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    const roundTripPlaces = (await listAllEvents(db2))
      .filter((event) => event.type === "mariage")
      .map((event) => `${event.unionId}:${event.place}`);
    expect(new Set(roundTripPlaces).size).toBe(2);
    expect(roundTripPlaces.filter((value) => value.endsWith(":Paris"))).toHaveLength(2);
    expect(roundTripPlaces.filter((value) => value.endsWith(":Lyon"))).toHaveLength(2);
  });

  it("préserve les types mariage, PACS et union libre à l'aller-retour", async () => {
    const unionTypes = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Alice /A/
0 @I2@ INDI
1 NAME Bob /B/
0 @I3@ INDI
1 NAME Camille /C/
0 @I4@ INDI
1 NAME Dan /D/
0 @I5@ INDI
1 NAME Eve /E/
0 @I6@ INDI
1 NAME Fred /F/
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 1 JAN 2000
2 PLAC Paris
0 @F2@ FAM
1 HUSB @I3@
1 WIFE @I4@
1 EVEN
2 TYPE PACS
2 DATE 2 FEB 2002
2 PLAC Lyon
0 @F3@ FAM
1 HUSB @I5@
1 WIFE @I6@
1 EVEN
2 TYPE Union libre
2 DATE 3 MAR 2003
2 PLAC Lille
0 TRLR
`;

    await importGedcom(db, unionTypes);
    const importedByPlace = new Map((await listUnions(db)).map((union) => [union.place, union]));
    expect(importedByPlace.get("Paris")).toMatchObject({ type: "mariage", startDate: "2000-01-01" });
    expect(importedByPlace.get("Lyon")).toMatchObject({ type: "pacs", startDate: "2002-02-02" });
    expect(importedByPlace.get("Lille")).toMatchObject({ type: "libre", startDate: "2003-03-03" });

    const exported = await exportGedcom(db);
    expect(exported.match(/^1 MARR$/gm)).toHaveLength(1);
    expect(exported).toContain("1 EVEN\n2 TYPE PACS\n2 DATE 2 FEB 2002\n2 PLAC Lyon");
    expect(exported).toContain("1 EVEN\n2 TYPE UNION LIBRE\n2 DATE 3 MAR 2003\n2 PLAC Lille");

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    const roundTripByPlace = new Map((await listUnions(db2)).map((union) => [union.place, union]));
    expect(roundTripByPlace.get("Paris")?.type).toBe("mariage");
    expect(roundTripByPlace.get("Lyon")?.type).toBe("pacs");
    expect(roundTripByPlace.get("Lille")?.type).toBe("libre");
  });

  it("importe une famille sans événement comme union libre", async () => {
    const bareFamily = `0 HEAD
0 @I1@ INDI
1 NAME Alice /A/
0 @I2@ INDI
1 NAME Bob /B/
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
0 TRLR
`;

    await importGedcom(db, bareFamily);
    expect(await listUnions(db)).toMatchObject([
      { type: "libre", startDate: null, place: null },
    ]);
  });
});

describe("GEDCOM naissance/décès : auto-sync + PLAC aller-retour", () => {
  let db: Database;

  beforeEach(async () => {
    db = await createTestDb();
  });

  it("crée les événements naissance/décès à partir des dates et garde le PLAC à l'aller-retour", async () => {
    const ged = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Henri /MARTIN/
1 SEX M
1 BIRT
2 DATE 15 MAR 1940
2 PLAC Paris, France
1 DEAT
2 DATE 10 NOV 2020
2 PLAC Lyon, France
0 @I2@ INDI
1 NAME Louis /MARTIN/
1 SEX M
1 BIRT
2 DATE 5 APR 1968
0 TRLR
`;
    // Import initial : l'auto-sync (via createPerson) crée naissance/décès pour
    // toute Person datée ; le PLAC est attaché au bon événement, sans doublon.
    await importGedcom(db, ged);
    let events = await listAllEvents(db);
    const henriNaissance = events.find((e) => e.personId === 1 && e.type === "naissance");
    const henriDeces = events.find((e) => e.personId === 1 && e.type === "décès");
    const louisNaissance = events.find((e) => e.personId === 2 && e.type === "naissance");
    expect(henriNaissance).toMatchObject({ eventDate: "1940-03-15", place: "Paris, France" });
    expect(henriDeces).toMatchObject({ eventDate: "2020-11-10", place: "Lyon, France" });
    // Louis (date sans PLAC) a bien un événement naissance auto, sans lieu.
    expect(louisNaissance).toMatchObject({ eventDate: "1968-04-05", place: null });
    // Exactement un naissance par personne datée, jamais de doublon.
    expect(events.filter((e) => e.type === "naissance")).toHaveLength(2);

    // Aller-retour import → export → import sans perte.
    const exported = await exportGedcom(db);
    expect(exported).toContain("1 BIRT\n2 DATE 15 MAR 1940\n2 PLAC Paris, France");

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    events = await listAllEvents(db2);
    const henriNaissance2 = events.find((e) => e.type === "naissance" && e.place === "Paris, France");
    const henriDeces2 = events.find((e) => e.type === "décès" && e.place === "Lyon, France");
    expect(henriNaissance2).toMatchObject({ eventDate: "1940-03-15", place: "Paris, France" });
    expect(henriDeces2).toMatchObject({ eventDate: "2020-11-10", place: "Lyon, France" });
    // Deux personnes datées à la naissance → toujours exactement 2 naissances.
    expect(events.filter((e) => e.type === "naissance" && e.place)).toHaveLength(1);
  });

  it("préserve un PLAC naissance même sans date (événement non-auto créé à la volée)", async () => {
    const ged = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Marie /MARTIN/
1 SEX F
1 BIRT
2 PLAC Rome, Italie
0 TRLR
`;
    await importGedcom(db, ged);
    const birth = (await listAllEvents(db)).find((e) => e.type === "naissance");
    expect(birth).toMatchObject({ eventDate: null, place: "Rome, Italie" });

    const exported = await exportGedcom(db);
    expect(exported).toContain("1 BIRT\n2 PLAC Rome, Italie");

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    const roundTrip = (await listAllEvents(db2)).find((e) => e.type === "naissance");
    expect(roundTrip).toMatchObject({ eventDate: null, place: "Rome, Italie" });
  });
});

describe("GEDCOM 5.5.1 fidélité multi-unions, PEDI, dates approximatives, CONT et confidentialité", () => {
  let db: Database;

  beforeEach(async () => {
    db = await createTestDb();
  });

  it("apparie chaque CHIL au couple exact lors de remariages sans fuite entre unions", async () => {
    const remarriage = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME ParentA /MARTIN/
1 SEX M
1 DEAT Y
0 @I2@ INDI
1 NAME PartnerB /DUPONT/
1 SEX F
1 DEAT Y
0 @I3@ INDI
1 NAME PartnerC /BERNARD/
1 SEX F
1 DEAT Y
0 @I4@ INDI
1 NAME Child1 /MARTIN/
1 SEX F
0 @I5@ INDI
1 NAME Child2 /MARTIN/
1 SEX M
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 10 JUN 1950
2 PLAC Paris
1 CHIL @I4@
0 @F2@ FAM
1 HUSB @I1@
1 WIFE @I3@
1 MARR
2 DATE 20 MAY 1965
2 PLAC Lyon
1 CHIL @I5@
0 TRLR
`;
    await importGedcom(db, remarriage);
    const exported = await exportGedcom(db);

    const fam1Block = exported.match(/0 @F1@ FAM[\s\S]*?(?=0 @F2@ FAM)/)?.[0] ?? "";
    const fam2Block = exported.match(/0 @F2@ FAM[\s\S]*?(?=0 TRLR)/)?.[0] ?? "";
    expect(fam1Block).toContain("1 CHIL @I4@");
    expect(fam1Block).not.toContain("1 CHIL @I5@");
    expect(fam2Block).toContain("1 CHIL @I5@");
    expect(fam2Block).not.toContain("1 CHIL @I4@");

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    const persons = await listPersons(db2);
    const filiations = await listFiliations(db2);
    const byName = (first: string) => persons.find((p) => p.firstName === first)!;
    const child1Parents = filiations
      .filter((f) => f.childId === byName("Child1").id)
      .map((f) => f.parentId)
      .sort((a, b) => a - b);
    const child2Parents = filiations
      .filter((f) => f.childId === byName("Child2").id)
      .map((f) => f.parentId)
      .sort((a, b) => a - b);
    expect(child1Parents).toEqual([byName("ParentA").id, byName("PartnerB").id].sort((a, b) => a - b));
    expect(child2Parents).toEqual([byName("ParentA").id, byName("PartnerC").id].sort((a, b) => a - b));
    expect(filiations).toHaveLength(4);
  });

  it("exporte et réimporte une filiation monoparentale sans créer de fausse union", async () => {
    const parent = await createPerson(db, { firstName: "Claire", lastName: "SOLO", gender: "F" });
    const child = await createPerson(db, { firstName: "Léo", lastName: "SOLO", gender: "M" });
    const { createFiliation } = await import("./filiation.js");
    await createFiliation(db, { parentId: parent.id, childId: child.id, role: "biologique" });

    const exported = await exportGedcom(db);
    expect(exported).toContain("0 @F1@ FAM\n1 WIFE @I1@\n1 CHIL @I2@");
    expect(exported).not.toContain("1 MARR");
    expect(exported).not.toContain("1 EVEN");

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    expect(await listUnions(db2)).toHaveLength(0);
    expect(await listFiliations(db2)).toHaveLength(1);
    expect((await listFiliations(db2))[0]?.role).toBe("biologique");
  });

  it("conserve les rôles adopte et beau-parent via 2 PEDI (uniformes, distincts et FAMC)", async () => {
    const pediGedcom = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Henri /MARTIN/
1 SEX M
0 @I2@ INDI
1 NAME Claire /DUPONT/
1 SEX F
0 @I3@ INDI
1 NAME Marc /BERNARD/
1 SEX M
0 @I4@ INDI
1 NAME Nino /MARTIN/
1 SEX M
0 @I5@ INDI
1 NAME Eva /BERNARD/
1 SEX F
1 FAMC @F3@
2 PEDI foster
0 @I6@ INDI
1 NAME Léa /MARTIN/
1 SEX F
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 1990
1 CHIL @I6@
0 @F2@ FAM
1 HUSB @I1@
1 WIFE @I3@
1 MARR
2 DATE 2000
1 CHIL @I4@
2 PEDI adopted
1 CHIL @I6@
2 _HUSB_PEDI birth
2 _WIFE_PEDI step
0 @F3@ FAM
1 HUSB @I3@
1 CHIL @I5@
0 TRLR
`;
    await importGedcom(db, pediGedcom);
    const persons = await listPersons(db);
    const byFirst = (name: string) => persons.find((p) => p.firstName === name)!;
    const filiations = await listFiliations(db);
    const roleOf = (parent: string, child: string) =>
      filiations.find((f) => f.parentId === byFirst(parent).id && f.childId === byFirst(child).id)?.role;

    expect(roleOf("Henri", "Nino")).toBe("adopte");
    expect(roleOf("Marc", "Nino")).toBe("adopte");
    expect(roleOf("Henri", "Léa")).toBe("biologique");
    expect(roleOf("Claire", "Léa")).toBe("biologique");
    expect(roleOf("Marc", "Léa")).toBe("beau-parent");
    expect(roleOf("Marc", "Eva")).toBe("beau-parent");

    const exported = await exportGedcom(db);
    expect(exported).toContain("2 PEDI adopted");
    expect(exported).toContain("2 _HUSB_PEDI birth");
    expect(exported).toContain("2 _WIFE_PEDI step");
    expect(exported).toContain("2 PEDI step");

    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    const persons2 = await listPersons(db2);
    const byFirst2 = (name: string) => persons2.find((p) => p.firstName === name)!;
    const filiations2 = await listFiliations(db2);
    const roleOf2 = (parent: string, child: string) =>
      filiations2.find((f) => f.parentId === byFirst2(parent).id && f.childId === byFirst2(child).id)?.role;

    expect(roleOf2("Henri", "Nino")).toBe("adopte");
    expect(roleOf2("Henri", "Léa")).toBe("biologique");
    expect(roleOf2("Marc", "Léa")).toBe("beau-parent");
    expect(roleOf2("Marc", "Eva")).toBe("beau-parent");
  });

  it("gère les dates approximatives ABT/EST/CAL/BEF/AFT/BET et rejette un BET inversé", async () => {
    const approxGed = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Jeanne /APPROX/
1 BIRT
2 DATE ABT 1890
2 NOTE Acte peu lisible
3 CONT Témoin incertain
1 DEAT
2 DATE BEF MAR 1912
1 RESI
2 DATE AFT 15 JAN 1880
2 PLAC Nantes
1 EVEN
2 TYPE Recensement
2 DATE BET 1880 AND 1885
0 @I2@ INDI
1 NAME Jules /ESTIME/
1 BIRT
2 DATE EST 1901
0 @I3@ INDI
1 NAME Paul /CALCULE/
1 BIRT
2 DATE CAL 1902
0 TRLR
`;
    await importGedcom(db, approxGed);
    const persons = await listPersons(db);
    const jeanne = persons.find((p) => p.firstName === "Jeanne")!;
    expect(jeanne.birthDate).toBe("1890");
    expect(jeanne.deathDate).toBe("1912-03");
    expect(persons.find((p) => p.firstName === "Jules")?.birthDate).toBe("1901");
    expect(persons.find((p) => p.firstName === "Paul")?.birthDate).toBe("1902");

    const jeanneEvents = (await listAllEvents(db)).filter((e) => e.personId === jeanne.id);
    expect(jeanneEvents.find((e) => e.type === "naissance")?.description).toBe(
      "Date approximative : vers 1890\nActe peu lisible\nTémoin incertain",
    );
    expect(jeanneEvents.find((e) => e.type === "décès")?.description).toBe(
      "Date approximative : avant MAR 1912",
    );
    expect(jeanneEvents.find((e) => e.type === "résidence")).toMatchObject({
      eventDate: "1880-01-15",
      description: "Date approximative : après 15 JAN 1880",
    });
    expect(jeanneEvents.find((e) => e.label === "Recensement")).toMatchObject({
      eventDate: "1880",
      description: "Date approximative : entre 1880 et 1885",
    });

    const exported = await exportGedcom(db);
    expect(exported).toContain("2 DATE ABT 1890\n2 NOTE Acte peu lisible\n3 CONT Témoin incertain");
    expect(exported).toContain("2 DATE BEF MAR 1912");
    expect(exported).toContain("2 DATE AFT 15 JAN 1880");
    expect(exported).toContain("2 DATE BET 1880 AND 1885");
    expect(exported).not.toContain("Date approximative : vers 1890");

    // Re-import idempotent
    const db2 = await createTestDb();
    await importGedcom(db2, exported);
    const birth2 = (await listAllEvents(db2)).find((e) => e.type === "naissance" && e.eventDate === "1890");
    expect(birth2?.description).toBe("Date approximative : vers 1890\nActe peu lisible\nTémoin incertain");

    // BET inversé rejeté atomiquement
    const reversedBet = `0 HEAD
0 @I1@ INDI
1 NAME Bad /RANGE/
1 BIRT
2 DATE BET 1890 AND 1880
0 TRLR
`;
    const db3 = await createTestDb();
    await expect(importGedcom(db3, reversedBet)).rejects.toBeInstanceOf(ValidationError);
    expect(await listPersons(db3)).toHaveLength(0);
  });

  it("replie CONT/CONC à l'import et empêche toute injection de balise GEDCOM à l'export", async () => {
    const injected = await createPerson(db, {
      firstName: "Alice\n0 @I99@ INDI\n1 NAME /EVIL/",
      lastName: "Du/Pont\r\n1 DEAT Y",
      birthName: "Né/e\nEvil",
      birthDate: "1980-05-10",
    });
    const { createEvent } = await import("./event.js");
    await createEvent(db, {
      personId: injected.id,
      type: "libre",
      label: "Fête\n0 @F99@ FAM",
      place: "Paris\r\n2 DATE 1999",
      description: "Ligne 1\nLigne 2\r\nLigne 3",
    });

    const exported = await exportGedcom(db);
    expect(exported).not.toMatch(/^0 @I99@ INDI$/m);
    expect(exported).not.toMatch(/^0 @F99@ FAM$/m);
    expect(exported).not.toMatch(/^1 DEAT Y$/m);
    expect(exported).not.toMatch(/^2 DATE 1999$/m);
    expect(exported.match(/^0 @I\d+@ INDI$/gm)).toHaveLength(1);
    expect(exported.match(/^0 @F\d+@ FAM$/gm)).toBeNull();
    expect(exported).toContain("1 NAME Alice 0 @I99@ INDI 1 NAME EVIL /Du Pont 1 DEAT Y/");
    expect(exported).toContain("2 NOTE Ligne 1\n3 CONT Ligne 2\n3 CONT Ligne 3");

    const reimported = await createTestDb();
    await importGedcom(reimported, exported);
    expect(await listPersons(reimported)).toHaveLength(1);
    expect(await listUnions(reimported)).toHaveLength(0);
    expect((await listPersons(reimported))[0]?.livingStatus).toBeNull();

    // CONC à l'import
    const withConc = `0 HEAD
0 @I1@ INDI
1 NAME Jean /TEST/
1 EVEN
2 TYPE Note
2 NOTE Début de phrase
3 CONC  suite collée
3 CONT Deuxième ligne
0 TRLR
`;
    const db2 = await createTestDb();
    await importGedcom(db2, withConc);
    expect((await listAllEvents(db2))[0]?.description).toBe("Début de phrase suite collée\nDeuxième ligne");
  });

  it("applique les options de confidentialité import (livingVisibility) et export (exclude / anonymize / includePrivate)", async () => {
    const now = new Date("2026-12-19T00:00:00.000Z");
    const ged = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME Ancetre /DECEDE/
1 DEAT Y
0 @I2@ INDI
1 NAME Ancien /DATEPARTIELLE/
1 BIRT
2 DATE 1880
0 @I3@ INDI
1 NAME Alice /VIVANTE/
1 BIRT
2 DATE 15 MAR 1995
2 PLAC Lyon
0 @I4@ INDI
1 NAME Bob /VIVANT/
1 BIRT
2 DATE 20 JUN 1994
0 @F1@ FAM
1 HUSB @I4@
1 WIFE @I3@
1 MARR
2 DATE 10 JUN 2020
2 PLAC Paris
0 TRLR
`;
    await importGedcom(db, ged, { livingVisibility: "family", now, thresholdYears: 120 });
    const persons = await listPersons(db);
    const ancetre = persons.find((p) => p.firstName === "Ancetre")!;
    const ancien = persons.find((p) => p.firstName === "Ancien")!;
    const alice = persons.find((p) => p.firstName === "Alice")!;
    const bob = persons.find((p) => p.firstName === "Bob")!;

    expect(ancetre.livingStatus).toBe("deceased");
    expect(ancetre.visibility).toBe("public");
    expect(ancien.visibility).toBe("public");
    expect(alice.visibility).toBe("family");
    expect(bob.visibility).toBe("family");

    // Ajouter une personne décédée privée
    await createPerson(db, {
      firstName: "Secret",
      lastName: "DECEDE",
      deathDate: "1990",
      visibility: "private",
    });

    // Export public sans vivants ni non-publics
    const publicNoLiving = await exportGedcom(db, {
      includePrivate: false,
      livingMode: "exclude",
      now,
      thresholdYears: 120,
    });
    expect(publicNoLiving).toContain("Ancetre");
    expect(publicNoLiving).toContain("Ancien");
    expect(publicNoLiving).not.toContain("Alice");
    expect(publicNoLiving).not.toContain("Bob");
    expect(publicNoLiving).not.toContain("Secret");
    expect(publicNoLiving).not.toContain("0 @F1@ FAM");

    // Export avec vivants exclus mais privés inclus
    const excludeLivingKeepPrivate = await exportGedcom(db, {
      includePrivate: true,
      livingMode: "exclude",
      now,
      thresholdYears: 120,
    });
    expect(excludeLivingKeepPrivate).toContain("Secret");
    expect(excludeLivingKeepPrivate).not.toContain("Alice");
    expect(excludeLivingKeepPrivate).not.toContain("Paris");

    // Export anonymisé : conserve la topologie INDI/FAM mais masque identité, dates et lieux des vivants
    const anonymized = await exportGedcom(db, {
      includePrivate: true,
      livingMode: "anonymize",
      now,
      thresholdYears: 120,
    });
    expect(anonymized).toContain("1 NAME Personne /VIVANTE/");
    expect(anonymized).not.toContain("Alice");
    expect(anonymized).not.toContain("Bob");
    expect(anonymized).not.toContain("15 MAR 1995");
    expect(anonymized).not.toContain("Lyon");
    expect(anonymized).not.toContain("10 JUN 2020");
    expect(anonymized).not.toContain("Paris");
    expect(anonymized).toContain("0 @F1@ FAM");
    expect(anonymized).toContain("Ancetre");
  });

  it("supprime les unions mixtes décédé/vivant sous livingMode exclude sans fuite MARR ni vol d'enfant", async () => {
    const now = new Date("2026-12-19T00:00:00.000Z");
    const ged = `0 HEAD
1 GEDC
2 VERS 5.5.1
0 @I1@ INDI
1 NAME ParentA /DECEDE/
1 SEX M
1 DEAT Y
0 @I2@ INDI
1 NAME SpouseL /VIVANTE/
1 SEX F
1 BIRT
2 DATE 1985
0 @I3@ INDI
1 NAME SpouseB /DECEDEE/
1 SEX F
1 DEAT Y
0 @I4@ INDI
1 NAME ChildTwo /DECEDE/
1 SEX F
1 DEAT Y
0 @I5@ INDI
1 NAME ChildOne /DECEDE/
1 SEX M
1 DEAT Y
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 MARR
2 DATE 10 JUN 1995
2 PLAC Lyon
1 CHIL @I4@
0 @F2@ FAM
1 HUSB @I1@
1 WIFE @I3@
1 MARR
2 DATE 10 JUN 1950
2 PLAC Paris
1 CHIL @I5@
0 TRLR
`;
    await importGedcom(db, ged, { now, thresholdYears: 120 });

    const exported = await exportGedcom(db, {
      includePrivate: true,
      livingMode: "exclude",
      now,
      thresholdYears: 120,
    });

    const fam1Block = exported.match(/0 @F1@ FAM[\s\S]*?(?=0 @F2@ FAM)/)?.[0] ?? "";
    const fam2Block = exported.match(/0 @F2@ FAM[\s\S]*?(?=0 TRLR)/)?.[0] ?? "";

    expect(exported).not.toContain("SpouseL");
    expect(exported).not.toContain("Lyon");
    expect(exported).not.toContain("10 JUN 1995");
    expect(fam1Block).toContain("1 HUSB @I1@");
    expect(fam1Block).toContain("1 WIFE @I2@");
    expect(fam1Block).toContain("2 PLAC Paris");
    expect(fam1Block).toContain("1 CHIL @I4@");
    expect(fam1Block).not.toContain("1 CHIL @I3@");
    expect(fam2Block).toContain("1 HUSB @I1@");
    expect(fam2Block).not.toContain("1 WIFE");
    expect(fam2Block).not.toContain("1 MARR");
    expect(fam2Block).toContain("1 CHIL @I3@");

    const reimported = await createTestDb();
    await importGedcom(reimported, exported, { now, thresholdYears: 120 });
    const rePersons = await listPersons(reimported);
    const byFirst = (name: string) => rePersons.find((p) => p.firstName === name)!;
    const reUnions = await listUnions(reimported);
    const reFiliations = await listFiliations(reimported);

    expect(reUnions).toHaveLength(1);
    expect(reUnions[0]?.personIds.sort((a, b) => a - b)).toEqual(
      [byFirst("ParentA").id, byFirst("SpouseB").id].sort((a, b) => a - b),
    );
    expect(
      reFiliations.filter((f) => f.childId === byFirst("ChildOne").id).map((f) => f.parentId).sort((a, b) => a - b),
    ).toEqual([byFirst("ParentA").id, byFirst("SpouseB").id].sort((a, b) => a - b));
    expect(
      reFiliations.filter((f) => f.childId === byFirst("ChildTwo").id).map((f) => f.parentId),
    ).toEqual([byFirst("ParentA").id]);
  });
});
