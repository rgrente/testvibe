import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminListUnions: vi.fn(async () => [] as Array<{ id: number; type: string; startDate: string | null; place: string | null; personIds: number[] }>),
  adminListPersons: vi.fn(async () => [] as Array<{ id: number; firstName: string; lastName: string; birthName: null; birthDate: null; deathDate: null; gender: null }>),
}));

vi.mock("@testvibe/core", () => ({
  adminListUnions: mocks.adminListUnions,
  adminListPersons: mocks.adminListPersons,
  adminCreateUnion: vi.fn(),
  adminDeleteUnion: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ requireAdminMutation: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import UnionsPage from "./page";

describe("UnionsPage", () => {
  it("utilise FamilyDateInput (inputMode=text) sans input type=date", async () => {
    const { container } = render(await UnionsPage({ searchParams: Promise.resolve({}) }));

    expect(container.querySelector('input[type="date"]')).toBeNull();
    const start = screen.getByLabelText("Date de début");
    const end = screen.getByLabelText("Date de fin");
    expect(start).toHaveAttribute("type", "text");
    expect(start).toHaveAttribute("inputmode", "text");
    expect(end).toHaveAttribute("type", "text");
    expect(end).toHaveAttribute("inputmode", "text");
  });

  it("protège la suppression d'une union par ConfirmDeleteDialog avec cibles 44px", async () => {
    mocks.adminListPersons.mockResolvedValueOnce([
      { id: 1, firstName: "Ada", lastName: "Lovelace", birthName: null, birthDate: null, deathDate: null, gender: null },
      { id: 2, firstName: "Grace", lastName: "Hopper", birthName: null, birthDate: null, deathDate: null, gender: null },
    ]);
    mocks.adminListUnions.mockResolvedValueOnce([
      { id: 7, type: "mariage", startDate: "1900", place: "Paris", personIds: [1, 2] },
    ]);

    render(await UnionsPage({ searchParams: Promise.resolve({}) }));
    const item = screen.getByRole("listitem");
    expect(within(item).getByRole("link", { name: "Modifier" })).toHaveClass("min-h-11");
    expect(within(item).getByRole("button", { name: "Supprimer Mariage — Ada Lovelace, Grace Hopper" })).toHaveClass("min-h-11");
  });
});
