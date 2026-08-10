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
 * touches it. `OFFERING_OVERRIDES` below layers the one domain-knowledge assumption
 * (CSCI 313 fall-only) on top of the parsed courses' catalog-derived offering data.
 */
import parsedCourses from '../../assets/data/ndsu-cs-bs.courses.parsed.json';
import programSeed from '../../assets/data/ndsu-cs-bs.program.json';
import type { Course, Offering, Program } from '../engine/types';
import type { SchoolDataset } from './school-dataset';
import { NDSU_CS_BS_DEFAULT_PRESET_ID, NDSU_CS_BS_PRESETS } from './ndsu-cs-bs.presets';

/** Real catalog provenance per docs/10-offering-strategy.md — everything else defaults. */
const OFFERING_OVERRIDES: Record<string, Offering> = {
  // Not in the catalog page's explicit text (the parsed dataset's offering.terms for this course is
  // still the DEFAULT_ASSUMED placeholder — offerings aren't the parser's job), but it's the
  // project's own flagship example throughout docs/00-brief.md, docs/03-risk-model.md, and
  // docs/06-ui-spec.md's mockup ("blocks 5 · fall only"). Recorded as a domain-knowledge
  // assumption, not a verified catalog fact.
  'CSCI 313': { terms: ['FALL'], source: 'STUDENT_REPORTED', confidence: 'MEDIUM', note: 'typically offered fall only' },
};

function applyOfferingOverrides(courses: Course[]): Course[] {
  return courses.map((course) => {
    const override = OFFERING_OVERRIDES[course.id];
    return override ? { ...course, offering: override } : course;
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

export const NDSU_CS_BS_COURSES: Course[] = applyOfferingOverrides([
  ...(parsedCourses as unknown as Course[]),
  ...MANUAL_STUB_COURSES,
]);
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
