import { isValidElement, type ReactElement, type ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adminGetPerson: vi.fn(),
  adminUpdatePerson: vi.fn(),
  redirect: vi.fn((destination: string) => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  }),
}));

vi.mock("@testvibe/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@testvibe/core")>(),
  adminGetPerson: mocks.adminGetPerson,
  adminUpdatePerson: mocks.adminUpdatePerson,
}));
vi.mock("@/lib/session", () => ({ requireAdminMutation: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import EditPersonPage from "./page";

function findFormAction(node: ReactNode): ((formData: FormData) => Promise<void>) | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findFormAction(child);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  const props = (node as ReactElement<Record<string, unknown>>).props;
  if (typeof props.action === "function") {
    return props.action as (formData: FormData) => Promise<void>;
  }
  return findFormAction(props.children as ReactNode);
}

describe("EditPersonPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.adminGetPerson.mockResolvedValue({
      id: 4,
      firstName: "Marie",
      lastName: "Curie",
      birthName: "Skłodowska",
      birthDate: "1954",
      deathDate: "2008-06",
      gender: "F",
      livingStatus: "deceased",
      visibility: "public",
    });
  });

  it("préserve les dates partielles et n'utilise aucun input type=date", async () => {
    const element = await EditPersonPage({
      params: Promise.resolve({ id: "4" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);

    expect(container.querySelector('input[type="date"]')).toBeNull();
    expect(screen.getByLabelText("Date de naissance")).toHaveValue("1954");
    expect(screen.getByLabelText("Date de décès")).toHaveValue("2008-06");
  });

  it("normalise les saisies françaises côté serveur dans updatePersonAction", async () => {
    const element = await EditPersonPage({
      params: Promise.resolve({ id: "4" }),
      searchParams: Promise.resolve({}),
    });
    const action = findFormAction(element)!;

    const formData = new FormData();
    formData.set("firstName", "Marie");
    formData.set("lastName", "Curie");
    formData.set("birthDate", "04/1956");
    formData.set("deathDate", "12/04/2008");

    await expect(action(formData)).rejects.toThrow("NEXT_REDIRECT:/admin/persons");
    expect(mocks.adminUpdatePerson).toHaveBeenCalledWith(4, expect.objectContaining({
      birthDate: "1956-04",
      deathDate: "2008-04-12",
      livingStatus: null,
    }));
  });

  it("préserve livingStatus null, affiche effectiveVisibility et protège le lien public quand la fiche est masquée", async () => {
    mocks.adminGetPerson.mockResolvedValue({
      id: 4,
      firstName: "Léni",
      lastName: "Jeune",
      birthName: null,
      birthDate: "2016-09-14",
      deathDate: null,
      gender: "X",
      livingStatus: null,
      visibility: null,
    });

    const element = await EditPersonPage({
      params: Promise.resolve({ id: "4" }),
      searchParams: Promise.resolve({}),
    });
    render(element);

    expect(screen.getByRole("combobox", { name: "Statut de vie" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Visibilité" })).toHaveValue("family");
    expect(screen.queryByRole("link", { name: /Voir la fiche publique/ })).not.toBeInTheDocument();
    expect(screen.getByText("Masqué en consultation publique")).toBeInTheDocument();
    expect(screen.getByText(/La fiche \/persons\/4 est masquée aux visiteurs/)).toBeInTheDocument();
  });

  it("affiche le lien Voir la fiche publique lorsque effectiveVisibility est public", async () => {
    const element = await EditPersonPage({
      params: Promise.resolve({ id: "4" }),
      searchParams: Promise.resolve({}),
    });
    render(element);

    expect(screen.getByRole("link", { name: "Voir la fiche publique →" })).toHaveAttribute("href", "/persons/4");
  });
});
