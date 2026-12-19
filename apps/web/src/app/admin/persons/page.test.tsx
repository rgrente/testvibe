import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@testvibe/core", () => ({
  adminListPersons: vi.fn(async () => []),
  adminCreatePerson: vi.fn(),
  adminDeletePerson: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireAdminMutation: vi.fn() }));

import PersonsPage from "./page";

describe("PersonsPage", () => {
  it("propose public par défaut tout en conservant les choix family et private", async () => {
    render(await PersonsPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("combobox", { name: "Visibilité" })).toHaveValue("public");
    expect(screen.getByRole("option", { name: "Famille" })).toHaveValue("family");
    expect(screen.getByRole("option", { name: "Privé" })).toHaveValue("private");
  });

  it("remplace les champs type=date par FamilyDateInput (inputMode=text)", async () => {
    const { container } = render(await PersonsPage({ searchParams: Promise.resolve({}) }));

    expect(container.querySelector('input[type="date"]')).toBeNull();
    const birth = screen.getByLabelText("Date de naissance");
    const death = screen.getByLabelText("Date de décès");
    expect(birth).toHaveAttribute("type", "text");
    expect(birth).toHaveAttribute("inputmode", "text");
    expect(death).toHaveAttribute("type", "text");
    expect(death).toHaveAttribute("inputmode", "text");
  });
});
