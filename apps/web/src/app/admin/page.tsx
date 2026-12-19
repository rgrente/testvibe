import { adminListPersons, adminListUnions, adminListFiliations } from "@testvibe/core";
import Link from "next/link";
import { requireAdminSession } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Page d'accueil du mode édition protégé (Phase 3, tâche #22).
 * Accessible uniquement après authentification via /admin/login.
 */
export default async function AdminPage() {
  await requireAdminSession();
  const [persons, unions, filiations] = await Promise.all([
    adminListPersons(),
    adminListUnions(),
    adminListFiliations(),
  ]);

  return (
    <main id="main-content" className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold text-slate-900">Mode édition</h1>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
        {/* Personnes */}
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 font-semibold text-slate-800">Personnes</h2>
          <p className="mb-3 text-2xl font-bold text-slate-900">{persons.length}</p>
          <Link
            href="/admin/persons"
            className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
          >
            Gérer →
          </Link>
        </section>

        {/* Unions */}
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 font-semibold text-slate-800">Unions</h2>
          <p className="mb-3 text-2xl font-bold text-slate-900">{unions.length}</p>
          <Link
            href="/admin/unions"
            className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
          >
            Gérer →
          </Link>
        </section>

        {/* Filiations */}
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 font-semibold text-slate-800">Filiations</h2>
          <p className="mb-3 text-2xl font-bold text-slate-900">{filiations.length}</p>
          <Link
            href="/admin/filiations"
            className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
          >
            Gérer →
          </Link>
        </section>
      </div>

      <section aria-labelledby="admin-data-ops-heading" className="mt-8">
        <h2 id="admin-data-ops-heading" className="mb-4 text-lg font-semibold text-slate-900">
          Import, Export &amp; Sauvegarde
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <article className="rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="mb-2 font-semibold text-slate-800">Import / Export GEDCOM</h3>
            <p className="mb-3 text-sm text-slate-600">
              Échange généalogique standard <code className="rounded-sm bg-slate-100 px-1 py-0.5 text-xs">.ged</code>{" "}
              5.5.1 (individus, unions, filiations et événements, sans médias).
            </p>
            <Link
              href="/admin/gedcom"
              className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
            >
              Ouvrir GEDCOM →
            </Link>
          </article>

          <article className="rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="mb-2 font-semibold text-slate-800">Sauvegarde complète</h3>
            <p className="mb-3 text-sm text-slate-600">
              Archive intégrale (base SQLite + photos et documents) avec vérification à blanc et
              restauration sécurisée.
            </p>
            <Link
              href="/admin/backup"
              className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
            >
              Gérer les sauvegardes →
            </Link>
          </article>
        </div>
      </section>

      <p className="mt-8 text-sm text-slate-600">
        <Link href="/" className="inline-flex min-h-11 items-center underline hover:text-slate-900">
          Aperçu public exact →
        </Link>
      </p>
    </main>
  );
}
