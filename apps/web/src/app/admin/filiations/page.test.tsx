import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminListFiliations: vi.fn(async () => [{ id: 9, parentId: 1, childId: 2, role: "adopte" as const }]),
  adminListPersons: vi.fn(async () => [
    { id: 1, firstName: "Ada", lastName: "Lovelace", birthName: null, birthDate: "1815", deathDate: null, gender: "F" },
    { id: 2, firstName: "Grace", lastName: "Hopper", birthName: null, birthDate: "1906", deathDate: null, gender: "F" },
  ]),
}));

vi.mock("@testvibe/core", () => ({
  adminListFiliations: mocks.adminListFiliations,
  adminListPersons: mocks.adminListPersons,
  adminCreateFiliations: vi.fn(),
  adminDeleteFiliation: vi.fn(),
}));
vi.mock("@/lib/session", () => ({
  requireAdminMutation: vi.fn(),
  requireAdminSession: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import FiliationsPage from "./page";

describe("FiliationsPage", () => {
  it("protège la suppression d'une filiation par ConfirmDeleteDialog avec cibles 44px", async () => {
    const { container } = render(await FiliationsPage({ searchParams: Promise.resolve({}) }));

    expect(container.querySelector("main#main-content")).not.toBeNull();
    const item = screen.getByRole("listitem");
    expect(within(item).getByRole("link", { name: "Modifier" })).toHaveClass("min-h-11");
    expect(
      within(item).getByRole("button", { name: "Supprimer la filiation Ada Lovelace → Grace Hopper (Adopté·e)" }),
    ).toHaveClass("min-h-11");
  });
});
