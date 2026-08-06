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

export const NDSU_CS_BS_COURSES: Course[] = applyOfferingOverrides(parsedCourses as unknown as Course[]);
export const NDSU_CS_BS_PROGRAM: Program = programSeed as unknown as Program;
