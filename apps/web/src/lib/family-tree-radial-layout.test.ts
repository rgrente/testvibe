import { describe, expect, it } from "vitest";
import type { FamilyTree } from "@testvibe/core";
import { buildRadialLayout, type RadialPersonNode } from "./family-tree-radial-layout";

const person = (
  id: number,
  firstName: string,
  gender: "M" | "F" | "autre" | null = null,
  birthDate: string | null = null,
) => ({
  person: { id, firstName, lastName: "Test", birthName: null, birthDate, deathDate: null, gender },
  generation: id === 1 ? 0 : -1,
});

function orientation(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function segmentsProperlyIntersect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean {
  const o1 = orientation(a.x, a.y, b.x, b.y, c.x, c.y);
  const o2 = orientation(a.x, a.y, b.x, b.y, d.x, d.y);
  const o3 = orientation(c.x, c.y, d.x, d.y, a.x, a.y);
  const o4 = orientation(c.x, c.y, d.x, d.y, b.x, b.y);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function assertNoOverlapsOrCrossings(layout: ReturnType<typeof buildRadialLayout>) {
  for (let i = 0; i < layout.nodes.length; i += 1) {
    const a = layout.nodes[i]!;
    for (let j = i + 1; j < layout.nodes.length; j += 1) {
      const b = layout.nodes[j]!;
      const overlaps = Math.abs(a.x - b.x) < (a.width + b.width) / 2
        && Math.abs(a.y - b.y) < (a.height + b.height) / 2;
      expect(overlaps, `chevauchement entre sosa ${a.sosa} et sosa ${b.sosa}`).toBe(false);
    }
  }

  const bySosa = new Map<number, RadialPersonNode>(layout.nodes.map((node) => [node.sosa, node]));
  for (let i = 0; i < layout.links.length; i += 1) {
    const l1 = layout.links[i]!;
    const p1 = bySosa.get(l1.parentSosa)!;
    const c1 = bySosa.get(l1.childSosa)!;
    for (let j = i + 1; j < layout.links.length; j += 1) {
      const l2 = layout.links[j]!;
      if (
        l1.parentSosa === l2.parentSosa
        || l1.parentSosa === l2.childSosa
        || l1.childSosa === l2.parentSosa
        || l1.childSosa === l2.childSosa
      ) {
        continue;
      }
      const p2 = bySosa.get(l2.parentSosa)!;
      const c2 = bySosa.get(l2.childSosa)!;
      expect(
        segmentsProperlyIntersect(c1, p1, c2, p2),
        `croisement entre ${l1.childSosa}->${l1.parentSosa} et ${l2.childSosa}->${l2.parentSosa}`,
      ).toBe(false);
    }
  }
}

function buildCompleteBinaryTree(generations: number): FamilyTree {
  const total = 2 ** generations - 1;
  const nodes = Array.from({ length: total }, (_, index) => {
    const sosa = index + 1;
    const gender = sosa === 1 ? "M" : sosa % 2 === 0 ? "M" : "F";
    return person(sosa, `Personne ${sosa}`, gender);
  });
  const edges = Array.from({ length: total - 1 }, (_, index) => ({
    type: "filiation" as const,
    filiationId: index + 1,
    parentId: index + 2,
    childId: Math.floor(index / 2) + 1,
    role: "biologique" as const,
  }));
  return { rootId: 1, nodes, edges } as FamilyTree;
}

describe("buildRadialLayout", () => {
  it("place la racine au centre bas et répartit ses ascendants sur un anneau", () => {
    const tree: FamilyTree = {
      rootId: 1,
      nodes: [person(1, "Racine"), person(2, "Parent A"), person(3, "Parent B")] as FamilyTree["nodes"],
      edges: [
        { type: "filiation", filiationId: 1, parentId: 2, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 2, parentId: 3, childId: 1, role: "biologique" },
      ],
    };
    const layout = buildRadialLayout(tree);
    const root = layout.nodes.find((node) => node.personId === 1)!;
    const parents = layout.nodes.filter((node) => node.generation === 1);

    expect(root.isRoot).toBe(true);
    expect(root.sosa).toBe(1);
    expect(root.x).toBe(layout.width / 2);
    expect(parents).toHaveLength(2);
    expect(parents.every((node) => node.y < root.y)).toBe(true);
    expect(layout.links).toHaveLength(2);
  });

  it("écarte les descendants et partenaires qui ne sont pas des ascendants", () => {
    const tree: FamilyTree = {
      rootId: 1,
      nodes: [person(1, "Racine"), person(2, "Enfant"), person(3, "Partenaire")] as FamilyTree["nodes"],
      edges: [
        { type: "filiation", filiationId: 1, parentId: 1, childId: 2, role: "biologique" },
        { type: "union", unionId: 1, personIds: [1, 3] },
      ],
    };
    expect(buildRadialLayout(tree).nodes.map((node) => node.personId)).toEqual([1]);
  });

  it("dimensionne le canevas pour contenir toutes les générations", () => {
    const layout = buildRadialLayout(buildCompleteBinaryTree(5));

    expect(Math.max(...layout.nodes.map((node) => node.generation))).toBe(4);
    for (const node of layout.nodes) {
      expect(node.height).toBeGreaterThanOrEqual(48);
      expect(node.x - node.width / 2).toBeGreaterThanOrEqual(0);
      expect(node.x + node.width / 2).toBeLessThanOrEqual(layout.width);
      expect(node.y - node.height / 2).toBeGreaterThanOrEqual(0);
      expect(node.y + node.height / 2).toBeLessThanOrEqual(layout.height);
    }
    assertNoOverlapsOrCrossings(layout);
  });

  it("place les ancêtres selon Sosa-Stradonitz même quand les IDs SQLite sont inversés", () => {
    const tree: FamilyTree = {
      rootId: 1,
      nodes: [
        person(1, "Romain", "M"),
        person(10, "Mère", "F"),
        person(20, "Père", "M"),
        person(30, "Grand-mère pat", "F"),
        person(40, "Grand-père pat", "M"),
        person(50, "Grand-mère mat", "F"),
        person(60, "Grand-père mat", "M"),
      ] as FamilyTree["nodes"],
      edges: [
        { type: "filiation", filiationId: 1, parentId: 10, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 2, parentId: 20, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 3, parentId: 30, childId: 20, role: "biologique" },
        { type: "filiation", filiationId: 4, parentId: 40, childId: 20, role: "biologique" },
        { type: "filiation", filiationId: 5, parentId: 50, childId: 10, role: "biologique" },
        { type: "filiation", filiationId: 6, parentId: 60, childId: 10, role: "biologique" },
      ],
    };

    const layout = buildRadialLayout(tree);
    const byId = new Map(layout.nodes.map((node) => [node.personId, node]));
    const centerX = layout.width / 2;

    expect(byId.get(20)?.sosa).toBe(2);
    expect(byId.get(10)?.sosa).toBe(3);
    expect(byId.get(20)!.x).toBeLessThan(centerX);
    expect(byId.get(10)!.x).toBeGreaterThan(centerX);
    expect(byId.get(40)?.sosa).toBe(4);
    expect(byId.get(30)?.sosa).toBe(5);
    expect(byId.get(60)?.sosa).toBe(6);
    expect(byId.get(50)?.sosa).toBe(7);
    expect(byId.get(40)!.x).toBeLessThan(byId.get(30)!.x);
    expect(byId.get(30)!.x).toBeLessThan(byId.get(60)!.x);
    expect(byId.get(60)!.x).toBeLessThan(byId.get(50)!.x);
    assertNoOverlapsOrCrossings(layout);
  });

  it("évite tout chevauchement et croisement sur 4 et 6 générations complètes", () => {
    for (const generations of [4, 6]) {
      const layout = buildRadialLayout(buildCompleteBinaryTree(generations));
      expect(layout.nodes).toHaveLength(2 ** generations - 1);
      expect(layout.nodes.every((node) => node.height >= 48)).toBe(true);
      assertNoOverlapsOrCrossings(layout);
    }
  });

  it("place un parent unique selon son genre (2n père/inconnu, 2n+1 mère)", () => {
    const motherOnly: FamilyTree = {
      rootId: 1,
      nodes: [person(1, "Racine"), person(2, "Mère", "F")] as FamilyTree["nodes"],
      edges: [{ type: "filiation", filiationId: 1, parentId: 2, childId: 1, role: "biologique" }],
    };
    const motherLayout = buildRadialLayout(motherOnly);
    const mother = motherLayout.nodes.find((node) => node.personId === 2)!;
    expect(mother.sosa).toBe(3);
    expect(mother.x).toBeGreaterThan(motherLayout.width / 2);

    const fatherOnly: FamilyTree = {
      rootId: 1,
      nodes: [person(1, "Racine"), person(2, "Père", "M")] as FamilyTree["nodes"],
      edges: [{ type: "filiation", filiationId: 1, parentId: 2, childId: 1, role: "biologique" }],
    };
    const fatherLayout = buildRadialLayout(fatherOnly);
    const father = fatherLayout.nodes.find((node) => node.personId === 2)!;
    expect(father.sosa).toBe(2);
    expect(father.x).toBeLessThan(fatherLayout.width / 2);

    const unknownOnly: FamilyTree = {
      rootId: 1,
      nodes: [person(1, "Racine"), person(2, "Parent", null)] as FamilyTree["nodes"],
      edges: [{ type: "filiation", filiationId: 1, parentId: 2, childId: 1, role: "biologique" }],
    };
    const unknownLayout = buildRadialLayout(unknownOnly);
    expect(unknownLayout.nodes.find((node) => node.personId === 2)?.sosa).toBe(2);
  });

  it("duplique proprement un ancêtre en implexe avec des numéros Sosa distincts", () => {
    const tree: FamilyTree = {
      rootId: 1,
      nodes: [
        person(1, "Racine", "M"),
        person(2, "Père", "M"),
        person(3, "Mère", "F"),
        person(4, "Aïeul commun", "M"),
      ] as FamilyTree["nodes"],
      edges: [
        { type: "filiation", filiationId: 1, parentId: 2, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 2, parentId: 3, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 3, parentId: 4, childId: 2, role: "biologique" },
        { type: "filiation", filiationId: 4, parentId: 4, childId: 3, role: "biologique" },
      ],
    };
    const layout = buildRadialLayout(tree);
    const occurrences = layout.nodes.filter((node) => node.personId === 4);
    expect(occurrences.map((node) => node.sosa)).toEqual([4, 6]);
    expect(new Set(layout.nodes.map((node) => node.sosa)).size).toBe(layout.nodes.length);
    assertNoOverlapsOrCrossings(layout);
  });

  it("privilégie les filiations biologiques et adoptives devant beau-parent", () => {
    const tree: FamilyTree = {
      rootId: 1,
      nodes: [
        person(1, "Racine", "M"),
        person(2, "Beau-père", "M"),
        person(3, "Père bio", "M"),
        person(4, "Mère adoptive", "F"),
      ] as FamilyTree["nodes"],
      edges: [
        { type: "filiation", filiationId: 1, parentId: 2, childId: 1, role: "beau-parent" },
        { type: "filiation", filiationId: 2, parentId: 3, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 3, parentId: 4, childId: 1, role: "adopte" },
      ],
    };
    const layout = buildRadialLayout(tree);
    expect(layout.nodes.find((node) => node.sosa === 2)?.personId).toBe(3);
    expect(layout.nodes.find((node) => node.sosa === 3)?.personId).toBe(4);
    expect(layout.nodes.some((node) => node.personId === 2)).toBe(false);
  });
});
