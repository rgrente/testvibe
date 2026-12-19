import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routerMock = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

import { MediaDeleteButton } from "./MediaDeleteButton";

describe("MediaDeleteButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  it("ouvre une modale <dialog>, focalise Annuler et restaure le focus à l'annulation/Escape", () => {
    render(
      <MediaDeleteButton
        mediaId={5}
        filename="photo.jpg"
        originalName="Famille.jpg"
        sizeBytes={20480}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Supprimer le média Famille.jpg" });
    expect(trigger).toHaveClass("min-h-11", "min-w-11");

    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("open");
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
    expect(screen.getByText("Supprimer ce média ?")).toBeInTheDocument();
    expect(screen.getByText("Famille.jpg")).toBeInTheDocument();
    expect(screen.getByText(/20 Ko/)).toBeInTheDocument();

    const cancelButton = screen.getByRole("button", { name: "Annuler" });
    expect(cancelButton).toHaveFocus();

    // Fermeture Escape (événement cancel)
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledOnce();
    expect(trigger).toHaveFocus();

    // Fermeture via clic backdrop
    fireEvent.click(trigger);
    fireEvent.click(dialog);
    expect(trigger).toHaveFocus();
  });

  it("affiche un message d'erreur français si DELETE échoue sans fermer la modale", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    render(<MediaDeleteButton mediaId={5} filename="photo.jpg" originalName="Famille.jpg" />);

    fireEvent.click(screen.getByRole("button", { name: "Supprimer le média Famille.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: "Supprimer définitivement" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Impossible de supprimer ce média pour le moment. Réessayez.",
    );
    expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled();
    expect(routerMock.refresh).not.toHaveBeenCalled();
  });

  it("supprime via DELETE, déplace le focus vers le titre cible et appelle router.refresh()", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    render(
      <div>
        <h2 id="media-photos-heading" tabIndex={-1}>Photos (2)</h2>
        <MediaDeleteButton
          mediaId={5}
          filename="photo.jpg"
          originalName="Famille.jpg"
          focusAfterDeleteId="media-photos-heading"
        />
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Supprimer le média Famille.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: "Supprimer définitivement" }));

    await waitFor(() => {
      expect(routerMock.refresh).toHaveBeenCalledOnce();
    });
    expect(globalThis.fetch).toHaveBeenCalledWith("/api/media/photo.jpg?id=5", {
      method: "DELETE",
    });
    expect(screen.getByRole("heading", { name: "Photos (2)" })).toHaveFocus();
  });
});
