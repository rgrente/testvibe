import { adminImportGedcom, type Visibility } from "@testvibe/core";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdminMutation, requireAdminSession } from "@/lib/session";
import { GedcomImportSubmitButton } from "./GedcomImportSubmitButton";
import { GedcomExportControls } from "./GedcomExportControls";

export const dynamic = "force-dynamic";

function parseLivingVisibility(raw: FormDataEntryValue | null): Visibility {
  const value = typeof raw === "string" ? raw : "";
  if (value === "public" || value === "family" || value === "private") {
    return value;
  }
  return "family";
}

// ─── Server Actions ──────────────────────────────────────────────────────────

export async function importGedcomAction(formData: FormData) {
  "use server";
  await requireAdminMutation();

  const file = formData.get("gedcom") as File | null;
  if (!file || file.size === 0) {
    redirect("/admin/gedcom?error=fichier_manquant");
  }

  const livingVisibility = parseLivingVisibility(formData.get("livingVisibility"));

  try {
    const text = await file!.text();
    await adminImportGedcom(text, { livingVisibility });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inconnue";
    const encoded = encodeURIComponent(message.slice(0, 200));
    redirect(`/admin/gedcom?error=import_echoue&detail=${encoded}`);
  }

  redirect("/admin/gedcom?success=import");
}

// ─── Page ──────────────────────────────────────────────────────────────────────

interface SearchParamsType {
  error?: string;
  detail?: string;
  success?: string;
}

export function GedcomView(params: SearchParamsType) {
  return (
    <main data-testid="gedcom-page" className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-[var(--color-ink)] sm:text-2xl">Import / Export GEDCOM</h1>
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
        >
          ← Mode édition
        </Link>
      </div>

      {params.error === "fichier_manquant" && (
        <div role="alert" className="mb-4 rounded-[var(--radius-md)] border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          Veuillez sélectionner un fichier .ged avant de soumettre.
        </div>
      )}

      {params.error === "import_echoue" && (
        <div role="alert" className="mb-4 rounded-[var(--radius-md)] border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <p className="font-semibold">Échec de l&apos;import GEDCOM</p>
          {params.detail && (
            <p className="mt-1 font-mono text-xs">{decodeURIComponent(params.detail)}</p>
          )}
          <p className="mt-1 text-xs">Aucune donnée n’a été modifiée (opération atomique).</p>
        </div>
      )}

      {params.success === "import" && (
        <div role="status" className="mb-4 rounded-[var(--radius-md)] border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Import GEDCOM réussi. Les données ont été ajoutées à la base.
        </div>
      )}

      {/* Import — préserve exactement les 39 px supérieurs (pixel-diff 1e gedcom.png) */}
      <section aria-label="Importer un fichier GEDCOM" className="mb-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-white p-5 shadow-[var(--shadow-subtle)]">
        <h2 id="gedcom-import-heading" className="mb-4 w-fit text-[var(--color-ink)]" style={{ fontSize: "14px", fontWeight: 700, lineHeight: "normal" }}>Import GEDCOM</h2>

        <div className="mb-4 rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="font-semibold">À vérifier avant d’importer un fichier .ged</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs sm:text-sm">
            <li>
              <strong>Ajout sans fusion automatique</strong> : les personnes, unions, filiations et
              événements du fichier seront <strong>ajoutés</strong> à la base actuelle (importer deux
              fois le même arbre crée des doublons).
            </li>
            <li>
              <strong>Aucun fichier média importé</strong> : les photos et PDF ne sont pas pris en
              charge par l’import GEDCOM. Pour sauvegarder ou restaurer la base complète avec ses
              médias, utilisez la page{" "}
              <Link
                href="/admin/backup"
                className="inline-flex min-h-6 items-center font-medium underline hover:text-amber-900"
              >
                Sauvegarde complète
              </Link>
              .
            </li>
            <li>
              <strong>Import atomique</strong> : si le fichier .ged contient une erreur bloquante,
              aucune donnée existante n’est modifiée.
            </li>
          </ul>
        </div>

        <form action={importGedcomAction} className="flex flex-col gap-4">
          <input
            aria-label="Fichier GEDCOM 5.5.1"
            type="file"
            name="gedcom"
            accept=".ged,.gedcom"
            required
            className="block min-h-11 w-full text-sm text-slate-600 file:mr-4 file:min-h-11 file:cursor-pointer file:rounded-sm file:border file:border-slate-200 file:bg-white file:px-4 file:py-2 file:text-sm file:text-slate-700 hover:file:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
          />

          <div>
            <label
              htmlFor="gedcom-living-visibility"
              className="mb-1 block text-sm font-medium text-slate-800"
            >
              Visibilité par défaut des personnes vivantes (ou sans dates) importées
            </label>
            <select
              id="gedcom-living-visibility"
              name="livingVisibility"
              defaultValue="family"
              aria-describedby="gedcom-living-visibility-hint"
              className="block min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:max-w-md sm:text-sm"
            >
              <option value="family">Famille — masqué en consultation publique (recommandé)</option>
              <option value="private">Privé — masqué (administration uniquement)</option>
              <option value="public">Public — visible sur le site public</option>
            </select>
            <p id="gedcom-living-visibility-hint" className="mt-1 text-xs text-slate-600">
              Les personnes décédées (balise DEAT ou naissance ≥ 120 ans) sont importées avec la
              visibilité « Public ».
            </p>
          </div>

          <div>
            <GedcomImportSubmitButton />
          </div>
        </form>
      </section>

      {/* Export */}
      <section aria-labelledby="gedcom-export-heading" className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-white p-5 shadow-[var(--shadow-subtle)] sm:p-6">
        <h2 id="gedcom-export-heading" className="mb-4 text-lg font-semibold text-slate-800">Exporter en GEDCOM</h2>
        <GedcomExportControls />
      </section>
    </main>
  );
}

export default async function GedcomPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsType>;
}) {
  await requireAdminSession();
  const params = await searchParams;
  return <GedcomView {...params} />;
}
