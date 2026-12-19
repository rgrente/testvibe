/**
 * Route GET /admin/gedcom/export — téléchargement du fichier GEDCOM 5.5.1.
 *
 * Défense en profondeur : protégé par le proxy admin ET par la vérification
 * interne de la session admin avant tout export. Par défaut, exclut les
 * personnes vivantes et les données non publiques (`family`/`private`).
 */
import { adminExportGedcom, type GedcomLivingExportMode } from "@testvibe/core";
import { authorizeAdminReadRequest } from "@/lib/session";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function parseLivingMode(searchParams: URLSearchParams): GedcomLivingExportMode {
  const rawLiving = searchParams.get("living");
  if (rawLiving === "include" || rawLiving === "anonymize" || rawLiving === "exclude") {
    return rawLiving;
  }
  if (searchParams.get("includeLiving") === "1") {
    return "include";
  }
  return "exclude";
}

export async function GET(request: Request) {
  const unauthorized = await authorizeAdminReadRequest(request);
  if (unauthorized) {
    return Response.json(
      { error: "Unauthorized" },
      { status: unauthorized, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const includePrivate = searchParams.get("includePrivate") === "1";
    const livingMode = parseLivingMode(searchParams);
    const gedcomText = await adminExportGedcom({ includePrivate, livingMode });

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
