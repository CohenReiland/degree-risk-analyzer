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
 */
import type { SchoolPreset } from './school-dataset';

const START_TERM = { year: 2026, term: 'FALL' } as const;

const BASE = {
  inProgress: [] as string[],
  trackId: 'standard',
  startTerm: START_TERM,
  willTakeSummer: false,
};

export const NDSU_CS_BS_PRESETS: SchoolPreset[] = [
  {
    id: 'sophomore-on-track',
    label: 'Sophomore, first year done',
    description: 'Low risk. The happy path.',
    state: {
      ...BASE,
      maxCreditsPerTerm: 16,
      // First-year sequence only: CSCI 160/161 and Calc I/II, 16 credits total across 2 completed
      // terms (~16/term) — a real freshman-year courseload, not a bucket of "sophomore-sounding"
      // courses picked without regard to actual sequence.
      completed: ['CSCI 160', 'CSCI 161', 'MATH 165', 'MATH 166'],
    },
    customCourses: [{ id: 'PRESET-GENED-sophomore-on-track', credits: 16 }],
    entryTerm: { year: 2025, term: 'FALL' },
  },
  {
    id: 'junior-failed-gate',
    label: 'Junior held up by a stats course',
    description: 'One missed prerequisite costs a full year — see what that actually costs.',
    state: {
      ...BASE,
      maxCreditsPerTerm: 15,
      // Everything else in the core sequence plus a full 9-credit elective load (CSCI 305/425/477),
      // deliberately missing the real NDSU bottleneck: STAT 367 (fall only) gates STAT 368 (spring
      // only, requires 367) — missing or failing 367 doesn't cost a semester, it costs a full year,
      // since the next fall offering of 367 pushes 368 a full year out too. Also missing CSCI
      // 445/455/489, which are unreachable without the stats pair clearing the way. 55 credits
      // across 6 completed terms (~15/term), matching the courseload cap.
      completed: [
        'CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'CSCI 313', 'CSCI 336', 'CSCI 366', 'CSCI 372',
        'CSCI 374', 'CSCI 467', 'CSCI 474', 'MATH 129', 'MATH 165', 'MATH 166',
        'CSCI 305', 'CSCI 425', 'CSCI 477',
      ],
    },
    customCourses: [{ id: 'PRESET-GENED-junior-failed-gate', credits: 36 }],
    entryTerm: { year: 2023, term: 'FALL' },
  },
  {
    id: 'transfer-junior-standing',
    label: 'Transfer, junior standing',
    description: 'Scattered credits, missing early core — hidden fragility.',
    state: {
      ...BASE,
      maxCreditsPerTerm: 16,
      // Scattered credits, missing early CS core (CSCI 161/213 skipped) despite having later
      // credits — shows how out-of-order credits create hidden fragility. 21 credits across 4
      // completed terms (~13.5/term) — deliberately lighter than the other two presets, since most
      // of a transfer's credits came from elsewhere and this app can only model one continuous
      // on-institution history.
      completed: ['CSCI 160', 'CSCI 222', 'CSCI 336', 'MATH 165', 'MATH 166', 'STAT 367'],
    },
    customCourses: [{ id: 'PRESET-GENED-transfer-junior-standing', credits: 33 }],
    // A short, recent entry term is realistic rather than pretending we know a longer history we
    // don't have — Generate Schedule's backward-fill will expand entryTerm further back as needed
    // to fit everything before startTerm.
    entryTerm: { year: 2024, term: 'FALL' },
  },
];

export const NDSU_CS_BS_DEFAULT_PRESET_ID = 'junior-failed-gate';
