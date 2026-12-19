import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page introuvable",
};

export default function NotFound() {
  return (
    <main id="main-content" className="page-container py-12 sm:py-16">
      <h1 className="text-2xl font-bold text-[var(--color-ink)]">Page ou fiche introuvable</h1>
      <p className="mt-3 max-w-xl text-sm text-slate-600">
        L’adresse demandée n’existe pas, a été déplacée ou correspond à une fiche non publique.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-ink)] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
        >
          Retour à l’arbre généalogique
        </Link>
        <Link
          href="/carte"
          className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-md)] border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
        >
          Voir la carte familiale
        </Link>
      </div>
    </main>
  );
}
