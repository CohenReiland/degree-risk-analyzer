/**
 * Runtime course/program data for the CS B.S. UI.
 *
 * Prereq/coreq ReqNode trees come from scripts/parse-prereqs.ts's committed output
 * (ndsu-cs-bs.courses.parsed.json) — the offline Claude parser described in
 * docs/04-parser-spec.md. That output was verified to exactly match the hand-transcribed ground
 * truth in engine/testing/ndsu-fixture.ts (49/49 non-null prereq/coreq trees identical) before
 * being wired in here.
 *
 * Term offering data is a separate concern (docs/10-offering-strategy.md) — the parser never
 * touches it. `OFFERING_OVERRIDES` below layers student-reported term data on top of the parsed
 * courses' catalog-derived offering data, and `PREREQ_OVERRIDES` does the same for prereq edges the
 * catalog page never stated. Both are reported, not catalog-verified — see their own comments.
 */
import parsedCourses from '../../assets/data/ndsu-cs-bs.courses.parsed.json';
import programSeed from '../../assets/data/ndsu-cs-bs.program.json';
import type { Course, Offering, Program, ReqNode } from '../engine/types';
import type { SchoolDataset } from './school-dataset';
import { NDSU_CS_BS_DEFAULT_PRESET_ID, NDSU_CS_BS_PRESETS } from './ndsu-cs-bs.presets';

const REPORTED = { source: 'STUDENT_REPORTED', confidence: 'MEDIUM' } as const;
const BOTH_TERMS: Offering = { terms: ['FALL', 'SPRING'], ...REPORTED, note: 'offered every semester' };
const FALL_ONLY: Offering = { terms: ['FALL'], ...REPORTED, note: 'offered fall only' };
const SPRING_ONLY: Offering = { terms: ['SPRING'], ...REPORTED, note: 'offered spring only' };

/**
 * Offering data reported by a current NDSU CS student, layered on top of the parsed catalog's
 * placeholders (offerings aren't the parser's job — see docs/10-offering-strategy.md, which
 * explicitly invites exactly this kind of STUDENT_REPORTED/MEDIUM upgrade over DEFAULT_ASSUMED/LOW).
 *
 * Two courses are deliberately absent because the catalog itself states their terms and already
 * carries CATALOG_EXPLICIT/HIGH in the parsed data — CSCI 445 (spring only, the final-spring
 * capstone) and CSCI 489 (fall only). Overriding those would *downgrade* their provenance.
 *
 * Courses nobody could confirm (CSCI 305/312/359/425/455/477) are intentionally left at
 * DEFAULT_ASSUMED/LOW rather than guessed — a visible assumption beats an invented fact.
 *
 * Note CSCI 313 is here as both-terms: it used to carry a fall-only override as the project's
 * flagship bottleneck example, but that was an unverified assumption and the real answer is that it
 * runs every semester. The genuine NDSU bottleneck is the STAT 367 -> STAT 368 pair below.
 */
const OFFERING_OVERRIDES: Record<string, Offering> = {
  'CSCI 160': BOTH_TERMS,
  'CSCI 161': BOTH_TERMS,
  'CSCI 213': BOTH_TERMS,
  'CSCI 222': BOTH_TERMS,
  'CSCI 313': BOTH_TERMS,
  'CSCI 336': BOTH_TERMS,
  'CSCI 366': BOTH_TERMS,
  'CSCI 372': BOTH_TERMS,
  'CSCI 374': BOTH_TERMS,
  'CSCI 467': BOTH_TERMS,
  'CSCI 474': BOTH_TERMS,
  'MATH 129': BOTH_TERMS,
  'MATH 165': BOTH_TERMS,
  'MATH 166': BOTH_TERMS,
  // The real scarcity pair: probability runs fall, statistics runs spring and needs probability
  // first (see PREREQ_OVERRIDES), so missing either one costs a full year rather than a semester.
  'STAT 367': FALL_ONLY,
  'STAT 368': SPRING_ONLY,
};

/**
 * Prereq edges the catalog page never gave the parser enough to extract (`prereqRaw` is null for
 * both of these — it isn't a parser miss, the source pages for these subjects didn't carry a
 * scrapeable "Prereq:" line).
 *
 * STAT 368 -> STAT 367 was reported by a current NDSU CS student, not catalog-verified. STAT 367 ->
 * MATH 166 is catalog-verified directly (catalog.ndsu.edu's STAT course descriptions page lists
 * "Prereq: MATH 166." for STAT 367 as of 2026) — Calculus II gates Probability, one step before the
 * already-modeled Probability-gates-Statistics pair, so missing/failing MATH 166 costs the same kind
 * of full-year slip as the STAT 367/368 pair does. Kept as a separate layer rather than edited into
 * ndsu-cs-bs.courses.parsed.json so the committed parser output stays a faithful record of what the
 * parser actually produced, and so ndsu-cs-bs.dataset.spec.ts's diff against
 * engine/testing/ndsu-fixture.ts keeps meaning what it says.
 */
const PREREQ_OVERRIDES: Record<string, ReqNode> = {
  'STAT 367': { kind: 'COURSE', course: 'MATH 166' },
  'STAT 368': { kind: 'COURSE', course: 'STAT 367' },
};

function applyOfferingOverrides(courses: Course[]): Course[] {
  return courses.map((course) => {
    const override = OFFERING_OVERRIDES[course.id];
    return override ? { ...course, offering: override } : course;
  });
}

function applyPrereqOverrides(courses: Course[]): Course[] {
  return courses.map((course) => {
    const override = PREREQ_OVERRIDES[course.id];
    return override ? { ...course, prereq: override } : course;
  });
}

/**
 * CSCI 227's corequisite ("MATH 103 or MATH 107") points outside the CSCI-scoped catalog scrape
 * scripts/parse-prereqs.ts never sees these subjects, so unlike other external references
 * (ECE 275, ME 213 — present in the parsed JSON as stubs) they never got backfilled into the
 * committed dataset at all. Without a real Course entry, the course picker can never surface them,
 * so a student can never mark either as complete and CSCI 227's coreq is permanently unsatisfiable
 * — see the pruneToRequired coreq fix in engine/graph.ts, which is the other half of this fix.
 */
const MANUAL_STUB_COURSES: Course[] = [
  {
    id: 'MATH 103',
    subject: 'MATH',
    number: '103',
    title: '(external reference)',
    credits: 3,
    prereq: null,
    coreq: null,
    prereqRaw: null,
    coreqRaw: null,
    offering: { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' },
    flags: ['STUB'],
  },
  {
    id: 'MATH 107',
    subject: 'MATH',
    number: '107',
    title: '(external reference)',
    credits: 3,
    prereq: null,
    coreq: null,
    prereqRaw: null,
    coreqRaw: null,
    offering: { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' },
    flags: ['STUB'],
  },
];

export const NDSU_CS_BS_COURSES: Course[] = applyPrereqOverrides(
  applyOfferingOverrides([...(parsedCourses as unknown as Course[]), ...MANUAL_STUB_COURSES]),
);
export const NDSU_CS_BS_PROGRAM: Program = programSeed as unknown as Program;

export const NDSU_CS_BS_DATASET: SchoolDataset = {
  id: 'ndsu-cs-bs',
  label: 'NDSU Computer Science',
  institution: NDSU_CS_BS_PROGRAM.institution,
  courses: NDSU_CS_BS_COURSES,
  program: NDSU_CS_BS_PROGRAM,
  presets: NDSU_CS_BS_PRESETS,
  defaultPresetId: NDSU_CS_BS_DEFAULT_PRESET_ID,
  origin: 'BUILT_IN',
};
