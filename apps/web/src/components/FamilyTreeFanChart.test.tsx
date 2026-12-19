import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { FamilyTree } from "@testvibe/core";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

import { FamilyTreeFanChart } from "./FamilyTreeFanChart";

const person = (id: number, firstName: string, birthDate: string | null = null, deathDate: string | null = null) => ({
  person: { id, firstName, lastName: "Test", birthName: null, birthDate, deathDate, gender: null },
  generation: id === 1 ? 0 : -1,
});

function makeTree(): FamilyTree {
  return {
    rootId: 1,
    nodes: [person(1, "Racine"), person(2, "Parent", "1950-01-01", "2020-02-02"), person(3, "Deuxième parent au prénom long")],
    edges: [
      { type: "filiation", filiationId: 1, parentId: 2, childId: 1, role: "biologique" },
      { type: "filiation", filiationId: 2, parentId: 3, childId: 1, role: "biologique" },
    ],
  } as FamilyTree;
}

describe("FamilyTreeFanChart", () => {
  beforeEach(() => push.mockReset());

  it("rend le viewport défilable accessible au clavier", () => {
    render(<FamilyTreeFanChart tree={makeTree()} />);

    const viewport = screen.getByTestId("family-tree-fan-chart");
    viewport.focus();

    expect(viewport).toHaveFocus();
    expect(viewport).toHaveAccessibleName("Éventail des ancêtres défilable horizontalement");
  });

  it("affiche chaque ascendant et distingue la personne racine", () => {
    render(<FamilyTreeFanChart tree={makeTree()} />);

    expect(screen.getByRole("heading", { name: "Éventail d’ascendance" })).toBeInTheDocument();
    expect(screen.getByText("Racine Test · 2 générations · 3/3 connus")).toBeInTheDocument();
    expect(screen.getByText("0 manquant")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Racine Test, personne racine" })).toHaveClass("focus-visible:outline-2");
    expect(screen.getByText("1950 – 2020")).toBeInTheDocument();
    expect(screen.getByText("Deuxième parent a…")).toBeInTheDocument();
  });

  it("navigue vers la personne cliquée", () => {
    render(<FamilyTreeFanChart tree={makeTree()} />);
    fireEvent.click(screen.getByRole("link", { name: "Parent Test, génération 1" }));
    expect(push).toHaveBeenCalledWith("/?personId=2");
  });

  it("permet à la fixture d'exercer la navigation sans quitter sa surface", () => {
    render(<FamilyTreeFanChart tree={makeTree()} personRoute="/visual-fixtures/secondary" />);
    fireEvent.click(screen.getByRole("link", { name: "Parent Test, génération 1" }));
    expect(push).toHaveBeenCalledWith("/visual-fixtures/secondary?personId=2");
  });

  it("utilise role=group sur le SVG, fill-slate-600 sur les dates et conserve l’en-tête", () => {
    render(<FamilyTreeFanChart tree={makeTree()} />);

    const svg = screen.getByRole("group", { name: /^Éventail des ancêtres/ });
    expect(svg.tagName.toLowerCase()).toBe("svg");
    expect(screen.getByText("1950 – 2020")).toHaveClass("fill-slate-600");
    expect(screen.getByRole("heading", { name: "Éventail d’ascendance" })).toHaveStyle({ fontSize: "14px", fontWeight: "700" });
  });

  it("centre automatiquement scrollLeft sur la racine lorsque le viewport déborde", () => {
    const ownScrollWidth = Object.getOwnPropertyDescriptor(HTMLDivElement.prototype, "scrollWidth");
    const ownClientWidth = Object.getOwnPropertyDescriptor(HTMLDivElement.prototype, "clientWidth");
    Object.defineProperty(HTMLDivElement.prototype, "scrollWidth", { configurable: true, get: () => 720 });
    Object.defineProperty(HTMLDivElement.prototype, "clientWidth", { configurable: true, get: () => 318 });
    try {
      render(<FamilyTreeFanChart tree={makeTree()} />);
      expect(screen.getByTestId("family-tree-fan-chart").scrollLeft).toBe(201);
    } finally {
      if (ownScrollWidth) Object.defineProperty(HTMLDivElement.prototype, "scrollWidth", ownScrollWidth);
      else delete (HTMLDivElement.prototype as { scrollWidth?: number }).scrollWidth;
      if (ownClientWidth) Object.defineProperty(HTMLDivElement.prototype, "clientWidth", ownClientWidth);
      else delete (HTMLDivElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });

  it("rend un implexe et des IDs inversés sans clé dupliquée ni erreur", () => {
    const tree: FamilyTree = {
      rootId: 1,
      nodes: [
        { person: { id: 1, firstName: "Racine", lastName: "Test", birthName: null, birthDate: null, deathDate: null, gender: "M" }, generation: 0 },
        { person: { id: 20, firstName: "Père", lastName: "Test", birthName: null, birthDate: null, deathDate: null, gender: "M" }, generation: -1 },
        { person: { id: 10, firstName: "Mère", lastName: "Test", birthName: null, birthDate: null, deathDate: null, gender: "F" }, generation: -1 },
        { person: { id: 5, firstName: "Aïeul", lastName: "Commun", birthName: null, birthDate: null, deathDate: null, gender: "M" }, generation: -2 },
      ],
      edges: [
        { type: "filiation", filiationId: 1, parentId: 10, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 2, parentId: 20, childId: 1, role: "biologique" },
        { type: "filiation", filiationId: 3, parentId: 5, childId: 20, role: "biologique" },
        { type: "filiation", filiationId: 4, parentId: 5, childId: 10, role: "biologique" },
      ],
    } as FamilyTree;

    render(<FamilyTreeFanChart tree={tree} />);
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(screen.getAllByRole("link", { name: "Aïeul Commun, génération 2" })).toHaveLength(2);
  });

  it.each(["Enter", " "])("navigue au clavier avec %p", (key) => {
    render(<FamilyTreeFanChart tree={makeTree()} />);
    fireEvent.keyDown(screen.getByRole("link", { name: "Parent Test, génération 1" }), { key });
    expect(push).toHaveBeenCalledWith("/?personId=2");
  });
});
