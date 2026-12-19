"use client";

/**
 * Champ d'autocomplétion géocodante de villes/lieux (administration).
 *
 * Le composant porte les trois champs soumis au formulaire serveur parent :
 *   - `place` (champ texte visible, sert aussi au géocodage) ;
 *   - `latitude` / `longitude` (champs numériques, modifiables à la main).
 *
 * Comportement :
 *   - la saisie dans le champ lieu déclenche (avec debounce) un appel à la
 *     route proxy `/admin/geocode?q=...` ;
 *   - les suggestions viennent du serveur (jamais de clé côté client) ;
 *   - la sélection remplit `place` + `latitude` + `longitude` et appelle
 *     `onPlaceSelected(place, lat, lng)` ;
 *   - la saisie manuelle des coordonnées reste possible (champs numériques).
 *
 * Composant réutilisable : conçu pour être câblé aussi bien dans l'édition
 * d'événement que, à terme, dans l'édition d'union (une fois que le schéma
 * union portera place/coordonnées). Les noms de champs sont configurables.
 */
import { useEffect, useId, useRef, useState } from "react";

export interface PlaceAutocompleteSuggestion {
  label: string;
  latitude: number;
  longitude: number;
}

export interface PlaceAutocompleteProps {
  /** id du champ « lieu » (pour la liaison label htmlFor). */
  inputId?: string;
  /** nom du champ « lieu ». Défaut : place. */
  placeName?: string;
  /** nom du champ « latitude ». Défaut : latitude. */
  latitudeName?: string;
  /** nom du champ « longitude ». Défaut : longitude. */
  longitudeName?: string;
  /** valeur initiale du lieu (édition). */
  defaultPlace?: string;
  /** coordonnées initiales (édition), conservées si l'utilisateur ne tape pas. */
  defaultLatitude?: number | null;
  defaultLongitude?: number | null;
  placeholder?: string;
  className?: string;
  /** Appelé à la sélection d'une suggestion. */
  onPlaceSelected?: (place: string, latitude: number, longitude: number) => void;
  /** Nombre minimal de caractères avant une recherche. Défaut : 2. */
  minChars?: number;
  /** Debounce de la recherche en ms. Défaut : 300. */
  debounceMs?: number;
  /** Affiche ou masque les champs de coordonnées. Défaut : true. */
  showCoordinates?: boolean;
}

const DEFAULT_MIN_CHARS = 2;
const DEFAULT_DEBOUNCE_MS = 300;
const MAX_PLACE_QUERY_LENGTH = 160;

function toInputValue(value: number | null | undefined): string {
  return value == null || Number.isNaN(value) ? "" : String(value);
}

export default function PlaceAutocomplete({
  inputId,
  placeName = "place",
  latitudeName = "latitude",
  longitudeName = "longitude",
  defaultPlace = "",
  defaultLatitude = null,
  defaultLongitude = null,
  placeholder,
  className,
  onPlaceSelected,
  minChars = DEFAULT_MIN_CHARS,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  showCoordinates = true,
}: PlaceAutocompleteProps) {
  const [placeValue, setPlaceValue] = useState(defaultPlace ?? "");
  const [latitudeValue, setLatitudeValue] = useState(
    () => toInputValue(defaultLatitude),
  );
  const [longitudeValue, setLongitudeValue] = useState(
    () => toInputValue(defaultLongitude),
  );

  const [suggestions, setSuggestions] = useState<PlaceAutocompleteSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const requestId = useRef(0);
  const listboxId = useId();
  const activeSuggestion =
    open && activeIndex >= 0 ? suggestions[activeIndex] : undefined;

  // Recherche avec debounce + garde anti-course (évite qu'une réponse lente
  // n'écrase une saisie plus récente).
  useEffect(() => {
    const text = placeValue.trim();
    if (!open || text.length < minChars || text.length > MAX_PLACE_QUERY_LENGTH) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    const id = ++requestId.current;
    setLoading(true);
    setError(false);

    const handle = setTimeout(async () => {
      const currentId = id;
      try {
        const response = await fetch(
          `/admin/geocode?q=${encodeURIComponent(text)}`,
        );
        if (requestId.current !== currentId) return;
        if (!response.ok) {
          setError(true);
          setSuggestions([]);
          return;
        }
        const data = (await response.json()) as {
          suggestions?: PlaceAutocompleteSuggestion[];
        };
        if (requestId.current !== currentId) return;
        setSuggestions(data.suggestions ?? []);
      } catch {
        if (requestId.current !== currentId) return;
        setError(true);
        setSuggestions([]);
      } finally {
        if (requestId.current === currentId) setLoading(false);
      }
    }, debounceMs);

    return () => clearTimeout(handle);
  }, [placeValue, open, minChars, debounceMs]);

  const selectSuggestion = (suggestion: PlaceAutocompleteSuggestion) => {
    setPlaceValue(suggestion.label);
    setLatitudeValue(toInputValue(suggestion.latitude));
    setLongitudeValue(toInputValue(suggestion.longitude));
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
    onPlaceSelected?.(suggestion.label, suggestion.latitude, suggestion.longitude);
  };

  const handlePlaceChange = (value: string) => {
    // Toute modification manuelle du lieu réinitialise les coordonnées :
    // l'utilisateur doit choisir une suggestion ou saisir les coordonnées
    // à la main pour éviter de conserver des coordonnées obsolètes.
    setPlaceValue(value);
    setLatitudeValue("");
    setLongitudeValue("");
    setOpen(true);
    setActiveIndex(-1);
  };

  const inputClass =
    "min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-[var(--color-surface)] px-3 py-2 text-base text-slate-900 sm:text-sm";
  const showListbox = open && suggestions.length > 0;
  const showStatus = open && placeValue.trim().length >= minChars;

  return (
    <div className={className}>
      <div>
        <input
          id={inputId}
          type="text"
          role="combobox"
          maxLength={MAX_PLACE_QUERY_LENGTH}
          aria-expanded={showListbox}
          aria-controls={showListbox ? listboxId : undefined}
          aria-activedescendant={
            activeSuggestion ? `${listboxId}-option-${activeIndex}` : undefined
          }
          aria-autocomplete="list"
          autoComplete="off"
          name={placeName}
          value={placeValue}
          onChange={(e) => handlePlaceChange(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setActiveIndex(-1);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && suggestions.length > 0) {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((current) => (current + 1) % suggestions.length);
            } else if (event.key === "ArrowUp" && suggestions.length > 0) {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((current) =>
                current <= 0 ? suggestions.length - 1 : current - 1,
              );
            } else if (event.key === "Enter" && activeSuggestion) {
              event.preventDefault();
              selectSuggestion(activeSuggestion);
            } else if (event.key === "Escape") {
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
          placeholder={placeholder}
          className={inputClass}
        />

        {showStatus && (loading || (error && !suggestions.length) || (!error && suggestions.length === 0)) && (
          <div aria-live="polite" className="mt-1 rounded-[var(--radius-md)] border border-slate-200 bg-[var(--color-surface)] px-3 py-2 text-sm shadow-sm">
            {loading && (
              <p className="text-slate-600">
                Recherche de lieux…
              </p>
            )}
            {!loading && error && !suggestions.length && (
              <p className="text-red-700">
                La recherche de lieux est momentanément indisponible.
              </p>
            )}
            {!loading && !error && suggestions.length === 0 && (
              <p className="text-slate-600">Aucun résultat.</p>
            )}
          </div>
        )}

        {showListbox && (
          <div
            id={listboxId}
            role="listbox"
            className="mt-1 overflow-hidden rounded-[var(--radius-md)] border border-slate-200 bg-[var(--color-surface)] shadow-sm"
          >
            {suggestions.map((suggestion, index) => (
              <button
                id={`${listboxId}-option-${index}`}
                key={`${suggestion.label}-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(e) => {
                  // onMouseDown pour sélectionner avant le blur du champ.
                  e.preventDefault();
                  selectSuggestion(suggestion);
                }}
                className={`block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-slate-100 ${
                  index === activeIndex ? "bg-slate-100" : ""
                }`}
              >
                <span>{suggestion.label}</span>
                <span className="ml-2 text-xs text-slate-600">
                  {suggestion.latitude.toFixed(4)},{" "}
                  {suggestion.longitude.toFixed(4)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {showCoordinates && (
        <div className="mt-1 grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-slate-700">
            Latitude
            <input
              type="number"
              step="any"
              min="-90"
              max="90"
              name={latitudeName}
              value={latitudeValue}
              onChange={(e) => setLatitudeValue(e.target.value)}
              placeholder="Ex: 48.8566"
              className="mt-1 block min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-[var(--color-surface)] px-3 py-2 text-base text-slate-900 sm:text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Longitude
            <input
              type="number"
              step="any"
              min="-180"
              max="180"
              name={longitudeName}
              value={longitudeValue}
              onChange={(e) => setLongitudeValue(e.target.value)}
              placeholder="Ex: 2.3522"
              className="mt-1 block min-h-11 w-full rounded-[var(--radius-md)] border border-slate-300 bg-[var(--color-surface)] px-3 py-2 text-base text-slate-900 sm:text-sm"
            />
          </label>
        </div>
      )}
    </div>
  );
}
