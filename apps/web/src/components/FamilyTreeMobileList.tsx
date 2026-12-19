"use client";

import { useState } from "react";
import Link from "next/link";
import type { FamilyTree } from "@testvibe/core";
import {
  buildHierarchyRows,
  formatBirthNameLabel,
  generationDisplayNumber,
  generationSemanticLabel,
  type HierarchyRow,
  type RelativeRelationKind,
} from "../lib/family-tree-layout";

export interface FamilyTreeMobileListProps {
  tree: FamilyTree;
}

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function formatDates(birthDate: string | null, deathDate: string | null): string | null {
  const parts: string[] = [];
  if (birthDate) parts.push(`* ${formatDate(birthDate)}`);
  if (deathDate) parts.push(`† ${formatDate(deathDate)}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function badgeClass(kind: RelativeRelationKind): string {
  if (kind === "focus") {
    return "border-blue-200 bg-blue-100 font-semibold tracking-wider text-blue-900";
  }
  if (
    kind === "spouse"
    || kind === "step-parent"
    || kind === "inlaw-sibling"
    || kind === "step-child"
    || kind === "child-in-law"
  ) {
    return "border-amber-300 bg-amber-50 font-medium text-amber-950";
  }
  return "border-slate-200 bg-slate-100 font-medium text-slate-700";
}

function MobilePersonCard({ row }: { row: HierarchyRow }) {
  const dates = formatDates(row.birthDate, row.deathDate);

  if (row.isRoot) {
    return (
      <li
        data-testid={`mobile-row-${row.personId}`}
        aria-current="true"
        style={{ paddingLeft: 0 }}
        className="family-tree-sans w-full min-w-0 rounded-[10px] border border-blue-600 bg-blue-50/40 font-sans font-semibold text-blue-900 ring-3 ring-blue-100"
      >
        <Link
          href={`/persons/${row.personId}`}
          aria-label={`Voir la fiche de ${row.label}`}
          className="flex min-h-11 items-center justify-between gap-2 rounded-[9px] px-2.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-semibold">{row.label}</div>
            {row.birthName ? (
              <div className="truncate text-[10.5px] font-normal text-slate-600">
                <span className="sr-only">Nom de naissance : {row.birthName}</span>
                {formatBirthNameLabel(row.birthName, row.gender)}
              </div>
            ) : null}
            {dates ? <div className="family-tree-mono font-mono text-[10px] font-normal text-slate-600">{dates}</div> : null}
            {row.relationBadge ? (
              <span className={`mt-1 inline-block rounded-sm border px-1.5 py-0.5 font-mono text-[9.5px] ${badgeClass(row.relationKind)}`}>
                {row.relationBadge}
              </span>
            ) : null}
          </div>
          <span className="shrink-0 text-[11px] font-semibold text-blue-700">Voir la fiche →</span>
        </Link>
      </li>
    );
  }

  return (
    <li
      data-testid={`mobile-row-${row.personId}`}
      style={{ paddingLeft: 0 }}
      className="family-tree-sans flex w-full min-w-0 items-stretch justify-between rounded-[10px] border border-slate-200 bg-white font-sans text-slate-800"
    >
      <Link
        href={`/?personId=${row.personId}`}
        aria-label={`Centrer l’arbre sur ${row.label}`}
        className="block min-h-11 min-w-0 flex-1 rounded-l-[9px] px-2.5 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
      >
        <div className="truncate text-[12px] font-semibold">{row.label}</div>
        {row.birthName ? (
          <div className="truncate text-[10.5px] text-slate-600">
            <span className="sr-only">Nom de naissance : {row.birthName}</span>
            {formatBirthNameLabel(row.birthName, row.gender)}
          </div>
        ) : null}
        {dates ? <div className="family-tree-mono font-mono text-[10px] text-slate-600">{dates}</div> : null}
        {row.relationBadge ? (
          <span className={`mt-1 inline-block rounded-sm border px-1.5 py-0.5 font-mono text-[9.5px] ${badgeClass(row.relationKind)}`}>
            {row.relationBadge}
          </span>
        ) : null}
      </Link>
      <Link
        href={`/persons/${row.personId}`}
        aria-label={`Voir la fiche de ${row.label}`}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-r-[9px] border-l border-slate-200 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
      >
        Fiche
      </Link>
    </li>
  );
}

export function FamilyTreeMobileList({ tree }: FamilyTreeMobileListProps) {
  const [filter, setFilter] = useState<"nearby" | "ancestors" | "descendants">("nearby");
  const allRows = buildHierarchyRows(tree);
  const minGeneration = allRows[0]?.generation ?? -2;
  const rootRow = allRows.find((row) => row.isRoot);
  const rootDates = rootRow ? formatDates(rootRow.birthDate, rootRow.deathDate) : null;
  const rows = allRows.filter((row) => filter === "nearby" || row.isRoot || (filter === "ancestors" ? row.generation < 0 : row.generation > 0));
  const generations = [...new Set(rows.map((row) => row.generation))];

  return (
    <div data-testid="family-tree-mobile-list" className="family-tree-sans overflow-x-hidden bg-white font-sans">
      {rootRow ? (
        <header className="px-4 pb-3 pt-2">
          <h2 className="text-[17px] font-bold leading-tight text-slate-900">{rootRow.label}</h2>
          <p className="family-tree-mono mt-1 font-mono text-[11px] text-slate-600">
            G{generationDisplayNumber(rootRow.generation, minGeneration)}{rootDates ? ` · ${rootDates}` : ""}
          </p>
          <div className="mt-3 flex gap-2 overflow-x-auto" role="group" aria-label="Filtrer les relations">
            {([
              ["nearby", "Proches"],
              ["ancestors", "Ascendance"],
              ["descendants", "Descendance"],
            ] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`min-h-11 rounded-full px-4 text-[11.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${filter === value ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>{label}</button>
            ))}
          </div>
        </header>
      ) : null}
      <div className="space-y-4 border-t border-slate-200 bg-slate-50 p-4">
      {generations.map((generation) => {
        const generationRows = rows.filter((row) => row.generation === generation);
        const root = generationRows.find((row) => row.isRoot);
        const spouses = generationRows.filter((row) => !row.isRoot && row.relationKind === "spouse");
        const siblings = generationRows.filter((row) => !row.isRoot && row.relationKind !== "spouse");
        const directParents = generation === -1 ? generationRows.filter((row) => row.relationKind === "parent") : [];
        const stepParents = generation === -1 ? generationRows.filter((row) => row.relationKind !== "parent") : [];
        return (
        <section key={generation} data-testid={`mobile-generation-${generation}`} aria-labelledby={`generation-${generation}`}>
          <h3 id={`generation-${generation}`} className="family-tree-mono mb-2 flex items-baseline gap-2 border-b border-slate-200 pb-1 font-mono text-[9.5px] font-medium tracking-[0.1em] text-slate-600">
            <span>G{generationDisplayNumber(generation, minGeneration)} · {generationSemanticLabel(generation)}</span><span className="ml-auto tracking-normal text-slate-600">{generationRows.length}</span>
          </h3>
          {root ? (
            <div className="space-y-2">
              <ul><MobilePersonCard row={root} /></ul>
              {spouses.length > 0 ? (
                <ul data-testid="mobile-spouses" aria-label="Conjoint·e(s)" className="grid grid-cols-1 gap-2">
                  {spouses.map((row) => <MobilePersonCard key={row.personId} row={row} />)}
                </ul>
              ) : null}
              {siblings.length > 0 ? (
                <ul data-testid="mobile-siblings" aria-label="Fratrie" className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                  {siblings.map((row) => <MobilePersonCard key={row.personId} row={row} />)}
                </ul>
              ) : null}
            </div>
          ) : generation === -1 ? (
            directParents.length > 0 && stepParents.length > 0 ? (
              <div className="space-y-2">
                <ul aria-label="Parents" className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                  {directParents.map((row) => <MobilePersonCard key={row.personId} row={row} />)}
                </ul>
                <ul aria-label="Beaux-parents" className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                  {stepParents.map((row) => <MobilePersonCard key={row.personId} row={row} />)}
                </ul>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                {[...directParents, ...stepParents].map((row) => <MobilePersonCard key={row.personId} row={row} />)}
              </ul>
            )
          ) : (
            <ul className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
              {generationRows.map((row) => <MobilePersonCard key={row.personId} row={row} />)}
            </ul>
          )}
        </section>
        );
      })}
      </div>
    </div>
  );
}
