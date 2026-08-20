/**
 * The three demo preset students, in the SchoolDataset-shaped SchoolPreset[] form (see
 * school-dataset.ts). Previously split across preset-students.ts
 * (PRESET_STUDENTS/PRESET_CUSTOM_COURSES/PRESET_ENTRY_TERMS) and a duplicated label/description
 * array in components/preset-students/preset-students.ts — merged here so a school's presets are a
 * single self-contained list instead of three parallel global maps.
 *
 * Rebuilt against real NDSU CS data reported by a current student (see ndsu-cs-bs.dataset.ts's
 * OFFERING_OVERRIDES/PREREQ_OVERRIDES) rather than derived from the design doc alone: each preset's
 * completed-course list, entryTerm, and gen-ed credit total now land at a plausible 13-16
 * credits/semester across its own history, and 'junior-failed-gate' is built around the real
 * bottleneck (STAT 367 -> STAT 368) instead of the old unverified CSCI-313-is-fall-only assumption.
 *
 * Each preset also hand-places every completed/custom course into a specific historical term via
 * completedPlacements, rather than leaving it to PlannerStore.generateSchedule()'s generic
 * backward-fill (historical-fill.ts). That heuristic packs strictly by prereq depth with no
 * spread-evenly balancing, so it front-loads every zero-prereq item — including every gen-ed
 * card — into the earliest terms it can fit them, then exhausts all of them before higher-depth
 * major courses ever get a turn. The result: gen-ed bunched into 1-2 terms instead of spread
 * across the history, and no guarantee CSCI 160 lands before CSCI 161. Explicit placement here
 * follows the real semester cadence from a current student's own transcript/plan instead (Calc
 * I + CSCI I together first fall, Calc II + CSCI II the next spring, etc.).
 */
import type { CourseId, CustomCourse, TermRef } from '../engine/types';
import type { SchoolPreset } from './school-dataset';

const START_TERM = { year: 2026, term: 'FALL' } as const;

const BASE = {
  inProgress: [] as string[],
  trackId: 'standard',
  startTerm: START_TERM,
  willTakeSummer: false,
};

function t(year: number, term: 'FALL' | 'SPRING'): TermRef {
  return { year, term };
}

interface TermGroup {
  term: TermRef;
  courses: CourseId[];
}

function placeCourses(groups: TermGroup[]): Array<[CourseId, TermRef]> {
  return groups.flatMap(({ term, courses }) => courses.map((id): [CourseId, TermRef] => [id, term]));
}

interface GenEdGroup {
  term: TermRef;
  /** Individual card sizes (1-4 credits, like real gen-ed courses) landing in this term. */
  sizes: number[];
}

/** Builds class-sized gen-ed cards (not one oversized aggregate — see the module docblock) spread
 *  across specific terms, rather than left for the generic backfill to bunch up. */
function genEdCards(presetId: string, groups: GenEdGroup[]): {
  customCourses: CustomCourse[];
  placements: Array<[CourseId, TermRef]>;
} {
  const customCourses: CustomCourse[] = [];
  const placements: Array<[CourseId, TermRef]> = [];
  let n = 0;
  for (const group of groups) {
    for (const credits of group.sizes) {
      n++;
      const id = `PRESET-GENED-${presetId}-${n}`;
      customCourses.push({ id, credits });
      placements.push([id, group.term]);
    }
  }
  return { customCourses, placements };
}

const SOPHOMORE_MAJORS: TermGroup[] = [
  { term: t(2025, 'FALL'), courses: ['CSCI 160', 'MATH 165'] },
  { term: t(2026, 'SPRING'), courses: ['CSCI 161', 'MATH 166'] },
];
const SOPHOMORE_GENED = genEdCards('sophomore-on-track', [
  { term: t(2025, 'FALL'), sizes: [3, 3] },
  { term: t(2026, 'SPRING'), sizes: [3, 3] },
]);
// The rest of the "happy path" story: every remaining required course through graduation, pinned to
// the exact term a real on-track sophomore reported taking it — unlike the other two presets, this
// one is meant to read as a fully mapped-out plan with no open questions, not a partial history plus
// scheduler guesswork.
const SOPHOMORE_FUTURE_MAJORS: TermGroup[] = [
  { term: t(2026, 'FALL'), courses: ['MATH 129', 'CSCI 213'] },
  { term: t(2027, 'SPRING'), courses: ['CSCI 222', 'CSCI 372'] },
  { term: t(2027, 'FALL'), courses: ['STAT 367', 'CSCI 366', 'CSCI 313'] },
  { term: t(2028, 'SPRING'), courses: ['STAT 368', 'CSCI 336', 'CSCI 374'] },
  { term: t(2028, 'FALL'), courses: ['CSCI 489', 'CSCI 474'] },
  { term: t(2029, 'SPRING'), courses: ['CSCI 445', 'CSCI 455', 'CSCI 467'] },
];
// The other 27 credits of the 39-credit gen-ed requirement, pinned alongside the majors above rather
// than left for generateSchedule() to place — same reasoning as SOPHOMORE_FUTURE_MAJORS.
const SOPHOMORE_GENED_REMAINING = genEdCards('sophomore-on-track-remaining', [
  { term: t(2026, 'FALL'), sizes: [3, 3] },
  { term: t(2027, 'SPRING'), sizes: [3, 3] },
  { term: t(2027, 'FALL'), sizes: [3] },
  { term: t(2028, 'SPRING'), sizes: [3] },
  { term: t(2028, 'FALL'), sizes: [3, 3] },
  { term: t(2029, 'SPRING'), sizes: [3] },
]);

const JUNIOR_MAJORS: TermGroup[] = [
  { term: t(2023, 'FALL'), courses: ['CSCI 160', 'MATH 165'] },
  { term: t(2024, 'SPRING'), courses: ['CSCI 161', 'MATH 166'] },
  { term: t(2024, 'FALL'), courses: ['MATH 129', 'CSCI 213'] },
  { term: t(2025, 'SPRING'), courses: ['CSCI 222', 'CSCI 372'] },
  { term: t(2025, 'FALL'), courses: ['CSCI 313', 'CSCI 366'] },
  { term: t(2026, 'SPRING'), courses: ['CSCI 336', 'CSCI 305'] },
];
const JUNIOR_GENED = genEdCards('junior-failed-gate', [
  { term: t(2023, 'FALL'), sizes: [3, 2, 2] },
  { term: t(2024, 'SPRING'), sizes: [3, 3] },
  { term: t(2024, 'FALL'), sizes: [3, 3] },
  { term: t(2025, 'SPRING'), sizes: [4, 3] },
  { term: t(2025, 'FALL'), sizes: [4, 3] },
  { term: t(2026, 'SPRING'), sizes: [3, 3] },
]);

// Out-of-order transfer credit: the math sequence (even linear algebra) done a full year before the
// CS core even starts — CSCI 160 doesn't land until Spring 2025 — then a recorded gap semester
// (Spring 2026, nothing completed) right before "Now". That ordering, not a missing course, is the
// "hidden fragility" this preset is built around.
const TRANSFER_MAJORS: TermGroup[] = [
  { term: t(2024, 'SPRING'), courses: ['MATH 129', 'MATH 165'] },
  { term: t(2024, 'FALL'), courses: ['MATH 166'] },
  { term: t(2025, 'SPRING'), courses: ['CSCI 160'] },
  { term: t(2025, 'FALL'), courses: ['CSCI 222', 'STAT 367'] },
];
const TRANSFER_GENED = genEdCards('transfer-junior-standing', [
  { term: t(2024, 'SPRING'), sizes: [3, 2, 3] },
  { term: t(2024, 'FALL'), sizes: [3, 3, 3, 3] },
  { term: t(2025, 'SPRING'), sizes: [4, 3, 3] },
  { term: t(2025, 'FALL'), sizes: [3, 2, 4] },
]);
// Every remaining required course through graduation, pinned to its own exact term — same reasoning
// as SOPHOMORE_FUTURE_MAJORS: this preset is meant to read as a fully mapped-out plan, not a partial
// history plus scheduler guesswork. CSCI 404 is a deliberate, real pick for part of the program's
// 9-credit "CS Electives" requirement rather than leaving it to the scheduler's own choice of filler.
const TRANSFER_FUTURE_MAJORS: TermGroup[] = [
  { term: t(2026, 'FALL'), courses: ['CSCI 161', 'CSCI 374', 'CSCI 336'] },
  // CSCI 366 needs CSCI 161 completed first (catalog: "Prereq: CSCI 161.", no concurrent-enrollment
  // allowance) — held one term back from CSCI 161 itself rather than pinned alongside it, which the
  // scheduler would flag as an unmet prerequisite chain.
  { term: t(2027, 'SPRING'), courses: ['CSCI 213', 'CSCI 372', 'STAT 368', 'CSCI 366'] },
  { term: t(2027, 'FALL'), courses: ['CSCI 474', 'CSCI 489', 'CSCI 313', 'CSCI 404'] },
  { term: t(2028, 'SPRING'), courses: ['CSCI 445', 'CSCI 467', 'CSCI 455', 'CSCI 428'] },
];
const TRANSFER_GENED_REMAINING = genEdCards('transfer-junior-standing-remaining', [
  { term: t(2026, 'FALL'), sizes: [3] },
]);

export const NDSU_CS_BS_PRESETS: SchoolPreset[] = [
  {
    id: 'sophomore-on-track',
    label: 'Sophomore, First Year Done',
    description: 'Low risk. The happy path.',
    state: {
      ...BASE,
      maxCreditsPerTerm: 16,
      // First-year sequence only: CSCI 160/161 and Calc I/II, 16 credits total across 2 completed
      // terms (~16/term) — a real freshman-year courseload, not a bucket of "sophomore-sounding"
      // courses picked without regard to actual sequence.
      completed: [
        'CSCI 160', 'CSCI 161', 'MATH 165', 'MATH 166',
        ...SOPHOMORE_GENED.customCourses.map((c) => c.id),
      ],
    },
    // 4 class-sized completed cards (3+3 and 3+3) so each of the 2 completed terms lands at 14
    // credits alongside the 8 credits of major coursework — a real freshman courseload, not a
    // 16-credit-cap blob. Every remaining course through graduation (SOPHOMORE_FUTURE_MAJORS/
    // SOPHOMORE_GENED_REMAINING) is pinned to its own exact term below rather than left for
    // generateSchedule()'s greedy fill — this preset is meant to read as a fully mapped-out 4-year
    // plan, not a partial history plus scheduler guesswork like the other two.
    customCourses: [...SOPHOMORE_GENED.customCourses, ...SOPHOMORE_GENED_REMAINING.customCourses],
    completedPlacements: [...placeCourses(SOPHOMORE_MAJORS), ...SOPHOMORE_GENED.placements],
    // The program's "CS Electives" requirement (9 credits from any CSCI 300-499 course, see
    // ndsu-cs-bs.program.json) isn't satisfied by anything in SOPHOMORE_FUTURE_MAJORS until Fall
    // 2027 (once CSCI 372/366/313 add up to 9). Until then the forward scheduler fills the spare
    // credit-cap room in Fall 2026 and Spring 2027 with a real, eligible elective of its own choosing
    // (CSCI 305 and CSCI 403 respectively) — not fabricated filler, a genuine unmet requirement being
    // satisfied — so those two terms land at 15/16 rather than a hand-picked 12/16.
    pinnedTerms: [...placeCourses(SOPHOMORE_FUTURE_MAJORS), ...SOPHOMORE_GENED_REMAINING.placements],
    entryTerm: { year: 2025, term: 'FALL' },
  },
  {
    id: 'junior-failed-gate',
    label: 'Junior Held Up by a Stats Course',
    description: 'One missed prerequisite costs a full year. See what that actually costs.',
    state: {
      ...BASE,
      maxCreditsPerTerm: 15,
      // Core sequence through CSCI 372 plus the CSCI 305 elective, deliberately missing the real
      // NDSU bottleneck: STAT 367 (fall only) gates STAT 368 (spring only, requires 367) — missing
      // or failing 367 doesn't cost a semester, it costs a full year, since the next fall offering
      // of 367 pushes 368 a full year out too. Also missing CSCI 374/467/474/425/477/445/455/489,
      // which are either not yet reached or unreachable without the stats pair clearing the way —
      // a deliberately lighter courseload (40 major credits across 6 completed terms) than a full
      // 15/term pace, gen-ed padding each term out to the credit cap instead.
      completed: [
        'CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'CSCI 313', 'CSCI 336', 'CSCI 366', 'CSCI 372',
        'MATH 129', 'MATH 165', 'MATH 166', 'CSCI 305',
        ...JUNIOR_GENED.customCourses.map((c) => c.id),
      ],
    },
    // 13 class-sized cards (39 credits total — the full gen-ed requirement) spread across all 6
    // completed terms so each one pads out to the credit cap alongside the (lighter) major load.
    customCourses: JUNIOR_GENED.customCourses,
    completedPlacements: [...placeCourses(JUNIOR_MAJORS), ...JUNIOR_GENED.placements],
    // Left to the greedy forward scheduler, CSCI 467 (no downstream dependents left to schedule)
    // cram-fills the first future term to exactly its 15-credit cap alongside 374/367/455/489,
    // leaving the final term a lopsided 9 credits. Pinning it to the final term instead balances
    // both remaining terms to 12 credits each — same 2-term finish, just spread evenly like every
    // completed term already is.
    pinnedTerms: [['CSCI 467', t(2027, 'SPRING')]],
    entryTerm: { year: 2023, term: 'FALL' },
  },
  {
    id: 'transfer-junior-standing',
    label: 'Transfer, Junior Standing',
    description: 'Scattered credits, missing early core. Hidden fragility.',
    state: {
      ...BASE,
      maxCreditsPerTerm: 16,
      // Math sequence done well ahead of the CS core, then CSCI 161/213 still not reached despite
      // being three semesters in — out-of-order credit that reads fine on paper but leaves real
      // prerequisite gaps. A recorded gap semester (Spring 2026) right before "Now" too.
      completed: [
        'MATH 129', 'MATH 165', 'MATH 166', 'CSCI 160', 'CSCI 222', 'STAT 367',
        ...TRANSFER_GENED.customCourses.map((c) => c.id),
      ],
    },
    // 13 class-sized cards (39 credits total — the full gen-ed requirement, all already banked, same
    // as junior-failed-gate) spread across the 4 completed terms. Every remaining course through
    // graduation (TRANSFER_FUTURE_MAJORS/TRANSFER_GENED_REMAINING) is pinned to its own exact term
    // below rather than left for generateSchedule()'s greedy fill.
    customCourses: [...TRANSFER_GENED.customCourses, ...TRANSFER_GENED_REMAINING.customCourses],
    completedPlacements: [...placeCourses(TRANSFER_MAJORS), ...TRANSFER_GENED.placements],
    // Same "CS Electives" gap as sophomore-on-track: nothing pinned above satisfies the program's
    // 9-credit pool on its own, so the forward scheduler fills spare credit-cap room with a real,
    // eligible elective of its own choosing rather than leaving it blank. CSCI 428 is pinned explicitly
    // to Spring 2028 in TRANSFER_FUTURE_MAJORS above (rather than left to the scheduler) so it doesn't
    // land wherever the greedy fill happens to find headroom first; the Fall 2026 gen-ed card explicitly
    // pinned there absorbs the credit-cap room CSCI 428 used to fill, leaving Fall 2026 exactly enough
    // spare room for one scheduler-chosen elective (CSCI 425) to land at 16/16.
    pinnedTerms: [...placeCourses(TRANSFER_FUTURE_MAJORS), ...TRANSFER_GENED_REMAINING.placements],
    // The math-first, CS-later story needs the extra lead time — Generate Schedule's backward-fill
    // will expand entryTerm further back still if anything doesn't fit before startTerm.
    entryTerm: { year: 2024, term: 'SPRING' },
  },
];

export const NDSU_CS_BS_DEFAULT_PRESET_ID = 'junior-failed-gate';
