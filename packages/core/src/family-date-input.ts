/**
 * Parseur et validateur calendaire pur pour les dates généalogiques partielles
 * et complètes (précision année, mois ou jour).
 *
 * Formats acceptés en entrée (après trim) :
 * - vide / null / undefined → `{ ok: true, value: null, precision: null }`
 * - `AAAA` (0001..9999)
 * - `AAAA-MM`, `MM/AAAA`, `M/AAAA`
 * - `AAAA-MM-JJ`, `JJ/MM/AAAA`, `J/M/AAAA`
 */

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
 * Retourne le nombre de jours dans un mois donné (1..12) d'une année UTC,
 * en gérant correctement les années bissextiles et les années < 100.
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

/**
 * Parse et normalise une date généalogique saisie (française ou ISO).
 */
export function parseFamilyDateInput(raw: string | null | undefined): FamilyDateParseResult {
  if (raw == null) {
    return { ok: true, value: null, precision: null };
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: true, value: null, precision: null };
  }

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

/**
 * Calcule l'intervalle UTC inclusif correspondant à une date partielle ou
 * complète valide. Retourne `null` si vide ou invalide.
 */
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

/**
 * Vérifie que deux bornes (début, fin) sont chronologiquement compatibles en
 * comparant leurs intervalles inclusifs : valide si l'une est absente ou si
 * `end.end >= start.start`.
 */
export function isChronologicalFamilyDatePair(
  start: string | null | undefined,
  end: string | null | undefined,
): boolean {
  const startBounds = familyDateInputInterval(start);
  const endBounds = familyDateInputInterval(end);
  if (!startBounds || !endBounds) return true;
  return endBounds.end >= startBounds.start;
}
