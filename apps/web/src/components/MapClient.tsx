"use client";

import type { MapLocation } from "@testvibe/core";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { daysInMonthUTC, formatFamilyDate } from "../lib/family-date";
import type { MapFocusTarget } from "./LeafletMap";

interface MapClientProps {
  locations: MapLocation[];
  selectedPersonIds: number[];
  dateFrom: string;
  dateTo: string;
  branchMode: "none" | "ancestors" | "descendants";
  onDateFromChange: (v: string) => void;
  onDateToChange: (v: string) => void;
  onBranchModeChange: (v: "none" | "ancestors" | "descendants") => void;
  onResetFilters?: () => void;
  allPersons: { id: number; name: string }[];
  selectedPersonId: number | null;
  onSelectPerson: (id: number | null) => void;
}

export interface EventDateRange {
  start: number;
  end: number;
}

export function getMapLocationTypeLabel(location: MapLocation): string {
  if (location.type === "naissance") return "Naissance";
  if (location.type === "décès") return "Décès";
  if (location.type === "mariage") return "Mariage";
  if (location.type === "pacs") return "Pacs";
  if (location.type === "union libre" || (location.source === "union" && location.type === "libre")) return "Union libre";
  if (location.type === "résidence") return "Résidence";
  return location.label || "Événement";
}

function coordinateKey(loc: MapLocation): string {
  return `${loc.latitude.toFixed(5)},${loc.longitude.toFixed(5)}`;
}

/** Interprète les dates partielles du domaine comme un intervalle inclusif. */
export function getEventDateRange(date: string | null): EventDateRange | null {
  if (!date) return null;
  const trimmed = date.trim();
  if (!trimmed) return null;

  const yearMatch = /^(\d{4})$/.exec(trimmed);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    return {
      start: Date.UTC(year, 0, 1),
      end: Date.UTC(year, 11, 31, 23, 59, 59, 999),
    };
  }

  const monthMatch = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    if (month < 1 || month > 12) return null;
    return {
      start: Date.UTC(year, month - 1, 1),
      end: Date.UTC(year, month, 1) - 1,
    };
  }

  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dayMatch) {
    const year = Number(dayMatch[1]);
    const month = Number(dayMatch[2]);
    const day = Number(dayMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > daysInMonthUTC(year, month)) return null;
    return {
      start: Date.UTC(year, month - 1, day, 0, 0, 0, 0),
      end: Date.UTC(year, month - 1, day, 23, 59, 59, 999),
    };
  }

  return null;
}

export function filterMapLocations(
  locations: MapLocation[],
  selectedPersonIds: number[],
  selectedPersonId: number | null,
  branchMode: "none" | "ancestors" | "descendants",
  dateFrom: string,
  dateTo: string,
): MapLocation[] {
  const fromBounds = getEventDateRange(dateFrom);
  const toBounds = getEventDateRange(dateTo);

  return locations.filter((loc) => {
    if (branchMode !== "none") {
      const branchIds = new Set([
        ...selectedPersonIds,
        ...(selectedPersonId == null ? [] : [selectedPersonId]),
      ]);
      if (!(loc.personIds ?? [loc.personId]).some((id) => branchIds.has(id))) return false;
    } else if (selectedPersonId != null && !(loc.personIds ?? [loc.personId]).includes(selectedPersonId)) {
      return false;
    }

    const range = getEventDateRange(loc.eventDate);
    if (fromBounds !== null) {
      if (!range || range.end < fromBounds.start) return false;
    }
    if (toBounds !== null) {
      if (!range || range.start > toBounds.end) return false;
    }
    return true;
  });
}

function personLinksForLocation(
  loc: MapLocation,
  personNamesById: Map<number, string>,
): Array<{ id: number; name: string }> {
  const ids = loc.personIds && loc.personIds.length > 0 ? loc.personIds : [loc.personId];
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 1) {
    const id = uniqueIds[0];
    return [{ id, name: personNamesById.get(id) ?? loc.personName }];
  }
  const resolved = uniqueIds.map((id) => ({ id, name: personNamesById.get(id) ?? "" }));
  if (resolved.every((entry) => entry.name)) {
    return resolved;
  }
  return [{ id: loc.personId, name: loc.personName }];
}

export default function MapClient({
  locations,
  selectedPersonIds,
  dateFrom,
  dateTo,
  branchMode,
  onDateFromChange,
  onDateToChange,
  onBranchModeChange,
  onResetFilters,
  allPersons,
  selectedPersonId,
  onSelectPerson,
}: MapClientProps) {
  const [selectedGroup, setSelectedGroup] = useState<MapLocation[] | null>(null);
  const [focusTarget, setFocusTarget] = useState<MapFocusTarget | null>(null);
  const focusNonceRef = useRef(0);
  const mapSectionRef = useRef<HTMLElement>(null);
  const [MapComp, setMapComp] = useState<React.ComponentType<{
    locations: MapLocation[];
    onMarkerClick: (group: MapLocation[]) => void;
    focusTarget?: MapFocusTarget | null;
  }> | null>(null);

  useEffect(() => {
    import("./LeafletMap").then((mod) => setMapComp(() => mod.default));
  }, []);

  const personNamesById = useMemo(
    () => new Map(allPersons.map((person) => [person.id, person.name])),
    [allPersons],
  );

  const filtered = useMemo(() => {
    return filterMapLocations(
      locations,
      selectedPersonIds,
      selectedPersonId,
      branchMode,
      dateFrom,
      dateTo,
    );
  }, [locations, branchMode, selectedPersonIds, selectedPersonId, dateFrom, dateTo]);

  const hasActiveFilters = Boolean(dateFrom || dateTo || selectedPersonId !== null || branchMode !== "none");

  function handleReset() {
    setSelectedGroup(null);
    if (onResetFilters) {
      onResetFilters();
      return;
    }
    onDateFromChange("");
    onDateToChange("");
    onBranchModeChange("none");
    onSelectPerson(null);
  }

  function handleFocusLocation(loc: MapLocation) {
    const key = coordinateKey(loc);
    const group = filtered.filter((item) => coordinateKey(item) === key);
    setSelectedGroup(group.length > 0 ? group : [loc]);
    focusNonceRef.current += 1;
    setFocusTarget({
      latitude: loc.latitude,
      longitude: loc.longitude,
      nonce: focusNonceRef.current,
    });
    const reducedMotion = typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false;
    mapSectionRef.current?.scrollIntoView?.({
      behavior: reducedMotion ? "instant" : "smooth",
      block: "nearest",
    });
  }

  return (
    <div>
      {/* Filtres */}
      <section aria-label="Filtres de la carte" className="mb-4 grid grid-cols-1 gap-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-white p-4 shadow-[var(--shadow-subtle)] sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <div>
          <label htmlFor="map-date-from" className="block text-xs font-medium text-slate-600">De</label>
          <input
            id="map-date-from"
            type="text"
            inputMode="numeric"
            placeholder="Année (ex. 1900)"
            value={dateFrom}
            onChange={(e) => onDateFromChange(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 px-2.5 py-1.5 text-base focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] sm:text-sm"
          />
        </div>
        <div>
          <label htmlFor="map-date-to" className="block text-xs font-medium text-slate-600">À</label>
          <input
            id="map-date-to"
            type="text"
            inputMode="numeric"
            placeholder="Année (ex. 2026)"
            value={dateTo}
            onChange={(e) => onDateToChange(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 px-2.5 py-1.5 text-base focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] sm:text-sm"
          />
        </div>
        <div>
          <label htmlFor="map-person" className="block text-xs font-medium text-slate-600">Personne</label>
          <select
            id="map-person"
            value={selectedPersonId ?? ""}
            onChange={(e) =>
              onSelectPerson(e.target.value ? Number(e.target.value) : null)
            }
            className="mt-1 min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-white px-2.5 py-1.5 text-base focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] sm:text-sm"
          >
            <option value="">Toutes</option>
            {allPersons.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="map-branch" className="block text-xs font-medium text-slate-600">Branche</label>
          <select
            id="map-branch"
            value={branchMode}
            onChange={(e) =>
              onBranchModeChange(
                e.target.value as "none" | "ancestors" | "descendants",
              )
            }
            className="mt-1 min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-white px-2.5 py-1.5 text-base focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] disabled:bg-slate-50 disabled:text-slate-600 sm:text-sm"
            disabled={!selectedPersonId}
          >
            <option value="none">Aucune</option>
            <option value="ancestors">Ascendants</option>
            <option value="descendants">Descendants</option>
          </select>
        </div>
        <div className="sm:col-span-2 lg:col-span-1">
          <button
            type="button"
            disabled={!hasActiveFilters}
            onClick={handleReset}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600"
          >
            Réinitialiser les filtres
          </button>
        </div>
      </section>

      {/* Carte */}
      <section
        ref={mapSectionRef}
        aria-label="Carte des origines"
        className="mb-3 h-[360px] w-full overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] sm:h-[500px]"
      >
        {MapComp ? (
          <MapComp
            locations={filtered}
            onMarkerClick={setSelectedGroup}
            focusTarget={focusTarget}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-600">
            Chargement de la carte…
          </div>
        )}
      </section>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <ul aria-label="Légende des marqueurs" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-blue-700" />
            Naissance
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rotate-45 rounded-[2px] bg-emerald-700" />
            Union
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-amber-700" />
            Résidence
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-[2px] bg-slate-700" />
            Décès
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-violet-700" />
            Autre
          </li>
        </ul>
        <p>
          Fond de carte ©{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            OpenStreetMap
          </a>{" "}
          contributeurs.
        </p>
      </div>

      {/* Popup d'info */}
      {selectedGroup && selectedGroup.length > 0 && (
        <div
          role="dialog"
          aria-label={`Détail du lieu ${selectedGroup[0].place}`}
          className="mb-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-white p-4 shadow-[var(--shadow-subtle)]"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  {selectedGroup[0].place}
                </h3>
                {selectedGroup.length > 1 && (
                  <span className="rounded-sm bg-slate-100 px-2 py-0.5 family-tree-mono text-[11px] font-medium text-slate-700">
                    {selectedGroup.length} événements
                  </span>
                )}
              </div>
              <p className="mt-0.5 family-tree-mono text-xs text-slate-600">
                {selectedGroup[0].latitude.toFixed(4)},{" "}
                {selectedGroup[0].longitude.toFixed(4)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedGroup(null)}
              className="min-h-11 min-w-11 shrink-0 rounded-[var(--radius-md)] text-slate-600 hover:bg-[var(--color-canvas)] hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
              aria-label="Fermer le détail"
            >
              ✕
            </button>
          </div>
          <ul className="mt-3 divide-y divide-slate-100">
            {selectedGroup.map((event) => {
              const links = personLinksForLocation(event, personNamesById);
              return (
                <li key={event.eventId} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium text-slate-800">
                      {getMapLocationTypeLabel(event)}
                    </span>
                    <span className="text-slate-600">
                      {event.eventDate
                        ? `— ${formatFamilyDate(event.eventDate)}`
                        : "— Date inconnue"}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {links.map((person) => (
                      <Link
                        key={`${event.eventId}-${person.id}`}
                        href={`/persons/${person.id}`}
                        className="inline-flex min-h-11 items-center text-sm font-semibold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
                      >
                        {person.name}
                      </Link>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Liste textuelle accessible */}
      <section>
        <h2 className="mb-4 font-semibold text-slate-800">
          Liste des événements ({filtered.length})
        </h2>
        {filtered.length === 0 ? (
          <p className="text-sm text-slate-600">
            Aucun événement à afficher avec les filtres actuels.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {filtered.map((loc) => (
              <li
                key={loc.eventId}
                className="flex items-center gap-4 px-4 py-2.5"
              >
                <div className="w-24 shrink-0 sm:w-32">
                  <span
                    data-testid="map-location-place"
                    style={{
                      color: "#15181c",
                      font: "400 11.5px var(--font-instrument-sans), 'Instrument Sans', sans-serif",
                    }}
                  >
                    {loc.place}
                  </span>
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 text-sm text-slate-600">
                    <span className="font-medium text-slate-900">
                      {loc.personName}
                    </span>
                    {" · "}
                    <span>{getMapLocationTypeLabel(loc)}</span>{" "}
                    <span>({formatFamilyDate(loc.eventDate)})</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => handleFocusLocation(loc)}
                    className="min-h-11 shrink-0 rounded-[var(--radius-sm)] px-2 text-xs text-blue-700 underline hover:bg-[var(--color-canvas)] focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
                  >
                    Voir sur la carte
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
