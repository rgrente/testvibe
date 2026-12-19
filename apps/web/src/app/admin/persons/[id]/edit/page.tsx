import * as core from "@testvibe/core";
import type { Person, Visibility } from "@testvibe/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminMutation } from "@/lib/session";
import { FamilyDateInput } from "@/components/FamilyDateInput";
import { DEATH_BEFORE_BIRTH_ERROR, parseFamilyDateInput } from "@/lib/family-date";

export const dynamic = "force-dynamic";

function resolveEffectiveVisibility(person: Person): Visibility {
  try {
    const fn = (core as Record<string, unknown>).effectiveVisibility;
    if (typeof fn === "function") {
      return (fn as typeof core.effectiveVisibility)(person);
    }
  } catch {
    // Fallback for partial @testvibe/core mocks.
  }
  return person.visibility ?? "public";
}

interface EditPersonPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}

export default async function EditPersonPage({ params, searchParams }: EditPersonPageProps) {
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

  const personVisibility = resolveEffectiveVisibility(person);

  async function updatePersonAction(formData: FormData) {
    "use server";
    await requireAdminMutation();
    const firstName = formData.get("firstName")?.toString().trim();
    const lastName = formData.get("lastName")?.toString().trim();
    const birthName = formData.get("birthName")?.toString().trim() || null;
    const parsedBirthDate = parseFamilyDateInput(formData.get("birthDate")?.toString());
    const parsedDeathDate = parseFamilyDateInput(formData.get("deathDate")?.toString());
    const gender = formData.get("gender")?.toString().trim() || null;
    const rawLiving = formData.get("livingStatus")?.toString() ?? "";
    const livingStatus = rawLiving === "living" || rawLiving === "deceased" ? rawLiving : null;
    const rawVisibility = formData.get("visibility")?.toString();
    const visibility =
      rawVisibility === "public" || rawVisibility === "family" || rawVisibility === "private"
        ? rawVisibility
        : undefined;

    if (!firstName || !lastName) {
      redirect(`/admin/persons/${id}/edit?error=champs_requis`);
    }
    if (!parsedBirthDate.ok || !parsedDeathDate.ok) {
      redirect(`/admin/persons/${id}/edit?error=validation`);
    }

    try {
      await core.adminUpdatePerson(id, {
        firstName,
        lastName,
        birthName,
        birthDate: parsedBirthDate.value,
        deathDate: parsedDeathDate.value,
        gender,
        livingStatus,
        visibility,
      });
    } catch {
      redirect(`/admin/persons/${id}/edit?error=validation`);
    }
    revalidatePath("/admin/persons");
    redirect("/admin/persons");
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold text-slate-900">
        Modifier : {person.firstName} {person.lastName}
      </h1>

      {error && (
        <p role="alert" className="mb-4 rounded-sm border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error === "champs_requis" ? "Prénom et nom sont obligatoires." : "Données invalides."}
        </p>
      )}

      <form action={updatePersonAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className="mb-1 block text-sm font-medium text-slate-700">
            Prénom *
          </label>
          <input
            id="firstName"
            name="firstName"
            type="text"
            required
            defaultValue={person.firstName}
            className="min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm"
          />
        </div>
        <div>
          <label htmlFor="lastName" className="mb-1 block text-sm font-medium text-slate-700">
            Nom *
          </label>
          <input
            id="lastName"
            name="lastName"
            type="text"
            required
            defaultValue={person.lastName}
            className="min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm"
          />
        </div>
        <div>
          <label htmlFor="birthName" className="mb-1 block text-sm font-medium text-slate-700">
            Nom de naissance
          </label>
          <input
            id="birthName"
            name="birthName"
            type="text"
            defaultValue={person.birthName ?? ""}
            className="min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm"
          />
        </div>
        <FamilyDateInput
          id="birthDate"
          name="birthDate"
          label="Date de naissance"
          defaultValue={person.birthDate}
        />
        <FamilyDateInput
          id="deathDate"
          name="deathDate"
          label="Date de décès"
          defaultValue={person.deathDate}
          notBeforeFieldName="birthDate"
          notBeforeErrorMessage={DEATH_BEFORE_BIRTH_ERROR}
        />
        <div>
          <label htmlFor="gender" className="mb-1 block text-sm font-medium text-slate-700">
            Genre
          </label>
          <select
            id="gender"
            name="gender"
            defaultValue={person.gender ?? ""}
            className="min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
          >
            <option value="">—</option>
            <option value="M">Masculin</option>
            <option value="F">Féminin</option>
            <option value="autre">Autre</option>
          </select>
        </div>
        <div>
          <label htmlFor="livingStatus" className="mb-1 block text-sm font-medium text-slate-700">
            Statut de vie
          </label>
          <select
            id="livingStatus"
            name="livingStatus"
            defaultValue={person.livingStatus ?? ""}
            className="min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
          >
            <option value="">Inconnu (déduit automatiquement des dates)</option>
            <option value="living">Vivant·e</option>
            <option value="deceased">Décédé·e</option>
          </select>
        </div>
        <div>
          <label htmlFor="visibility" className="mb-1 block text-sm font-medium text-slate-700">
            Visibilité
          </label>
          <select
            id="visibility"
            name="visibility"
            defaultValue={personVisibility}
            aria-describedby="person-visibility-hint"
            className="min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
          >
            <option value="public">Public (visible sur le site)</option>
            <option value="family">Famille (masqué en consultation publique)</option>
            <option value="private">Privé (administration uniquement)</option>
          </select>
          <p id="person-visibility-hint" className="mt-1 text-xs font-normal text-slate-600">
            Tant que l’accès lecteur familial n’est pas activé, « Famille » et « Privé » masquent tous deux la fiche sur le site public.
          </p>
        </div>
        <div className="flex items-end gap-2 sm:col-span-2">
          <button
            type="submit"
            className="inline-flex min-h-11 items-center justify-center rounded-sm bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
          >
            Enregistrer
          </button>
          <Link
            href="/admin/persons"
            className="inline-flex min-h-11 items-center justify-center rounded-sm border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
          >
            Annuler
          </Link>
        </div>
      </form>

      {/* Phase 5 (tâche #24) : raccourcis vers événements et médias */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link
          href={`/admin/persons/${id}/events`}
          className="inline-flex min-h-11 items-center justify-center rounded-sm border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
        >
          📅 Événements
        </Link>
        <Link
          href={`/admin/persons/${id}/media`}
          className="inline-flex min-h-11 items-center justify-center rounded-sm border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
        >
          🖼 Médias
        </Link>
        {personVisibility === "public" ? (
          <Link
            href={`/persons/${id}`}
            className="inline-flex min-h-11 items-center justify-center rounded-sm border border-blue-200 px-4 py-2 text-sm text-blue-700 hover:bg-blue-50"
          >
            Voir la fiche publique →
          </Link>
        ) : (
          <div className="w-full rounded-[var(--radius-md)] border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
            <span
              className={
                personVisibility === "private"
                  ? "inline-block rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-950"
                  : "inline-block rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-950"
              }
            >
              Masqué en consultation publique
            </span>
            <p className="mt-1 text-xs text-slate-600">
              La fiche /persons/{id} est masquée aux visiteurs tant que sa visibilité n’est pas « Public ».
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
