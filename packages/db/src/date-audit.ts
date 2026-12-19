import type { Client } from "@libsql/client";

export type DateAuditTable = "person" | "unions" | "event";
export type DateAuditColumn = "birth_date" | "death_date" | "start_date" | "end_date" | "event_date";
export type DateAuditRangeColumn = "birth_date..death_date" | "start_date..end_date";
export type DateAuditIssueKind =
  | "normalizable"
  | "ambiguous_slash_date"
  | "invalid_calendar"
  | "unparseable"
  | "inverted_range";

export interface DateAuditIssue {
  table: DateAuditTable;
  rowId: number;
  column: DateAuditColumn | DateAuditRangeColumn;
  rawValue: string;
  kind: DateAuditIssueKind;
  suggestedCanonical: string | null;
}

export interface DateAuditReport {
  clean: boolean;
  issueCount: number;
  issues: DateAuditIssue[];
}

const STRICT_CANONICAL = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;
const UNPADDED_ISO = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/;
const SLASH_MONTH = /^(\d{1,2})\/(\d{4})$/;
const SLASH_DAY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function pad4(value: number): string {
  return String(value).padStart(4, "0");
}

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

export function daysInMonthUTC(year: number, month: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
}

function isValidCalendarParts(year: number, month?: number, day?: number): boolean {
  if (year < 1 || year > 9999) return false;
  if (month !== undefined && (month < 1 || month > 12)) return false;
  if (day !== undefined) {
    if (month === undefined) return false;
    if (day < 1 || day > daysInMonthUTC(year, month)) return false;
  }
  return true;
}

function canonicalInterval(canonical: string): { start: number; end: number } | null {
  const match = STRICT_CANONICAL.exec(canonical);
  if (!match) return null;
  const year = Number(match[1]);
  const month = match[2] === undefined ? undefined : Number(match[2]);
  const day = match[3] === undefined ? undefined : Number(match[3]);
  if (!isValidCalendarParts(year, month, day)) return null;
  if (month === undefined) {
    return {
      start: utcTimestamp(year, 0, 1, 0, 0, 0, 0),
      end: utcTimestamp(year, 11, 31, 23, 59, 59, 999),
    };
  }
  if (day === undefined) {
    const lastDay = daysInMonthUTC(year, month);
    return {
      start: utcTimestamp(year, month - 1, 1, 0, 0, 0, 0),
      end: utcTimestamp(year, month - 1, lastDay, 23, 59, 59, 999),
    };
  }
  return {
    start: utcTimestamp(year, month - 1, day, 0, 0, 0, 0),
    end: utcTimestamp(year, month - 1, day, 23, 59, 59, 999),
  };
}

interface ClassificationResult {
  canonical: string | null;
  issue: { kind: DateAuditIssueKind; suggestedCanonical: string | null } | null;
}

function classifyDateValue(rawValue: string): ClassificationResult {
  const strictMatch = STRICT_CANONICAL.exec(rawValue);
  if (strictMatch) {
    const year = Number(strictMatch[1]);
    const month = strictMatch[2] === undefined ? undefined : Number(strictMatch[2]);
    const day = strictMatch[3] === undefined ? undefined : Number(strictMatch[3]);
    if (isValidCalendarParts(year, month, day)) {
      return { canonical: rawValue, issue: null };
    }
    return { canonical: null, issue: { kind: "invalid_calendar", suggestedCanonical: null } };
  }

  const trimmed = rawValue.trim();
  if (trimmed === "") {
    return { canonical: null, issue: { kind: "unparseable", suggestedCanonical: null } };
  }

  const isoMatch = UNPADDED_ISO.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = isoMatch[2] === undefined ? undefined : Number(isoMatch[2]);
    const day = isoMatch[3] === undefined ? undefined : Number(isoMatch[3]);
    if (!isValidCalendarParts(year, month, day)) {
      return { canonical: null, issue: { kind: "invalid_calendar", suggestedCanonical: null } };
    }
    const suggested = month === undefined
      ? pad4(year)
      : day === undefined
        ? `${pad4(year)}-${pad2(month)}`
        : `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
    return { canonical: null, issue: { kind: "normalizable", suggestedCanonical: suggested } };
  }

  const slashMonthMatch = SLASH_MONTH.exec(trimmed);
  if (slashMonthMatch) {
    const month = Number(slashMonthMatch[1]);
    const year = Number(slashMonthMatch[2]);
    if (!isValidCalendarParts(year, month)) {
      return { canonical: null, issue: { kind: "invalid_calendar", suggestedCanonical: null } };
    }
    return {
      canonical: null,
      issue: { kind: "normalizable", suggestedCanonical: `${pad4(year)}-${pad2(month)}` },
    };
  }

  const slashDayMatch = SLASH_DAY.exec(trimmed);
  if (slashDayMatch) {
    const a = Number(slashDayMatch[1]);
    const b = Number(slashDayMatch[2]);
    const year = Number(slashDayMatch[3]);
    if (year < 1 || year > 9999 || a === 0 || b === 0) {
      return { canonical: null, issue: { kind: "invalid_calendar", suggestedCanonical: null } };
    }
    if (a <= 12 && b <= 12) {
      return { canonical: null, issue: { kind: "ambiguous_slash_date", suggestedCanonical: null } };
    }
    if (a > 12 && b <= 12) {
      if (a <= daysInMonthUTC(year, b)) {
        return {
          canonical: null,
          issue: {
            kind: "normalizable",
            suggestedCanonical: `${pad4(year)}-${pad2(b)}-${pad2(a)}`,
          },
        };
      }
      return { canonical: null, issue: { kind: "invalid_calendar", suggestedCanonical: null } };
    }
    if (a <= 12 && b > 12) {
      if (b <= daysInMonthUTC(year, a)) {
        return { canonical: null, issue: { kind: "ambiguous_slash_date", suggestedCanonical: null } };
      }
      return { canonical: null, issue: { kind: "invalid_calendar", suggestedCanonical: null } };
    }
    return { canonical: null, issue: { kind: "invalid_calendar", suggestedCanonical: null } };
  }

  return { canonical: null, issue: { kind: "unparseable", suggestedCanonical: null } };
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

/**
 * Strictly read-only audit of genealogical date columns (`person`, `unions`,
 * `event`). Never inserts, updates, or deletes rows.
 */
export async function auditNonCanonicalDates(client: Client): Promise<DateAuditReport> {
  const issues: DateAuditIssue[] = [];

  const checkColumn = (
    table: DateAuditTable,
    rowId: number,
    column: DateAuditColumn,
    raw: string | null,
  ): string | null => {
    if (raw === null) return null;
    const result = classifyDateValue(raw);
    if (result.issue) {
      issues.push({
        table,
        rowId,
        column,
        rawValue: raw,
        kind: result.issue.kind,
        suggestedCanonical: result.issue.suggestedCanonical,
      });
    }
    return result.canonical;
  };

  const checkRange = (
    table: "person" | "unions",
    rowId: number,
    column: DateAuditRangeColumn,
    startCanonical: string | null,
    endCanonical: string | null,
  ): void => {
    if (!startCanonical || !endCanonical) return;
    const startInterval = canonicalInterval(startCanonical);
    const endInterval = canonicalInterval(endCanonical);
    if (startInterval && endInterval && endInterval.end < startInterval.start) {
      issues.push({
        table,
        rowId,
        column,
        rawValue: `${startCanonical} .. ${endCanonical}`,
        kind: "inverted_range",
        suggestedCanonical: null,
      });
    }
  };

  const personRows = await client.execute(
    "SELECT id, birth_date, death_date FROM person ORDER BY id",
  );
  for (const row of personRows.rows) {
    const rowId = Number(row.id);
    const birthCanonical = checkColumn("person", rowId, "birth_date", asNullableString(row.birth_date));
    const deathCanonical = checkColumn("person", rowId, "death_date", asNullableString(row.death_date));
    checkRange("person", rowId, "birth_date..death_date", birthCanonical, deathCanonical);
  }

  const unionRows = await client.execute(
    "SELECT id, start_date, end_date FROM unions ORDER BY id",
  );
  for (const row of unionRows.rows) {
    const rowId = Number(row.id);
    const startCanonical = checkColumn("unions", rowId, "start_date", asNullableString(row.start_date));
    const endCanonical = checkColumn("unions", rowId, "end_date", asNullableString(row.end_date));
    checkRange("unions", rowId, "start_date..end_date", startCanonical, endCanonical);
  }

  const eventRows = await client.execute(
    "SELECT id, event_date FROM event ORDER BY id",
  );
  for (const row of eventRows.rows) {
    const rowId = Number(row.id);
    checkColumn("event", rowId, "event_date", asNullableString(row.event_date));
  }

  return {
    clean: issues.length === 0,
    issueCount: issues.length,
    issues,
  };
}
