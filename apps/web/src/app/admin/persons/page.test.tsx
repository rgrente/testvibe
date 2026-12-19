import { isValidElement, type ReactElement, type ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminListPersons: vi.fn(),
  adminCreatePerson: vi.fn(),
  adminDeletePerson: vi.fn(),
  redirect: vi.fn((destination: string) => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  }),
}));

vi.mock("@testvibe/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@testvibe/core")>(),
  adminListPersons: mocks.adminListPersons,
  adminCreatePerson: mocks.adminCreatePerson,
  adminDeletePerson: mocks.adminDeletePerson,
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireAdminMutation: vi.fn() }));

import PersonsPage from "./page";

function findCreatePersonAction(node: ReactNode): ((formData: FormData) => Promise<void>) | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findCreatePersonAction(child);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  const props = (node as ReactElement<Record<string, unknown>>).props;
  if (typeof props.action === "function" && (props.action as { name?: string }).name === "createPersonAction") {
    return props.action as (formData: FormData) => Promise<void>;
  }
  return findCreatePersonAction(props.children as ReactNode);
}

describe("PersonsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.adminListPersons.mockResolvedValue([]);
  });

  it("propose public et statut automatique par défaut avec les libellés explicites", async () => {
    render(await PersonsPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("combobox", { name: "Statut de vie" })).toHaveValue("");
    expect(screen.getByRole("option", { name: "Inconnu (déduit automatiquement des dates)" })).toHaveValue("");
    expect(screen.getByRole("option", { name: "Vivant·e" })).toHaveValue("living");
    expect(screen.getByRole("option", { name: "Décédé·e" })).toHaveValue("deceased");

    expect(screen.getByRole("combobox", { name: "Visibilité" })).toHaveValue("public");
    expect(screen.getByRole("option", { name: "Public (visible sur le site)" })).toHaveValue("public");
    expect(screen.getByRole("option", { name: "Famille (masqué en consultation publique)" })).toHaveValue("family");
    expect(screen.getByRole("option", { name: "Privé (administration uniquement)" })).toHaveValue("private");
    expect(
      screen.getByText(/Tant que l’accès lecteur familial n’est pas activé/),
    ).toBeInTheDocument();
  });

  it("envoie livingStatus=null quand l'option automatique est sélectionnée", async () => {
    const element = await PersonsPage({ searchParams: Promise.resolve({}) });
    const createAction = findCreatePersonAction(element)!;
    const formData = new FormData();
    formData.set("firstName", "Ada");
    formData.set("lastName", "Lovelace");
    formData.set("livingStatus", "");
    formData.set("visibility", "public");

    await expect(createAction(formData)).rejects.toThrow("NEXT_REDIRECT:/admin/persons");
    expect(mocks.adminCreatePerson).toHaveBeenCalledWith(expect.objectContaining({
      firstName: "Ada",
      lastName: "Lovelace",
      livingStatus: null,
      visibility: "public",
    }));
  });

  it("affiche les badges de statut vital et de visibilité effective sur chaque ligne", async () => {
    mocks.adminListPersons.mockResolvedValue([
      { id: 1, firstName: "Jean", lastName: "Ancien", birthName: null, birthDate: "1750", deathDate: null, gender: "M", livingStatus: null, visibility: null },
      { id: 2, firstName: "Léni", lastName: "Jeune", birthName: null, birthDate: "2016-09-14", deathDate: null, gender: "X", livingStatus: null, visibility: null },
      { id: 3, firstName: "Inconnu", lastName: "SansDate", birthName: null, birthDate: null, deathDate: null, gender: null, livingStatus: null, visibility: "private" },
    ]);

    render(await PersonsPage({ searchParams: Promise.resolve({}) }));

    const items = screen.getAllByRole("listitem");
    expect(within(items[0]!).getByText("Décédé·e")).toHaveClass("bg-slate-100", "text-slate-700");
    expect(within(items[0]!).getByText("Public")).toBeInTheDocument();
    expect(within(items[1]!).getByText("Vivant·e")).toHaveClass("bg-emerald-50", "text-emerald-800");
    expect(within(items[1]!).getByText("Famille · Masqué en consultation publique")).toBeInTheDocument();
    expect(within(items[2]!).getByText("Inconnu")).toHaveClass("bg-amber-50", "text-amber-900");
    expect(within(items[2]!).getByText("Privé · Masqué en consultation publique")).toBeInTheDocument();
    expect(within(items[0]!).getByRole("link", { name: "Modifier" })).toHaveClass("min-h-11");
    expect(within(items[0]!).getByRole("button", { name: "Supprimer Jean Ancien" })).toHaveClass("min-h-11");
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
