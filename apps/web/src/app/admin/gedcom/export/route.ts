/**
 * Route GET /admin/gedcom/export — téléchargement du fichier GEDCOM.
 *
 * Défense en profondeur : protégé par le proxy admin ET par la vérification
 * interne de la session admin avant tout export.
 */
import { adminExportGedcom } from "@testvibe/core";
import { authorizeAdminReadRequest } from "@/lib/session";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const unauthorized = await authorizeAdminReadRequest(request);
  if (unauthorized) {
    return Response.json(
      { error: "Unauthorized" },
      { status: unauthorized, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const gedcomText = await adminExportGedcom();

    return new Response(gedcomText, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="arbre-genealogique.ged"`,
        ...NO_STORE_HEADERS,
      },
    });
  } catch {
    return new Response("Erreur lors de la génération du fichier GEDCOM.", {
      status: 500,
      headers: {
        "Content-Type": "text/plain",
        ...NO_STORE_HEADERS,
      },
    });
  }
}
