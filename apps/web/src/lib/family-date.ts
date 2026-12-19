export type FamilyDateErrorCode = "invalid_format" | "invalid_month" | "invalid_day";
export type FamilyDatePrecision = 1 | 2 | 3;

export interface ParsedFamilyDate {
  ok: true;
  value: string | null;
  precision: FamilyDatePrecision | null;
}

export interface InvalidFamilyDate {
  ok: false;
  code: FamilyDateErrorCode;
}

export type FamilyDateParseResult = ParsedFamilyDate | InvalidFamilyDate;

export interface FamilyDateBounds {
  start: number;
  end: number;
  precision: FamilyDatePrecision;
}

export const FAMILY_DATE_ERROR_MESSAGES: Record<FamilyDateErrorCode, string> = {
  invalid_format:
    "Format invalide. Saisissez AAAA (1954), MM/AAAA (04/1956) ou JJ/MM/AAAA (12/04/1956).",
  invalid_month: "Mois invalide : indiquez un mois compris entre 01 et 12.",
  invalid_day: "Date inexistante dans le calendrier (vérifiez le jour et le mois).",
};

export const DEATH_BEFORE_BIRTH_ERROR =
  "La date de décès ne peut pas être antérieure à la date de naissance.";
export const END_BEFORE_START_ERROR =
  "La date de fin ne peut pas être antérieure à la date de début.";

const YEAR_ONLY = /^(\d{4})$/;
const ISO_MONTH = /^(\d{4})-(\d{2})$/;
const FR_MONTH = /^(\d{1,2})\/(\d{4})$/;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const FR_DAY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

function utcTimestamp(
  year: number,
  monthIndex: number,
  day: number,
  hours = 0,
  minutes = 0,
  seconds = 0,
  ms = 0,
): number {
  const date = new Date(0);
  date.setUTCFullYear(year, monthIndex, day);
  date.setUTCHours(hours, minutes, seconds, ms);
  return date.getTime();
}

/**
 * Browser-safe count of days in a UTC month (1..12), avoiding the JS 1900+year
 * shift for years < 100.
 */
export function daysInMonthUTC(year: number, month: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad4(n: number): string {
  return String(n).padStart(4, "0");
}

/** Browser-safe parser and normalizer for partial/complete genealogical dates. */
export function parseFamilyDateInput(raw: string | null | undefined): FamilyDateParseResult {
  if (raw == null) return { ok: true, value: null, precision: null };
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null, precision: null };

  let match = YEAR_ONLY.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    if (year < 1 || year > 9999) return { ok: false, code: "invalid_format" };
    return { ok: true, value: pad4(year), precision: 1 };
  }

  match = ISO_MONTH.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year < 1 || year > 9999) return { ok: false, code: "invalid_format" };
    if (month < 1 || month > 12) return { ok: false, code: "invalid_month" };
    return { ok: true, value: `${pad4(year)}-${pad2(month)}`, precision: 2 };
  }

  match = FR_MONTH.exec(trimmed);
  if (match) {
    const month = Number(match[1]);
    const year = Number(match[2]);
    if (year < 1 || year > 9999) return { ok: false, code: "invalid_format" };
    if (month < 1 || month > 12) return { ok: false, code: "invalid_month" };
    return { ok: true, value: `${pad4(year)}-${pad2(month)}`, precision: 2 };
  }

  match = ISO_DAY.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1 || year > 9999) return { ok: false, code: "invalid_format" };
    if (month < 1 || month > 12) return { ok: false, code: "invalid_month" };
    if (day < 1 || day > daysInMonthUTC(year, month)) return { ok: false, code: "invalid_day" };
    return { ok: true, value: `${pad4(year)}-${pad2(month)}-${pad2(day)}`, precision: 3 };
  }

  match = FR_DAY.exec(trimmed);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    if (year < 1 || year > 9999) return { ok: false, code: "invalid_format" };
    if (month < 1 || month > 12) return { ok: false, code: "invalid_month" };
    if (day < 1 || day > daysInMonthUTC(year, month)) return { ok: false, code: "invalid_day" };
    return { ok: true, value: `${pad4(year)}-${pad2(month)}-${pad2(day)}`, precision: 3 };
  }

  return { ok: false, code: "invalid_format" };
}

/** Browser-safe inclusive UTC interval bounds for a partial/complete date. */
export function familyDateInputInterval(value: string | null | undefined): FamilyDateBounds | null {
  const parsed = parseFamilyDateInput(value);
  if (!parsed.ok || parsed.value === null || parsed.precision === null) return null;

  const parts = parsed.value.split("-").map(Number);
  const year = parts[0];
  if (parsed.precision === 1) {
    return {
      start: utcTimestamp(year, 0, 1, 0, 0, 0, 0),
      end: utcTimestamp(year, 11, 31, 23, 59, 59, 999),
      precision: 1,
    };
  }
  const month = parts[1];
  if (parsed.precision === 2) {
    const lastDay = daysInMonthUTC(year, month);
    return {
      start: utcTimestamp(year, month - 1, 1, 0, 0, 0, 0),
      end: utcTimestamp(year, month - 1, lastDay, 23, 59, 59, 999),
      precision: 2,
    };
  }
  const day = parts[2];
  return {
    start: utcTimestamp(year, month - 1, day, 0, 0, 0, 0),
    end: utcTimestamp(year, month - 1, day, 23, 59, 59, 999),
    precision: 3,
  };
}

/** Inclusive interval comparison (`end.end >= start.start`). */
export function isChronologicalFamilyDatePair(
  start: string | null | undefined,
  end: string | null | undefined,
): boolean {
  const startBounds = familyDateInputInterval(start);
  const endBounds = familyDateInputInterval(end);
  if (!startBounds || !endBounds) return true;
  return endBounds.end >= startBounds.start;
}

const FAMILY_DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

/** Browser-safe formatter for the domain's year/month/day date precision. */
export function formatFamilyDate(value: string | null, locale = "fr-FR"): string {
  const match = value?.match(FAMILY_DATE);
  if (!match || !value) return "Date inconnue";
  const year = Number(match[1]);
  const month = Number(match[2] ?? "1");
  const day = Number(match[3] ?? "1");
  if (month < 1 || month > 12) return "Date inconnue";
  const lastDay = daysInMonthUTC(year, month);
  if (day < 1 || day > lastDay) return "Date inconnue";
  if (!match[2]) return value;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return new Intl.DateTimeFormat(locale, match[3]
    ? { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }
    : { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}
