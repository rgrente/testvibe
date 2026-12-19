import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import NotFound, { metadata } from "./not-found";

describe("NotFound", () => {
  it("expose une page 404 en français avec un landmark #main-content et deux liens d’action", () => {
    const { container } = render(<NotFound />);

    expect(metadata.title).toBe("Page introuvable");
    expect(container.querySelector("main#main-content")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Page ou fiche introuvable" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Retour à l’arbre généalogique" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Retour à l’arbre généalogique" })).toHaveClass("min-h-11");
    expect(screen.getByRole("link", { name: "Voir la carte familiale" })).toHaveAttribute("href", "/carte");
    expect(screen.getByRole("link", { name: "Voir la carte familiale" })).toHaveClass("min-h-11");
  });
});
