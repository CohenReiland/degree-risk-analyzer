/**
 * Deterministic validation gate for Stage 4's auto-parser (program-prompt.ts / api/parse-program.ts),
 * the Program-shaped counterpart to validate.ts's ReqNode checks. Stronger than the prereq
 * validator can be, since by Stage 4 the full course catalog is already known (from Stage 0 +
 * Stage 2) — every referenced course id gets cross-checked against it, not just checked for
 * internal consistency.
 *
 * Per the plan (docs/11-catalog-ingestion-spec.md): there's no per-field flag vocabulary for a
 * Program the way courses have PREREQ_UNPARSED/PREREQ_AMBIGUOUS/STUB, so "trust unless flagged"
 * doesn't apply here — a Program either passes every check below and is shown on the review
 * screen, or it fails and the caller (catalog-import-store.ts's tryAutoDetectProgram) falls
 * through to the manual requirement picker instead.
 */
import type { CoursePool, Program, ProgramRule, Requirement, Track } from '../engine/types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isCourseIdArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every((v) => isNonEmptyString(v));
}

function isValidCoursePoolShape(value: unknown): value is CoursePool {
  if (!isPlainObject(value)) return false;
  if (value['explicit'] !== undefined && !isCourseIdArray(value['explicit'])) return false;
  if (value['pattern'] !== undefined) {
    const pattern = value['pattern'];
    if (!isPlainObject(pattern) || !isNonEmptyString(pattern['subject'])) return false;
    if (pattern['minNumber'] !== undefined && typeof pattern['minNumber'] !== 'number') return false;
    if (pattern['maxNumber'] !== undefined && typeof pattern['maxNumber'] !== 'number') return false;
    if (pattern['excludeCore'] !== undefined && typeof pattern['excludeCore'] !== 'boolean') return false;
  }
  return value['explicit'] !== undefined || value['pattern'] !== undefined;
}

export function isValidRequirementShape(value: unknown): value is Requirement {
  if (!isPlainObject(value)) return false;
  switch (value['kind']) {
    case 'COURSE':
      return isNonEmptyString(value['course']);
    case 'ONE_OF': {
      const options = value['options'];
      return (
        isNonEmptyString(value['label']) &&
        Array.isArray(options) &&
        options.length > 0 &&
        options.every((o) => isCourseIdArray(o))
      );
    }
    case 'CHOOSE_CREDITS':
      return typeof value['credits'] === 'number' && value['credits'] > 0 && isNonEmptyString(value['label']) && isValidCoursePoolShape(value['pool']);
    case 'CREDIT_BUCKET':
      return typeof value['credits'] === 'number' && value['credits'] > 0 && isNonEmptyString(value['label']);
    default:
      return false;
  }
}

function isValidProgramRuleShape(value: unknown): value is ProgramRule {
  if (!isPlainObject(value)) return false;
  const kind = value['kind'];
  if (kind !== 'MIN_GRADE' && kind !== 'MIN_UPPER_DIVISION_CREDITS' && kind !== 'MIN_GPA') return false;
  const val = value['value'];
  return typeof val === 'string' || typeof val === 'number';
}

function isValidTrackShape(value: unknown): value is Track {
  if (!isPlainObject(value)) return false;
  const requirements = value['requirements'];
  return (
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['name']) &&
    typeof value['credits'] === 'number' &&
    Array.isArray(requirements) &&
    requirements.every(isValidRequirementShape)
  );
}

/** Schema check: does `value` match the Program shape from engine/types.ts. */
export function isValidProgramShape(value: unknown): value is Program {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value['id'])) return false;
  if (!isNonEmptyString(value['institution'])) return false;
  if (!isNonEmptyString(value['name'])) return false;
  if (!isNonEmptyString(value['catalogYear'])) return false;
  if (!isNonEmptyString(value['degreeType'])) return false;
  if (typeof value['minTotalCredits'] !== 'number' || value['minTotalCredits'] <= 0) return false;

  const requirements = value['requirements'];
  if (!Array.isArray(requirements) || !requirements.every(isValidRequirementShape)) return false;

  if (value['tracks'] !== undefined) {
    const tracks = value['tracks'];
    if (!Array.isArray(tracks) || !tracks.every(isValidTrackShape)) return false;
  }
  if (value['rules'] !== undefined) {
    const rules = value['rules'];
    if (!Array.isArray(rules) || !rules.every(isValidProgramRuleShape)) return false;
  }
  return true;
}

/** All course ids a Requirement references (COURSE/ONE_OF only — CHOOSE_CREDITS/CREDIT_BUCKET
 *  reference pools or raw credit counts, not specific ids). */
function requirementCourseIds(req: Requirement): string[] {
  if (req.kind === 'COURSE') return [req.course];
  if (req.kind === 'ONE_OF') return req.options.flat();
  if (req.kind === 'CHOOSE_CREDITS' && req.pool.explicit) return req.pool.explicit;
  return [];
}

function allCourseIds(program: Program): string[] {
  const ids = program.requirements.flatMap(requirementCourseIds);
  for (const track of program.tracks ?? []) {
    ids.push(...track.requirements.flatMap(requirementCourseIds));
  }
  return ids;
}

export type ValidateProgramResult = { ok: true; program: Program } | { ok: false; reason: string };

export interface ValidateProgramOptions {
  /** Sanity bounds on minTotalCredits — real bachelor's programs cluster tightly around 120. */
  minCredits?: number;
  maxCredits?: number;
}

/**
 * Runs every deterministic check, in the order that gives the most useful failure message: schema
 * first (a malformed object can't be scanned for course ids or duplicates), then credit-range
 * sanity, then the course-id cross-reference (the strongest check Stage 4 gets, since the full
 * catalog is already known by this point), then duplicate-track ids.
 */
export function validateProgram(raw: unknown, knownCourseIds: ReadonlySet<string>, options: ValidateProgramOptions = {}): ValidateProgramResult {
  if (!isValidProgramShape(raw)) {
    return { ok: false, reason: 'schema: object does not match the Program shape' };
  }

  const minCredits = options.minCredits ?? 60;
  const maxCredits = options.maxCredits ?? 200;
  if (raw.minTotalCredits < minCredits || raw.minTotalCredits > maxCredits) {
    return { ok: false, reason: `credits: minTotalCredits ${raw.minTotalCredits} is outside the plausible ${minCredits}-${maxCredits} range` };
  }

  const unknownId = allCourseIds(raw).find((id) => !knownCourseIds.has(id));
  if (unknownId) {
    return { ok: false, reason: `unknown course: "${unknownId}" was not among the courses parsed from the catalog page` };
  }

  const trackIds = (raw.tracks ?? []).map((t) => t.id);
  const duplicateTrackId = trackIds.find((id, i) => trackIds.indexOf(id) !== i);
  if (duplicateTrackId) {
    return { ok: false, reason: `duplicate track id: "${duplicateTrackId}" is used by more than one track` };
  }

  return { ok: true, program: raw };
}
