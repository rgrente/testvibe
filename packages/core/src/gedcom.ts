/**
 * Import/export GEDCOM 5.5.1 pour packages/core (Phase 4, tâche #23 ; Lot 4).
 *
 * Implémente :
 * - `importGedcom(db, gedcomText, options?)` : parsing GEDCOM → Person/Union/Filiation/Event
 *   atomique (rollback complet en cas d'erreur), avec support multi-unions, `FAM`
 *   monoparentales, `2 PEDI`, dates approximatives (`ABT`/`EST`/`CAL`/`BEF`/`AFT`/`BET`),
 *   `CONT`/`CONC` et visibilité des vivants.
 * - `exportGedcom(db, options?)` : Person/Union/Filiation/Event → fichier .ged GEDCOM 5.5.1,
 *   appariement exact des couples pour `CHIL`, `FAM` monoparentales, `2 PEDI`, dates
 *   approximatives, échappement multi-lignes `CONT`, assainissement anti-injection et
 *   filtrage/anonymisation de confidentialité.
 */
import type { Database } from "@testvibe/db";
import { ValidationError } from "./errors.js";
import { createPersonInTransaction, listPersons, deletePerson } from "./person.js";
import { createUnionInTransaction, listUnions, deleteUnion } from "./union.js";
import { createFiliationInTransaction, listFiliations, deleteFiliation } from "./filiation.js";
import { createEvent, updateEvent, deleteEvent, listAllEvents, listEventsByPerson } from "./event.js";
import type { FiliationRole, Person, Visibility } from "./types.js";
import { projectFamilyFacts } from "./projection.js";
import { runTransaction } from "./transaction.js";
import {
  familyDateInputInterval,
  isChronologicalFamilyDatePair,
  parseFamilyDateInput,
} from "./family-date-input.js";
import {
  filterPrivacyDataset,
  inferLivingStatus,
  privacyThresholdYears,
  type LivingPolicyOptions,
} from "./privacy.js";

// ─── Types publics ────────────────────────────────────────────────────────────

export interface GedcomImportOptions {
  livingVisibility?: Visibility;
  now?: Date;
  thresholdYears?: number;
}

export type GedcomLivingExportMode = "include" | "exclude" | "anonymize";

export interface GedcomExportOptions {
  includePrivate?: boolean;
  livingMode?: GedcomLivingExportMode;
  now?: Date;
  thresholdYears?: number;
}

// ─── Types internes ───────────────────────────────────────────────────────────

interface GedcomLine {
  level: number;
  xref: string | null;
  tag: string;
  value: string;
}

interface GedcomIndi {
  xref: string;
  firstName: string;
  lastName: string;
  birthName: string | null;
  gender: string | null;
  birthDate: string | null;
  birthDescription: string | null;
  hasDeathTag: boolean;
  deathDate: string | null;
  deathDescription: string | null;
  birthPlace: string | null;
  deathPlace: string | null;
  famcRoles: Map<string, FiliationRole>;
}

interface GedcomFamChild {
  xref: string;
  pedi: FiliationRole | null;
  husbPedi: FiliationRole | null;
  wifePedi: FiliationRole | null;
}

interface GedcomFam {
  xref: string;
  husbXref: string | null;
  wifeXref: string | null;
  hasMarriage: boolean;
  marriageDate: string | null;
  marriagePlace: string | null;
  marriageDescription: string | null;
  partnershipType: "pacs" | "libre" | null;
  partnershipDate: string | null;
  partnershipPlace: string | null;
  partnershipDescription: string | null;
  children: GedcomFamChild[];
}

interface GedcomEven {
  personXref: string;
  type: "résidence" | "libre";
  value: string | null;
  date: string | null;
  place: string | null;
  description: string | null;
}

// ─── Constantes & assainissement ──────────────────────────────────────────────

const MONTHS: Record<string, string> = {
  JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
  JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
};

const MONTHS_REV: Record<string, string> = {
  "01": "JAN", "02": "FEB", "03": "MAR", "04": "APR",
  "05": "MAY", "06": "JUN", "07": "JUL", "08": "AUG",
  "09": "SEP", "10": "OCT", "11": "NOV", "12": "DEC",
};

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/g;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_EXCEPT_LF_RE = /[\x00-\x09\x0b-\x1f\x7f]/g;

function sanitizeSingleLine(value: string): string {
  return value
    .replace(/\r\n|\r|\n/g, " ")
    .replace(CONTROL_CHARS_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeNamePart(value: string): string {
  return sanitizeSingleLine(value.replace(/\//g, " "));
}

function sanitizeNoteText(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value
    .replace(/\r\n|\r/g, "\n")
    .replace(CONTROL_CHARS_EXCEPT_LF_RE, "");
  return cleaned.trim().length > 0 ? cleaned : null;
}

function combineDescriptions(qualifierNote: string | null, rawNote: string | null): string | null {
  const cleanNote = sanitizeNoteText(rawNote);
  const parts = [qualifierNote, cleanNote].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join("\n") : null;
}

function appendNoteLines(lines: string[], level: number, note: string): void {
  const split = note
    .replace(/\r\n|\r/g, "\n")
    .split("\n")
    .map((line) => line.replace(CONTROL_CHARS_RE, ""));
  if (split.every((line) => line.length === 0)) return;
  lines.push(split[0].length > 0 ? `${level} NOTE ${split[0]}` : `${level} NOTE`);
  for (const part of split.slice(1)) {
    lines.push(part.length > 0 ? `${level + 1} CONT ${part}` : `${level + 1} CONT`);
  }
}

function parsePediRole(raw: string | null | undefined): FiliationRole | null {
  const normalized = sanitizeSingleLine(raw ?? "").toLowerCase();
  if (normalized === "birth" || normalized === "natural" || normalized === "biologique") {
    return "biologique";
  }
  if (normalized === "adopted" || normalized === "adopte" || normalized === "adopté") {
    return "adopte";
  }
  if (normalized === "step" || normalized === "foster" || normalized === "beau-parent") {
    return "beau-parent";
  }
  return null;
}

function roleToGedcomPedi(role: FiliationRole): "birth" | "adopted" | "step" {
  if (role === "adopte") return "adopted";
  if (role === "beau-parent") return "step";
  return "birth";
}

function isLivingForGedcom(p: Person, options: LivingPolicyOptions = {}): boolean {
  const inferred = inferLivingStatus(p, options);
  if (inferred === "deceased") return false;
  if (p.livingStatus === "living") return true;
  if (p.livingStatus == null && !p.deathDate && p.birthDate) {
    const interval = familyDateInputInterval(p.birthDate);
    if (interval) {
      const now = options.now ?? new Date();
      const threshold = options.thresholdYears ?? privacyThresholdYears();
      const boundary = new Date(now.getTime());
      boundary.setUTCFullYear(boundary.getUTCFullYear() - threshold);
      if (interval.end <= boundary.getTime()) return false;
    }
  }
  return true;
}

// ─── Parsing lignes & CONT/CONC ───────────────────────────────────────────────

/**
 * Parse une ligne GEDCOM (`LEVEL [XREF] TAG [VALUE]`).
 * Conserve la valeur brute sur CONT/CONC afin de préserver les espaces internes.
 */
function parseLine(raw: string): GedcomLine | null {
  const noCr = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
  if (!noCr.trim()) return null;

  const match = noCr.match(/^\s*(\d+)\s+(@[^@]+@)?\s*([A-Z_0-9]+)(?: (.*))?$/);
  if (!match) return null;

  const tag = match[3].trim();
  const rawValue = match[4] ?? "";
  const value = tag === "CONT" || tag === "CONC" ? rawValue : rawValue.trim();

  return {
    level: parseInt(match[1], 10),
    xref: match[2]?.trim() ?? null,
    tag,
    value,
  };
}

/**
 * Replie les balises de continuation `<L+1> CONT` et `<L+1> CONC` dans leur ligne parente.
 */
function foldContinuations(lines: GedcomLine[]): GedcomLine[] {
  const result: GedcomLine[] = [];
  const lastAtLevel = new Map<number, number>();

  for (const line of lines) {
    if (line.tag === "CONT" || line.tag === "CONC") {
      const parentIdx = lastAtLevel.get(line.level - 1);
      if (parentIdx !== undefined) {
        const addition = line.tag === "CONT" ? `\n${line.value}` : line.value;
        result[parentIdx].value = `${result[parentIdx].value}${addition}`;
      }
      continue;
    }

    const copied = { ...line };
    result.push(copied);
    lastAtLevel.set(line.level, result.length - 1);
    for (const lvl of [...lastAtLevel.keys()]) {
      if (lvl > line.level) lastAtLevel.delete(lvl);
    }
  }

  return result;
}

// ─── Dates GEDCOM (exactes & approximatives) ──────────────────────────────────

function parseExactGedcomDate(raw: string): string | null {
  const cleaned = sanitizeSingleLine(raw).toUpperCase();
  if (!cleaned) return null;

  let candidate: string | null = null;
  const full = cleaned.match(/^(\d{1,2})\s+([A-Z]{3})\s+(\d{4})$/);
  if (full) {
    const month = MONTHS[full[2]];
    if (!month) return null;
    candidate = `${full[3]}-${month}-${full[1].padStart(2, "0")}`;
  } else {
    const monthYear = cleaned.match(/^([A-Z]{3})\s+(\d{4})$/);
    if (monthYear) {
      const month = MONTHS[monthYear[1]];
      if (!month) return null;
      candidate = `${monthYear[2]}-${month}`;
    } else if (/^\d{4}$/.test(cleaned) || /^\d{4}-\d{2}$/.test(cleaned) || /^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
      candidate = cleaned;
    }
  }

  if (!candidate) return null;
  const parsed = parseFamilyDateInput(candidate);
  return parsed.ok ? parsed.value : null;
}

function toGedcomDate(isoDate: string | null): string | null {
  if (!isoDate) return null;

  const m = isoDate.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return sanitizeSingleLine(isoDate);
  const month = MONTHS_REV[m[2]];
  if (!month) return sanitizeSingleLine(isoDate);
  if (!m[3]) return `${month} ${m[1]}`;
  const day = parseInt(m[3], 10).toString();
  return `${day} ${month} ${m[1]}`;
}

function parseGedcomDateField(raw: string): { isoDate: string | null; qualifierNote: string | null } {
  const cleaned = sanitizeSingleLine(raw).toUpperCase();
  if (!cleaned) return { isoDate: null, qualifierNote: null };

  const exact = parseExactGedcomDate(cleaned);
  if (exact) return { isoDate: exact, qualifierNote: null };

  const bet = cleaned.match(/^BET\s+(.+?)\s+AND\s+(.+)$/);
  if (bet) {
    const start = parseExactGedcomDate(bet[1]);
    const end = parseExactGedcomDate(bet[2]);
    if (!start || !end) return { isoDate: null, qualifierNote: null };
    if (!isChronologicalFamilyDatePair(start, end)) {
      throw new ValidationError(`Plage de dates GEDCOM invalide : ${cleaned}`);
    }
    return {
      isoDate: start,
      qualifierNote: `Date approximative : entre ${toGedcomDate(start)} et ${toGedcomDate(end)}`,
    };
  }

  const abt = cleaned.match(/^(?:ABT|EST|CAL)\s+(.+)$/);
  if (abt) {
    const inner = parseExactGedcomDate(abt[1]);
    if (!inner) return { isoDate: null, qualifierNote: null };
    return { isoDate: inner, qualifierNote: `Date approximative : vers ${toGedcomDate(inner)}` };
  }

  const bef = cleaned.match(/^BEF\s+(.+)$/);
  if (bef) {
    const inner = parseExactGedcomDate(bef[1]);
    if (!inner) return { isoDate: null, qualifierNote: null };
    return { isoDate: inner, qualifierNote: `Date approximative : avant ${toGedcomDate(inner)}` };
  }

  const aft = cleaned.match(/^AFT\s+(.+)$/);
  if (aft) {
    const inner = parseExactGedcomDate(aft[1]);
    if (!inner) return { isoDate: null, qualifierNote: null };
    return { isoDate: inner, qualifierNote: `Date approximative : après ${toGedcomDate(inner)}` };
  }

  return { isoDate: null, qualifierNote: null };
}

function extractApproximateDateAndNote(
  isoDate: string | null,
  description: string | null,
): { gedcomDate: string | null; remainingNote: string | null } {
  const defaultGedcomDate = isoDate ? toGedcomDate(isoDate) : null;
  if (!description) return { gedcomDate: defaultGedcomDate, remainingNote: null };

  const normalized = description.replace(/\r\n|\r/g, "\n");
  const lines = normalized.split("\n");
  const firstLine = lines[0]?.trim() ?? "";

  if (isoDate) {
    const stripFirstLine = () => {
      const rest = lines.slice(1).join("\n");
      return sanitizeNoteText(rest);
    };

    const versMatch = firstLine.match(/^Date approximative : vers (.+)$/i);
    if (versMatch) {
      const inner = parseExactGedcomDate(versMatch[1]);
      if (inner === isoDate) {
        return { gedcomDate: `ABT ${toGedcomDate(inner)}`, remainingNote: stripFirstLine() };
      }
    }

    const befMatch = firstLine.match(/^Date approximative : avant (.+)$/i);
    if (befMatch) {
      const inner = parseExactGedcomDate(befMatch[1]);
      if (inner === isoDate) {
        return { gedcomDate: `BEF ${toGedcomDate(inner)}`, remainingNote: stripFirstLine() };
      }
    }

    const aftMatch = firstLine.match(/^Date approximative : après (.+)$/i);
    if (aftMatch) {
      const inner = parseExactGedcomDate(aftMatch[1]);
      if (inner === isoDate) {
        return { gedcomDate: `AFT ${toGedcomDate(inner)}`, remainingNote: stripFirstLine() };
      }
    }

    const betMatch = firstLine.match(/^Date approximative : entre (.+) et (.+)$/i);
    if (betMatch) {
      const start = parseExactGedcomDate(betMatch[1]);
      const end = parseExactGedcomDate(betMatch[2]);
      if (start === isoDate && end && isChronologicalFamilyDatePair(start, end)) {
        return {
          gedcomDate: `BET ${toGedcomDate(start)} AND ${toGedcomDate(end)}`,
          remainingNote: stripFirstLine(),
        };
      }
    }
  }

  return { gedcomDate: defaultGedcomDate, remainingNote: sanitizeNoteText(normalized) };
}

// ─── Parseur principal ────────────────────────────────────────────────────────

function parseGedcom(text: string): { indis: GedcomIndi[]; fams: GedcomFam[]; evens: GedcomEven[] } {
  const rawLines = text.split(/\n/);
  const parsedRaw: GedcomLine[] = [];

  for (const raw of rawLines) {
    const line = parseLine(raw);
    if (line !== null) parsedRaw.push(line);
  }
  const parsed = foldContinuations(parsedRaw);

  const hasHead = parsed.some((l) => l.level === 0 && l.tag === "HEAD");
  const hasTrlr = parsed.some((l) => l.level === 0 && l.tag === "TRLR");

  if (!hasHead || !hasTrlr) {
    throw new ValidationError(
      "Fichier GEDCOM malformé : les balises HEAD et TRLR sont requises.",
    );
  }

  const indis: GedcomIndi[] = [];
  const fams: GedcomFam[] = [];
  const evens: GedcomEven[] = [];

  let i = 0;
  while (i < parsed.length) {
    const line = parsed[i];

    if (line.level === 0 && line.xref && line.tag === "INDI") {
      const xref = line.xref;
      let firstName = "";
      let lastName = "";
      let birthName: string | null = null;
      let gender: string | null = null;
      let birthDate: string | null = null;
      let birthQualifier: string | null = null;
      let birthNote: string | null = null;
      let birthPlace: string | null = null;
      let hasDeathTag = false;
      let deathDate: string | null = null;
      let deathQualifier: string | null = null;
      let deathNote: string | null = null;
      let deathPlace: string | null = null;
      const famcRoles = new Map<string, FiliationRole>();
      let inBirt = false;
      let inDeat = false;

      i++;
      while (i < parsed.length && parsed[i].level > 0) {
        const sub = parsed[i];
        if (sub.level === 1 && sub.tag === "NAME") {
          const nameVal = sanitizeSingleLine(sub.value);
          const nameMatch = nameVal.match(/^(.*?)\s*\/([^/]*)\//);
          const parts = nameVal.split(/\s+/).filter(Boolean);
          const parsedFirstName = nameMatch
            ? nameMatch[1].trim()
            : parts.length >= 2 ? parts.slice(0, -1).join(" ") : nameVal;
          const parsedLastName = nameMatch
            ? nameMatch[2].trim()
            : parts.length >= 2 ? parts[parts.length - 1] : "";
          const next = parsed[i + 1];
          const isBirthName =
            next?.level === 2
            && next.tag === "TYPE"
            && sanitizeSingleLine(next.value).toLowerCase() === "birth";
          if (isBirthName) {
            birthName = sanitizeNamePart(parsedLastName) || null;
          } else {
            firstName = sanitizeNamePart(parsedFirstName);
            lastName = sanitizeNamePart(parsedLastName);
          }
          inBirt = false;
          inDeat = false;
        } else if (sub.level === 1 && sub.tag === "SEX") {
          gender = sanitizeSingleLine(sub.value) || null;
          inBirt = false;
          inDeat = false;
        } else if (sub.level === 1 && sub.tag === "BIRT") {
          inBirt = true;
          inDeat = false;
        } else if (sub.level === 1 && sub.tag === "DEAT") {
          hasDeathTag = true;
          inDeat = true;
          inBirt = false;
        } else if (sub.level === 2 && sub.tag === "DATE") {
          if (inBirt) {
            const parsedDate = parseGedcomDateField(sub.value);
            birthDate = parsedDate.isoDate;
            birthQualifier = parsedDate.qualifierNote;
          } else if (inDeat) {
            const parsedDate = parseGedcomDateField(sub.value);
            deathDate = parsedDate.isoDate;
            deathQualifier = parsedDate.qualifierNote;
          }
        } else if (sub.level === 2 && sub.tag === "PLAC") {
          const cleanedPlace = sanitizeSingleLine(sub.value) || null;
          if (inBirt) birthPlace = cleanedPlace;
          else if (inDeat) deathPlace = cleanedPlace;
        } else if (sub.level === 2 && sub.tag === "NOTE") {
          if (inBirt) birthNote = sub.value;
          else if (inDeat) deathNote = sub.value;
        } else if (sub.level === 1 && sub.tag === "FAMC") {
          const famXref = sanitizeSingleLine(sub.value);
          let famcRole: FiliationRole | null = null;
          let subIdx = i + 1;
          while (subIdx < parsed.length && parsed[subIdx].level >= 2) {
            const fsub = parsed[subIdx];
            if (fsub.level === 2 && fsub.tag === "PEDI") {
              famcRole = parsePediRole(fsub.value);
            }
            subIdx++;
          }
          if (famXref && famcRole) famcRoles.set(famXref, famcRole);
          inBirt = false;
          inDeat = false;
          i = subIdx;
          continue;
        } else if (sub.level === 1 && sub.tag === "RESI") {
          let residenceDate: string | null = null;
          let residenceQualifier: string | null = null;
          let residencePlace: string | null = null;
          let residenceNote: string | null = null;
          let subIdx = i + 1;
          while (subIdx < parsed.length && parsed[subIdx].level >= 2) {
            const rsub = parsed[subIdx];
            if (rsub.level === 2 && rsub.tag === "DATE") {
              const parsedDate = parseGedcomDateField(rsub.value);
              residenceDate = parsedDate.isoDate;
              residenceQualifier = parsedDate.qualifierNote;
            } else if (rsub.level === 2 && rsub.tag === "PLAC") {
              residencePlace = sanitizeSingleLine(rsub.value) || null;
            } else if (rsub.level === 2 && rsub.tag === "NOTE") {
              residenceNote = rsub.value;
            }
            subIdx++;
          }
          evens.push({
            personXref: xref,
            type: "résidence",
            value: null,
            date: residenceDate,
            place: residencePlace,
            description: combineDescriptions(residenceQualifier, residenceNote),
          });
          inBirt = false;
          inDeat = false;
          i = subIdx;
          continue;
        } else if (sub.level === 1 && sub.tag === "EVEN") {
          let evenLabel = sanitizeSingleLine(sub.value) || null;
          let evenDate: string | null = null;
          let evenQualifier: string | null = null;
          let evenPlace: string | null = null;
          let evenNote: string | null = null;
          let subIdx = i + 1;
          while (subIdx < parsed.length && parsed[subIdx].level >= 2) {
            const esub = parsed[subIdx];
            if (esub.level === 2 && esub.tag === "TYPE") {
              evenLabel = sanitizeSingleLine(esub.value) || evenLabel;
            } else if (esub.level === 2 && esub.tag === "DATE") {
              const parsedDate = parseGedcomDateField(esub.value);
              evenDate = parsedDate.isoDate;
              evenQualifier = parsedDate.qualifierNote;
            } else if (esub.level === 2 && esub.tag === "PLAC") {
              evenPlace = sanitizeSingleLine(esub.value) || null;
            } else if (esub.level === 2 && esub.tag === "NOTE") {
              evenNote = esub.value;
            }
            subIdx++;
          }
          evens.push({
            personXref: xref,
            type: "libre",
            value: evenLabel,
            date: evenDate,
            place: evenPlace,
            description: combineDescriptions(evenQualifier, evenNote),
          });
          inBirt = false;
          inDeat = false;
          i = subIdx;
          continue;
        }
        i++;
      }

      indis.push({
        xref,
        firstName,
        lastName,
        birthName,
        gender,
        birthDate,
        birthDescription: combineDescriptions(birthQualifier, birthNote),
        hasDeathTag,
        deathDate,
        deathDescription: combineDescriptions(deathQualifier, deathNote),
        birthPlace,
        deathPlace,
        famcRoles,
      });
      continue;
    }

    if (line.level === 0 && line.xref && line.tag === "FAM") {
      const xref = line.xref;
      let husbXref: string | null = null;
      let wifeXref: string | null = null;
      let hasMarriage = false;
      let marriageDate: string | null = null;
      let marriageQualifier: string | null = null;
      let marriagePlace: string | null = null;
      let marriageNote: string | null = null;
      let partnershipType: "pacs" | "libre" | null = null;
      let partnershipDate: string | null = null;
      let partnershipQualifier: string | null = null;
      let partnershipPlace: string | null = null;
      let partnershipNote: string | null = null;
      const children: GedcomFamChild[] = [];
      let inMarr = false;

      i++;
      while (i < parsed.length && parsed[i].level > 0) {
        const sub = parsed[i];
        if (sub.level === 1 && sub.tag === "HUSB") {
          husbXref = sanitizeSingleLine(sub.value) || null;
          inMarr = false;
        } else if (sub.level === 1 && sub.tag === "WIFE") {
          wifeXref = sanitizeSingleLine(sub.value) || null;
          inMarr = false;
        } else if (sub.level === 1 && sub.tag === "CHIL") {
          const childXref = sanitizeSingleLine(sub.value);
          let pedi: FiliationRole | null = null;
          let husbPedi: FiliationRole | null = null;
          let wifePedi: FiliationRole | null = null;
          let subIdx = i + 1;
          while (subIdx < parsed.length && parsed[subIdx].level >= 2) {
            const csub = parsed[subIdx];
            if (csub.level === 2 && csub.tag === "PEDI") {
              pedi = parsePediRole(csub.value);
            } else if (csub.level === 2 && csub.tag === "_HUSB_PEDI") {
              husbPedi = parsePediRole(csub.value);
            } else if (csub.level === 2 && csub.tag === "_WIFE_PEDI") {
              wifePedi = parsePediRole(csub.value);
            }
            subIdx++;
          }
          if (childXref) children.push({ xref: childXref, pedi, husbPedi, wifePedi });
          inMarr = false;
          i = subIdx;
          continue;
        } else if (sub.level === 1 && sub.tag === "MARR") {
          hasMarriage = true;
          inMarr = true;
        } else if (sub.level === 1 && sub.tag === "EVEN") {
          inMarr = false;
          let eventType: string | null = null;
          let eventDate: string | null = null;
          let eventQualifier: string | null = null;
          let eventPlace: string | null = null;
          let eventNote: string | null = null;
          let eventIndex = i + 1;
          while (eventIndex < parsed.length && parsed[eventIndex].level > 1) {
            const eventSub = parsed[eventIndex];
            if (eventSub.level === 2 && eventSub.tag === "TYPE") {
              eventType = sanitizeSingleLine(eventSub.value);
            } else if (eventSub.level === 2 && eventSub.tag === "DATE") {
              const parsedDate = parseGedcomDateField(eventSub.value);
              eventDate = parsedDate.isoDate;
              eventQualifier = parsedDate.qualifierNote;
            } else if (eventSub.level === 2 && eventSub.tag === "PLAC") {
              eventPlace = sanitizeSingleLine(eventSub.value) || null;
            } else if (eventSub.level === 2 && eventSub.tag === "NOTE") {
              eventNote = eventSub.value;
            }
            eventIndex++;
          }
          const normalizedType = eventType?.trim().toUpperCase();
          if (normalizedType === "PACS" || normalizedType === "UNION LIBRE") {
            partnershipType = normalizedType === "PACS" ? "pacs" : "libre";
            partnershipDate = eventDate;
            partnershipQualifier = eventQualifier;
            partnershipPlace = eventPlace;
            partnershipNote = eventNote;
          }
          i = eventIndex;
          continue;
        } else if (sub.level === 2 && sub.tag === "DATE" && inMarr) {
          const parsedDate = parseGedcomDateField(sub.value);
          marriageDate = parsedDate.isoDate;
          marriageQualifier = parsedDate.qualifierNote;
        } else if (sub.level === 2 && sub.tag === "PLAC" && inMarr) {
          marriagePlace = sanitizeSingleLine(sub.value) || null;
        } else if (sub.level === 2 && sub.tag === "NOTE" && inMarr) {
          marriageNote = sub.value;
        } else if (sub.level === 1) {
          inMarr = false;
        }
        i++;
      }

      fams.push({
        xref,
        husbXref,
        wifeXref,
        hasMarriage,
        marriageDate,
        marriagePlace,
        marriageDescription: combineDescriptions(marriageQualifier, marriageNote),
        partnershipType,
        partnershipDate,
        partnershipPlace,
        partnershipDescription: combineDescriptions(partnershipQualifier, partnershipNote),
        children,
      });
      continue;
    }

    i++;
  }

  if (indis.length === 0) {
    throw new ValidationError(
      "Fichier GEDCOM invalide : aucun individu (INDI) trouvé.",
    );
  }

  const indiXrefs = new Set(indis.map((indi) => indi.xref));
  for (const fam of fams) {
    if (fam.husbXref && !indiXrefs.has(fam.husbXref)) {
      throw new ValidationError(
        `Famille ${fam.xref} référence un mari inconnu : ${fam.husbXref}`,
      );
    }
    if (fam.wifeXref && !indiXrefs.has(fam.wifeXref)) {
      throw new ValidationError(
        `Famille ${fam.xref} référence une épouse inconnue : ${fam.wifeXref}`,
      );
    }
    for (const child of fam.children) {
      if (!indiXrefs.has(child.xref)) {
        throw new ValidationError(
          `Famille ${fam.xref} référence un enfant inconnu : ${child.xref}`,
        );
      }
    }
  }

  return { indis, fams, evens };
}

// ─── Import GEDCOM ────────────────────────────────────────────────────────────

async function importGedcomInTransaction(
  db: Database,
  text: string,
  options: GedcomImportOptions = {},
): Promise<void> {
  const { indis, fams, evens } = parseGedcom(text);

  const xrefToId = new Map<string, number>();
  const famcRolesByChildXref = new Map<string, Map<string, FiliationRole>>();
  const insertedPersonIds: number[] = [];
  const insertedUnionIds: number[] = [];
  const insertedFiliationIds: number[] = [];
  const insertedFiliationPairs = new Set<string>();
  const insertedEventIds: number[] = [];

  try {
    // 1. Insérer les individus
    for (const indi of indis) {
      famcRolesByChildXref.set(indi.xref, indi.famcRoles);
      const livingStatus = indi.hasDeathTag ? "deceased" : null;
      const firstName = indi.firstName || "(inconnu)";
      const lastName = indi.lastName || "(inconnu)";

      let visibility: Visibility = "public";
      if (options.livingVisibility !== undefined) {
        const candidate: Person = {
          id: 0,
          firstName,
          lastName,
          birthName: indi.birthName,
          birthDate: indi.birthDate ?? null,
          deathDate: indi.deathDate ?? null,
          gender: indi.gender ?? null,
          livingStatus,
        };
        const isLiving = isLivingForGedcom(candidate, {
          now: options.now,
          thresholdYears: options.thresholdYears,
        });
        visibility = isLiving ? options.livingVisibility : "public";
      }

      const person = await createPersonInTransaction(db, {
        firstName,
        lastName,
        birthName: indi.birthName,
        birthDate: indi.birthDate ?? null,
        deathDate: indi.deathDate ?? null,
        gender: indi.gender ?? null,
        livingStatus,
        visibility,
      });
      xrefToId.set(indi.xref, person.id);
      insertedPersonIds.push(person.id);
    }

    // 1b. Attacher lieu (PLAC) et description (qualifier / NOTE) aux événements naissance/décès
    for (const indi of indis) {
      const personId = xrefToId.get(indi.xref);
      if (!personId) continue;

      if (indi.birthPlace || indi.birthDescription) {
        const existing = (await listEventsByPerson(db, personId)).find((e) => e.type === "naissance");
        if (existing) {
          const patch: { place?: string | null; description?: string | null } = {};
          if (indi.birthPlace && existing.place !== indi.birthPlace) patch.place = indi.birthPlace;
          if (indi.birthDescription && existing.description !== indi.birthDescription) {
            patch.description = indi.birthDescription;
          }
          if (Object.keys(patch).length > 0) await updateEvent(db, existing.id, patch);
        } else {
          const ev = await createEvent(db, {
            personId,
            type: "naissance",
            eventDate: indi.birthDate ?? null,
            place: indi.birthPlace,
            description: indi.birthDescription,
          });
          insertedEventIds.push(ev.id);
        }
      }

      if (indi.deathPlace || indi.deathDescription) {
        const existing = (await listEventsByPerson(db, personId)).find((e) => e.type === "décès");
        if (existing) {
          const patch: { place?: string | null; description?: string | null } = {};
          if (indi.deathPlace && existing.place !== indi.deathPlace) patch.place = indi.deathPlace;
          if (indi.deathDescription && existing.description !== indi.deathDescription) {
            patch.description = indi.deathDescription;
          }
          if (Object.keys(patch).length > 0) await updateEvent(db, existing.id, patch);
        } else {
          const ev = await createEvent(db, {
            personId,
            type: "décès",
            eventDate: indi.deathDate ?? null,
            place: indi.deathPlace,
            description: indi.deathDescription,
          });
          insertedEventIds.push(ev.id);
        }
      }
    }

    // 1c. Créer les événements RESI / EVEN
    for (const even of evens) {
      const personId = xrefToId.get(even.personXref);
      if (!personId) continue;
      const ev = await createEvent(db, {
        personId,
        type: even.type,
        label: even.value,
        eventDate: even.date ?? null,
        place: even.place ?? null,
        description: even.description ?? null,
      });
      insertedEventIds.push(ev.id);
    }

    // 2. Insérer les familles (unions), événements et filiations
    for (const fam of fams) {
      const partners: Array<{ id: number; role: "husb" | "wife" }> = [];
      if (fam.husbXref) {
        const id = xrefToId.get(fam.husbXref);
        if (id !== undefined) partners.push({ id, role: "husb" });
      }
      if (fam.wifeXref) {
        const id = xrefToId.get(fam.wifeXref);
        if (id !== undefined) partners.push({ id, role: "wife" });
      }

      if (partners.length === 0) continue;

      const isSingleParentFamily =
        partners.length === 1
        && !fam.hasMarriage
        && fam.partnershipType === null
        && fam.children.length > 0;

      if (!isSingleParentFamily) {
        const personIds = partners.map((partner) => partner.id);
        const unionType = fam.hasMarriage ? "mariage" : (fam.partnershipType ?? "libre");
        const unionDate = fam.hasMarriage ? fam.marriageDate : fam.partnershipDate;
        const unionPlace = fam.hasMarriage ? fam.marriagePlace : fam.partnershipPlace;
        const unionDescription = fam.hasMarriage ? fam.marriageDescription : fam.partnershipDescription;

        const union = await createUnionInTransaction(db, {
          type: unionType,
          startDate: unionDate,
          endDate: null,
          place: unionPlace,
          personIds,
        });
        insertedUnionIds.push(union.id);

        if ((fam.hasMarriage && fam.marriagePlace) || unionDescription) {
          for (const personId of personIds) {
            const ev = await createEvent(db, {
              personId,
              unionId: union.id,
              type: "mariage",
              eventDate: unionDate ?? null,
              place: unionPlace ?? null,
              description: unionDescription ?? null,
            });
            insertedEventIds.push(ev.id);
          }
        }
      }

      // 3. Créer les filiations (avec déduplication uniquement pour familles recomposées)
      for (const childEntry of fam.children) {
        const childId = xrefToId.get(childEntry.xref);
        if (childId === undefined) continue;

        const famcRole = famcRolesByChildXref.get(childEntry.xref)?.get(fam.xref) ?? null;
        const links = partners.map((partner) => ({
          parentId: partner.id,
          childId,
          role: (partner.role === "husb" ? childEntry.husbPedi : childEntry.wifePedi)
            ?? childEntry.pedi
            ?? famcRole
            ?? ("biologique" as FiliationRole),
        }));

        const hasNewParentForChild = links.some(
          (link) => !insertedFiliationPairs.has(`${link.parentId}:${link.childId}`),
        );

        for (const link of links) {
          const key = `${link.parentId}:${link.childId}`;
          if (hasNewParentForChild && insertedFiliationPairs.has(key)) continue;
          const fil = await createFiliationInTransaction(db, link);
          insertedFiliationIds.push(fil.id);
          insertedFiliationPairs.add(key);
        }
      }
    }
  } catch (error) {
    for (const id of insertedFiliationIds.reverse()) {
      try { await deleteFiliation(db, id); } catch { /* ignoré lors du rollback */ }
    }
    for (const id of insertedEventIds.reverse()) {
      try { await deleteEvent(db, id); } catch { /* ignoré lors du rollback */ }
    }
    for (const id of insertedUnionIds.reverse()) {
      try { await deleteUnion(db, id); } catch { /* ignoré lors du rollback */ }
    }
    for (const id of insertedPersonIds.reverse()) {
      try { await deletePerson(db, id); } catch { /* ignoré lors du rollback */ }
    }
    throw error;
  }
}

export async function importGedcom(
  db: Database,
  text: string,
  options?: GedcomImportOptions,
): Promise<void> {
  return runTransaction(db, (transactionalDb) => importGedcomInTransaction(transactionalDb, text, options));
}

// ─── Export GEDCOM ────────────────────────────────────────────────────────────

interface ExportedFam {
  xref: string;
  husb?: Person;
  wife?: Person;
  union: {
    id: number;
    type: "mariage" | "pacs" | "libre";
    startDate: string | null;
    place: string | null;
  } | null;
  children: number[];
}

export async function exportGedcom(
  db: Database,
  options: GedcomExportOptions = {},
): Promise<string> {
  const includePrivate = options.includePrivate ?? true;
  const livingMode: GedcomLivingExportMode = options.livingMode ?? "include";
  const livingOptions: LivingPolicyOptions = {
    now: options.now,
    thresholdYears: options.thresholdYears,
  };

  let [persons, unions, filiations, events] = await Promise.all([
    listPersons(db),
    listUnions(db),
    listFiliations(db),
    listAllEvents(db),
  ]);

  if (!includePrivate) {
    const filtered = filterPrivacyDataset(
      { persons, unions, filiations, events, media: [] },
      "public",
      livingOptions,
    );
    persons = filtered.persons;
    unions = filtered.unions;
    filiations = filtered.filiations;
    events = filtered.events;
  }

  const livingPersonIds = new Set<number>();
  for (const p of persons) {
    if (isLivingForGedcom(p, livingOptions)) livingPersonIds.add(p.id);
  }

  if (livingMode === "exclude") {
    persons = persons.filter((p) => !livingPersonIds.has(p.id));
    const keptIds = new Set(persons.map((p) => p.id));
    filiations = filiations.filter((f) => keptIds.has(f.parentId) && keptIds.has(f.childId));
    events = events.filter((e) => keptIds.has(e.personId));
    const remainingParentIds = new Set(filiations.map((f) => f.parentId));
    unions = unions
      .map((u) => ({ ...u, personIds: u.personIds.filter((id) => keptIds.has(id)) }))
      .filter((u) => u.personIds.length >= 2 || (u.personIds.length === 1 && remainingParentIds.has(u.personIds[0])));
  }

  const personById = new Map(persons.map((p) => [p.id, p]));
  const idToXref = new Map<number, string>();
  persons.forEach((p, idx) => {
    idToXref.set(p.id, `@I${idx + 1}@`);
  });

  // Index des rôles de filiation par enfant → parent
  const parentRolesByChild = new Map<number, Map<number, FiliationRole>>();
  for (const fil of filiations) {
    if (!personById.has(fil.parentId) || !personById.has(fil.childId)) continue;
    let parentsMap = parentRolesByChild.get(fil.childId);
    if (!parentsMap) {
      parentsMap = new Map<number, FiliationRole>();
      parentRolesByChild.set(fil.childId, parentsMap);
    }
    parentsMap.set(fil.parentId, fil.role);
  }

  // Construction préalable des FAM afin de pouvoir émettre 1 FAMC sous chaque INDI
  const exportedFams: ExportedFam[] = [];
  const coveredFiliations = new Set<string>();
  let nextFamNumber = 1;

  for (const union of unions) {
    const partners = union.personIds
      .map((pid) => personById.get(pid))
      .filter((p): p is Person => p !== undefined);
    if (partners.length === 0) continue;

    let husb: Person | undefined = partners.find((p) => p.gender === "M");
    let wife: Person | undefined = partners.find((p) => p.gender === "F");
    if (!husb && !wife && partners.length >= 2) {
      husb = partners[0];
      wife = partners[1];
    } else if (!husb && partners.length >= 1) {
      husb = partners.find((p) => p !== wife);
    } else if (!wife && partners.length >= 1) {
      wife = partners.find((p) => p !== husb);
    }

    const partnerIds = partners.map((p) => p.id);
    const children: number[] = [];
    for (const [childId, parentsMap] of parentRolesByChild.entries()) {
      const allPartnersAreParents = partnerIds.every((pid) => parentsMap.has(pid));
      if (!allPartnersAreParents) continue;
      const hasUncoveredLink = partnerIds.some((pid) => !coveredFiliations.has(`${pid}:${childId}`));
      if (!hasUncoveredLink) continue;
      children.push(childId);
      for (const pid of partnerIds) coveredFiliations.add(`${pid}:${childId}`);
    }

    exportedFams.push({
      xref: `@F${nextFamNumber++}@`,
      husb,
      wife,
      union: {
        id: union.id,
        type: union.type,
        startDate: union.startDate,
        place: union.place,
      },
      children,
    });
  }

  // FAM monoparentales synthétiques pour les filiations non couvertes par une union
  const uncoveredByParent = new Map<number, number[]>();
  for (const fil of filiations) {
    if (!personById.has(fil.parentId) || !personById.has(fil.childId)) continue;
    const key = `${fil.parentId}:${fil.childId}`;
    if (coveredFiliations.has(key)) continue;
    coveredFiliations.add(key);
    const list = uncoveredByParent.get(fil.parentId) ?? [];
    list.push(fil.childId);
    uncoveredByParent.set(fil.parentId, list);
  }
  for (const [parentId, childIds] of uncoveredByParent.entries()) {
    const parent = personById.get(parentId);
    if (!parent) continue;
    exportedFams.push({
      xref: `@F${nextFamNumber++}@`,
      husb: parent.gender === "F" ? undefined : parent,
      wife: parent.gender === "F" ? parent : undefined,
      union: null,
      children: childIds,
    });
  }

  // Index des FAMC par enfant
  const famcByChildId = new Map<number, Array<{ famXref: string; uniformRole: FiliationRole | null }>>();
  for (const fam of exportedFams) {
    for (const childId of fam.children) {
      const parentsMap = parentRolesByChild.get(childId);
      const husbRole = fam.husb ? parentsMap?.get(fam.husb.id) : undefined;
      const wifeRole = fam.wife ? parentsMap?.get(fam.wife.id) : undefined;
      const distinct = Boolean(husbRole && wifeRole && husbRole !== wifeRole);
      const uniformRole = distinct ? null : (husbRole ?? wifeRole ?? "biologique");
      const list = famcByChildId.get(childId) ?? [];
      list.push({ famXref: fam.xref, uniformRole });
      famcByChildId.set(childId, list);
    }
  }

  // Index des faits biographiques & descriptions d'union
  const facts = projectFamilyFacts(persons, unions, events);
  const birthInfoByPersonId = new Map<number, { place: string | null; description: string | null }>();
  const deathInfoByPersonId = new Map<number, { place: string | null; description: string | null }>();
  const individualEventsByPersonId = new Map<
    number,
    Array<{
      type: "résidence" | "libre";
      label: string | null;
      date: string | null;
      place: string | null;
      description: string | null;
    }>
  >();
  for (const p of persons) individualEventsByPersonId.set(p.id, []);

  for (const fact of facts) {
    const personId = fact.personIds[0];
    if (fact.category === "naissance") {
      const prev = birthInfoByPersonId.get(personId);
      birthInfoByPersonId.set(personId, {
        place: prev?.place ?? fact.place ?? null,
        description: prev?.description ?? fact.description ?? null,
      });
    } else if (fact.category === "décès") {
      const prev = deathInfoByPersonId.get(personId);
      deathInfoByPersonId.set(personId, {
        place: prev?.place ?? fact.place ?? null,
        description: prev?.description ?? fact.description ?? null,
      });
    } else if (fact.category === "résidence" || fact.category === "libre") {
      const list = individualEventsByPersonId.get(personId) ?? [];
      list.push({
        type: fact.category,
        label: fact.label,
        date: fact.date,
        place: fact.place,
        description: fact.description,
      });
      individualEventsByPersonId.set(personId, list);
    }
  }

  const unionDescriptionById = new Map<number, string>();
  for (const ev of events) {
    if (ev.unionId != null && ev.description && !unionDescriptionById.has(ev.unionId)) {
      unionDescriptionById.set(ev.unionId, ev.description);
    }
  }

  // ─── HEAD ─────────────────────────────────────────────────────────────────
  const lines: string[] = [
    "0 HEAD",
    "1 GEDC",
    "2 VERS 5.5.1",
    "1 CHAR UTF-8",
  ];

  // ─── Individus ────────────────────────────────────────────────────────────
  for (const p of persons) {
    const xref = idToXref.get(p.id)!;
    const anonymize = livingMode === "anonymize" && livingPersonIds.has(p.id);
    lines.push(`0 ${xref} INDI`);

    if (anonymize) {
      lines.push("1 NAME Personne /VIVANTE/");
    } else {
      const safeFirst = sanitizeNamePart(p.firstName);
      const safeLast = sanitizeNamePart(p.lastName);
      lines.push(`1 NAME ${safeFirst} /${safeLast}/`);
      if (p.birthName) {
        lines.push(`1 NAME ${safeFirst} /${sanitizeNamePart(p.birthName)}/`);
        lines.push("2 TYPE birth");
      }
      if (p.gender) {
        const safeSex = sanitizeSingleLine(p.gender);
        if (safeSex) lines.push(`1 SEX ${safeSex}`);
      }

      const birthInfo = birthInfoByPersonId.get(p.id);
      const birthDateAndNote = extractApproximateDateAndNote(p.birthDate, birthInfo?.description ?? null);
      const birthPlace = birthInfo?.place ? sanitizeSingleLine(birthInfo.place) : null;
      if (birthDateAndNote.gedcomDate || birthPlace || birthDateAndNote.remainingNote) {
        lines.push("1 BIRT");
        if (birthDateAndNote.gedcomDate) lines.push(`2 DATE ${sanitizeSingleLine(birthDateAndNote.gedcomDate)}`);
        if (birthPlace) lines.push(`2 PLAC ${birthPlace}`);
        if (birthDateAndNote.remainingNote) appendNoteLines(lines, 2, birthDateAndNote.remainingNote);
      }

      const deathInfo = deathInfoByPersonId.get(p.id);
      const deathDateAndNote = extractApproximateDateAndNote(p.deathDate, deathInfo?.description ?? null);
      const deathPlace = deathInfo?.place ? sanitizeSingleLine(deathInfo.place) : null;
      if (deathDateAndNote.gedcomDate || deathPlace || deathDateAndNote.remainingNote) {
        lines.push("1 DEAT");
        if (deathDateAndNote.gedcomDate) lines.push(`2 DATE ${sanitizeSingleLine(deathDateAndNote.gedcomDate)}`);
        if (deathPlace) lines.push(`2 PLAC ${deathPlace}`);
        if (deathDateAndNote.remainingNote) appendNoteLines(lines, 2, deathDateAndNote.remainingNote);
      } else if (p.livingStatus === "deceased") {
        lines.push("1 DEAT Y");
      }

      for (const freeEv of individualEventsByPersonId.get(p.id) ?? []) {
        lines.push(freeEv.type === "résidence" ? "1 RESI" : "1 EVEN");
        if (freeEv.type === "libre" && freeEv.label) {
          const safeLabel = sanitizeSingleLine(freeEv.label);
          if (safeLabel) lines.push(`2 TYPE ${safeLabel}`);
        }
        const evDateAndNote = extractApproximateDateAndNote(freeEv.date, freeEv.description);
        if (evDateAndNote.gedcomDate) lines.push(`2 DATE ${sanitizeSingleLine(evDateAndNote.gedcomDate)}`);
        if (freeEv.place) {
          const safePlace = sanitizeSingleLine(freeEv.place);
          if (safePlace) lines.push(`2 PLAC ${safePlace}`);
        }
        if (evDateAndNote.remainingNote) appendNoteLines(lines, 2, evDateAndNote.remainingNote);
      }
    }

    for (const famc of famcByChildId.get(p.id) ?? []) {
      lines.push(`1 FAMC ${famc.famXref}`);
      if (famc.uniformRole && famc.uniformRole !== "biologique") {
        lines.push(`2 PEDI ${roleToGedcomPedi(famc.uniformRole)}`);
      }
    }
  }

  // ─── Familles ─────────────────────────────────────────────────────────────
  for (const fam of exportedFams) {
    lines.push(`0 ${fam.xref} FAM`);
    if (fam.husb) {
      const xref = idToXref.get(fam.husb.id);
      if (xref) lines.push(`1 HUSB ${xref}`);
    }
    if (fam.wife) {
      const xref = idToXref.get(fam.wife.id);
      if (xref) lines.push(`1 WIFE ${xref}`);
    }

    if (fam.union) {
      const hasLivingPartner =
        (fam.husb !== undefined && livingPersonIds.has(fam.husb.id))
        || (fam.wife !== undefined && livingPersonIds.has(fam.wife.id));
      const suppressUnionDetails = livingMode === "anonymize" && hasLivingPartner;
      const unionDesc = suppressUnionDetails ? null : (unionDescriptionById.get(fam.union.id) ?? null);
      const unionDateAndNote = suppressUnionDetails
        ? { gedcomDate: null, remainingNote: null }
        : extractApproximateDateAndNote(fam.union.startDate, unionDesc);
      const unionPlace = suppressUnionDetails || !fam.union.place
        ? null
        : sanitizeSingleLine(fam.union.place);

      if (fam.union.type === "mariage") {
        lines.push("1 MARR");
      } else {
        lines.push("1 EVEN");
        lines.push(`2 TYPE ${fam.union.type === "pacs" ? "PACS" : "UNION LIBRE"}`);
      }
      if (unionDateAndNote.gedcomDate) lines.push(`2 DATE ${sanitizeSingleLine(unionDateAndNote.gedcomDate)}`);
      if (unionPlace) lines.push(`2 PLAC ${unionPlace}`);
      if (unionDateAndNote.remainingNote) appendNoteLines(lines, 2, unionDateAndNote.remainingNote);
    }

    for (const childId of fam.children) {
      const childXref = idToXref.get(childId);
      if (!childXref) continue;
      lines.push(`1 CHIL ${childXref}`);
      const parentsMap = parentRolesByChild.get(childId);
      const husbRole = fam.husb ? parentsMap?.get(fam.husb.id) : undefined;
      const wifeRole = fam.wife ? parentsMap?.get(fam.wife.id) : undefined;
      if (husbRole && wifeRole && husbRole !== wifeRole) {
        lines.push(`2 _HUSB_PEDI ${roleToGedcomPedi(husbRole)}`);
        lines.push(`2 _WIFE_PEDI ${roleToGedcomPedi(wifeRole)}`);
      } else {
        const uniformRole = husbRole ?? wifeRole ?? "biologique";
        if (uniformRole !== "biologique") {
          lines.push(`2 PEDI ${roleToGedcomPedi(uniformRole)}`);
        }
      }
    }
  }

  // ─── TRLR ─────────────────────────────────────────────────────────────────
  lines.push("0 TRLR");

  return `${lines.join("\n")}\n`;
}
