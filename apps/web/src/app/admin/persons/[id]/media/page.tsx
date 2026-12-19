import * as core from "@testvibe/core";
import type { Person, Visibility } from "@testvibe/core";
import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { MediaUploadForm } from "../../../../../components/MediaUploadForm";
import { MediaDeleteButton } from "../../../../../components/MediaDeleteButton";

export const dynamic = "force-dynamic";

interface PersonMediaPageProps {
  params: Promise<{ id: string }>;
}

const VISIBILITY_RANK: Record<Visibility, number> = { public: 0, family: 1, private: 2 };

function getCoreFn<T>(name: string): T | undefined {
  try {
    const value = (core as Record<string, unknown>)[name];
    return typeof value === "function" ? (value as T) : undefined;
  } catch {
    return undefined;
  }
}

function resolveEffectiveVisibility(person: Person): Visibility {
  const fn = getCoreFn<typeof core.effectiveVisibility>("effectiveVisibility");
  return fn ? fn(person) : (person.visibility ?? "public");
}

function resolveStrictestVisibility(values: readonly Visibility[]): Visibility {
  const fn = getCoreFn<typeof core.strictestVisibility>("strictestVisibility");
  if (fn) return fn(values);
  if (values.length === 0) return "private";
  return values.reduce((strictest, value) => VISIBILITY_RANK[value] > VISIBILITY_RANK[strictest] ? value : strictest);
}

function compactVisibilityBadge(visibility: Visibility): { label: string; className: string } {
  if (visibility === "family") {
    return {
      label: "Masqué en consultation publique",
      className: "absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded-md border border-amber-300 bg-amber-50/95 px-2 py-0.5 text-[11px] font-medium text-amber-950 shadow-xs",
    };
  }
  if (visibility === "private") {
    return {
      label: "Masqué en consultation publique",
      className: "absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded-md border border-rose-300 bg-rose-50/95 px-2 py-0.5 text-[11px] font-medium text-rose-950 shadow-xs",
    };
  }
  return {
    label: "Public",
    className: "absolute left-2 top-2 rounded-md border border-slate-200 bg-white/95 px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-xs",
  };
}

function docVisibilityBadge(visibility: Visibility): { label: string; className: string } {
  if (visibility === "family") {
    return {
      label: "Famille · Masqué en consultation publique",
      className: "inline-block rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-950",
    };
  }
  if (visibility === "private") {
    return {
      label: "Privé · Masqué en consultation publique",
      className: "inline-block rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-950",
    };
  }
  return {
    label: "Public",
    className: "inline-block rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700",
  };
}

/**
 * Page d'administration des médias d'une personne.
 * Upload, aperçu et suppression accessibles au tactile et au clavier.
 */
export default async function PersonMediaPage({ params }: PersonMediaPageProps) {
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (Number.isNaN(id)) notFound();

  let person;
  try {
    person = await core.adminGetPerson(id);
  } catch {
    notFound();
  }

  const medias = await core.adminListMediaByPerson(id);
  const personVisibility = resolveEffectiveVisibility(person);

  const photos = medias.filter((m) => m.mimeType.startsWith("image/"));
  const docs = medias.filter((m) => !m.mimeType.startsWith("image/"));

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-slate-900">
          Médias — {person.firstName} {person.lastName}
        </h1>
        <Link
          href={`/admin/persons/${id}/edit`}
          className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
        >
          ← Retour à la fiche
        </Link>
      </div>

      {personVisibility !== "public" && (
        <p
          role="status"
          className="mb-6 rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          Cette personne est actuellement réglée sur « {personVisibility === "family" ? "Famille" : "Privé"} » (Masqué en consultation publique) : tous ses événements et médias sont automatiquement masqués sur le site public.
        </p>
      )}

      {/* Formulaire d'upload */}
      <section className="mb-8 rounded-[var(--radius-card)] border border-slate-200 bg-[var(--color-surface)] p-6">
        <h2
          id="media-upload-heading"
          tabIndex={-1}
          className="mb-4 font-semibold text-slate-900"
        >
          Ajouter un média
        </h2>
        <MediaUploadForm personId={id} />
      </section>

      {/* Photos */}
      {photos.length > 0 && (
        <section className="mb-8">
          <h2
            id="media-photos-heading"
            tabIndex={-1}
            className="mb-3 font-semibold text-slate-900"
          >
            Photos ({photos.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-3">
            {photos.map((m) => {
              const effectiveMediaVis = resolveStrictestVisibility([
                m.visibility ?? "public",
                personVisibility,
              ]);
              const badge = compactVisibilityBadge(effectiveMediaVis);
              return (
                <article
                  key={m.id}
                  className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-slate-200 bg-[var(--color-surface)]"
                >
                  <div className="relative aspect-square bg-slate-100">
                    <Image
                      src={`/api/media/${m.filename}`}
                      alt={m.originalName}
                      fill
                      className="object-cover"
                      sizes="(max-width: 359px) 100vw, (max-width: 639px) 50vw, 33vw"
                    />
                    <span className={badge.className}>{badge.label}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-2.5 py-1.5">
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-xs font-medium text-slate-800"
                        title={m.originalName}
                      >
                        {m.originalName}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {(m.size / 1024).toFixed(0)} Ko
                      </p>
                    </div>
                    <MediaDeleteButton
                      mediaId={m.id}
                      filename={m.filename}
                      originalName={m.originalName}
                      sizeBytes={m.size}
                      focusAfterDeleteId={photos.length > 1 ? "media-photos-heading" : "media-upload-heading"}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Documents */}
      {docs.length > 0 && (
        <section className="mb-8">
          <h2
            id="media-docs-heading"
            tabIndex={-1}
            className="mb-3 font-semibold text-slate-900"
          >
            Documents ({docs.length})
          </h2>
          <ul className="divide-y divide-slate-200 rounded-[var(--radius-card)] border border-slate-200 bg-[var(--color-surface)]">
            {docs.map((m) => {
              const effectiveMediaVis = resolveStrictestVisibility([
                m.visibility ?? "public",
                personVisibility,
              ]);
              const badge = docVisibilityBadge(effectiveMediaVis);
              return (
                <li
                  key={m.id}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span aria-hidden="true" className="text-xl">📄</span>
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-sm font-medium text-slate-800"
                        title={m.originalName}
                      >
                        {m.originalName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-600">
                          {(m.size / 1024).toFixed(0)} Ko
                        </span>
                        <span className={badge.className}>{badge.label}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <a
                      href={`/api/media/${m.filename}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] border border-slate-300 bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 sm:text-sm"
                    >
                      Ouvrir
                    </a>
                    <MediaDeleteButton
                      mediaId={m.id}
                      filename={m.filename}
                      originalName={m.originalName}
                      sizeBytes={m.size}
                      focusAfterDeleteId={docs.length > 1 ? "media-docs-heading" : "media-upload-heading"}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {medias.length === 0 && (
        <div className="rounded-[var(--radius-card)] border border-dashed border-slate-300 bg-slate-50/60 px-4 py-8 text-center">
          <p className="text-sm font-medium text-slate-800">
            Aucun média associé à {person.firstName} {person.lastName}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Ajoutez une photo ou un document PDF à l’aide du formulaire ci-dessus.
          </p>
        </div>
      )}
    </main>
  );
}
