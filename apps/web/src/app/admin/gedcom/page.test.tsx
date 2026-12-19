import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { adminImportGedcom, redirect, requireAdminSession } = vi.hoisted(() => ({
  adminImportGedcom: vi.fn(),
  redirect: vi.fn((destination: string) => {
    throw new Error(`NEXT_REDIRECT:${destination}`);
  }),
  requireAdminSession: vi.fn(),
}));

vi.mock("@testvibe/core", () => ({ adminImportGedcom }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/session", () => ({ requireAdminMutation: vi.fn(), requireAdminSession }));

import GedcomPage, { GedcomView, importGedcomAction } from "./page";

function makeFormData(text: string, livingVisibility?: string): FormData {
  const entries = new Map<string, FormDataEntryValue | { size: number; text: () => Promise<string> }>([
    ["gedcom", { size: text.length, text: async () => text }],
  ]);
  if (livingVisibility !== undefined) entries.set("livingVisibility", livingVisibility);
  return {
    get: (key: string) => entries.get(key) ?? null,
  } as unknown as FormData;
}

describe("GedcomPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("préserve import/export 5.5.1, affiche l’avertissement pré-import et protège les défauts vie privée", async () => {
    render(await GedcomPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByTestId("gedcom-page")).toHaveClass("max-w-5xl");
    expect(screen.getByRole("region", { name: "Importer un fichier GEDCOM" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Exporter en GEDCOM" })).toBeInTheDocument();
    expect(screen.getByText("À vérifier avant d’importer un fichier .ged")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sauvegarde complète" })).toHaveAttribute("href", "/admin/backup");
    expect(screen.getByLabelText("Fichier GEDCOM 5.5.1")).toBeRequired();
    expect(screen.getByLabelText(/Visibilité par défaut des personnes vivantes/)).toHaveValue("family");
    expect(screen.getByRole("button", { name: "Importer" })).toHaveClass("min-h-11");

    const downloadLink = screen.getByRole("link", { name: "Télécharger le fichier .ged" });
    expect(downloadLink).toHaveClass("min-h-11");
    expect(downloadLink).toHaveAttribute("href", "/admin/gedcom/export");
  });

  it("met à jour dynamiquement l’URL d’export et alerte quand des données sensibles sont incluses", async () => {
    render(<GedcomView />);

    const livingSelect = screen.getByLabelText("Personnes vivantes (et sans dates connues)");
    const privateCheckbox = screen.getByLabelText(/Inclure les fiches et événements marqués/);
    const downloadLink = screen.getByRole("link", { name: "Télécharger le fichier .ged" });

    expect(downloadLink).toHaveAttribute("href", "/admin/gedcom/export");
    expect(screen.queryByText(/contiendra des informations sur des personnes vivantes/)).not.toBeInTheDocument();

    fireEvent.change(livingSelect, { target: { value: "anonymize" } });
    expect(downloadLink).toHaveAttribute("href", "/admin/gedcom/export?living=anonymize");
    expect(screen.queryByText(/contiendra des informations sur des personnes vivantes/)).not.toBeInTheDocument();

    fireEvent.change(livingSelect, { target: { value: "include" } });
    expect(downloadLink).toHaveAttribute("href", "/admin/gedcom/export?includeLiving=1");
    expect(screen.getByText(/contiendra des informations sur des personnes vivantes/)).toBeInTheDocument();

    fireEvent.click(privateCheckbox);
    expect(downloadLink).toHaveAttribute("href", "/admin/gedcom/export?includeLiving=1&includePrivate=1");

    fireEvent.change(livingSelect, { target: { value: "exclude" } });
    expect(downloadLink).toHaveAttribute("href", "/admin/gedcom/export?includePrivate=1");
    expect(screen.getByText(/contiendra des informations sur des personnes vivantes/)).toBeInTheDocument();
  });

  it("annonce les retours atomiques", async () => {
    render(await GedcomPage({ searchParams: Promise.resolve({ error: "import_echoue", detail: "Ligne invalide" }) }));
    expect(screen.getByRole("alert")).toHaveTextContent("Aucune donnée n’a été modifiée");

    render(await GedcomPage({ searchParams: Promise.resolve({ success: "import" }) }));
    expect(screen.getByRole("status")).toHaveTextContent("Import GEDCOM réussi");
  });

  it("exige une session admin dans GedcomPage tout en gardant GedcomView pur", async () => {
    requireAdminSession.mockRejectedValueOnce(new Error("NEXT_REDIRECT:/admin/login"));
    await expect(GedcomPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT:/admin/login");

    render(<GedcomView />);
    expect(screen.getByTestId("gedcom-page")).toBeInTheDocument();
  });

  it("câble livingVisibility (family par défaut) et permet de réessayer après erreur", async () => {
    adminImportGedcom
      .mockRejectedValueOnce(new Error("Ligne invalide"))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    await expect(importGedcomAction(makeFormData("0 HEAD"))).rejects.toThrow(
      "NEXT_REDIRECT:/admin/gedcom?error=import_echoue&detail=Ligne%20invalide",
    );
    await expect(importGedcomAction(makeFormData("0 HEAD\n0 TRLR", "private"))).rejects.toThrow(
      "NEXT_REDIRECT:/admin/gedcom?success=import",
    );
    await expect(importGedcomAction(makeFormData("0 HEAD\n0 TRLR", "public"))).rejects.toThrow(
      "NEXT_REDIRECT:/admin/gedcom?success=import",
    );

    expect(adminImportGedcom).toHaveBeenNthCalledWith(1, "0 HEAD", { livingVisibility: "family" });
    expect(adminImportGedcom).toHaveBeenNthCalledWith(2, "0 HEAD\n0 TRLR", { livingVisibility: "private" });
    expect(adminImportGedcom).toHaveBeenNthCalledWith(3, "0 HEAD\n0 TRLR", { livingVisibility: "public" });
  });
});
