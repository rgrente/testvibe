import { describe, expect, it, vi, beforeEach } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  geocodeSuggestions: vi.fn(),
  authorizeAdminReadRequest: vi.fn(),
}));

vi.mock("@/lib/geocode", () => ({ geocodeSuggestions: mocks.geocodeSuggestions }));
vi.mock("@/lib/session", () => ({ authorizeAdminReadRequest: mocks.authorizeAdminReadRequest }));

describe("GET /admin/geocode", () => {
  beforeEach(() => {
    mocks.geocodeSuggestions.mockReset();
    mocks.authorizeAdminReadRequest.mockReset().mockResolvedValue(null);
  });

  it("rejette les requêtes non authentifiées avant de lire q ou d'appeler le fournisseur", async () => {
    mocks.authorizeAdminReadRequest.mockResolvedValueOnce(401);

    const response = await GET(new Request("http://localhost/admin/geocode?q=Paris"));

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.geocodeSuggestions).not.toHaveBeenCalled();
  });

  it("retourne les suggestions pour une requête valide", async () => {
    mocks.geocodeSuggestions.mockResolvedValue([
      { label: "Paris, Île-de-France, France", latitude: 48.8566, longitude: 2.3522 },
    ]);

    const response = await GET(
      new Request("http://localhost/admin/geocode?q=Paris"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.geocodeSuggestions).toHaveBeenCalledWith("Paris");
    const body = await response.json();
    expect(body).toEqual({
      suggestions: [
        { label: "Paris, Île-de-France, France", latitude: 48.8566, longitude: 2.3522 },
      ],
    });
  });

  it("répond 400 si le paramètre q est absent ou vide", async () => {
    const noQuery = await GET(new Request("http://localhost/admin/geocode"));
    expect(noQuery.status).toBe(400);
    expect(noQuery.headers.get("cache-control")).toBe("private, no-store");

    const emptyQuery = await GET(
      new Request("http://localhost/admin/geocode?q=%20%20"),
    );
    expect(emptyQuery.status).toBe(400);
    expect(emptyQuery.headers.get("cache-control")).toBe("private, no-store");

    expect(mocks.geocodeSuggestions).not.toHaveBeenCalled();
  });

  it("répond 500 en cas d'erreur du fournisseur", async () => {
    mocks.geocodeSuggestions.mockRejectedValue(new Error("boom"));

    const response = await GET(
      new Request("http://localhost/admin/geocode?q=Paris"),
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body.error).toBe("Échec du géocodage.");
  });
});
