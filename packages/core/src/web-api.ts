/**
 * Frontière d'accès aux données pour apps/web (Phase 2, tâche #21).
 *
 * apps/web ne doit jamais importer @testvibe/db directement (lecture
 * seule via packages/core uniquement, cf. contrat de la tâche #21).
 * Ce module est le seul endroit de packages/core qui connaît la
 * connexion par défaut (`DATABASE_URL` ou `file:./local.db`, cf.
 * `@testvibe/db#createDb`) : il l'utilise en interne pour exposer des
 * fonctions de lecture prêtes à l'emploi côté web, sans jamais exposer
 * le type `Database` ni l'instance de connexion elle-même.
 *
 * Volontairement non testé unitairement : ce fichier ne fait que
 * relier les fonctions déjà couvertes (person.ts, tree.ts) à la
 * connexion par défaut, à l'image de packages/db/src/migrate.ts.
 */
import { db as defaultDb } from "@testvibe/db";
import type { ComparativeTimelineRow, Person, FamilyFact, FamilyTimelineItem, FamilyAnniversary, UpcomingFamilyAnniversary, Media, MapLocation, Visibility } from "./types.js";
import { listPersons } from "./person.js";
import {
  buildFamilyTree,
  getAncestorIdsFromFiliations,
  getDescendantIdsFromFiliations,
  type FamilyTree,
} from "./tree.js";
import { listAllEvents } from "./event.js";
import { getVisibleMediaByFilename, listAllMedia } from "./media.js";
import { searchPersons } from "./search.js";
import { projectComparativeTimeline } from "./comparative-timeline.js";

import { anniversariesForDate, upcomingFamilyAnniversaries } from "./anniversary.js";
import { calculateFamilyStatistics, type FamilyStatistics } from "./statistics.js";
import { mapLocationsFromFacts, projectFamilyFacts } from "./projection.js";
import { listUnions } from "./union.js";
import { listFiliations } from "./filiation.js";
import { filterPrivacyDataset, type PrivacyDataset } from "./privacy.js";
import { NotFoundError } from "./errors.js";

export type PrivacyViewCacheWrapper = <TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
) => (...args: TArgs) => Promise<TResult>;

async function loadPrivacyView(audience: Visibility = "public"): Promise<PrivacyDataset> {
  const [persons, unions, filiations, events, media] = await Promise.all([
    listPersons(defaultDb), listUnions(defaultDb), listFiliations(defaultDb),
    listAllEvents(defaultDb), listAllMedia(defaultDb),
  ]);
  return filterPrivacyDataset({ persons, unions, filiations, events, media }, audience);
}

let resolvePrivacyView: (audience?: Visibility) => Promise<PrivacyDataset> = loadPrivacyView;

/**
 * Registers a framework-provided per-request cache wrapper (such as
 * `React.cache` in `@testvibe/web`) without coupling `@testvibe/core` to React.
 */
export function configureWebPrivacyViewCache(wrapper: PrivacyViewCacheWrapper): void {
  const cached = wrapper((audience: Visibility) => loadPrivacyView(audience));
  resolvePrivacyView = (audience: Visibility = "public") => cached(audience);
}

/** Restores the uncached `loadPrivacyView` resolver (for tests). */
export function resetWebPrivacyViewCacheForTests(): void {
  resolvePrivacyView = loadPrivacyView;
}

/** Liste toutes les Person (pour un sélecteur de racine d'arbre côté web). */
export async function listAllPersonsForWeb(): Promise<Person[]> {
  return (await resolvePrivacyView("public")).persons;
}

/** Agrège les statistiques publiques de l'ensemble de l'arbre familial. */
export async function getFamilyStatisticsForWeb(): Promise<FamilyStatistics> {
  const view = await resolvePrivacyView("public");
  return calculateFamilyStatistics(view.persons, view.unions, view.filiations, view.events);
}

/** Construit l'arbre généalogique complet visible depuis une Person racine. */
export async function getFamilyTreeForWeb(rootId: number): Promise<FamilyTree> {
  const view = await resolvePrivacyView("public");
  const root = view.persons.find(({ id }) => id === rootId);
  if (!root) throw new NotFoundError("Person", rootId);
  return buildFamilyTree(root, view.persons, view.unions, view.filiations);
}

/**
 * Recherche des personnes par nom (partielle, insensible à la casse).
 * Phase 5 (tâche #24).
 */
export async function searchPersonsForWeb(query: string): Promise<Person[]> {
  const visibleIds = new Set((await resolvePrivacyView("public")).persons.map(({ id }) => id));
  return (await searchPersons(defaultDb, query)).filter(({ id }) => visibleIds.has(id));
}

/**
 * Retourne la timeline chronologique d'une personne (ses événements triés).
 * Phase 5 (tâche #24).
 */
export async function getPersonTimelineForWeb(personId: number): Promise<FamilyFact[]> {
  const view = await resolvePrivacyView("public");
  if (!view.persons.some(({ id }) => id === personId)) throw new NotFoundError("Person", personId);
  return projectFamilyFacts(view.persons, view.unions, view.events)
    .filter((fact) => fact.personIds.includes(personId));
}

/** Retourne tous les événements familiaux avec leur personne, triés chronologiquement. */
export async function getFamilyTimelineForWeb(): Promise<FamilyTimelineItem[]> {
  const view = await resolvePrivacyView("public");
  const byId = new Map(view.persons.map((person) => [person.id, person]));
  return projectFamilyFacts(view.persons, view.unions, view.events).flatMap((fact) =>
    fact.personIds.flatMap((personId) => {
      const person = byId.get(personId);
      return person ? [{ key: fact.identity, event: {
        type: fact.category, label: fact.label, eventDate: fact.date, description: fact.description,
      }, person }] : [];
    }));
}

/** Anniversaires familiaux publics correspondant à une date de calendrier. */
export async function getFamilyAnniversariesForWeb(targetDate: string): Promise<FamilyAnniversary[]> {
  const view = await resolvePrivacyView("public");
  const byId = new Map(view.persons.map((person) => [person.id, person]));
  const timeline = projectFamilyFacts(view.persons, view.unions, view.events).flatMap((fact) =>
    fact.personIds.flatMap((personId) => {
      const person = byId.get(personId);
      return person ? [{
        key: fact.identity,
        event: {
          type: fact.category,
          label: fact.label,
          eventDate: fact.date,
          description: fact.description,
        },
        person,
      }] : [];
    }));
  return anniversariesForDate(timeline, targetDate);
}

/** Anniversaires de naissance et de mariage à venir. */
export async function getUpcomingFamilyAnniversariesForWeb(targetDate: string, days: number): Promise<UpcomingFamilyAnniversary[]> {
  const view = await resolvePrivacyView("public");
  return upcomingFamilyAnniversaries(
    projectFamilyFacts(view.persons, view.unions, view.events),
    view.persons,
    targetDate,
    days,
  );
}

/** Retourne une ligne par personne pour la timeline horizontale comparative. */
export async function getComparativeTimelineForWeb(): Promise<ComparativeTimelineRow[]> {
  const view = await resolvePrivacyView("public");
  return projectComparativeTimeline(
    view.persons,
    projectFamilyFacts(view.persons, view.unions, view.events),
  );
}

/**
 * Retourne les médias associés à une personne.
 * Phase 5 (tâche #24).
 */
export async function getPersonMediaForWeb(personId: number): Promise<Media[]> {
  const view = await resolvePrivacyView("public");
  if (!view.persons.some(({ id }) => id === personId)) throw new NotFoundError("Person", personId);
  return view.media.filter(({ personId: ownerId }) => ownerId === personId);
}

/**
 * Retourne une personne par son id (pour la page de détail).
 * Phase 5 (tâche #24).
 */
export async function getPersonForWeb(personId: number): Promise<Person> {
  const found = (await resolvePrivacyView("public")).persons.find(({ id }) => id === personId);
  if (!found) throw new NotFoundError("Person", personId);
  return found;
}

/**
 * Retourne les événements géolocalisés pour la carte publique.
 * Phase 6 (tâche lieux/carte).
 */
export async function getMapLocationsForWeb(): Promise<MapLocation[]> {
  const view = await resolvePrivacyView("public");
  return mapLocationsFromFacts(projectFamilyFacts(view.persons, view.unions, view.events), view.persons);
}

/**
 * Retourne les identifiants des ascendants d'une personne.
 * Phase 6 (tâche lieux/carte).
 */
export async function getAncestorIdsForWeb(personId: number): Promise<number[]> {
  const view = await resolvePrivacyView("public");
  if (!view.persons.some(({ id }) => id === personId)) throw new NotFoundError("Person", personId);
  return [...getAncestorIdsFromFiliations(view.filiations, personId)];
}

/**
 * Retourne les identifiants des descendants d'une personne.
 * Phase 6 (tâche lieux/carte).
 */
export async function getDescendantIdsForWeb(personId: number): Promise<number[]> {
  const view = await resolvePrivacyView("public");
  if (!view.persons.some(({ id }) => id === personId)) throw new NotFoundError("Person", personId);
  return [...getDescendantIdsFromFiliations(view.filiations, personId)];
}

export async function getMediaForWebByFilename(filename: string): Promise<Media> {
  return getVisibleMediaByFilename(defaultDb, filename, "public");
}
