import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  adminVerifySession,
  cookieGet,
  getFamilyAnniversariesForWeb,
  getFamilyTreeForWeb,
  listAllPersonsForWeb,
  familyTreeViewsProps,
} = vi.hoisted(() => ({
  adminVerifySession: vi.fn(),
  cookieGet: vi.fn(),
  getFamilyAnniversariesForWeb: vi.fn(),
  getFamilyTreeForWeb: vi.fn(),
  listAllPersonsForWeb: vi.fn(),
  familyTreeViewsProps: vi.fn(),
}));

vi.mock("@testvibe/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@testvibe/core")>(),
  adminVerifySession,
  getFamilyAnniversariesForWeb,
  getFamilyTreeForWeb,
  listAllPersonsForWeb,
}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: cookieGet })),
}));
vi.mock("../components/FamilyTreeViews", () => ({
  FamilyTreeViews: (props: { canEdit?: boolean }) => {
    familyTreeViewsProps(props);
    return <div data-testid="family-tree" data-can-edit={String(Boolean(props.canEdit))} />;
  },
}));
vi.mock("../components/RootPersonSelect", () => ({
  RootPersonSelect: () => <label>Personne racine<select /></label>,
}));

import HomePage from "./page";

const person = {
  id: 1,
  firstName: "Ada",
  lastName: "Lovelace",
  birthDate: "1815-12-10",
  deathDate: "1852-11-27",
  gender: "F",
};

describe("HomePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieGet.mockReturnValue(undefined);
    adminVerifySession.mockResolvedValue(false);
    listAllPersonsForWeb.mockResolvedValue([person]);
    getFamilyAnniversariesForWeb.mockResolvedValue([]);
    getFamilyTreeForWeb.mockResolvedValue({
      rootId: person.id,
      nodes: [{ person, generation: 0 }],
      edges: [],
    });
  });

  it("ne répète plus le lien Mode édition en pied de l’arbre et expose id=main-content", async () => {
    render(await HomePage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    expect(screen.getByTestId("family-tree")).toHaveAttribute("data-can-edit", "false");
    expect(screen.queryByRole("link", { name: "Mode édition" })).not.toBeInTheDocument();

    const searchInput = screen.getByRole("searchbox", { name: "Rechercher par nom" });
    expect(searchInput).toHaveClass("min-h-11");
    expect(searchInput).not.toHaveClass("focus:outline-hidden", "focus:ring-slate-400");
  });

  it("passe canEdit=true uniquement lorsqu’une session administrateur est valide", async () => {
    cookieGet.mockReturnValue({ value: "valid-token" });
    adminVerifySession.mockResolvedValue(true);

    render(await HomePage({ searchParams: Promise.resolve({}) }));

    expect(adminVerifySession).toHaveBeenCalledWith("valid-token");
    expect(screen.getByTestId("family-tree")).toHaveAttribute("data-can-edit", "true");
  });

  it("expose id=main-content même lorsque la base est vide", async () => {
    listAllPersonsForWeb.mockResolvedValue([]);

    render(await HomePage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
  });
});
