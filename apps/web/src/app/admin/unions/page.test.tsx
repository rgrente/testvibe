import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@testvibe/core", () => ({
  adminListUnions: vi.fn(async () => []),
  adminListPersons: vi.fn(async () => []),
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
});
