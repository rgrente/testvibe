import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminSession, routerMock } = vi.hoisted(() => ({
  requireAdminSession: vi.fn(),
  routerMock: { refresh: vi.fn() },
}));

vi.mock("@/lib/session", () => ({ requireAdminSession }));
vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

import BackupPage from "./page";
import { BackupAdminClient, mapBackupErrorToFrench } from "./BackupAdminClient";

const SAMPLE_REPORT = {
  valid: true as const,
  formatVersion: "1.2",
  mediaFiles: 3,
  totalBytes: 2048,
  tableCounts: {
    person: 12,
    unions: 4,
    union_partner: 8,
    filiation: 9,
    event: 15,
    media: 3,
  },
};

function selectArchive(name = "backup.ndjson", content = "ndjson") {
  const input = screen.getByLabelText("Fichier de sauvegarde TestVibe") as HTMLInputElement;
  const file = new File([content], name, { type: "application/x-ndjson" });
  fireEvent.change(input, { target: { files: [file] } });
  return { input, file };
}

describe("BackupPage & BackupAdminClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminSession.mockResolvedValue(undefined);
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:test-backup"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("exige une session administrateur côté RSC", async () => {
    requireAdminSession.mockRejectedValueOnce(new Error("NEXT_REDIRECT:/admin/login"));
    await expect(BackupPage()).rejects.toThrow("NEXT_REDIRECT:/admin/login");
  });

  it("rend les deux sections accessibles avec des cibles tactiles min-h-11", async () => {
    render(await BackupPage());

    expect(screen.getByTestId("backup-page")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sauvegarde & Restauration" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Télécharger la sauvegarde complète" })).toHaveClass("min-h-11");
    expect(screen.getByRole("button", { name: "Vérifier l’archive (sans modifier les données)" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Restaurer et remplacer toutes les données…" })).toBeDisabled();
  });

  it("télécharge une sauvegarde Blob ou affiche une erreur française en cas d’échec", async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ "content-disposition": 'attachment; filename="testvibe-2026.ndjson"' }),
      blob: async () => new Blob(["data"]),
    });

    render(<BackupAdminClient />);
    fireEvent.click(screen.getByRole("button", { name: "Télécharger la sauvegarde complète" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Sauvegarde « testvibe-2026.ndjson » téléchargée avec succès.",
    );
    expect(clickSpy).toHaveBeenCalledOnce();
    clickSpy.mockRestore();

    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: "Backup creation failed." }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Télécharger la sauvegarde complète" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Impossible de générer la sauvegarde complète");
    expect(alert).not.toHaveTextContent("Backup creation failed.");
  });

  it("affiche le rapport à blanc, avertit pour 0 personne et réinitialise le rapport au changement de fichier", async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => SAMPLE_REPORT,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ...SAMPLE_REPORT,
          tableCounts: { ...SAMPLE_REPORT.tableCounts, person: 0 },
        }),
      });

    render(<BackupAdminClient />);
    selectArchive("arbre-a.ndjson");
    fireEvent.click(screen.getByRole("button", { name: "Vérifier l’archive (sans modifier les données)" }));

    const report = await screen.findByRole("status");
    expect(report).toHaveTextContent("Archive valide");
    expect(report).toHaveTextContent("Format v1.2");
    expect(within(report).getByRole("row", { name: /Personnes/ })).toHaveTextContent("12");
    expect(within(report).getByRole("row", { name: /Unions \(liens partenaires\)/ })).toHaveTextContent("4 (8)");
    expect(within(report).getByRole("row", { name: /Filiations parent-enfant/ })).toHaveTextContent("9");
    expect(within(report).getByRole("row", { name: /Événements biographiques/ })).toHaveTextContent("15");
    expect(within(report).getByRole("row", { name: /Médias \(entrées \/ fichiers intégrés\)/ })).toHaveTextContent("3 / 3");
    expect(screen.getByRole("button", { name: "Restaurer et remplacer toutes les données…" })).toBeEnabled();

    // Changer de fichier réinitialise immédiatement le rapport et re-verrouille la restauration.
    selectArchive("arbre-b.ndjson");
    expect(screen.queryByText("Archive valide")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restaurer et remplacer toutes les données…" })).toBeDisabled();

    // Vérifier une archive à 0 personne affiche l’alerte spécifique.
    fireEvent.click(screen.getByRole("button", { name: "Vérifier l’archive (sans modifier les données)" }));
    expect(await screen.findByText(/Attention : cette archive contient 0 personne/)).toBeInTheDocument();
  });

  it("protège la restauration via <dialog> REPLACE, gère Escape/erreurs en français et affiche les alertes DR", async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => SAMPLE_REPORT,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ error: "Checksum or size mismatch: media/a.jpg" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          safetyBackupPath: "/var/data/backups/testvibe-safety-123.ndjson",
          report: SAMPLE_REPORT,
          cleanupPending: true,
          rollbackPath: "/var/data/uploads/.restore-rollback-123",
          safetyMissingMediaFiles: ["lost-a.jpg", "lost-b.jpg"],
        }),
      });

    render(<BackupAdminClient />);
    selectArchive("valid.ndjson");
    fireEvent.click(screen.getByRole("button", { name: "Vérifier l’archive (sans modifier les données)" }));
    await screen.findByText("Archive valide");

    const trigger = screen.getByRole("button", { name: "Restaurer et remplacer toutes les données…" });
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Annuler" })).toHaveFocus();

    // Escape ferme la modale et restaure le focus sur le déclencheur.
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledOnce();
    expect(trigger).toHaveFocus();

    // Rouvrir et vérifier la sensibilité à la casse de REPLACE.
    fireEvent.click(trigger);
    const confirmInput = screen.getByPlaceholderText("REPLACE");
    const confirmButton = screen.getByRole("button", { name: "Restaurer définitivement" });
    expect(confirmButton).toBeDisabled();

    fireEvent.change(confirmInput, { target: { value: "replace" } });
    expect(confirmButton).toBeDisabled();
    expect(screen.getByText("Respectez les majuscules exactes : REPLACE.")).toBeInTheDocument();

    fireEvent.change(confirmInput, { target: { value: "REPLACE" } });
    expect(confirmButton).toBeEnabled();

    // Première tentative en échec : message français DANS la modale ouverte.
    fireEvent.click(confirmButton);
    const modalAlert = await within(dialog).findByRole("alert");
    expect(modalAlert).toHaveTextContent("Archive corrompue");
    expect(modalAlert).not.toHaveTextContent("Checksum or size mismatch");

    // Seconde tentative réussie : affiche compteurs, basename uniquement, et alertes DR.
    fireEvent.click(confirmButton);
    await waitFor(() => {
      expect(routerMock.refresh).toHaveBeenCalledOnce();
    });
    const successBanner = await screen.findByRole("status");
    expect(successBanner).toHaveTextContent(
      "Restauration terminée avec succès : 12 personnes, 4 unions, 9 filiations, 15 événements et 3 fichiers médias restaurés.",
    );
    expect(successBanner).toHaveTextContent("testvibe-safety-123.ndjson");
    expect(successBanner).not.toHaveTextContent("/var/data/backups/");
    expect(successBanner).toHaveTextContent("répertoire temporaire de bascule");
    expect(successBanner).toHaveTextContent("2 fichier(s) média manquant(s)");
  });

  it("mappe les codes et erreurs backend vers des messages français exploitables", () => {
    expect(mapBackupErrorToFrench(401, "Unauthorized")).toMatch(/session administrateur/i);
    expect(mapBackupErrorToFrench(503, "")).toMatch(/maintenance/i);
    expect(mapBackupErrorToFrench(400, "Incompatible backup format.")).toMatch(/Format non reconnu/);
    expect(mapBackupErrorToFrench(400, "Incompatible or future backup version.")).toMatch(/Version d’archive incompatible/);
    expect(mapBackupErrorToFrench(400, "Insufficient disk space for staging and safety backup.")).toMatch(/Espace disque insuffisant/);
    expect(mapBackupErrorToFrench(413, "")).toMatch(/Échec de l’opération/);
  });
});
