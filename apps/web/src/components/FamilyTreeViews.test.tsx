import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";

vi.mock("./FamilyTreeCanvas", () => ({
  FamilyTreeCanvas: ({ profile, tree }: { profile: string; tree: { nodes: unknown[] } }) => <div data-testid={`canvas-${profile}`}>{tree.nodes.length}</div>,
}));
vi.mock("./FamilyTreeMobileList", () => ({
  FamilyTreeMobileList: () => <div data-testid="mobile-list" />,
}));
vi.mock("./FamilyTreeFanChart", () => ({
  FamilyTreeFanChart: () => <div data-testid="fan-chart" />,
}));

import { FamilyTreeViews } from "./FamilyTreeViews";

const tree = {
  rootId: 1,
  nodes: [{ person: { id: 1, firstName: "Ada", lastName: "Lovelace" }, generation: 0 }],
  edges: [],
} as never;

const originalMatchMedia = window.matchMedia;

function setDesktopViewport(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(min-width: 768px)" ? matches : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

describe("FamilyTreeViews", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setDesktopViewport(true);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("monte uniquement le canevas desktop en viewport >= 768 px", async () => {
    render(<FamilyTreeViews tree={tree} />);
    expect(await screen.findByTestId("canvas-desktop")).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-list")).not.toBeInTheDocument();
    expect(screen.queryByTestId("canvas-mobile")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Arbre" })).toHaveAttribute("aria-pressed", "true");
  });

  it("monte uniquement la liste mobile par défaut sur viewport < 768 px sans barre de profondeur", () => {
    setDesktopViewport(false);
    render(<FamilyTreeViews tree={tree} />);
    expect(screen.getByTestId("mobile-list")).toBeInTheDocument();
    expect(screen.queryByTestId("canvas-mobile")).not.toBeInTheDocument();
    expect(screen.queryByTestId("canvas-desktop")).not.toBeInTheDocument();
    expect(screen.queryByRole("toolbar", { name: "Profondeur de l’arbre" })).not.toBeInTheDocument();
  });

  it("permet d’ouvrir puis de refermer le canevas mobile interactif en exposant la profondeur", async () => {
    setDesktopViewport(false);
    render(<FamilyTreeViews tree={tree} />);

    fireEvent.click(screen.getByRole("button", { name: "Ouvrir le canevas interactif" }));
    expect(await screen.findByTestId("canvas-mobile")).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-list")).not.toBeInTheDocument();
    expect(screen.queryByTestId("canvas-desktop")).not.toBeInTheDocument();
    expect(screen.getByRole("toolbar", { name: "Profondeur de l’arbre" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Revenir à la vue mobile" }));
    expect(screen.getByTestId("mobile-list")).toBeInTheDocument();
    expect(screen.queryByTestId("canvas-mobile")).not.toBeInTheDocument();
    expect(screen.queryByRole("toolbar", { name: "Profondeur de l’arbre" })).not.toBeInTheDocument();
  });

  it("bascule vers la liste et mémorise le choix localement sans monter de canevas", () => {
    render(<FamilyTreeViews tree={tree} />);
    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    expect(screen.getByTestId("mobile-list")).toBeInTheDocument();
    expect(screen.queryByTestId("canvas-desktop")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("family-tree-view")).toBe("list");
  });

  it("restaure le mode mémorisé pendant la navigation", () => {
    window.localStorage.setItem("family-tree-view", "list");
    render(<FamilyTreeViews tree={tree} />);
    expect(screen.getByTestId("mobile-list")).toBeInTheDocument();
  });

  it("bascule vers l’éventail et mémorise le choix", () => {
    render(<FamilyTreeViews tree={tree} />);
    fireEvent.click(screen.getByRole("button", { name: "Éventail" }));
    expect(screen.getByTestId("fan-chart")).toBeInTheDocument();
    expect(screen.queryByTestId("canvas-desktop")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("family-tree-view")).toBe("fan");
  });

  it("permet à une fixture de démarrer sur l’éventail sans contourner la toolbar", () => {
    render(<FamilyTreeViews tree={tree} initialView="fan" />);
    expect(screen.getByRole("button", { name: "Éventail" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("fan-chart")).toBeInTheDocument();
  });

  it("migre le choix mémorisé sous l’ancienne clé", () => {
    window.localStorage.setItem("family-tree-mobile-view", "fan");
    render(<FamilyTreeViews tree={tree} />);
    expect(screen.getByTestId("fan-chart")).toBeInTheDocument();
    expect(window.localStorage.getItem("family-tree-view")).toBe("fan");
    expect(window.localStorage.getItem("family-tree-mobile-view")).toBeNull();
  });

  it("réunit la personne racine, les modes et Voir la fiche dans une toolbar responsive sur les 3 vues", () => {
    render(<FamilyTreeViews tree={tree} rootControl={<label>Personne racine<select /></label>} />);

    const toolbar = screen.getByRole("group", { name: "Contrôles de l’arbre" });
    expect(toolbar).toHaveClass("flex-wrap", "md:flex-nowrap");
    expect(toolbar).toContainElement(screen.getByText("Personne racine"));
    expect(screen.getByRole("button", { name: "Arbre" })).toHaveClass("min-h-11");

    const profileLink = screen.getByRole("link", { name: "Voir la fiche de Ada Lovelace" });
    expect(profileLink).toHaveAttribute("href", "/persons/1");
    expect(profileLink).toHaveClass("min-h-11");
    expect(toolbar).toContainElement(profileLink);

    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    expect(screen.getByRole("link", { name: "Voir la fiche de Ada Lovelace" })).toHaveAttribute("href", "/persons/1");

    fireEvent.click(screen.getByRole("button", { name: "Éventail" }));
    expect(screen.getByRole("link", { name: "Voir la fiche de Ada Lovelace" })).toHaveAttribute("href", "/persons/1");
  });

  it("masque + Personne hors session admin (canEdit=false par défaut)", async () => {
    render(<FamilyTreeViews tree={tree} />);
    expect(await screen.findByTestId("canvas-desktop")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ajouter une personne" })).not.toBeInTheDocument();
    expect(screen.queryByText("+ Personne")).not.toBeInTheDocument();
  });

  it("offre les profondeurs 2/3/4/Tout et l’ajout quand canEdit=true sans masquer les autres modes", async () => {
    const deepTree = {
      rootId: 1,
      nodes: [-2, -1, 0, 1, 2].map((generation, index) => ({ person: { id: index + 1, firstName: `P${index}`, lastName: "Test" }, generation })),
      edges: [],
    } as never;
    render(<FamilyTreeViews tree={deepTree} canEdit />);

    expect(await screen.findByTestId("canvas-desktop")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Afficher 3 générations" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Afficher 2 générations" }));
    expect(screen.getByTestId("canvas-desktop")).toHaveTextContent("2");
    expect(screen.getByRole("button", { name: "Afficher tout l’arbre" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("link", { name: "Ajouter une personne" })).toHaveAttribute("href", "/admin/persons");
  });

  it("compacte la toolbar desktop sur une ligne tout en conservant cibles, sélection et ordre clavier", async () => {
    const user = userEvent.setup();
    render(<FamilyTreeViews tree={tree} canEdit />);

    const toolbar = screen.getByRole("toolbar", { name: "Profondeur de l’arbre" });
    const depthTwo = screen.getByRole("button", { name: "Afficher 2 générations" });
    const depthThree = screen.getByRole("button", { name: "Afficher 3 générations" });
    const depthFour = screen.getByRole("button", { name: "Afficher 4 générations" });
    const depthAll = screen.getByRole("button", { name: "Afficher tout l’arbre" });
    const addPerson = screen.getByRole("link", { name: "Ajouter une personne" });

    expect(toolbar).toHaveClass("w-full", "min-w-0", "flex-nowrap", "md:flex");
    expect(Array.from(toolbar.querySelectorAll("button, a"))).toEqual([
      depthTwo,
      depthThree,
      depthFour,
      depthAll,
      addPerson,
    ]);
    for (const control of [depthTwo, depthThree, depthFour, depthAll, addPerson]) {
      expect(control).toHaveClass("min-h-11", "min-w-11", "focus-visible:outline-2");
      expect(control.querySelector("span")).toHaveClass("h-7");
    }

    expect(depthThree).toHaveAttribute("aria-pressed", "true");
    depthTwo.focus();
    await user.tab();
    expect(depthThree).toHaveFocus();
    await user.tab();
    expect(depthFour).toHaveFocus();
  });
});
