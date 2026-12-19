import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireAdminMutation, requireAdminSession, SESSION_COOKIE_NAME } from "@/lib/session";
import { adminRevokeSession } from "@testvibe/core";

export const metadata: Metadata = {
  title: "Mode édition",
};

async function logoutAction() {
  "use server";
  await requireAdminMutation();
  const cookieStore = await cookies();
  await adminRevokeSession(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  cookieStore.delete(SESSION_COOKIE_NAME);
  redirect("/");
}

/**
 * Layout partagé pour toutes les pages protégées /admin.
 * /admin/login est isolé dans le route group (admin-auth)/admin/login
 * afin d'être rendu sans ce chrome d'édition ni vérification de session.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdminSession();
  return (
    <div>
      <nav className="border-b border-slate-200 bg-white px-4 py-2">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Link
              href="/admin"
              className="inline-flex min-h-11 items-center font-semibold text-slate-900 hover:text-slate-600"
            >
              Mode édition
            </Link>
            <Link
              href="/admin/persons"
              className="inline-flex min-h-11 items-center text-slate-600 hover:text-slate-900"
            >
              Personnes
            </Link>
            <Link
              href="/admin/unions"
              className="inline-flex min-h-11 items-center text-slate-600 hover:text-slate-900"
            >
              Unions
            </Link>
            <Link
              href="/admin/filiations"
              className="inline-flex min-h-11 items-center text-slate-600 hover:text-slate-900"
            >
              Filiations
            </Link>
            <Link
              href="/admin/gedcom"
              className="inline-flex min-h-11 items-center text-slate-600 hover:text-slate-900"
            >
              GEDCOM
            </Link>
            <Link
              href="/admin/backup"
              className="inline-flex min-h-11 items-center text-slate-600 hover:text-slate-900"
            >
              Sauvegarde
            </Link>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center rounded-sm border border-slate-200 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
            >
              Déconnexion
            </button>
          </form>
        </div>
      </nav>
      {children}
    </div>
  );
}
