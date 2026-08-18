/**
 * The three demo preset students from docs/06-ui-spec.md's "Preset students" table, in the
 * SchoolDataset-shaped SchoolPreset[] form (see school-dataset.ts). Previously split across
 * preset-students.ts (PRESET_STUDENTS/PRESET_CUSTOM_COURSES/PRESET_ENTRY_TERMS) and a duplicated
 * label/description array in components/preset-students/preset-students.ts — merged here so a
 * school's presets are a single self-contained list instead of three parallel global maps.
 */
import type { SchoolPreset } from './school-dataset';

const START_TERM = { year: 2026, term: 'FALL' } as const;

const BASE = {
  inProgress: [] as string[],
  trackId: 'standard',
  startTerm: START_TERM,
  maxCreditsPerTerm: 15,
  willTakeSummer: false,
};

// Gen-ed credit load (formerly CREDIT_BUCKET filler, now a single pre-completed custom gen-ed card
// per preset) is a deliberate, locked simplification (see CLAUDE.md's "Current simplifications" and
// docs/03-risk-model.md's A4 note). At the default 15 credits/term, a light courseload has enough
// slack to fully absorb a single course's setback for most students, so delayIfFailed legitimately
// comes out at 0 even for genuinely important courses. A slightly heavier 18-credit courseload —
// plausible for a junior/transfer trying to stay on pace — removes enough of that slack for the real
// critical path to show through. sophomore-on-track keeps the 15 credit default since it's meant to
// read as the low-risk happy path either way.
const CATCHING_UP_LOAD = 18;

export const NDSU_CS_BS_PRESETS: SchoolPreset[] = [
  {
    id: 'sophomore-on-track',
    label: 'Sophomore, on track',
    description: 'Low risk. The happy path.',
    state: {
      ...BASE,
      completed: ['CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'MATH 165', 'MATH 166'],
    },
    customCourses: [{ id: 'PRESET-GENED-sophomore-on-track', credits: 18 }],
    // Literal reading of "a sophomore should be 2 years ago": startTerm Fall 2026 minus 2 years.
    entryTerm: { year: 2024, term: 'FALL' },
  },
  {
    id: 'junior-failed-gate',
    label: 'Junior who failed a gate course',
    description: 'Everything done except one course — see what that one course costs.',
    state: {
      ...BASE,
      maxCreditsPerTerm: CATCHING_UP_LOAD,
      // Everything but CSCI 313 — the video's centerpiece. Courses that themselves require
      // CSCI 313 (CSCI 445, CSCI 455) are also necessarily incomplete, since they can't be reached
      // without it.
      completed: [
        'CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'CSCI 336', 'CSCI 366', 'CSCI 372', 'CSCI 374',
        'CSCI 467', 'CSCI 474', 'MATH 165', 'MATH 166', 'STAT 367', 'STAT 368', 'MATH 129',
        'CSCI 305', 'CSCI 425', 'CSCI 477',
      ],
    },
    customCourses: [{ id: 'PRESET-GENED-junior-failed-gate', credits: 30 }],
    // One year further back than the sophomore case — 3 years in, matching junior standing.
    entryTerm: { year: 2023, term: 'FALL' },
  },
  {
    id: 'transfer-junior-standing',
    label: 'Transfer, junior standing',
    description: 'Scattered credits, missing early core — hidden fragility.',
    state: {
      ...BASE,
      maxCreditsPerTerm: CATCHING_UP_LOAD,
      // Scattered credits, missing early CS core (CSCI 161/213 skipped) despite having later
      // credits — shows how out-of-order credits create hidden fragility.
      completed: ['CSCI 160', 'CSCI 222', 'CSCI 336', 'MATH 165', 'MATH 166', 'STAT 367'],
    },
    customCourses: [{ id: 'PRESET-GENED-transfer-junior-standing', credits: 33 }],
    // Transfer: this app can only model one continuous on-institution history, and most of a
    // transfer's credits came from elsewhere. A short, recent entry term is realistic rather than
    // pretending we know a 3-year history we don't have — Generate Schedule's backward-fill will
    // expand entryTerm further back as needed to fit everything before startTerm.
    entryTerm: { year: 2025, term: 'FALL' },
  },
];

export const NDSU_CS_BS_DEFAULT_PRESET_ID = 'junior-failed-gate';
