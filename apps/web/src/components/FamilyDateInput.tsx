"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  FAMILY_DATE_ERROR_MESSAGES,
  formatFamilyDate,
  isChronologicalFamilyDatePair,
  parseFamilyDateInput,
} from "@/lib/family-date";

export interface FamilyDateInputProps {
  id: string;
  name: string;
  label: string;
  defaultValue?: string | null;
  required?: boolean;
  disabled?: boolean;
  /** Nom du champ de début dans le même formulaire pour vérifier l'ordre chronologique. */
  notBeforeFieldName?: string;
  /** Message d'erreur affiché si la date est antérieure à `notBeforeFieldName`. */
  notBeforeErrorMessage?: string;
  labelClassName?: string;
}

/**
 * Champ texte accessible pour les dates généalogiques partielles ou complètes
 * (AAAA, MM/AAAA, AAAA-MM, JJ/MM/AAAA, AAAA-MM-JJ).
 *
 * Préserve la valeur brute à l'ouverture et en cas d'erreur, normalise au blur
 * et à la soumission, et expose un clavier `inputMode="text"` (séparateurs `/`
 * et `-` disponibles sur iOS Safari).
 */
export function FamilyDateInput({
  id,
  name,
  label,
  defaultValue,
  required = false,
  disabled = false,
  notBeforeFieldName,
  notBeforeErrorMessage,
  labelClassName = "mb-1 block text-sm font-medium text-slate-700",
}: FamilyDateInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState<string>(() => defaultValue ?? "");
  const [error, setError] = useState<string | null>(null);

  const validateAgainstStart = useCallback(
    (normalizedEnd: string | null): string | null => {
      if (!notBeforeFieldName || !notBeforeErrorMessage || !normalizedEnd) return null;
      const form = inputRef.current?.form;
      if (!form) return null;
      const startControl = form.elements.namedItem(notBeforeFieldName);
      if (!(startControl instanceof HTMLInputElement)) return null;
      const startParsed = parseFamilyDateInput(startControl.value);
      if (!startParsed.ok || !startParsed.value) return null;
      if (!isChronologicalFamilyDatePair(startParsed.value, normalizedEnd)) {
        return notBeforeErrorMessage;
      }
      return null;
    },
    [notBeforeFieldName, notBeforeErrorMessage],
  );

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;

    function handleSubmit(event: SubmitEvent) {
      const input = inputRef.current;
      if (!input || input.disabled) return;
      const parsed = parseFamilyDateInput(input.value);
      if (!parsed.ok) {
        const wasPrevented = event.defaultPrevented;
        event.preventDefault();
        const message = FAMILY_DATE_ERROR_MESSAGES[parsed.code];
        setError(message);
        if (!wasPrevented) input.focus();
        return;
      }
      const canonical = parsed.value ?? "";
      if (input.value !== canonical) {
        input.value = canonical;
        setValue(canonical);
      }
      const pairError = validateAgainstStart(parsed.value);
      if (pairError) {
        const wasPrevented = event.defaultPrevented;
        event.preventDefault();
        setError(pairError);
        if (!wasPrevented) input.focus();
        return;
      }
      setError(null);
    }

    function handlePartnerChange(event: Event) {
      if (!notBeforeFieldName) return;
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.name !== notBeforeFieldName) return;
      const input = inputRef.current;
      if (!input) return;
      const parsed = parseFamilyDateInput(input.value);
      if (!parsed.ok) return;
      const nextPairError = validateAgainstStart(parsed.value);
      setError((previous) => (previous ? nextPairError : previous));
    }

    form.addEventListener("submit", handleSubmit, true);
    if (notBeforeFieldName) {
      form.addEventListener("input", handlePartnerChange);
      form.addEventListener("change", handlePartnerChange);
      form.addEventListener("blur", handlePartnerChange, true);
    }
    return () => {
      form.removeEventListener("submit", handleSubmit, true);
      if (notBeforeFieldName) {
        form.removeEventListener("input", handlePartnerChange);
        form.removeEventListener("change", handlePartnerChange);
        form.removeEventListener("blur", handlePartnerChange, true);
      }
    };
  }, [notBeforeFieldName, validateAgainstStart]);

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;
    setValue(nextValue);
    if (error) {
      const parsed = parseFamilyDateInput(nextValue);
      if (parsed.ok) {
        setError(validateAgainstStart(parsed.value));
      } else if (nextValue.trim() === "") {
        setError(null);
      }
    }
  }

  function handleBlur() {
    const parsed = parseFamilyDateInput(value);
    if (!parsed.ok) {
      setError(FAMILY_DATE_ERROR_MESSAGES[parsed.code]);
      return;
    }
    const canonical = parsed.value ?? "";
    if (value !== canonical) {
      setValue(canonical);
      if (inputRef.current) inputRef.current.value = canonical;
    }
    setError(validateAgainstStart(parsed.value));
  }

  function handleClear() {
    setValue("");
    setError(null);
    if (inputRef.current) {
      inputRef.current.value = "";
      inputRef.current.focus();
    }
  }

  const parsedPreview = parseFamilyDateInput(value);
  const previewText =
    !error && parsedPreview.ok && parsedPreview.value && parsedPreview.precision !== 1
      ? formatFamilyDate(parsedPreview.value)
      : null;

  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClassName}>
        {label}
        {required ? " *" : ""}
      </label>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          required={required}
          disabled={disabled}
          value={value}
          onChange={handleChange}
          onBlur={handleBlur}
          placeholder="AAAA, MM/AAAA ou JJ/MM/AAAA"
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
          className={`min-h-11 w-full min-w-0 rounded-[var(--radius-md)] border px-3 py-2 text-base sm:text-sm ${
            value && !required && !disabled ? "pr-11" : ""
          } ${
            error
              ? "border-red-600 bg-red-50/40 text-slate-900"
              : "border-slate-300 bg-[var(--color-surface)] text-slate-900"
          }`}
        />
        {value && !required && !disabled ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label={`Effacer ${label.toLowerCase()}`}
            className="absolute right-0 inline-flex min-h-11 min-w-11 items-center justify-center rounded-r-[var(--radius-md)] text-slate-600 hover:text-slate-900"
          >
            <span aria-hidden="true" className="text-lg leading-none">×</span>
          </button>
        ) : null}
      </div>
      <p id={`${id}-hint`} className="mt-1 text-xs text-slate-600">
        Ex. : 1954, 04/1956 ou 12/04/1956
        {previewText ? ` · Interprété : ${previewText}` : ""}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
