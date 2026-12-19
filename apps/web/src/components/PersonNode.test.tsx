import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className, isConnectable }: { id: string; className?: string; isConnectable?: boolean }) => (
    <span data-testid={`handle-${id}`} data-connectable={String(isConnectable)} className={className} />
  ),
  Position: { Top: "top", Left: "left", Right: "right", Bottom: "bottom" },
}));

import { PersonNode } from "./PersonNode";
import type { PersonNodeData } from "../lib/family-tree-layout";

function renderNode(overrides: Partial<PersonNodeData> = {}) {
  const data: PersonNodeData = {
    personId: 1,
    label: "Simone Signoret",
    birthName: null,
    isRoot: false,
    generation: 0,
    gender: null,
    birthDate: null,
    deathDate: null,
    ...overrides,
  };
  render(
    <PersonNode
      data={data}
      id="1"
      type="person"
      selected={false}
      zIndex={0}
      isConnectable={false}
      positionAbsoluteX={0}
      positionAbsoluteY={0}
      dragging={false}
      selectable
      deletable
      draggable
    />,
  );
}

describe("PersonNode", () => {
  it("utilise la carte desktop normative de 184 × 72 px", () => {
    renderNode();
    expect(screen.getByTestId("person-node-1")).toHaveClass("w-[184px]", "h-[72px]", "relative");
  });

  it("affiche distinctement le nom de naissance lorsqu'il existe", () => {
    renderNode({ birthName: "Kaminker", gender: "F" });
    expect(screen.getByTestId("person-node-1")).toHaveTextContent("Nom de naissance : Kaminker");
  });

  it("n'affiche aucun libellé de nom de naissance lorsqu'il est absent", () => {
    renderNode();
    expect(screen.getByTestId("person-node-1")).not.toHaveTextContent("Nom de naissance");
  });

  it("reprend les proportions et la hiérarchie typographique de la référence 1a", () => {
    renderNode({ birthName: "Kaminker", gender: "F", birthDate: "1921-03-25", deathDate: "1985-09-30", isRoot: true });
    const card = screen.getByTestId("person-node-1");
    expect(card).toHaveClass("h-[72px]", "font-sans");
    expect(screen.getByTestId("person-name-1")).toHaveClass("text-[13px]", "font-semibold");
    expect(screen.getByText("née Kaminker")).toHaveClass("text-slate-600");
    expect(screen.getByTestId("person-dates-1")).toHaveClass("font-mono", "text-[10.5px]", "text-slate-600");
  });

  it("accorde le nom de naissance selon le genre (M / F / autre / null)", () => {
    const { rerender } = render(
      <PersonNode
        data={{ personId: 2, label: "Jean Test", birthName: "Martin", isRoot: false, generation: 0, gender: "M", birthDate: null, deathDate: null }}
        id="2" type="person" selected={false} zIndex={0} isConnectable={false}
        positionAbsoluteX={0} positionAbsoluteY={0} dragging={false} selectable deletable draggable
      />,
    );
    expect(screen.getByText("né Martin")).toHaveClass("text-slate-600");

    rerender(
      <PersonNode
        data={{ personId: 3, label: "Camille Test", birthName: "Durand", isRoot: false, generation: 0, gender: "autre", birthDate: null, deathDate: null }}
        id="3" type="person" selected={false} zIndex={0} isConnectable={false}
        positionAbsoluteX={0} positionAbsoluteY={0} dragging={false} selectable deletable draggable
      />,
    );
    expect(screen.getByText("né·e Durand")).toHaveClass("text-slate-600");

    rerender(
      <PersonNode
        data={{ personId: 4, label: "Alex Test", birthName: "Leroy", isRoot: false, generation: 0, gender: null, birthDate: null, deathDate: null }}
        id="4" type="person" selected={false} zIndex={0} isConnectable={false}
        positionAbsoluteX={0} positionAbsoluteY={0} dragging={false} selectable deletable draggable
      />,
    );
    expect(screen.getByText("né·e Leroy")).toHaveClass("text-slate-600");
  });

  it("expose un lien fiche visible de 28×28 px et masque visuellement les 4 handles", () => {
    renderNode({ personId: 42, label: "Ada Lovelace" });

    const profileLink = screen.getByRole("link", { name: "Voir la fiche de Ada Lovelace" });
    expect(profileLink).toHaveAttribute("href", "/persons/42");
    expect(profileLink).toHaveClass("h-7", "w-7", "nodrag", "nopan");
    expect(profileLink).not.toHaveClass("sr-only");

    for (const handleId of ["top", "left", "right", "bottom"]) {
      const handle = screen.getByTestId(`handle-${handleId}`);
      expect(handle).toHaveAttribute("data-connectable", "false");
      expect(handle).toHaveClass("opacity-0!", "pointer-events-none!");
    }
  });
});
