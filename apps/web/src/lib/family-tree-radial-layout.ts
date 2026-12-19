import type { FamilyTree } from "@testvibe/core";

export interface RadialPersonNode {
  personId: number;
  sosa: number;
  label: string;
  generation: number;
  x: number;
  y: number;
  width: number;
  height: number;
  isRoot: boolean;
  birthDate: string | null;
  deathDate: string | null;
}

export interface RadialLink {
  parentId: number;
  childId: number;
  parentSosa: number;
  childSosa: number;
}

export interface RadialLayout {
  width: number;
  height: number;
  nodes: RadialPersonNode[];
  links: RadialLink[];
}

const MIN_WIDTH = 960;
const RING_GAP = 125;
const BOTTOM_PADDING = 70;
const MAX_HALF_WIDTH = 62;
const HORIZONTAL_MARGIN = 16;
const BOX_PADDING = 8;
const MAX_DEPTH = 12;

const ROLE_PRIORITY: Record<string, number> = {
  biologique: 0,
  adopte: 1,
  "beau-parent": 2,
};

function genderRank(gender: string | null): number {
  if (gender === "M") return 0;
  if (gender === "F") return 2;
  return 1;
}

function cardDimensionsForDepth(depth: number): { width: number; height: number } {
  if (depth <= 2) return { width: 124, height: 60 };
  if (depth === 3) return { width: 112, height: 52 };
  return { width: 96, height: 48 };
}

function sectorAngle(depth: number, sosa: number): number {
  if (depth === 0) return -Math.PI / 2;
  const slots = 2 ** depth;
  const index = sosa - slots;
  return Math.PI + ((index + 0.5) / slots) * Math.PI;
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  padding: number,
): boolean {
  return Math.abs(a.x - b.x) < (a.width + b.width) / 2 + padding
    && Math.abs(a.y - b.y) < (a.height + b.height) / 2 + padding;
}

type FamilyNode = FamilyTree["nodes"][number];

function compareParentsCanonical(a: FamilyNode, b: FamilyNode): number {
  const gDiff = genderRank(a.person.gender) - genderRank(b.person.gender);
  if (gDiff !== 0) return gDiff;
  const aDate = a.person.birthDate;
  const bDate = b.person.birthDate;
  if (aDate && bDate && aDate !== bDate) return aDate < bDate ? -1 : 1;
  if (aDate && !bDate) return -1;
  if (!aDate && bDate) return 1;
  return a.person.id - b.person.id;
}

/**
 * Calcule un éventail d'ascendants en numérotation Sosa-Stradonitz :
 * 1 = personne racine, 2n = père (demi-secteur gauche), 2n+1 = mère (droite).
 */
export function buildRadialLayout(tree: FamilyTree): RadialLayout {
  const nodeById = new Map(tree.nodes.map((node) => [node.person.id, node]));
  const parentsByChild = new Map<number, Map<number, number>>();

  for (const edge of tree.edges) {
    if (edge.type !== "filiation") continue;
    if (!nodeById.has(edge.parentId) || !nodeById.has(edge.childId)) continue;
    const parentRoles = parentsByChild.get(edge.childId) ?? new Map<number, number>();
    const rank = ROLE_PRIORITY[edge.role] ?? 3;
    const current = parentRoles.get(edge.parentId);
    if (current === undefined || rank < current) {
      parentRoles.set(edge.parentId, rank);
    }
    parentsByChild.set(edge.childId, parentRoles);
  }

  interface QueueEntry {
    personId: number;
    sosa: number;
    depth: number;
    path: Set<number>;
  }

  const entries: QueueEntry[] = [];
  const links: RadialLink[] = [];
  const queue: QueueEntry[] = [];

  if (nodeById.has(tree.rootId)) {
    queue.push({
      personId: tree.rootId,
      sosa: 1,
      depth: 0,
      path: new Set([tree.rootId]),
    });
  }

  for (let i = 0; i < queue.length; i += 1) {
    const current = queue[i]!;
    entries.push(current);
    if (current.depth >= MAX_DEPTH) continue;

    const candidateMap = parentsByChild.get(current.personId);
    if (!candidateMap || candidateMap.size === 0) continue;

    const candidates = [...candidateMap.entries()]
      .filter(([parentId]) => !current.path.has(parentId))
      .map(([parentId, roleRank]) => ({ node: nodeById.get(parentId)!, roleRank }))
      .sort((a, b) => a.roleRank - b.roleRank || compareParentsCanonical(a.node, b.node))
      .slice(0, 2)
      .map((item) => item.node);

    if (candidates.length === 0) continue;

    const assigned: Array<{ node: FamilyNode; sosa: number }> = [];
    if (candidates.length === 1) {
      const only = candidates[0]!;
      const slot = only.person.gender === "F" ? current.sosa * 2 + 1 : current.sosa * 2;
      assigned.push({ node: only, sosa: slot });
    } else {
      const [first, second] = [...candidates].sort(compareParentsCanonical);
      assigned.push(
        { node: first!, sosa: current.sosa * 2 },
        { node: second!, sosa: current.sosa * 2 + 1 },
      );
    }

    for (const { node: parentNode, sosa } of assigned) {
      const nextPath = new Set(current.path);
      nextPath.add(parentNode.person.id);
      links.push({
        parentId: parentNode.person.id,
        childId: current.personId,
        parentSosa: sosa,
        childSosa: current.sosa,
      });
      queue.push({
        personId: parentNode.person.id,
        sosa,
        depth: current.depth + 1,
        path: nextPath,
      });
    }
  }

  const entriesByDepth = new Map<number, QueueEntry[]>();
  for (const entry of entries) {
    const group = entriesByDepth.get(entry.depth) ?? [];
    group.push(entry);
    entriesByDepth.set(entry.depth, group);
  }

  const maxDepth = entries.reduce((max, entry) => Math.max(max, entry.depth), 0);
  const ringRadii: number[] = [0];
  const placedRelative: Array<{ x: number; y: number; width: number; height: number }> = [
    { x: 0, y: 0, ...cardDimensionsForDepth(0) },
  ];

  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const depthEntries = (entriesByDepth.get(depth) ?? []).sort((a, b) => a.sosa - b.sosa);
    const { width: boxWidth, height: boxHeight } = cardDimensionsForDepth(depth);
    let radius = depth === 1 ? RING_GAP : ringRadii[depth - 1]! + RING_GAP;

    const slots = 2 ** depth;
    for (let k = 0; k < slots - 1; k += 1) {
      const a1 = sectorAngle(depth, slots + k);
      const a2 = sectorAngle(depth, slots + k + 1);
      const dx = Math.abs(Math.cos(a2) - Math.cos(a1));
      const dy = Math.abs(Math.sin(a2) - Math.sin(a1));
      const reqX = dx > 1e-9 ? (boxWidth + BOX_PADDING) / dx : Number.POSITIVE_INFINITY;
      const reqY = dy > 1e-9 ? (boxHeight + BOX_PADDING) / dy : Number.POSITIVE_INFINITY;
      const required = Math.min(reqX, reqY);
      if (Number.isFinite(required) && required > radius) {
        radius = Math.ceil(required);
      }
    }

    const computeBoxes = (candidateRadius: number) =>
      depthEntries.map((entry) => {
        const angle = sectorAngle(depth, entry.sosa);
        return {
          x: Math.cos(angle) * candidateRadius,
          y: Math.sin(angle) * candidateRadius,
          width: boxWidth,
          height: boxHeight,
        };
      });

    while (true) {
      const boxes = computeBoxes(radius);
      const hitsPrevious = boxes.some((box) =>
        placedRelative.some((prev) => boxesOverlap(box, prev, BOX_PADDING)));
      const hitsSibling = boxes.some((box, i) =>
        boxes.some((other, j) => j > i && boxesOverlap(box, other, BOX_PADDING)));
      if (!hitsPrevious && !hitsSibling) {
        placedRelative.push(...boxes);
        break;
      }
      radius += 12;
    }

    ringRadii[depth] = radius;
  }

  const maxRadius = Math.max(150, ringRadii[maxDepth] ?? 0);
  const width = Math.max(MIN_WIDTH, Math.ceil(2 * (maxRadius + MAX_HALF_WIDTH + HORIZONTAL_MARGIN)));
  const height = Math.ceil(maxRadius + BOTTOM_PADDING + 40);
  const centerX = width / 2;
  const centerY = height - BOTTOM_PADDING;

  const nodes: RadialPersonNode[] = entries
    .sort((a, b) => a.depth - b.depth || a.sosa - b.sosa)
    .map((entry) => {
      const source = nodeById.get(entry.personId)!;
      const { width: nodeWidth, height: nodeHeight } = cardDimensionsForDepth(entry.depth);
      const angle = sectorAngle(entry.depth, entry.sosa);
      const distance = ringRadii[entry.depth] ?? 0;
      return {
        personId: entry.personId,
        sosa: entry.sosa,
        label: `${source.person.firstName} ${source.person.lastName}`.trim(),
        generation: entry.depth,
        x: centerX + Math.cos(angle) * distance,
        y: centerY + Math.sin(angle) * distance,
        width: nodeWidth,
        height: nodeHeight,
        isRoot: entry.sosa === 1,
        birthDate: source.person.birthDate,
        deathDate: source.person.deathDate,
      };
    });

  return { width, height, nodes, links };
}
