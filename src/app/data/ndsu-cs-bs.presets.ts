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
  { term: t(2025, 'FALL'), sizes: [3, 3, 2] },
  { term: t(2026, 'SPRING'), sizes: [3, 3, 2] },
]);
// The other 23 credits of the 39-credit gen-ed requirement a real sophomore hasn't gotten to yet —
// unlike SOPHOMORE_GENED above, these aren't in state.completed or completedPlacements below, so
// PlannerStore treats them like any other zero-prereq course and generateSchedule() schedules them
// into a future term itself, same as a live user's own "Add a gen-ed card" click would.
const SOPHOMORE_GENED_REMAINING: CustomCourse[] = [4, 3, 3, 3, 3, 3, 2, 2].map((credits, i) => ({
  id: `PRESET-GENED-sophomore-on-track-remaining-${i + 1}`,
  credits,
}));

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

const TRANSFER_MAJORS: TermGroup[] = [
  { term: t(2024, 'FALL'), courses: ['CSCI 160', 'MATH 165'] },
  { term: t(2025, 'SPRING'), courses: ['MATH 166', 'STAT 367'] },
  { term: t(2025, 'FALL'), courses: ['CSCI 222'] },
  { term: t(2026, 'SPRING'), courses: ['CSCI 336'] },
];
const TRANSFER_GENED = genEdCards('transfer-junior-standing', [
  { term: t(2024, 'FALL'), sizes: [3, 3, 2] },
  { term: t(2025, 'SPRING'), sizes: [4, 2] },
  { term: t(2025, 'FALL'), sizes: [3, 3, 3, 4] },
  { term: t(2026, 'SPRING'), sizes: [3, 3, 3, 3] },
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
    // 6 class-sized completed cards (3+3+2 and 3+3+2) so each of the 2 completed terms tops out near
    // the 16-credit cap alongside the 8 credits of major coursework, instead of one 16-credit blob —
    // plus 8 more still-remaining cards (SOPHOMORE_GENED_REMAINING) covering the rest of the
    // 39-credit requirement, which a real "first year done" student hasn't gotten to yet and which
    // generateSchedule() below schedules into future terms on its own.
    customCourses: [...SOPHOMORE_GENED.customCourses, ...SOPHOMORE_GENED_REMAINING],
    completedPlacements: [...placeCourses(SOPHOMORE_MAJORS), ...SOPHOMORE_GENED.placements],
    // Left alone, the scheduler crams Spring 2028 entirely with gen-ed filler before it gets to STAT
    // 368 (eligible that same term, right after STAT 367 in Fall 2027), leaving no room and bumping
    // it a full year to Spring 2029 — the same real bottleneck junior-failed-gate is built around,
    // showing up by accident here. Pinning it to its actual earliest-eligible term prevents that.
    // (Unlike CSCI 467 in the other two presets, the leftover gen-ed cards here are freely
    // interchangeable filler, so nudging one away from the final term just lets an equal-priority one
    // slide into the gap — there's no single course to pin for a tidier finish, and forcing one
    // fights the scheduler rather than working with it. A lighter last term is a realistic way for a
    // plan to taper off anyway.)
    pinnedTerms: [['STAT 368', t(2028, 'SPRING')]],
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
      // Scattered credits, missing early CS core (CSCI 161/213 skipped) despite having later
      // credits — shows how out-of-order credits create hidden fragility. 21 credits of major
      // coursework across 4 completed terms — deliberately lighter than the other two presets, since
      // most of a transfer's credits came from elsewhere and this app can only model one continuous
      // on-institution history.
      completed: [
        'CSCI 160', 'CSCI 222', 'CSCI 336', 'MATH 165', 'MATH 166', 'STAT 367',
        ...TRANSFER_GENED.customCourses.map((c) => c.id),
      ],
    },
    // 13 class-sized cards (39 credits total — the full gen-ed requirement, all already banked, same
    // as junior-failed-gate) spread across the 4 completed terms.
    customCourses: TRANSFER_GENED.customCourses,
    completedPlacements: [...placeCourses(TRANSFER_MAJORS), ...TRANSFER_GENED.placements],
    // Same cram-fill artifact as junior-failed-gate, but here the greedy scheduler backfills a
    // vacated slot with the next eligible course instead of leaving it empty (unlike junior, where
    // nothing else was left eligible that early) — so a single pin isn't enough. CSCI 467 and 474
    // have no downstream dependents and were topping off Spring 2027 to the cap while Fall 2027 sat
    // 6 credits lighter; STAT 368 (its own prereq already satisfied historically) was the course the
    // scheduler promoted into the gap once those two moved, which just pushed the same imbalance one
    // term later. Pinning all three — 467/474 into Fall 2027, 368 held in Spring 2028 next to the
    // capstone it's realistically clustered with — settles Spring 2027/Fall 2027/Spring 2028 at
    // 12/12/6 instead of the original 15/9/6 (Fall 2026 is unaffected, staying at 16).
    pinnedTerms: [
      ['CSCI 467', t(2027, 'FALL')],
      ['CSCI 474', t(2027, 'FALL')],
      ['STAT 368', t(2028, 'SPRING')],
    ],
    // A short, recent entry term is realistic rather than pretending we know a longer history we
    // don't have — Generate Schedule's backward-fill will expand entryTerm further back as needed
    // to fit everything before startTerm.
    entryTerm: { year: 2024, term: 'FALL' },
  },
];

export const NDSU_CS_BS_DEFAULT_PRESET_ID = 'junior-failed-gate';
