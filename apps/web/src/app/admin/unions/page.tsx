import {
  adminListUnions,
  adminCreateUnion,
  adminDeleteUnion,
  adminListPersons,
} from "@testvibe/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import PlaceAutocomplete from "@/components/PlaceAutocomplete";
import type { UnionType } from "@testvibe/core";
import UnionPersonSearch from "@/components/UnionPersonSearch";
import { requireAdminMutation } from "@/lib/session";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import { FamilyDateInput } from "@/components/FamilyDateInput";
import { END_BEFORE_START_ERROR, parseFamilyDateInput } from "@/lib/family-date";

export const dynamic = "force-dynamic";

// ─── Server Actions ──────────────────────────────────────────────────────────

async function createUnionAction(formData: FormData) {
  "use server";
  await requireAdminMutation();
  const parsedStartDate = parseFamilyDateInput(formData.get("startDate")?.toString());
  const parsedEndDate = parseFamilyDateInput(formData.get("endDate")?.toString());
  const type = formData.get("type")?.toString() as UnionType;
  const place = formData.get("place")?.toString().trim() || null;
  const latitudeRaw = formData.get("latitude")?.toString().trim();
  const longitudeRaw = formData.get("longitude")?.toString().trim();
  const latitude = latitudeRaw ? Number(latitudeRaw) : null;
  const longitude = longitudeRaw ? Number(longitudeRaw) : null;
  const personIdsRaw = formData.getAll("personIds").map((v) => Number(v));
  const personIds = personIdsRaw.filter((id) => !Number.isNaN(id) && id > 0);

  if (personIds.length !== 2 || new Set(personIds).size !== 2) {
    redirect("/admin/unions?error=personnes_requises");
  }
  if (!parsedStartDate.ok || !parsedEndDate.ok) {
    redirect("/admin/unions?error=validation");
  }

  try {
    await adminCreateUnion({
      type,
      startDate: parsedStartDate.value,
      endDate: parsedEndDate.value,
      place,
      latitude,
      longitude,
      personIds,
    });
  } catch {
    redirect("/admin/unions?error=validation");
  }
  revalidatePath("/admin/unions");
  redirect("/admin/unions");
}

async function deleteUnionAction(formData: FormData) {
  "use server";
  await requireAdminMutation();
  const id = Number(formData.get("id"));
  if (!id || Number.isNaN(id)) return;
  try {
    await adminDeleteUnion(id);
  } catch {
    // Ignoré
  }
  revalidatePath("/admin/unions");
  redirect("/admin/unions");
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface UnionsPageProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function UnionsPage({ searchParams }: UnionsPageProps) {
  const { error } = await searchParams;
  const [unions, persons] = await Promise.all([adminListUnions(), adminListPersons()]);

  return (
    <main id="main-content" className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold text-slate-900">Unions</h1>

      {/* Formulaire de création */}
      <section className="mb-8 rounded-lg border border-slate-200 p-6">
        <h2 className="mb-4 font-semibold text-slate-800">Créer une union</h2>
        {error && (
          <p className="mb-4 rounded-sm border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error === "personnes_requises"
              ? "Sélectionnez deux personnes différentes."
              : "Données invalides."}
          </p>
        )}
        <form action={createUnionAction} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="type" className="mb-1 block text-sm font-medium text-slate-700">Type d&apos;union</label>
            <select id="type" name="type" defaultValue="libre" className="min-h-11 w-full rounded-sm border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm">
              <option value="mariage">Mariage</option>
              <option value="pacs">Pacs</option>
              <option value="libre">Union libre</option>
            </select>
          </div>
          <FamilyDateInput
            id="startDate"
            name="startDate"
            label="Date de début"
          />
          <FamilyDateInput
            id="endDate"
            name="endDate"
            label="Date de fin"
            notBeforeFieldName="startDate"
            notBeforeErrorMessage={END_BEFORE_START_ERROR}
          />
          <div className="sm:col-span-2">
            <label htmlFor="union-place" className="mb-1 block text-sm font-medium text-slate-700">Ville ou lieu</label>
            <PlaceAutocomplete inputId="union-place" placeholder="Rechercher une ville…" />
          </div>
          <div className="sm:col-span-2">
            <fieldset>
              <legend className="sr-only">Personnes liées</legend>
              <UnionPersonSearch persons={persons} />
            </fieldset>
          </div>
          <div>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-sm bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
            >
              Créer
            </button>
          </div>
        </form>
      </section>

      {/* Liste */}
      <section>
        <h2 className="mb-4 font-semibold text-slate-800">Unions existantes ({unions.length})</h2>
        {unions.length === 0 ? (
          <p className="text-sm text-slate-600">Aucune union enregistrée.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {unions.map((u) => {
              const typeLabel = u.type === "mariage" ? "Mariage" : u.type === "pacs" ? "Pacs" : "Union libre";
              const partners = u.personIds
                .map((pid) => {
                  const p = persons.find((x) => x.id === pid);
                  return p ? `${p.firstName} ${p.lastName}` : `#${pid}`;
                })
                .join(", ");
              const entityName = `${typeLabel} — ${partners}`;
              return (
                <li key={u.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <span className="font-medium text-slate-900">{typeLabel} #{u.id}</span>
                    <span className="ml-2 text-sm text-slate-600">
                      {partners}
                      {u.startDate ? ` (depuis ${u.startDate})` : ""}
                      {u.place ? ` — ${u.place}` : ""}
                    </span>
                  </div>
                  <div className="flex shrink-0 gap-3">
                    <Link
                      href={`/admin/unions/${u.id}/edit`}
                      className="inline-flex min-h-11 items-center justify-center rounded-sm border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50 sm:text-sm"
                    >
                      Modifier
                    </Link>
                    <form action={deleteUnionAction}>
                      <input type="hidden" name="id" value={u.id} />
                      <ConfirmDeleteDialog
                        triggerAriaLabel={`Supprimer ${entityName}`}
                        title="Supprimer cette union ?"
                        entityName={entityName}
                        description="L’union et ses métadonnées seront supprimées. Les fiches des deux personnes sont conservées."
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
