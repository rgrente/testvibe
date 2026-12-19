import { describe, expect, it } from "vitest";
import {
  daysInMonthUTC,
  familyDateInputInterval,
  isChronologicalFamilyDatePair,
  parseFamilyDateInput,
} from "./family-date-input.js";

describe("daysInMonthUTC", () => {
  it("gère les années bissextiles et les années < 100", () => {
    expect(daysInMonthUTC(2024, 2)).toBe(29);
    expect(daysInMonthUTC(2023, 2)).toBe(28);
    expect(daysInMonthUTC(1900, 2)).toBe(28);
    expect(daysInMonthUTC(2000, 2)).toBe(29);
    expect(daysInMonthUTC(4, 2)).toBe(29);
    expect(daysInMonthUTC(3, 2)).toBe(28);
    expect(daysInMonthUTC(1956, 4)).toBe(30);
  });
});

describe("parseFamilyDateInput", () => {
  it("normalise vide, null et undefined vers null", () => {
    expect(parseFamilyDateInput(null)).toEqual({ ok: true, value: null, precision: null });
    expect(parseFamilyDateInput(undefined)).toEqual({ ok: true, value: null, precision: null });
    expect(parseFamilyDateInput("")).toEqual({ ok: true, value: null, precision: null });
    expect(parseFamilyDateInput("   ")).toEqual({ ok: true, value: null, precision: null });
  });

  it.each([
    ["1954", "1954", 1],
    [" 1884 ", "1884", 1],
    ["0004", "0004", 1],
    ["1956-04", "1956-04", 2],
    ["04/1956", "1956-04", 2],
    ["4/1956", "1956-04", 2],
    ["1956-04-12", "1956-04-12", 3],
    ["12/04/1956", "1956-04-12", 3],
    ["2/4/1956", "1956-04-02", 3],
    ["29/02/2024", "2024-02-29", 3],
    ["0004-02-29", "0004-02-29", 3],
  ] as const)("accepte et normalise %j -> %j", (raw, value, precision) => {
    expect(parseFamilyDateInput(raw)).toEqual({ ok: true, value, precision });
  });

  it.each([
    ["0000", "invalid_format"],
    ["195", "invalid_format"],
    ["12-04-56", "invalid_format"],
    ["May 1990", "invalid_format"],
    ["vers 1950", "invalid_format"],
    ["1956-13", "invalid_month"],
    ["1956-00", "invalid_month"],
    ["13/1956", "invalid_month"],
    ["00/1956", "invalid_month"],
    ["31/04/1956", "invalid_day"],
    ["1956-04-31", "invalid_day"],
    ["29/02/2023", "invalid_day"],
    ["2023-02-29", "invalid_day"],
    ["0003-02-29", "invalid_day"],
    ["00/04/1956", "invalid_day"],
  ] as const)("rejette %j avec le code %s", (raw, code) => {
    expect(parseFamilyDateInput(raw)).toEqual({ ok: false, code });
  });
});

describe("familyDateInputInterval & isChronologicalFamilyDatePair", () => {
  it("calcule des intervalles UTC corrects y compris pour année < 100", () => {
    const year50 = familyDateInputInterval("0050");
    expect(year50).not.toBeNull();
    expect(new Date(year50!.start).toISOString()).toBe("0050-01-01T00:00:00.000Z");
    expect(new Date(year50!.end).toISOString()).toBe("0050-12-31T23:59:59.999Z");

    const feb2024 = familyDateInputInterval("2024-02");
    expect(new Date(feb2024!.end).toISOString()).toBe("2024-02-29T23:59:59.999Z");

    expect(familyDateInputInterval("")).toBeNull();
    expect(familyDateInputInterval("2023-02-29")).toBeNull();
  });

  it("compare les paires selon leurs intervalles inclusifs", () => {
    expect(isChronologicalFamilyDatePair("1954", "1954-03-10")).toBe(true);
    expect(isChronologicalFamilyDatePair("1954-06", "1954")).toBe(true);
    expect(isChronologicalFamilyDatePair("1954-06-15", "1954-06")).toBe(true);
    expect(isChronologicalFamilyDatePair("1954-06", "1954-05")).toBe(false);
    expect(isChronologicalFamilyDatePair("1954-06-15", "1954-06-14")).toBe(false);
    expect(isChronologicalFamilyDatePair(null, "1954")).toBe(true);
    expect(isChronologicalFamilyDatePair("1954", null)).toBe(true);
  });
});
