import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { FamilyTree } from "@testvibe/core";
import { FamilyTreeMobileList } from "./FamilyTreeMobileList";
import { grenteRenaultTree } from "../test-fixtures/grente-renault-tree";

function makeTree(): FamilyTree {
  return {
    rootId: 2,
    nodes: [
      { person: { id: 1, firstName: "Ada", lastName: "Lovelace", birthName: "Byron", birthDate: "1815-12-10", deathDate: null, gender: "F" } as any, generation: -1 },
      { person: { id: 5, firstName: "Charles", lastName: "Babbage", birthName: null, birthDate: null, deathDate: null, gender: "M" } as any, generation: -1 },
      { person: { id: 2, firstName: "Byron", lastName: "King", birthDate: "1950-05-12", deathDate: null, gender: "M" } as any, generation: 0 },
      { person: { id: 3, firstName: "Anne", lastName: "King", birthDate: "1952-01-01", deathDate: null, gender: "F" } as any, generation: 0 },
      { person: { id: 4, firstName: "Ralph", lastName: "King", birthDate: null, deathDate: null, gender: "M" } as any, generation: 1 },
    ],
    edges: [],
  };
}

describe("FamilyTreeMobileList", () => {
  it("regroupe les personnes sans indentation avec h2 pour le focus et h3 pour les générations", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);

    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Byron King" })).toBeInTheDocument();

    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "G2 · PARENTS2",
      "G3 · MOI & FRATRIE2",
      "G4 · ENFANTS1",
    ]);
    expect(screen.getByTestId("mobile-row-1")).toHaveStyle({ paddingLeft: "0px" });
    expect(screen.getByTestId("mobile-row-4")).toHaveStyle({ paddingLeft: "0px" });
  });

  it("affiche une ligne par Person avec son nom complet", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getAllByText("Byron King")).toHaveLength(2);
    expect(screen.getByText("Ralph King")).toBeInTheDocument();
  });

  it("marque la racine avec le badge FOCUS et ouvre sa fiche au clic", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);
    const rootRow = screen.getByTestId("mobile-row-2");
    expect(rootRow).toHaveTextContent("FOCUS");
    expect(rootRow).toHaveAttribute("aria-current", "true");
    expect(within(rootRow).getByRole("link", { name: "Voir la fiche de Byron King" })).toHaveAttribute("href", "/persons/2");
    expect(screen.getByTestId("mobile-row-1")).not.toHaveTextContent("FOCUS");
  });

  it("affiche distinctement le nom de naissance accordé seulement lorsqu'il existe", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);
    expect(screen.getByTestId("mobile-row-1")).toHaveTextContent("Nom de naissance : Byron");
    expect(screen.getByTestId("mobile-row-1")).toHaveTextContent("née Byron");
    expect(screen.getByTestId("mobile-row-2")).not.toHaveTextContent("Nom de naissance");
  });

  it("compose les ascendants en grille et n'impose plus de troncature horizontale sur la fratrie", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);
    expect(screen.getByTestId("mobile-generation--1").querySelector("ul")).toHaveClass("grid");
    expect(screen.getByTestId("mobile-siblings")).not.toHaveClass("overflow-x-auto");
    expect(screen.getByTestId("mobile-siblings")).toHaveClass("grid");
  });

  it("rend l’en-tête focus et les filtres tactiles", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);

    expect(screen.getByRole("heading", { level: 2, name: "Byron King" })).toBeInTheDocument();
    expect(screen.getByText((content, element) => element?.tagName === "P" && content.startsWith("G3"))).toHaveClass("font-mono", "text-slate-600");
    for (const name of ["Proches", "Ascendance", "Descendance"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("min-h-11");
    }
    expect(screen.getByRole("button", { name: "Proches" })).toHaveAttribute("aria-pressed", "true");
  });

  it("filtre les branches et permet de recentrer ou d'ouvrir la fiche au clavier ou au toucher", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);

    const ada = screen.getByRole("link", { name: "Centrer l’arbre sur Ada Lovelace" });
    expect(ada).toHaveAttribute("href", "/?personId=1");
    expect(ada).toHaveClass("min-h-11", "focus-visible:outline-2");

    const adaProfile = screen.getByRole("link", { name: "Voir la fiche de Ada Lovelace" });
    expect(adaProfile).toHaveAttribute("href", "/persons/1");
    expect(adaProfile).toHaveClass("min-h-11", "min-w-11");

    fireEvent.click(screen.getByRole("button", { name: "Ascendance" }));
    expect(screen.getByTestId("mobile-generation--1")).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-generation-1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Descendance" }));
    expect(screen.queryByTestId("mobile-generation--1")).not.toBeInTheDocument();
    expect(screen.getByTestId("mobile-generation-1")).toBeInTheDocument();
  });

  it.each([0, 1, 2, 4])("affiche 100 %% des %i membres de la fratrie sans troncature +N", (count) => {
    const tree = makeTree();
    tree.nodes = tree.nodes.filter((node) => node.generation !== 0 || node.person.id === tree.rootId);
    for (let index = 0; index < count; index += 1) {
      tree.nodes.push({
        person: { id: 20 + index, firstName: `Frère ${index}`, lastName: "King", birthDate: `195${index}-01-01`, deathDate: null, gender: "M" } as any,
        generation: 0,
      });
    }

    render(<FamilyTreeMobileList tree={tree} />);

    expect(screen.queryAllByTestId(/^mobile-row-2[0-9]$/)).toHaveLength(count);
    expect(screen.queryByText(/^\+\d+$/)).not.toBeInTheDocument();
  });

  it("sépare Parents/Beaux-parents et Conjoint·e/Fratrie sur grenteRenaultTree et affiche † 2020", () => {
    render(<FamilyTreeMobileList tree={grenteRenaultTree} />);

    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Romain Grente" })).toBeInTheDocument();

    const parentsList = screen.getByRole("list", { name: "Parents" });
    expect(within(parentsList).getByTestId("mobile-row-1")).toHaveTextContent("Parent");
    expect(within(parentsList).getByTestId("mobile-row-2")).toHaveTextContent("née Moreau");

    const stepParentsList = screen.getByRole("list", { name: "Beaux-parents" });
    expect(within(stepParentsList).getByTestId("mobile-row-3")).toHaveTextContent("Beau-parent");
    expect(within(stepParentsList).getByTestId("mobile-row-3")).toHaveTextContent("† 2020");
    expect(within(stepParentsList).getByTestId("mobile-row-4")).toHaveTextContent("Beau-parent");

    const spousesList = screen.getByTestId("mobile-spouses");
    expect(within(spousesList).getByTestId("mobile-row-6")).toHaveTextContent("Conjoint·e");

    const siblingsList = screen.getByTestId("mobile-siblings");
    expect(within(siblingsList).queryByTestId("mobile-row-6")).not.toBeInTheDocument();
    expect(within(siblingsList).getAllByTestId(/^mobile-row-/)).toHaveLength(3);
    expect(screen.queryByText(/^\+\d+$/)).not.toBeInTheDocument();
  });

  it("affiche dates et compteurs en JetBrains Mono sans perdre les données partielles", () => {
    render(<FamilyTreeMobileList tree={makeTree()} />);
    expect(screen.getByText("* 10/12/1815")).toHaveClass("font-mono", "text-slate-600");
    expect(screen.getByTestId("mobile-generation-1")).toHaveTextContent("1");
    expect(screen.getByTestId("mobile-row-4")).toBeInTheDocument();
  });
});
