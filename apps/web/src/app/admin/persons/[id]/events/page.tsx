import * as core from "@testvibe/core";
import type { Person, Visibility } from "@testvibe/core";
import { revalidatePath } from "next/cache";
import { redirect, notFound } from "next/navigation";
import { createEventAction, updateEventAction } from "./actions";
import Link from "next/link";
import PlaceAutocomplete from "@/components/PlaceAutocomplete";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import { FamilyDateInput } from "@/components/FamilyDateInput";
import { requireAdminMutation } from "@/lib/session";

export const dynamic = "force-dynamic";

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

function visibilityBadgeProps(visibility: Visibility): { label: string; className: string } {
  if (visibility === "family") {
    return {
      label: "Famille · Masqué en consultation publique",
      className: "rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-950",
    };
  }
  if (visibility === "private") {
    return {
      label: "Privé · Masqué en consultation publique",
      className: "rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-950",
    };
  }
  return {
    label: "Public",
    className: "rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700",
  };
}

interface PersonEventsPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}

async function deleteEventAction(formData: FormData) {
  "use server";
  await requireAdminMutation();
  const id = Number(formData.get("id"));
  const personId = Number(formData.get("personId"));
  if (!id) return;
  try {
    await core.adminDeleteEvent(id);
  } catch {
    // Ignore si déjà supprimé
  }
  revalidatePath(`/admin/persons/${personId}/events`);
  redirect(`/admin/persons/${personId}/events`);
}

export default async function PersonEventsPage({ params, searchParams }: PersonEventsPageProps) {
  const { id: idStr } = await params;
  const { error } = await searchParams;
  const id = Number(idStr);
  if (Number.isNaN(id)) notFound();

  let person;
  try {
    person = await core.adminGetPerson(id);
  } catch {
    notFound();
  }

  const events = await core.adminListEventsByPerson(id);
  const personVisibility = resolveEffectiveVisibility(person);

  const EVENT_TYPE_LABELS: Record<string, string> = {
    "naissance": "Naissance",
    "décès": "Décès",
    "mariage": "Mariage",
    "résidence": "Résidence",
    "libre": "Événement libre",
  };

  return (
    <main id="main-content" className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-slate-900">
          Événements — {person.firstName} {person.lastName}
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

      {/* Formulaire d'ajout */}
      <section className="mb-8 rounded-lg border border-slate-200 p-6">
        <h2 className="mb-4 font-semibold text-slate-800">Ajouter un événement</h2>
        {error && (
          <p role="alert" className="mb-4 rounded-sm border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error === "champs_requis" ? "Type obligatoire." : "Données invalides."}
          </p>
        )}
        <form action={createEventAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input type="hidden" name="personId" value={id} />
          <div>
            <label htmlFor="type" className="mb-1 block text-sm font-medium text-slate-700">
              Type *
            </label>
            <select
              id="type"
              name="type"
              required
              className="min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
            >
              <option value="naissance">Naissance</option>
              <option value="décès">Décès</option>
              <option value="mariage">Mariage</option>
              <option value="résidence">Résidence</option>
              <option value="libre">Événement libre</option>
            </select>
          </div>
          <FamilyDateInput
            id="eventDate"
            name="eventDate"
            label="Date"
          />
          <div className="sm:col-span-2">
            <label htmlFor="label" className="mb-1 block text-sm font-medium text-slate-700">
              Libellé
            </label>
            <input
              id="label"
              name="label"
              type="text"
              placeholder="Ex: Voyage en Asie, Diplôme…"
              className="min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm"
            />
          </div>
          <div>
            <label htmlFor="visibility" className="mb-1 block text-sm font-medium text-slate-700">
              Visibilité
            </label>
            <select
              id="visibility"
              name="visibility"
              defaultValue="public"
              className="min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
            >
              <option value="public">Public (visible sur le site)</option>
              <option value="family">Famille (masqué en consultation publique)</option>
              <option value="private">Privé (administration uniquement)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="description" className="mb-1 block text-sm font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="description"
              name="description"
              rows={2}
              className="min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="place" className="mb-1 block text-sm font-medium text-slate-700">
              Lieu
            </label>
            <PlaceAutocomplete inputId="place" placeholder="Ex: Paris, France" />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-sm bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
            >
              Ajouter
            </button>
          </div>
        </form>
      </section>

      {/* Liste des événements */}
      <section>
        <h2 className="mb-4 font-semibold text-slate-800">
          Événements ({events.length})
        </h2>
        {events.length === 0 ? (
          <p className="text-sm text-slate-600">Aucun événement enregistré.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {events.map((ev) => {
              const effectiveEvVisibility = resolveStrictestVisibility([
                ev.visibility ?? "public",
                personVisibility,
              ]);
              const badge = visibilityBadgeProps(effectiveEvVisibility);
              return (
                <li key={ev.id} className="px-4 py-4">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className={badge.className}>{badge.label}</span>
                  </div>
                  <form action={updateEventAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input type="hidden" name="id" value={ev.id} />
                    <input type="hidden" name="personId" value={id} />
                    <label className="text-xs font-medium text-slate-700">
                      Type *
                      <select name="type" defaultValue={ev.type} required className="mt-1 block min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm">
                        {Object.entries(EVENT_TYPE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>
                    <FamilyDateInput
                      id={`eventDate-${ev.id}`}
                      name="eventDate"
                      label="Date"
                      defaultValue={ev.eventDate}
                      labelClassName="mb-1 block text-xs font-medium text-slate-700"
                    />
                    <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                      Libellé
                      <input name="label" type="text" defaultValue={ev.label ?? ""} className="mt-1 block min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm" />
                    </label>
                    <label className="text-xs font-medium text-slate-700">
                      Visibilité
                      <select name="visibility" defaultValue={ev.visibility ?? "public"} className="mt-1 block min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm">
                        <option value="public">Public (visible sur le site)</option>
                        <option value="family">Famille (masqué en consultation publique)</option>
                        <option value="private">Privé (administration uniquement)</option>
                      </select>
                    </label>
                    <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                      Description
                      <textarea name="description" rows={2} defaultValue={ev.description ?? ""} className="mt-1 block min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm" />
                    </label>
                    <div className="sm:col-span-2">
                      <label htmlFor={`place-${ev.id}`} className="text-xs font-medium text-slate-700">
                        Lieu
                      </label>
                      <PlaceAutocomplete
                        inputId={`place-${ev.id}`}
                        defaultPlace={ev.place ?? ""}
                        defaultLatitude={ev.latitude}
                        defaultLongitude={ev.longitude}
                      />
                    </div>
                    <button type="submit" className="inline-flex min-h-11 w-fit items-center justify-center rounded-sm bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700 sm:text-sm">
                      Modifier
                    </button>
                  </form>
                  <form action={deleteEventAction} className="mt-2">
                    <input type="hidden" name="id" value={ev.id} />
                    <input type="hidden" name="personId" value={id} />
                    <ConfirmDeleteDialog
                      triggerAriaLabel={`Supprimer l’événement ${ev.label ?? EVENT_TYPE_LABELS[ev.type] ?? ev.type}`}
                      title="Supprimer cet événement ?"
                      entityName={`${ev.label ? `${ev.label} (${EVENT_TYPE_LABELS[ev.type] ?? ev.type})` : (EVENT_TYPE_LABELS[ev.type] ?? ev.type)}${ev.eventDate ? ` — ${ev.eventDate}` : ""}`}
                      description="Cet événement sera définitivement retiré de la fiche personne."
                    />
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
