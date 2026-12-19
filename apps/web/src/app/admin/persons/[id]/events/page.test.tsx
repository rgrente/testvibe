import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import PersonEventsPage from "./page";
import { createEventAction, updateEventAction } from "./actions";

const mocks = vi.hoisted(() => ({
  adminGetPerson: vi.fn(),
  adminListEventsByPerson: vi.fn(),
  adminCreateEvent: vi.fn(),
  adminUpdateEvent: vi.fn(),
  adminDeleteEvent: vi.fn(),
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("@testvibe/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@testvibe/core")>(),
  adminGetPerson: mocks.adminGetPerson,
  adminListEventsByPerson: mocks.adminListEventsByPerson,
  adminCreateEvent: mocks.adminCreateEvent,
  adminUpdateEvent: mocks.adminUpdateEvent,
  adminDeleteEvent: mocks.adminDeleteEvent,
}));
vi.mock("@/lib/session", () => ({ requireAdminMutation: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: vi.fn(),
}));

describe("PersonEventsPage", () => {
  it("propose et soumet une résidence canonique", async () => {
    mocks.adminGetPerson.mockResolvedValue({
      id: 7,
      firstName: "Marie",
      lastName: "Martin",
      visibility: "public",
    });
    mocks.adminListEventsByPerson.mockResolvedValue([]);

    render(
      await PersonEventsPage({
        params: Promise.resolve({ id: "7" }),
        searchParams: Promise.resolve({}),
      }),
    );

    expect(screen.getByRole("option", { name: "Résidence" })).toHaveValue("résidence");
    expect(screen.getByRole("combobox", { name: "Visibilité" })).toHaveValue("public");
    expect(screen.getByRole("option", { name: "Famille (masqué en consultation publique)" })).toHaveValue("family");
    expect(screen.getByRole("option", { name: "Privé (administration uniquement)" })).toHaveValue("private");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    const formData = new FormData();
    formData.set("personId", "7");
    formData.set("type", "résidence");
    formData.set("eventDate", "2020-06");
    formData.set("place", "Lyon");
    formData.set("visibility", "family");

    await expect(createEventAction(formData)).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.adminCreateEvent).toHaveBeenCalledWith({
      personId: 7,
      type: "résidence",
      label: null,
      eventDate: "2020-06",
      description: null,
      place: "Lyon",
      latitude: null,
      longitude: null,
      visibility: "family",
    });
  });

  it.each(["1900", "1900-06"])(
    "propose l’édition protégée sans perdre la date partielle %s",
    async (eventDate) => {
    mocks.adminGetPerson.mockResolvedValue({
      id: 7,
      firstName: "Marie",
      lastName: "Martin",
      visibility: "public",
    });
    mocks.adminListEventsByPerson.mockResolvedValue([
      {
        id: 12,
        personId: 7,
        unionId: null,
        type: "libre",
        label: "Voyage",
        eventDate,
        description: "Description",
        place: "Paris",
        latitude: 48.8566,
        longitude: 2.3522,
      },
    ]);

    render(
      await PersonEventsPage({
        params: Promise.resolve({ id: "7" }),
        searchParams: Promise.resolve({}),
      }),
    );

    const item = screen.getByRole("listitem");
    expect(within(item).getByDisplayValue(eventDate)).toHaveAttribute("name", "eventDate");
    expect(within(item).getByDisplayValue("Voyage")).toHaveAttribute("name", "label");
    expect(within(item).getByDisplayValue("Paris")).toHaveAttribute("name", "place");
    expect(within(item).getByDisplayValue("48.8566")).toHaveAttribute("name", "latitude");
    expect(within(item).getByDisplayValue("2.3522")).toHaveAttribute("name", "longitude");
    expect(within(item).getByRole("button", { name: "Modifier" })).toBeInTheDocument();
    expect(within(item).getByRole("button", { name: "Supprimer l’événement Voyage" })).toHaveClass("min-h-11");
    },
  );

  it("transmet toutes les valeurs modifiées à adminUpdateEvent", async () => {
    const formData = new FormData();
    for (const [key, value] of Object.entries({
      id: "7",
      personId: "42",
      type: "mariage",
      label: "Noces d’or",
      eventDate: "2020-06-15",
      description: "Cérémonie familiale",
      place: "Lyon",
      latitude: "45.764",
      longitude: "4.8357",
      visibility: "private",
    })) {
      formData.set(key, value);
    }

    await expect(updateEventAction(formData)).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.adminUpdateEvent).toHaveBeenCalledWith(7, {
      personId: 42,
      type: "mariage",
      label: "Noces d’or",
      eventDate: "2020-06-15",
      description: "Cérémonie familiale",
      place: "Lyon",
      latitude: 45.764,
      longitude: 4.8357,
      visibility: "private",
    });
  });

  it("normalise les dates françaises dans createEventAction et updateEventAction", async () => {
    const createData = new FormData();
    createData.set("personId", "7");
    createData.set("type", "libre");
    createData.set("eventDate", "04/1956");
    await expect(createEventAction(createData)).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.adminCreateEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({ eventDate: "1956-04" }),
    );

    const updateData = new FormData();
    updateData.set("id", "12");
    updateData.set("personId", "7");
    updateData.set("type", "libre");
    updateData.set("eventDate", "12/04/1956");
    await expect(updateEventAction(updateData)).rejects.toThrow("NEXT_REDIRECT");
    expect(mocks.adminUpdateEvent).toHaveBeenLastCalledWith(
      12,
      expect.objectContaining({ eventDate: "1956-04-12" }),
    );
  });

  it("affiche le bandeau d'héritage et la visibilité effective quand la personne n'est pas publique", async () => {
    mocks.adminGetPerson.mockResolvedValue({
      id: 7,
      firstName: "Léni",
      lastName: "Famille",
      visibility: "family",
    });
    mocks.adminListEventsByPerson.mockResolvedValue([
      {
        id: 15,
        personId: 7,
        unionId: null,
        type: "libre",
        label: "Sortie",
        eventDate: "2024",
        description: null,
        place: null,
        latitude: null,
        longitude: null,
        visibility: "public",
      },
    ]);

    render(
      await PersonEventsPage({
        params: Promise.resolve({ id: "7" }),
        searchParams: Promise.resolve({}),
      }),
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Cette personne est actuellement réglée sur « Famille » (Masqué en consultation publique)",
    );
    const item = screen.getByRole("listitem");
    expect(within(item).getByText("Famille · Masqué en consultation publique")).toBeInTheDocument();
  });
});
