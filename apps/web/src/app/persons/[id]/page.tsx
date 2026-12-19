import "@/lib/web-privacy-cache";
import {
  adminVerifySession,
  getFamilyTreeForWeb,
  getPersonForWeb,
  getPersonMediaForWeb,
  getPersonTimelineForWeb,
  NotFoundError,
} from "@testvibe/core";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { SESSION_COOKIE_NAME } from "@/lib/session";
import { PersonProfile } from "../../../components/PersonProfile";
import { selectPersonRelations } from "../../../lib/person-relations";

interface PersonDetailPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PersonDetailPageProps): Promise<Metadata> {
  const { id: idString } = await params;
  const id = Number(idString);
  if (!Number.isInteger(id) || id <= 0) {
    return { title: "Fiche introuvable" };
  }

  try {
    const person = await getPersonForWeb(id);
    return { title: `${person.firstName} ${person.lastName} — Fiche personne` };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { title: "Fiche introuvable" };
    }
    throw error;
  }
}

/** Page publique de consultation d'une personne et de ses relations directes. */
export default async function PersonDetailPage({ params }: PersonDetailPageProps) {
  const { id: idString } = await params;
  const id = Number(idString);
  if (!Number.isInteger(id) || id <= 0) notFound();

  let person;
  try {
    person = await getPersonForWeb(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const cookieStore = await cookies();
  const [facts, medias, tree, canEdit] = await Promise.all([
    getPersonTimelineForWeb(id),
    getPersonMediaForWeb(id),
    getFamilyTreeForWeb(id),
    adminVerifySession(cookieStore.get(SESSION_COOKIE_NAME)?.value),
  ]);

  return (
    <main id="main-content" className="page-container min-h-full bg-[var(--color-canvas)] py-0 sm:py-8">
      <PersonProfile
        person={person}
        facts={facts}
        medias={medias}
        relations={selectPersonRelations(tree, id)}
        canEdit={canEdit}
      />
    </main>
  );
}