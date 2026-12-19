"use client";

import { useId, useState } from "react";

type LivingExportMode = "exclude" | "anonymize" | "include";

function buildExportHref(livingMode: LivingExportMode, includePrivate: boolean): string {
  const params = new URLSearchParams();
  if (livingMode === "include") {
    params.set("includeLiving", "1");
  } else if (livingMode === "anonymize") {
    params.set("living", "anonymize");
  }
  if (includePrivate) {
    params.set("includePrivate", "1");
  }
  const query = params.toString();
  return query ? `/admin/gedcom/export?${query}` : "/admin/gedcom/export";
}

export function GedcomExportControls() {
  const livingSelectId = useId();
  const livingHintId = useId();
  const privateCheckboxId = useId();

  const [livingMode, setLivingMode] = useState<LivingExportMode>("exclude");
  const [includePrivate, setIncludePrivate] = useState(false);

  const exportHref = buildExportHref(livingMode, includePrivate);
  const includesSensitiveData = livingMode === "include" || includePrivate;

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Téléchargez l’arbre au format standard GEDCOM 5.5.1 (encodage UTF-8, sans fichiers médias).
        Par sécurité, les personnes vivantes et les données non publiques sont exclues par défaut
        pour éviter toute divulgation lors d’un partage externe.
      </p>

      <div className="space-y-3">
        <div>
          <label
            htmlFor={livingSelectId}
            className="mb-1 block text-sm font-medium text-slate-800"
          >
            Personnes vivantes (et sans dates connues)
          </label>
          <select
            id={livingSelectId}
            aria-describedby={livingHintId}
            value={livingMode}
            onChange={(event) => setLivingMode(event.target.value as LivingExportMode)}
            className="block min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:max-w-lg sm:text-sm"
          >
            <option value="exclude">
              Exclure les personnes vivantes (recommandé pour un partage externe)
            </option>
            <option value="anonymize">
              Masquer l’identité (« Personne VIVANTE », sans dates ni lieux)
            </option>
            <option value="include">Inclure intégralement les personnes vivantes</option>
          </select>
          <p id={livingHintId} className="mt-1 text-xs text-slate-600">
            Recommandé pour un export public type Geneanet : seules les personnes décédées sont
            exportées par défaut.
          </p>
        </div>

        <label
          htmlFor={privateCheckboxId}
          className="flex min-h-11 cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border border-slate-200 bg-slate-50/70 px-3 py-2.5"
        >
          <input
            id={privateCheckboxId}
            type="checkbox"
            checked={includePrivate}
            onChange={(event) => setIncludePrivate(event.target.checked)}
            className="mt-0.5 h-6 w-6 shrink-0 rounded-sm border-slate-300 accent-[var(--color-ink)]"
          />
          <span className="text-sm text-slate-900">
            <span className="font-medium">
              Inclure les fiches et événements marqués « Famille » ou « Privé »
            </span>
            <span className="block text-xs text-slate-600">
              Si décoché, seuls les éléments ayant une visibilité effective « Public » sont inclus
              dans le fichier .ged.
            </span>
          </span>
        </label>
      </div>

      {includesSensitiveData && (
        <div
          role="note"
          className="rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          Attention : ce fichier .ged contiendra des informations sur des personnes vivantes ou non
          publiques. Vérifiez le destinataire avant de le partager.
        </div>
      )}

      <div>
        <a
          href={exportHref}
          className="inline-flex min-h-11 items-center rounded-[var(--radius-md)] bg-[var(--color-ink)] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
        >
          Télécharger le fichier .ged
        </a>
      </div>
    </div>
  );
}
