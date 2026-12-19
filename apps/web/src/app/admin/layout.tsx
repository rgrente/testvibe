import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireAdminMutation, requireAdminSession, SESSION_COOKIE_NAME } from "@/lib/session";
import { adminRevokeSession } from "@testvibe/core";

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
      <nav className="border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <Link href="/admin" className="font-semibold text-slate-900 hover:text-slate-600">
              Mode édition
            </Link>
            <Link href="/admin/persons" className="text-slate-600 hover:text-slate-900">
              Personnes
            </Link>
            <Link href="/admin/unions" className="text-slate-600 hover:text-slate-900">
              Unions
            </Link>
            <Link href="/admin/filiations" className="text-slate-600 hover:text-slate-900">
              Filiations
            </Link>
            <Link href="/admin/gedcom" className="text-slate-600 hover:text-slate-900">
              GEDCOM
            </Link>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              className="rounded-sm border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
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
