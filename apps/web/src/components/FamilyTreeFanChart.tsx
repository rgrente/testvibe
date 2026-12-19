"use client";

import { useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import type { FamilyTree } from "@testvibe/core";
import { buildRadialLayout } from "../lib/family-tree-radial-layout";

export function FamilyTreeFanChart({ tree, personRoute = "/" }: { tree: FamilyTree; personRoute?: string }) {
  const router = useRouter();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const layout = useMemo(() => buildRadialLayout(tree), [tree]);
  const positions = useMemo(() => new Map(layout.nodes.map((node) => [node.sosa, node])), [layout.nodes]);
  const root = layout.nodes.find((node) => node.isRoot);
  const rootX = root?.x;
  const generations = Math.max(1, ...layout.nodes.map((node) => node.generation + 1));
  const possiblePeople = (2 ** generations) - 1;
  const missingPeople = Math.max(0, possiblePeople - layout.nodes.length);
  const minNodeHeight = layout.nodes.length > 0 ? Math.min(...layout.nodes.map((node) => node.height)) : 60;
  const minSvgWidth = Math.max(
    720,
    minNodeHeight < 60 || layout.width > 960 ? Math.ceil(layout.width * (46 / minNodeHeight)) : 720,
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || viewport.scrollWidth <= viewport.clientWidth) return;
    const ratio = rootX !== undefined && layout.width > 0 ? rootX / layout.width : 0.5;
    viewport.scrollLeft = Math.max(0, Math.round(viewport.scrollWidth * ratio - viewport.clientWidth / 2));
  }, [layout.width, rootX, tree.rootId]);

  return (
    <section className="w-full min-w-0 max-w-full overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-subtle)]" aria-labelledby="fan-heading">
      <h2 id="fan-heading" aria-label="Éventail d’ascendance" className="w-fit text-[var(--color-ink)]" style={{ fontSize: "14px", fontWeight: 700, lineHeight: "normal" }}>Éventail d&apos;ascendance</h2>
      <p className="family-tree-mono mt-1 text-[10.5px] text-[var(--color-muted)]">
        {root?.label ?? "Personne racine"} · {generations} générations · {layout.nodes.length}/{possiblePeople} connus
      </p>
      <div
        ref={viewportRef}
        className="mt-4 min-w-0 max-w-full overflow-x-auto rounded-[var(--radius-card)] bg-[var(--color-canvas)] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
        data-testid="family-tree-fan-chart"
        tabIndex={0}
        aria-label="Éventail des ancêtres défilable horizontalement"
      >
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="min-h-[440px] min-w-[720px] w-full"
        style={minSvgWidth > 720 ? { minWidth: `${minSvgWidth}px` } : undefined}
        role="group"
        aria-labelledby="fan-chart-title fan-chart-description"
      >
        <title id="fan-chart-title">Éventail des ancêtres</title>
        <desc id="fan-chart-description">La personne racine est au centre, ses ancêtres sont répartis en numérotation Sosa-Stradonitz par génération.</desc>
        <g stroke="#cbd5e1" strokeWidth="2" fill="none">
          {layout.links.map((link) => {
            const parent = positions.get(link.parentSosa)!;
            const child = positions.get(link.childSosa)!;
            return <line key={`${link.parentSosa}-${link.childSosa}`} x1={child.x} y1={child.y} x2={parent.x} y2={parent.y} />;
          })}
        </g>
        {layout.nodes.map((node) => {
          const dates = [node.birthDate?.slice(0, 4), node.deathDate?.slice(0, 4)].filter(Boolean).join(" – ");
          const maxChars = node.width >= 120 ? 18 : node.width >= 108 ? 15 : 13;
          const displayLabel = node.label.length > maxChars ? `${node.label.slice(0, maxChars - 1)}…` : node.label;
          const nameClass = node.width >= 120
            ? "fill-slate-900 text-[13px] font-semibold"
            : node.width >= 108
              ? "fill-slate-900 text-[12px] font-semibold"
              : "fill-slate-900 text-[11px] font-semibold";
          const dateY = node.height <= 48 ? 13 : 15;
          const nameY = dates ? -3 : (node.height <= 48 ? 4 : 5);
          return (
            <g key={node.sosa} transform={`translate(${node.x}, ${node.y})`} role="link" tabIndex={0} aria-label={`${node.label}${node.isRoot ? ", personne racine" : `, génération ${node.generation}`}`} className="cursor-pointer outline-2 outline-transparent focus-visible:outline-2 focus-visible:outline-blue-500" onClick={() => router.push(`${personRoute}?personId=${node.personId}`)} onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                router.push(`${personRoute}?personId=${node.personId}`);
              }
            }}>
              <rect x={-node.width / 2} y={-node.height / 2} width={node.width} height={node.height} rx="8" fill={node.isRoot ? "#eff6ff" : "white"} stroke={node.isRoot ? "#2563eb" : "#94a3b8"} strokeWidth={node.isRoot ? 3 : 1.5} />
              <text textAnchor="middle" y={nameY} className={nameClass}>{displayLabel}</text>
              {dates ? <text textAnchor="middle" y={dateY} className="fill-slate-600 text-[11px]">{dates}</text> : null}
            </g>
          );
        })}
      </svg>
      </div>
      <p className="family-tree-mono mt-3 text-center text-[10px] text-[var(--color-muted)]">{missingPeople} manquant{missingPeople > 1 ? "s" : ""}</p>
    </section>
  );
}
