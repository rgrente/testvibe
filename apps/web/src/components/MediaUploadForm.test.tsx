import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routerMock = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

import { MediaUploadForm } from "./MediaUploadForm";

describe("MediaUploadForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sélectionne public par défaut avec des libellés explicites", () => {
    render(<MediaUploadForm personId={12} />);
    const select = screen.getByLabelText("Visibilité");
    expect(select).toHaveValue("public");
    expect(screen.getByRole("option", { name: "Public (visible sur la fiche publique)" })).toHaveValue("public");
    expect(screen.getByRole("option", { name: "Famille (masqué en consultation publique)" })).toHaveValue("family");
    expect(screen.getByRole("option", { name: "Privé (administration uniquement)" })).toHaveValue("private");
    expect(screen.getByText(/EXIF.*retirées automatiquement/)).toBeInTheDocument();
  });

  it("appelle router.refresh() et affiche un bandeau role=status après 201", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: 1 }),
    });
    render(<MediaUploadForm personId={12} />);
    const input = screen.getByLabelText("Fichier") as HTMLInputElement;
    const file = new File(["img"], "portrait.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.submit(input.form!);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Média « portrait.jpg » ajouté avec succès.");
    expect(routerMock.refresh).toHaveBeenCalledOnce();
    expect(input.value).toBe("");
  });

  it("bloque côté client un fichier dépassant 20 Mo sans requête réseau", async () => {
    globalThis.fetch = vi.fn();
    render(<MediaUploadForm personId={12} />);
    const input = screen.getByLabelText("Fichier") as HTMLInputElement;
    const bigFile = new File(["x"], "huge.jpg", { type: "image/jpeg" });
    Object.defineProperty(bigFile, "size", { value: 20 * 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [bigFile] } });
    fireEvent.submit(input.form!);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ce fichier dépasse la taille maximale autorisée (20 Mo).",
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [401, {}, "Votre session administrateur a expiré. Veuillez vous reconnecter."],
    [403, {}, "Votre session administrateur a expiré. Veuillez vous reconnecter."],
    [503, {}, "Le service de médias finalise une opération en cours. Veuillez réessayer dans quelques secondes."],
    [400, { error: "Contenu de fichier non supporté." }, "Contenu de fichier non supporté."],
    [500, {}, "Échec de l’envoi du média. Vérifiez le fichier et réessayez."],
  ])("mappe HTTP %s vers un message d'erreur français", async (status, body, expected) => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status,
      json: async () => body,
    });
    render(<MediaUploadForm personId={12} />);
    const input = screen.getByLabelText("Fichier") as HTMLInputElement;
    const file = new File(["img"], "doc.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.submit(input.form!);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(expected);
    });
    expect(routerMock.refresh).not.toHaveBeenCalled();
  });
});
