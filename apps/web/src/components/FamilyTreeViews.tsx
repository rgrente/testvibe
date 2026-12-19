"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { FamilyTree } from "@testvibe/core";
import { FamilyTreeMobileList } from "./FamilyTreeMobileList";
import { FamilyTreeFanChart } from "./FamilyTreeFanChart";
import { SharedToolbar } from "./SharedToolbar";

const DynamicFamilyTreeCanvas = dynamic(
  () => import("./FamilyTreeCanvas").then((mod) => mod.FamilyTreeCanvas),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="flex h-[466px] w-full items-center justify-center rounded-[10px] border border-slate-200 bg-slate-50 text-sm text-slate-600 md:h-[600px]"
      >
        Chargement de l’arbre…
      </div>
    ),
  },
);

const DESKTOP_MEDIA_QUERY = "(min-width: 768px)";

function readIsDesktop(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
  }
  return window.innerWidth >= 768;
}

function subscribeIsDesktop(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
  if (typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", callback);
    return () => mediaQuery.removeEventListener("change", callback);
  }
  if (typeof mediaQuery.addListener === "function") {
    mediaQuery.addListener(callback);
    return () => mediaQuery.removeListener(callback);
  }
  return () => {};
}

type FamilyTreeView = "tree" | "list" | "fan";
const STORAGE_KEY = "family-tree-view";
const LEGACY_STORAGE_KEY = "family-tree-mobile-view";

export function FamilyTreeViews({
  tree,
  initialView = "tree",
  fanPersonRoute,
  rootControl,
  canEdit = false,
}: {
  tree: FamilyTree;
  initialView?: FamilyTreeView;
  fanPersonRoute?: string;
  rootControl?: ReactNode;
  canEdit?: boolean;
}) {
  const [view, setView] = useState<FamilyTreeView>(initialView);
  const [generationDepth, setGenerationDepth] = useState<number | null>(3);
  const [mobileCanvasOpen, setMobileCanvasOpen] = useState(false);
  const isDesktop = useSyncExternalStore(subscribeIsDesktop, readIsDesktop, () => false);

  const rootNode = tree.nodes.find((node) => node.person.id === tree.rootId);
  const rootLabel = rootNode ? `${rootNode.person.firstName} ${rootNode.person.lastName}`.trim() : null;

  const visibleTree = useMemo((): FamilyTree => {
    if (generationDepth === null) return tree;
    const visibleGenerations = new Set(
      [...new Set(tree.nodes.map((node) => node.generation))]
        .sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)
        .slice(0, generationDepth),
    );
    const nodes = tree.nodes.filter((node) => visibleGenerations.has(node.generation));
    const personIds = new Set(nodes.map((node) => node.person.id));
    const edges = tree.edges.filter((edge) => edge.type === "filiation"
      ? personIds.has(edge.parentId) && personIds.has(edge.childId)
      : edge.personIds.every((personId) => personIds.has(personId)));
    return { ...tree, nodes, edges };
  }, [generationDepth, tree]);

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved === "tree" || saved === "list" || saved === "fan") {
      setView(saved);
      window.localStorage.setItem(STORAGE_KEY, saved);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  }, []);

  const chooseView = (nextView: FamilyTreeView) => {
    setView(nextView);
    setMobileCanvasOpen(false);
    window.localStorage.setItem(STORAGE_KEY, nextView);
  };

  const showDepthToolbar = view === "tree" && (isDesktop || mobileCanvasOpen);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-canvas)] p-3 md:flex-nowrap" role="group" aria-label="Contrôles de l’arbre">
        {rootControl}
        <SharedToolbar label="Mode d’affichage" className="min-w-0 flex-wrap rounded-[var(--radius-md)] sm:flex-nowrap">
          {(["tree", "list", "fan"] as const).map((option) => (
            <button key={option} type="button" className={`rounded-md px-4 text-sm font-medium ${view === option ? "bg-slate-800 text-white" : "text-slate-700 hover:bg-slate-50"}`} aria-pressed={view === option} onClick={() => chooseView(option)}>
              {option === "tree" ? "Arbre" : option === "list" ? "Liste" : "Éventail"}
            </button>
          ))}
        </SharedToolbar>
        {rootLabel ? (
          <Link
            href={`/persons/${tree.rootId}`}
            aria-label={`Voir la fiche de ${rootLabel}`}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
          >
            Voir la fiche →
          </Link>
        ) : null}
      </div>
      {showDepthToolbar ? (
        <SharedToolbar label="Profondeur de l’arbre" compact className="mb-3 flex w-full min-w-0 flex-nowrap overflow-x-auto md:flex">
          <span key="depth-label" className="family-tree-mono flex shrink-0 items-center font-mono text-[9.5px] tracking-[0.09em] text-slate-600">GÉNÉRATIONS</span>
          {([2, 3, 4] as const).map((depth) => (
            <button key={depth} type="button" aria-label={`Afficher ${depth} générations`} aria-pressed={generationDepth === depth} onClick={() => setGenerationDepth(depth)} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md font-mono text-xs focus-visible:outline-2 focus-visible:outline-blue-600">
              <span className={`inline-flex h-7 min-w-7 items-center justify-center rounded ${generationDepth === depth ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>{depth}</span>
            </button>
          ))}
          <button key="depth-all" type="button" aria-label="Afficher tout l’arbre" aria-pressed={generationDepth === null} onClick={() => setGenerationDepth(null)} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md font-mono text-xs focus-visible:outline-2 focus-visible:outline-blue-600">
            <span className={`inline-flex h-7 items-center rounded px-2 ${generationDepth === null ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>Tout</span>
          </button>
          {canEdit ? (
            <Link key="add-person" href="/admin/persons" aria-label="Ajouter une personne" className="ml-auto flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
              <span className="inline-flex h-7 items-center rounded bg-blue-600 px-2 text-white">+ Personne</span>
            </Link>
          ) : null}
        </SharedToolbar>
      ) : null}
      {view === "tree" ? (
        isDesktop ? (
          <DynamicFamilyTreeCanvas tree={visibleTree} profile="desktop" />
        ) : (
          <div>
            <button
              type="button"
              className="mb-3 min-h-11 w-full rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              onClick={() => setMobileCanvasOpen((open) => !open)}
            >
              {mobileCanvasOpen ? "Revenir à la vue mobile" : "Ouvrir le canevas interactif"}
            </button>
            {mobileCanvasOpen
              ? <DynamicFamilyTreeCanvas tree={visibleTree} profile="mobile" />
              : <FamilyTreeMobileList tree={tree} />}
          </div>
        )
      ) : view === "list" ? <FamilyTreeMobileList tree={tree} /> : <FamilyTreeFanChart tree={tree} personRoute={fanPersonRoute} />}
    </>
  );
}
