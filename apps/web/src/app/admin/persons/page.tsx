import * as core from "@testvibe/core";
import type { Person, Visibility } from "@testvibe/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdminMutation } from "@/lib/session";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import { FamilyDateInput } from "@/components/FamilyDateInput";
import { DEATH_BEFORE_BIRTH_ERROR, parseFamilyDateInput } from "@/lib/family-date";

export const dynamic = "force-dynamic";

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

function resolveDisplayLivingStatus(person: Person): "living" | "deceased" | "unknown" {
  const fn = getCoreFn<typeof core.inferDisplayLivingStatus>("inferDisplayLivingStatus");
  if (fn) return fn(person);
  if (person.livingStatus === "living" || person.livingStatus === "deceased") return person.livingStatus;
  return person.deathDate ? "deceased" : "unknown";
}

function livingBadgeProps(person: Person): { label: string; className: string } {
  const status = resolveDisplayLivingStatus(person);
  if (status === "deceased") {
    return {
      label: "Décédé·e",
      className: "rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 family-tree-mono text-[10px] font-semibold uppercase text-slate-700",
    };
  }
  if (status === "unknown") {
    return {
      label: "Inconnu",
      className: "rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 family-tree-mono text-[10px] font-semibold uppercase text-amber-900",
    };
  }
  return {
    label: "Vivant·e",
    className: "rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 family-tree-mono text-[10px] font-semibold uppercase text-emerald-800",
  };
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

// ─── Server Actions ──────────────────────────────────────────────────────────

async function createPersonAction(formData: FormData) {
  "use server";
  await requireAdminMutation();
  const firstName = formData.get("firstName")?.toString().trim() ?? "";
  const lastName = formData.get("lastName")?.toString().trim() ?? "";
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
    redirect("/admin/persons?error=champs_requis");
  }
  if (!parsedBirthDate.ok || !parsedDeathDate.ok) {
    redirect("/admin/persons?error=validation");
  }

  try {
    await core.adminCreatePerson({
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
    redirect("/admin/persons?error=validation");
  }
  revalidatePath("/admin/persons");
  redirect("/admin/persons");
}

async function deletePersonAction(formData: FormData) {
  "use server";
  await requireAdminMutation();
  const id = Number(formData.get("id"));
  if (!id || Number.isNaN(id)) return;
  try {
    await core.adminDeletePerson(id);
  } catch {
    // Ignoré : la personne peut ne pas exister (déjà supprimée)
  }
  revalidatePath("/admin/persons");
  redirect("/admin/persons");
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PersonsPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function PersonsPage({ searchParams }: PersonsPageProps) {
  const { error } = await searchParams;
  const persons = await core.adminListPersons();

  return (
    <main id="main-content" className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold text-slate-900">Personnes</h1>

      {/* Formulaire de création */}
      <section className="mb-8 rounded-lg border border-slate-200 p-6">
        <h2 className="mb-4 font-semibold text-slate-800">Créer une personne</h2>
        {error && (
          <p role="alert" className="mb-4 rounded-sm border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error === "champs_requis" ? "Prénom et nom sont obligatoires." : "Données invalides."}
          </p>
        )}
        <form action={createPersonAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="firstName" className="mb-1 block text-sm font-medium text-slate-700">
              Prénom *
            </label>
            <input
              id="firstName"
              name="firstName"
              type="text"
              required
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
              className="min-h-11 w-full rounded-sm border border-slate-300 px-3 py-2 text-base sm:text-sm"
            />
          </div>
          <FamilyDateInput
            id="birthDate"
            name="birthDate"
            label="Date de naissance"
          />
          <FamilyDateInput
            id="deathDate"
            name="deathDate"
            label="Date de décès"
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
              defaultValue=""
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
              defaultValue="public"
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
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-sm bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
            >
              Créer
            </button>
          </div>
        </form>
      </section>

      {/* Liste des personnes existantes */}
      <section>
        <h2 className="mb-4 font-semibold text-slate-800">
          Personnes existantes ({persons.length})
        </h2>
        {persons.length === 0 ? (
          <p className="text-sm text-slate-600">Aucune personne enregistrée.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {persons.map((p) => {
              const livingBadge = livingBadgeProps(p);
              const visBadge = visibilityBadgeProps(resolveEffectiveVisibility(p));
              return (
                <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">
                        {p.firstName} {p.lastName}
                      </span>
                      {(p.birthDate || p.deathDate) && (
                        <span className="text-sm text-slate-600">
                          {p.birthDate ? `né·e ${p.birthDate}` : ""}
                          {p.deathDate ? `${p.birthDate ? " — " : ""}décédé·e ${p.deathDate}` : ""}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className={livingBadge.className}>{livingBadge.label}</span>
                      <span className={visBadge.className}>{visBadge.label}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-3">
                    <Link
                      href={`/admin/persons/${p.id}/edit`}
                      className="inline-flex min-h-11 items-center justify-center rounded-sm border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50 sm:text-sm"
                    >
                      Modifier
                    </Link>
                    <form action={deletePersonAction}>
                      <input type="hidden" name="id" value={p.id} />
                      <ConfirmDeleteDialog
                        triggerAriaLabel={`Supprimer ${p.firstName} ${p.lastName}`}
                        title="Supprimer cette personne ?"
                        entityName={`${p.firstName} ${p.lastName}`}
                        description="Cette action supprime définitivement la fiche ainsi que ses unions, filiations, événements et médias liés."
                      />
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="mt-8 text-sm text-slate-600">
        <Link href="/admin" className="inline-flex min-h-11 items-center underline hover:text-slate-900">
          ← Retour au mode édition
        </Link>
      </p>
    </main>
  );
}
