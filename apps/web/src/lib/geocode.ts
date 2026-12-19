/**
 * Client fournisseur de géocodage (côté serveur uniquement).
 *
 * Sert de proxy vers un fournisseur de géocodage public configurable :
 *   - `GEOCODE_PROVIDER=nominatim` (défaut) → OpenStreetMap Nominatim
 *   - `GEOCODE_PROVIDER=photon`    → Photon / Komoot
 *   - `GEOCODE_PROVIDER=none`      → désactive tout appel réseau externe
 *
 * Politique de bon usage (Nominatim) :
 *   - User-Agent explicite et conforme (identification de l'application).
 *   - File sérialisée : au maximum 1 requête/seconde vers Nominatim même sous concurrence.
 *   - Cache LRU borné + TTL en mémoire (les erreurs ne sont jamais mises en cache).
 *
 * Ce module s'exécute dans le runtime Node (jamais importé par `proxy.ts`).
 */
export type ActiveGeocodeProvider = "nominatim" | "photon";
export type GeocodeProvider = ActiveGeocodeProvider | "none";

export interface GeocodeSuggestion {
  label: string;
  latitude: number;
  longitude: number;
}

export interface GeocodeOptions {
  /** Variables d'environnement (injectables pour les tests). */
  env?: Record<string, string | undefined>;
  /** Fonction fetch (injectable pour les tests). */
  fetchFn?: typeof fetch;
  /** Horloge (injectable pour tester le rate-limit et le TTL). */
  now?: () => number;
  /** Temporisation (injectable pour les tests de concurrence). */
  sleep?: (ms: number) => Promise<void>;
}

export const DEFAULT_GEOCODE_PROVIDER: ActiveGeocodeProvider = "nominatim";

export const DEFAULT_GEOCODE_USER_AGENT =
  "testvibe-web/0.1 (admin geocoding; contact: https://github.com/rgrente/testvibe)";

/** Intervalle minimum entre deux départs de requêtes Nominatim (1 req/s). */
export const NOMINATIM_MIN_INTERVAL_MS = 1000;

/** Bornes de longueur de la requête `q`. */
export const MIN_GEOCODE_QUERY_LENGTH = 2;
export const MAX_GEOCODE_QUERY_LENGTH = 160;

/** Bornes du cache mémoire LRU + TTL. */
export const MAX_GEOCODE_CACHE_ENTRIES = 200;
export const GEOCODE_CACHE_TTL_MS = 15 * 60 * 1000;

/** Nombre de résultats demandé au fournisseur. */
const LIMIT = 5;

const PROVIDER_URLS: Record<ActiveGeocodeProvider, (q: string) => URL> = {
  nominatim: (q) => {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", String(LIMIT));
    url.searchParams.set("q", q);
    return url;
  },
  photon: (q) => {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("limit", String(LIMIT));
    url.searchParams.set("q", q);
    return url;
  },
};

interface CacheEntry {
  suggestions: GeocodeSuggestion[];
  expiresAt: number;
}

/** Cache LRU borné en mémoire : clé = `${provider}:${query normalisée}`. */
const cache = new Map<string, CacheEntry>();

/** Chaîne de promesses sérialisant les appels Nominatim concurrents. */
let nominatimQueue: Promise<void> = Promise.resolve();

/** Horodatage du dernier départ réel de requête Nominatim. */
let lastNominatimRequestAt: number | null = null;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Réinitialise le cache et l'état de file Nominatim (tests unitaires uniquement). */
export function resetGeocodeStateForTests(): void {
  cache.clear();
  nominatimQueue = Promise.resolve();
  lastNominatimRequestAt = null;
}

/**
 * Résout le fournisseur configuré par l'environnement.
 * Accepte `photon` et `none` (insensible à la casse) ; toute autre valeur
 * retombe sur `nominatim` (défaut).
 */
export function getGeocodeProvider(
  env: Record<string, string | undefined> = process.env,
): GeocodeProvider {
  const normalized = env.GEOCODE_PROVIDER?.trim().toLowerCase();
  if (normalized === "photon") return "photon";
  if (normalized === "none") return "none";
  return DEFAULT_GEOCODE_PROVIDER;
}

/** Résout le User-Agent envoyé au fournisseur. */
export function getUserAgent(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.GEOCODE_USER_AGENT?.trim() || DEFAULT_GEOCODE_USER_AGENT;
}

/** Construit l'URL d'interrogation du fournisseur (exposé pour les tests). */
export function buildGeocodeUrl(provider: ActiveGeocodeProvider, query: string): URL {
  return PROVIDER_URLS[provider](query);
}

/** Normalise une chaîne de recherche pour la clé de cache. */
function cacheKey(provider: ActiveGeocodeProvider, query: string): string {
  return `${provider}:${query.trim().toLowerCase()}`;
}

function getCachedSuggestions(key: string, currentTime: number): GeocodeSuggestion[] | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (currentTime >= entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  // Rafraîchit la récence LRU en replaçant la clé en fin de Map.
  cache.delete(key);
  cache.set(key, entry);
  return entry.suggestions;
}

function setCachedSuggestions(
  key: string,
  suggestions: GeocodeSuggestion[],
  currentTime: number,
): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else {
    while (cache.size >= MAX_GEOCODE_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  }
  cache.set(key, {
    suggestions,
    expiresAt: currentTime + GEOCODE_CACHE_TTL_MS,
  });
}

function enqueueNominatim<T>(task: () => Promise<T>): Promise<T> {
  const run = nominatimQueue.then(task, task);
  nominatimQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function waitForNominatimSlot(
  now: () => number,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  if (lastNominatimRequestAt !== null) {
    const elapsed = now() - lastNominatimRequestAt;
    if (elapsed < NOMINATIM_MIN_INTERVAL_MS) {
      const waitMs = elapsed < 0 ? NOMINATIM_MIN_INTERVAL_MS : NOMINATIM_MIN_INTERVAL_MS - elapsed;
      await sleep(waitMs);
    }
  }
  lastNominatimRequestAt = now();
}

interface NominatimResult {
  display_name?: string;
  lat?: string;
  lon?: string;
}

/** Parse la réponse JSON de Nominatim en suggestions valides. */
export function parseNominatimResponse(data: unknown): GeocodeSuggestion[] {
  if (!Array.isArray(data)) return [];
  const suggestions: GeocodeSuggestion[] = [];
  for (const item of data as NominatimResult[]) {
    if (!item || typeof item !== "object") continue;
    const label = item.display_name?.trim();
    const latitude = Number(item.lat);
    const longitude = Number(item.lon);
    if (!label || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      continue;
    }
    suggestions.push({ label, latitude, longitude });
  }
  return suggestions;
}

interface PhotonFeature {
  properties?: {
    name?: string;
    city?: string;
    state?: string;
    country?: string;
    osm_value?: string;
  };
  geometry?: { type?: string; coordinates?: number[] };
}

/** Construit un libellé lisible à partir des propriétés Photon. */
function photonLabel(properties: PhotonFeature["properties"]): string {
  const parts: string[] = [];
  for (const key of ["name", "city", "state", "country"] as const) {
    const value = properties?.[key]?.trim();
    if (value && !parts.includes(value)) parts.push(value);
  }
  return parts.join(", ");
}

/** Parse la réponse JSON de Photon en suggestions valides. */
export function parsePhotonResponse(data: unknown): GeocodeSuggestion[] {
  if (!data || typeof data !== "object" || !("features" in data)) return [];
  const features = (data as { features?: unknown[] }).features;
  if (!Array.isArray(features)) return [];

  const suggestions: GeocodeSuggestion[] = [];
  for (const feature of features as PhotonFeature[]) {
    if (!feature || typeof feature !== "object") continue;
    const coords = feature.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    // Photon renvoie [lon, lat].
    const longitude = Number(coords[0]);
    const latitude = Number(coords[1]);
    const label = photonLabel(feature.properties);
    if (!label || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      continue;
    }
    suggestions.push({ label, latitude, longitude });
  }
  return suggestions;
}

type FetchResult =
  | { ok: true; suggestions: GeocodeSuggestion[] }
  | { ok: false };

async function fetchSuggestions(
  provider: ActiveGeocodeProvider,
  query: string,
  options: Required<Pick<GeocodeOptions, "env" | "fetchFn">>,
): Promise<FetchResult> {
  const url = buildGeocodeUrl(provider, query);
  let response: Response;
  try {
    response = await options.fetchFn(url, {
      headers: { "User-Agent": getUserAgent(options.env) },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false };
  }
  if (!response.ok) {
    return { ok: false };
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return { ok: false };
  }
  return {
    ok: true,
    suggestions: provider === "photon"
      ? parsePhotonResponse(data)
      : parseNominatimResponse(data),
  };
}

/**
 * Interroge le fournisseur configuré et renvoie des suggestions normalisées
 * `{ label, latitude, longitude }`. Sérialise les requêtes Nominatim (1 req/s),
 * borne la longueur de `q` (2..160), applique un cache LRU + TTL sans mettre
 * en cache les erreurs, et respecte `GEOCODE_PROVIDER=none`.
 */
export async function geocodeSuggestions(
  query: string,
  options: GeocodeOptions = {},
): Promise<GeocodeSuggestion[]> {
  const env = options.env ?? process.env;
  const fetchFn = options.fetchFn ?? fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;

  const trimmed = query.trim();
  if (
    trimmed.length < MIN_GEOCODE_QUERY_LENGTH ||
    trimmed.length > MAX_GEOCODE_QUERY_LENGTH
  ) {
    return [];
  }

  const provider = getGeocodeProvider(env);
  if (provider === "none") return [];

  const key = cacheKey(provider, trimmed);
  const cached = getCachedSuggestions(key, now());
  if (cached) return cached;

  if (provider === "nominatim") {
    return enqueueNominatim(async () => {
      const cachedInQueue = getCachedSuggestions(key, now());
      if (cachedInQueue) return cachedInQueue;

      await waitForNominatimSlot(now, sleep);
      const result = await fetchSuggestions(provider, trimmed, { env, fetchFn });
      if (!result.ok) return [];
      setCachedSuggestions(key, result.suggestions, now());
      return result.suggestions;
    });
  }

  const result = await fetchSuggestions(provider, trimmed, { env, fetchFn });
  if (!result.ok) return [];
  setCachedSuggestions(key, result.suggestions, now());
  return result.suggestions;
}
