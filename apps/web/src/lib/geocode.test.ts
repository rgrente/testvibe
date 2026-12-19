import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  buildGeocodeUrl,
  getGeocodeProvider,
  getUserAgent,
  parseNominatimResponse,
  parsePhotonResponse,
  geocodeSuggestions,
  resetGeocodeStateForTests,
  DEFAULT_GEOCODE_PROVIDER,
  DEFAULT_GEOCODE_USER_AGENT,
  GEOCODE_CACHE_TTL_MS,
  MAX_GEOCODE_CACHE_ENTRIES,
  MAX_GEOCODE_QUERY_LENGTH,
  NOMINATIM_MIN_INTERVAL_MS,
} from "./geocode";

describe("getGeocodeProvider", () => {
  it("retourne nominatim par défaut", () => {
    expect(getGeocodeProvider({})).toBe("nominatim");
    expect(getGeocodeProvider({ GEOCODE_PROVIDER: "inconnu" })).toBe(
      DEFAULT_GEOCODE_PROVIDER,
    );
  });

  it("retourne photon ou none quand configuré", () => {
    expect(getGeocodeProvider({ GEOCODE_PROVIDER: "photon" })).toBe("photon");
    expect(getGeocodeProvider({ GEOCODE_PROVIDER: "none" })).toBe("none");
    expect(getGeocodeProvider({ GEOCODE_PROVIDER: "  NONE " })).toBe("none");
  });
});

describe("getUserAgent", () => {
  it("utilise le user-agent par défaut si absent", () => {
    expect(getUserAgent({})).toBe(DEFAULT_GEOCODE_USER_AGENT);
  });

  it("utilise la valeur configurée", () => {
    expect(getUserAgent({ GEOCODE_USER_AGENT: "mon-ua" })).toBe("mon-ua");
  });
});

describe("buildGeocodeUrl", () => {
  it("construit l'URL Nominatim avec la requête encodée", () => {
    const url = buildGeocodeUrl("nominatim", "Paris, Île-de-France");
    expect(url.origin + url.pathname).toBe(
      "https://nominatim.openstreetmap.org/search",
    );
    expect(url.searchParams.get("q")).toBe("Paris, Île-de-France");
    expect(url.searchParams.get("format")).toBe("json");
    expect(url.searchParams.get("limit")).toBe("5");
  });

  it("construit l'URL Photon avec la requête encodée", () => {
    const url = buildGeocodeUrl("photon", "Lyon");
    expect(url.origin + url.pathname).toBe("https://photon.komoot.io/api/");
    expect(url.searchParams.get("q")).toBe("Lyon");
    expect(url.searchParams.get("limit")).toBe("5");
  });
});

describe("parseNominatimResponse", () => {
  it("parse les entrées valides en suggestions", () => {
    const suggestions = parseNominatimResponse([
      { display_name: "Paris, Île-de-France, France", lat: "48.8566", lon: "2.3522" },
      { display_name: "Paris, Texas, États-Unis", lat: "33.6609", lon: "-95.5555" },
    ]);
    expect(suggestions).toEqual([
      { label: "Paris, Île-de-France, France", latitude: 48.8566, longitude: 2.3522 },
      { label: "Paris, Texas, États-Unis", latitude: 33.6609, longitude: -95.5555 },
    ]);
  });

  it("ignore les entrées invalides (coordonnées ou label manquants)", () => {
    expect(
      parseNominatimResponse([
        { display_name: "Sans coords" },
        { display_name: "Coordonnées invalides", lat: "abc", lon: "2.35" },
        "pas un objet",
        { display_name: "Valide", lat: "45", lon: "5" },
      ]),
    ).toEqual([{ label: "Valide", latitude: 45, longitude: 5 }]);
  });
});

describe("parsePhotonResponse", () => {
  it("parse les features en suggestions (coordonnées [lon, lat])", () => {
    const suggestions = parsePhotonResponse({
      features: [
        {
          properties: { name: "Paris", city: "Paris", country: "France" },
          geometry: { type: "Point", coordinates: [2.3522, 48.8566] },
        },
        {
          properties: { name: "Lyon", state: "Auvergne-Rhône-Alpes" },
          geometry: { type: "Point", coordinates: [4.8357, 45.764] },
        },
      ],
    });
    expect(suggestions).toEqual([
      { label: "Paris, France", latitude: 48.8566, longitude: 2.3522 },
      { label: "Lyon, Auvergne-Rhône-Alpes", latitude: 45.764, longitude: 4.8357 },
    ]);
  });

  it("ignore les features sans geometry ou sans label", () => {
    expect(
      parsePhotonResponse({
        features: [
          { properties: { name: "X" } },
          {
            properties: {},
            geometry: { type: "Point", coordinates: [2, 48] },
          },
          { properties: { name: "Ok" }, geometry: { coordinates: [3, 47] } },
        ],
      }),
    ).toEqual([{ label: "Ok", latitude: 47, longitude: 3 }]);
  });
});

describe("geocodeSuggestions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetGeocodeStateForTests();
  });

  it("interroge le fournisseur avec un User-Agent conforme et renvoie les suggestions", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          display_name: "Paris, Île-de-France, France",
          lat: "48.8566",
          lon: "2.3522",
        },
      ],
    });
    const now = vi.fn().mockReturnValue(1_000_000);

    const suggestions = await geocodeSuggestions("Paris", {
      env: { GEOCODE_PROVIDER: "nominatim", GEOCODE_USER_AGENT: "ua-test" },
      fetchFn,
      now,
    });

    expect(suggestions).toEqual([
      { label: "Paris, Île-de-France, France", latitude: 48.8566, longitude: 2.3522 },
    ]);
    const [url, init] = fetchFn.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toContain("nominatim.openstreetmap.org/search");
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe("ua-test");
  });

  it("met en cache et n'effectue pas de seconde requête réseau", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        { display_name: "Lyon", lat: "45.764", lon: "4.8357" },
      ],
    });
    const now = vi.fn().mockReturnValue(1_000_000);

    const first = await geocodeSuggestions("Lyon", {
      env: { GEOCODE_PROVIDER: "nominatim" },
      fetchFn,
      now,
    });
    const second = await geocodeSuggestions("lyon ", {
      env: { GEOCODE_PROVIDER: "nominatim" },
      fetchFn,
      now,
    });

    expect(first).toEqual(second);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("gère le fournisseur photon", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          {
            properties: { name: "Lyon", country: "France" },
            geometry: { type: "Point", coordinates: [4.8357, 45.764] },
          },
        ],
      }),
    });
    const suggestions = await geocodeSuggestions("Lyon", {
      env: { GEOCODE_PROVIDER: "photon" },
      fetchFn,
      now: () => 1_000_000,
    });
    expect(suggestions).toEqual([
      { label: "Lyon, France", latitude: 45.764, longitude: 4.8357 },
    ]);
  });

  it("retourne une liste vide pour une requête vide", async () => {
    const fetchFn = vi.fn();
    const suggestions = await geocodeSuggestions("   ", {
      env: { GEOCODE_PROVIDER: "nominatim" },
      fetchFn,
      now: () => 1_000_000,
    });
    expect(suggestions).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("retourne une liste vide en cas d'erreur réseau (sans lever)", async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValue(new Error("network down"));
    const suggestions = await geocodeSuggestions("Nantes", {
      env: { GEOCODE_PROVIDER: "photon" },
      fetchFn,
      now: () => 1_000_000,
    });
    expect(suggestions).toEqual([]);
  });

  it("ne fait aucun appel réseau pour GEOCODE_PROVIDER=none ou q hors bornes (2..160)", async () => {
    const fetchFn = vi.fn();
    expect(
      await geocodeSuggestions("Paris", { env: { GEOCODE_PROVIDER: "none" }, fetchFn }),
    ).toEqual([]);
    expect(
      await geocodeSuggestions("P", { env: { GEOCODE_PROVIDER: "nominatim" }, fetchFn }),
    ).toEqual([]);
    expect(
      await geocodeSuggestions("a".repeat(MAX_GEOCODE_QUERY_LENGTH + 1), {
        env: { GEOCODE_PROVIDER: "nominatim" },
        fetchFn,
      }),
    ).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("sérialise 3 appels Nominatim concurrents avec >= 1000 ms entre chaque départ", async () => {
    let clock = 10_000;
    const starts: number[] = [];
    const sleep = vi.fn(async (ms: number) => {
      clock += ms;
    });
    const fetchFn = vi.fn(async (url: URL) => {
      starts.push(clock);
      return {
        ok: true,
        json: async () => [
          { display_name: url.searchParams.get("q"), lat: "48.85", lon: "2.35" },
        ],
      };
    });

    const results = await Promise.all([
      geocodeSuggestions("Paris", {
        env: { GEOCODE_PROVIDER: "nominatim" },
        fetchFn: fetchFn as unknown as typeof fetch,
        now: () => clock,
        sleep,
      }),
      geocodeSuggestions("Lyon", {
        env: { GEOCODE_PROVIDER: "nominatim" },
        fetchFn: fetchFn as unknown as typeof fetch,
        now: () => clock,
        sleep,
      }),
      geocodeSuggestions("Bordeaux", {
        env: { GEOCODE_PROVIDER: "nominatim" },
        fetchFn: fetchFn as unknown as typeof fetch,
        now: () => clock,
        sleep,
      }),
    ]);

    expect(results.map((r) => r[0].label)).toEqual(["Paris", "Lyon", "Bordeaux"]);
    expect(starts).toHaveLength(3);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(NOMINATIM_MIN_INTERVAL_MS);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(NOMINATIM_MIN_INTERVAL_MS);
  });

  it("ne met jamais en cache les erreurs réseau, HTTP 503 ou JSON invalide", async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new SyntaxError("invalid json");
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          features: [
            {
              properties: { name: "Rennes" },
              geometry: { coordinates: [-1.67, 48.11] },
            },
          ],
        }),
      });

    const opts = { env: { GEOCODE_PROVIDER: "photon" }, fetchFn, now: () => 5_000 };
    expect(await geocodeSuggestions("Rennes", opts)).toEqual([]);
    expect(await geocodeSuggestions("Rennes", opts)).toEqual([]);
    expect(await geocodeSuggestions("Rennes", opts)).toEqual([]);
    expect(await geocodeSuggestions("Rennes", opts)).toEqual([
      { label: "Rennes", latitude: 48.11, longitude: -1.67 },
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it("applique l'expiration TTL et l'éviction LRU (200 entrées max)", async () => {
    let clock = 1_000;
    const fetchFn = vi.fn(async (url: URL) => ({
      ok: true,
      json: async () => ({
        features: [
          {
            properties: { name: url.searchParams.get("q") },
            geometry: { coordinates: [2, 48] },
          },
        ],
      }),
    }));
    const opts = {
      env: { GEOCODE_PROVIDER: "photon" },
      fetchFn: fetchFn as unknown as typeof fetch,
      now: () => clock,
    };

    // Remplit le cache à capacité maximale (0..199)
    for (let i = 0; i < MAX_GEOCODE_CACHE_ENTRIES; i += 1) {
      await geocodeSuggestions(`Ville-${i}`, opts);
    }
    expect(fetchFn).toHaveBeenCalledTimes(MAX_GEOCODE_CACHE_ENTRIES);

    // Accède à Ville-0 pour la rafraîchir (Ville-1 devient la moins récente)
    await geocodeSuggestions("Ville-0", opts);
    expect(fetchFn).toHaveBeenCalledTimes(MAX_GEOCODE_CACHE_ENTRIES);

    // Ajoute une 201e entrée → éviction de Ville-1, conservation de Ville-0
    await geocodeSuggestions("Ville-200", opts);
    expect(fetchFn).toHaveBeenCalledTimes(MAX_GEOCODE_CACHE_ENTRIES + 1);

    await geocodeSuggestions("Ville-0", opts);
    expect(fetchFn).toHaveBeenCalledTimes(MAX_GEOCODE_CACHE_ENTRIES + 1);

    await geocodeSuggestions("Ville-1", opts);
    expect(fetchFn).toHaveBeenCalledTimes(MAX_GEOCODE_CACHE_ENTRIES + 2);

    // Expiration TTL après 15 minutes
    clock += GEOCODE_CACHE_TTL_MS + 1;
    await geocodeSuggestions("Ville-0", opts);
    expect(fetchFn).toHaveBeenCalledTimes(MAX_GEOCODE_CACHE_ENTRIES + 3);
  });
});
