import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDeleteDialog } from "./ConfirmDeleteDialog";

describe("ConfirmDeleteDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  it("ouvre <dialog>, focalise Annuler, restaure le focus sur Escape/backdrop et ne soumet pas sans confirmation", () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <ConfirmDeleteDialog
          triggerAriaLabel="Supprimer Ada Lovelace"
          title="Supprimer cette personne ?"
          entityName="Ada Lovelace"
          description="Action irréversible."
        />
      </form>,
    );

    const trigger = screen.getByRole("button", { name: "Supprimer Ada Lovelace" });
    expect(trigger).toHaveClass("min-h-11");

    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("open");
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
    expect(screen.getByText("Supprimer cette personne ?")).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Action irréversible.")).toBeInTheDocument();

    const cancelButton = screen.getByRole("button", { name: "Annuler" });
    expect(cancelButton).toHaveFocus();
    expect(cancelButton).toHaveClass("min-h-11");

    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    fireEvent.click(dialog);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("soumet le formulaire parent via requestSubmit uniquement sur Supprimer définitivement", () => {
    const requestSubmitSpy = vi.fn();
    render(
      <form action="/noop">
        <ConfirmDeleteDialog
          triggerAriaLabel="Supprimer Ada Lovelace"
          title="Supprimer cette personne ?"
          entityName="Ada Lovelace"
          description="Action irréversible."
        />
      </form>,
    );
    const form = document.querySelector("form")!;
    form.requestSubmit = requestSubmitSpy;

    fireEvent.click(screen.getByRole("button", { name: "Supprimer Ada Lovelace" }));
    fireEvent.click(screen.getByRole("button", { name: "Supprimer définitivement" }));

    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledOnce();
    expect(requestSubmitSpy).toHaveBeenCalledOnce();
  });
});
