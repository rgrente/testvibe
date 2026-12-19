import Link from "next/link";
import { requireAdminSession } from "@/lib/session";
import { BackupAdminClient } from "./BackupAdminClient";

export const dynamic = "force-dynamic";

export default async function BackupPage() {
  await requireAdminSession();

  return (
    <main data-testid="backup-page" className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-[var(--color-ink)] sm:text-2xl">
          Sauvegarde &amp; Restauration
        </h1>
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center text-sm text-slate-600 underline hover:text-slate-900"
        >
          ← Mode édition
        </Link>
      </div>

      <BackupAdminClient />
    </main>
  );
}
