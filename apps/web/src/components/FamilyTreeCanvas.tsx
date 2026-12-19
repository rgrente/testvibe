"use client";

import { useCallback, useEffect, useMemo, useRef, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Background, MiniMap, ReactFlow, useViewport, type EdgeTypes, type NodeTypes, type ReactFlowInstance } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { FamilyTree } from "@testvibe/core";
import {
  buildReactFlowGraph,
  GENERATION_ROW_HEIGHT,
  generationDisplayNumber,
  generationSemanticLabel,
  type FamilyTreeLayoutProfile,
  type PersonNodeData,
  type ReactFlowGraphNode,
} from "../lib/family-tree-layout";
import { PersonNode } from "./PersonNode";
import { UnionJunctionNode } from "./UnionJunctionNode";
import { FiliationEdge } from "./FiliationEdge";

const nodeTypes: NodeTypes = { person: PersonNode, unionJunction: UnionJunctionNode };
const edgeTypes: EdgeTypes = { filiation: FiliationEdge };

function isReducedMotion(): boolean {
  return typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
}

export interface FamilyTreeCanvasProps {
  tree: FamilyTree;
  profile?: FamilyTreeLayoutProfile;
  className?: string;
}

function GenerationBands({ generations }: { generations: number[] }) {
  const viewport = useViewport();
  const minGeneration = generations[0] ?? -2;
  return (
    <ol aria-label="Bandes de génération" className="family-tree-mono pointer-events-none absolute inset-0 z-10 font-mono text-[9.5px] tracking-[0.1em] text-slate-600">
      {generations.map((generation) => (
        <li
          key={generation}
          data-testid={`desktop-generation-band-${generation}`}
          className="absolute left-3 right-3 border-t border-slate-200 pt-1"
          style={{ top: viewport.y + generation * GENERATION_ROW_HEIGHT * viewport.zoom }}
        >
          G{generationDisplayNumber(generation, minGeneration)} · {generationSemanticLabel(generation)}
        </li>
      ))}
    </ol>
  );
}

function ZoomPercent() {
  const { zoom } = useViewport();
  return <output aria-label="Niveau de zoom" className="family-tree-mono min-w-14 px-2 text-center font-mono text-[11px] text-slate-600">{Math.round(zoom * 100)} %</output>;
}

export function FamilyTreeCanvas({ tree, profile = "desktop", className = "" }: FamilyTreeCanvasProps) {
  const router = useRouter();
  const instanceRef = useRef<ReactFlowInstance<ReactFlowGraphNode> | null>(null);
  const graph = useMemo(() => buildReactFlowGraph(tree, profile), [tree, profile]);
  const styledNodes = useMemo<ReactFlowGraphNode[]>(
    () => graph.nodes.map((node) =>
      node.type === "person"
        ? {
            ...node,
            className: "rounded-[10px] focus-visible:outline-2! focus-visible:outline-solid! focus-visible:outline-offset-2! focus-visible:outline-[var(--color-accent)]!",
          }
        : { ...node, focusable: false },
    ),
    [graph.nodes],
  );
  const generations = useMemo(
    () => [...new Set(tree.nodes.map((node) => node.generation))].sort((a, b) => a - b),
    [tree.nodes],
  );

  const navigateForPersonNode = useCallback((nodeId: string) => {
    if (nodeId === String(tree.rootId)) {
      router.push(`/persons/${nodeId}`);
    } else {
      router.push(`/?personId=${nodeId}`);
    }
  }, [router, tree.rootId]);

  const centerRoot = useCallback(() => {
    const root = graph.nodes.find((node) => node.id === String(tree.rootId));
    if (!root || !instanceRef.current) return;
    const width = profile === "mobile" ? 150 : (root.measured?.width ?? 184);
    const height = root.measured?.height ?? 64;
    void instanceRef.current.setCenter(root.position.x + width / 2, root.position.y + height / 2, {
      zoom: profile === "mobile" ? 1 : 0.9,
      duration: isReducedMotion() ? 0 : 250,
    });
  }, [graph.nodes, profile, tree.rootId]);

  const chooseFocusedPerson = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target as HTMLElement;
    if (target.closest("a")) return;
    const nodeId = target.closest<HTMLElement>("[data-id]")?.dataset.id;
    const node = graph.nodes.find((candidate) => candidate.id === nodeId);
    if (node?.type !== "person") return;
    event.preventDefault();
    navigateForPersonNode(node.id);
  }, [graph.nodes, navigateForPersonNode]);

  useEffect(() => {
    if (!instanceRef.current) return;
    const frame = window.requestAnimationFrame(centerRoot);
    window.addEventListener("resize", centerRoot);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", centerRoot);
    };
  }, [centerRoot]);

  return (
    <div
      data-testid={`family-tree-canvas-${profile}`}
      className={`relative w-full overflow-hidden rounded-[10px] border border-slate-200 bg-slate-50 ${profile === "desktop" ? "h-[600px]" : "h-[466px]"} ${className}`}
    >
      <ReactFlow
        nodes={styledNodes}
        edges={graph.edges}
        edgesFocusable={false}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onInit={(instance) => {
          instanceRef.current = instance;
          window.requestAnimationFrame(centerRoot);
        }}
        onNodeClick={(_event, node) => {
          if (node.type === "person") navigateForPersonNode(node.id);
        }}
        onKeyDown={chooseFocusedPerson}
        panOnDrag
        zoomOnPinch
        zoomOnDoubleClick={false}
        zoomOnScroll={profile === "desktop"}
        preventScrolling={profile === "desktop"}
        minZoom={0.45}
        maxZoom={1.8}
        proOptions={{ hideAttribution: true }}
      >
        {profile === "desktop" ? <GenerationBands generations={generations} /> : null}
        <Background gap={22} size={1} color="#d9dde3" />
        {profile === "desktop" ? (
          <MiniMap
            pannable
            zoomable
            nodeColor={(node) => {
              if (node.type === "unionJunction") return "transparent";
              const data = node.data as PersonNodeData | undefined;
              return data?.isRoot ? "#2563eb" : "#94a3b8";
            }}
            maskColor="rgba(241, 245, 249, 0.72)"
            className="rounded-lg! border! border-slate-200! bg-white/95! shadow-xs!"
          />
        ) : null}
        <div className="absolute bottom-12 left-3 z-10 flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs" aria-label="Contrôles de l’arbre">
          <button type="button" className="flex h-11 min-w-11 items-center justify-center border-r border-slate-200 text-xl hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600" onClick={() => instanceRef.current?.zoomOut({ duration: isReducedMotion() ? 0 : 150 })} aria-label="Zoom arrière">−</button>
          <ZoomPercent />
          <button type="button" className="flex h-11 min-w-11 items-center justify-center border-l border-slate-200 text-xl hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600" onClick={() => instanceRef.current?.zoomIn({ duration: isReducedMotion() ? 0 : 150 })} aria-label="Zoom avant">+</button>
        </div>
      </ReactFlow>
      <div className="absolute bottom-12 left-40 z-10 flex gap-2">
        <button type="button" className="flex h-11 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-medium shadow-xs hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600" onClick={() => instanceRef.current?.fitView({ padding: 0.12, duration: isReducedMotion() ? 0 : 200 })} aria-label="Ajuster l’arbre">Ajuster</button>
        <button type="button" className="flex h-11 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-medium shadow-xs hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600" onClick={centerRoot}>Recentrer</button>
      </div>
      <footer className="family-tree-mono absolute inset-x-0 bottom-0 z-10 flex h-9 items-center gap-3 border-t border-slate-200 bg-white px-4 font-mono text-[10.5px] text-slate-600">
        <span>{tree.nodes.length} personnes</span><span aria-hidden="true">·</span>
        <span>{generations.length} {generations.length === 1 ? "génération" : "générations"}</span><span aria-hidden="true">·</span>
        <span>{tree.edges.filter((edge) => edge.type === "union").length} {tree.edges.filter((edge) => edge.type === "union").length === 1 ? "union" : "unions"}</span>
        <span className="ml-auto hidden lg:inline">Espace + glisser pour déplacer · molette pour zoomer</span>
      </footer>
    </div>
  );
}
