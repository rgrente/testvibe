import { describe, expect, it } from "vitest";
import {
  DEATH_BEFORE_BIRTH_ERROR,
  END_BEFORE_START_ERROR,
  FAMILY_DATE_ERROR_MESSAGES,
  daysInMonthUTC,
  familyDateInputInterval,
  formatFamilyDate,
  isChronologicalFamilyDatePair,
  parseFamilyDateInput,
} from "./family-date";

describe("apps/web/src/lib/family-date", () => {
  it("normalise les saisies françaises et ISO et rejette les dates invalides", () => {
    expect(parseFamilyDateInput("")).toEqual({ ok: true, value: null, precision: null });
    expect(parseFamilyDateInput("1954")).toEqual({ ok: true, value: "1954", precision: 1 });
    expect(parseFamilyDateInput("4/1956")).toEqual({ ok: true, value: "1956-04", precision: 2 });
    expect(parseFamilyDateInput("04/1956")).toEqual({ ok: true, value: "1956-04", precision: 2 });
    expect(parseFamilyDateInput("12/04/1956")).toEqual({ ok: true, value: "1956-04-12", precision: 3 });
    expect(parseFamilyDateInput("29/02/2024")).toEqual({ ok: true, value: "2024-02-29", precision: 3 });
    expect(parseFamilyDateInput("0004-02-29")).toEqual({ ok: true, value: "0004-02-29", precision: 3 });

    expect(parseFamilyDateInput("vers 1950")).toEqual({ ok: false, code: "invalid_format" });
    expect(parseFamilyDateInput("0000")).toEqual({ ok: false, code: "invalid_format" });
    expect(parseFamilyDateInput("13/1956")).toEqual({ ok: false, code: "invalid_month" });
    expect(parseFamilyDateInput("1956-00")).toEqual({ ok: false, code: "invalid_month" });
    expect(parseFamilyDateInput("31/04/1956")).toEqual({ ok: false, code: "invalid_day" });
    expect(parseFamilyDateInput("29/02/2023")).toEqual({ ok: false, code: "invalid_day" });
    expect(parseFamilyDateInput("0003-02-29")).toEqual({ ok: false, code: "invalid_day" });
  });

  it("gère les années < 100 et la comparaison par intervalles", () => {
    expect(daysInMonthUTC(4, 2)).toBe(29);
    expect(daysInMonthUTC(3, 2)).toBe(28);
    expect(new Date(familyDateInputInterval("0050")!.start).toISOString()).toBe(
      "0050-01-01T00:00:00.000Z",
    );
    expect(isChronologicalFamilyDatePair("1954", "1954-03-10")).toBe(true);
    expect(isChronologicalFamilyDatePair("1954-06", "1954")).toBe(true);
    expect(isChronologicalFamilyDatePair("1954-06", "1954-05")).toBe(false);
    expect(formatFamilyDate("0050-04")).toContain("50");
    expect(formatFamilyDate("1956-04")).toBe("avril 1956");
    expect(formatFamilyDate("1956-04-12")).toBe("12 avril 1956");
  });

  it("expose les messages d'erreur français attendus", () => {
    expect(FAMILY_DATE_ERROR_MESSAGES.invalid_format).toBe(
      "Format invalide. Saisissez AAAA (1954), MM/AAAA (04/1956) ou JJ/MM/AAAA (12/04/1956).",
    );
    expect(FAMILY_DATE_ERROR_MESSAGES.invalid_month).toBe(
      "Mois invalide : indiquez un mois compris entre 01 et 12.",
    );
    expect(FAMILY_DATE_ERROR_MESSAGES.invalid_day).toBe(
      "Date inexistante dans le calendrier (vérifiez le jour et le mois).",
    );
    expect(DEATH_BEFORE_BIRTH_ERROR).toBe(
      "La date de décès ne peut pas être antérieure à la date de naissance.",
    );
    expect(END_BEFORE_START_ERROR).toBe(
      "La date de fin ne peut pas être antérieure à la date de début.",
    );
  });
});
