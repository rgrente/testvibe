/**
 * Route GET /admin/geocode — proxy de géocodage.
 *
 * Défense en profondeur : protégé par le proxy admin ET par la vérification
 * interne de la session admin. Le client n'envoie donc jamais de clé ni de
 * secret : seul le serveur interroge le fournisseur externe configuré
 * (Nominatim ou Photon).
 *
 * Réponse : `{ suggestions: [{ label, latitude, longitude }] }`.
 */
import { geocodeSuggestions } from "@/lib/geocode";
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

  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() ?? "";

  if (!query) {
    return Response.json(
      { error: "Paramètre 'q' manquant ou vide." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const suggestions = await geocodeSuggestions(query);
    return Response.json({ suggestions }, { headers: NO_STORE_HEADERS });
  } catch {
    return Response.json(
      { error: "Échec du géocodage." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
