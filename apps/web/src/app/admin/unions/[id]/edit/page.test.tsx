import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@testvibe/core", () => ({
  adminGetUnion: vi.fn(async () => ({
    id: 9,
    type: "mariage",
    startDate: "2008-06",
    endDate: null,
    place: "Rennes",
    latitude: null,
    longitude: null,
    personIds: [1, 2],
  })),
  adminUpdateUnion: vi.fn(),
  adminListPersons: vi.fn(async () => [
    { id: 1, firstName: "Ada", lastName: "Lovelace" },
    { id: 2, firstName: "Grace", lastName: "Hopper" },
  ]),
}));
vi.mock("@/lib/session", () => ({ requireAdminMutation: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import EditUnionPage from "./page";

describe("EditUnionPage", () => {
  it("préserve une date partielle existante sans input type=date", async () => {
    const { container } = render(
      await EditUnionPage({
        params: Promise.resolve({ id: "9" }),
        searchParams: Promise.resolve({}),
      }),
    );

    expect(container.querySelector('input[type="date"]')).toBeNull();
    expect(screen.getByLabelText("Date de début")).toHaveValue("2008-06");
    expect(screen.getByLabelText("Date de fin")).toHaveValue("");
  });
});
