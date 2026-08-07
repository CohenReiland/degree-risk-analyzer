/**
 * The three demo preset students from docs/06-ui-spec.md's "Preset students" table.
 */
import type { CustomCourse, StudentState, TermRef } from '../engine/types';

export type PresetId = 'sophomore-on-track' | 'junior-failed-gate' | 'transfer-junior-standing';

const START_TERM: TermRef = { year: 2026, term: 'FALL' };

const BASE = {
  inProgress: [] as string[],
  programId: 'ndsu-cs-bs',
  trackId: 'standard',
  startTerm: START_TERM,
  maxCreditsPerTerm: 15,
  willTakeSummer: false,
};

// Gen-ed credit load (formerly CREDIT_BUCKET filler, now a single pre-completed custom gen-ed card
// per preset — see PRESET_CUSTOM_COURSES below) is a deliberate, locked simplification (see
// CLAUDE.md's "Current simplifications" and docs/03-risk-model.md's A4 note). At the default 15
// credits/term, a light courseload has enough slack to fully absorb a single course's setback for
// most students, so delayIfFailed legitimately comes out at 0 even for genuinely important
// courses. A slightly heavier 18-credit courseload — plausible for a junior/transfer trying to stay
// on pace — removes enough of that slack for the real critical path to show through.
// sophomore-on-track keeps the 15 credit default since it's meant to read as the low-risk happy
// path either way.
const CATCHING_UP_LOAD = 18;

export const PRESET_STUDENTS: Record<PresetId, StudentState> = {
  'sophomore-on-track': {
    ...BASE,
    completed: ['CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'MATH 165', 'MATH 166'],
  },
  // Everything but CSCI 313 — the video's centerpiece. Courses that themselves require CSCI 313
  // (CSCI 445, CSCI 455) are also necessarily incomplete, since they can't be reached without it.
  'junior-failed-gate': {
    ...BASE,
    maxCreditsPerTerm: CATCHING_UP_LOAD,
    completed: [
      'CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'CSCI 336', 'CSCI 366', 'CSCI 372', 'CSCI 374',
      'CSCI 467', 'CSCI 474', 'MATH 165', 'MATH 166', 'STAT 367', 'STAT 368', 'MATH 129',
      'CSCI 305', 'CSCI 425', 'CSCI 477',
    ],
  },
  // Scattered credits, missing early CS core (CSCI 161/213 skipped) despite having later credits —
  // shows how out-of-order credits create hidden fragility.
  'transfer-junior-standing': {
    ...BASE,
    maxCreditsPerTerm: CATCHING_UP_LOAD,
    completed: ['CSCI 160', 'CSCI 222', 'CSCI 336', 'MATH 165', 'MATH 166', 'STAT 367'],
  },
};

// One lump pre-completed custom gen-ed card per preset, replacing the old genEdCreditsCompleted
// single-number field. Same credit totals as before (see the comment above): 18 for
// sophomore-on-track (roughly a year's worth, freshman year is gen-ed-heavy), 30 for
// junior-failed-gate (junior standing, ~9 of 39 remain), 33 for transfer-junior-standing (gen-eds
// transfer easily between institutions even when major-specific courses got skipped). Stable,
// preset-scoped ids (not the runtime counter) keep this deterministic for tests.
export const PRESET_CUSTOM_COURSES: Record<PresetId, CustomCourse[]> = {
  'sophomore-on-track': [{ id: 'PRESET-GENED-sophomore-on-track', credits: 18 }],
  'junior-failed-gate': [{ id: 'PRESET-GENED-junior-failed-gate', credits: 30 }],
  'transfer-junior-standing': [{ id: 'PRESET-GENED-transfer-junior-standing', credits: 33 }],
};

export const DEFAULT_PRESET: PresetId = 'junior-failed-gate';

// Presentational only (the engine never sees this — it only cares about `completed` set membership,
// not chronology). Drives how many "past term" slots the Plan tab's history timeline renders before
// startTerm; every completed course still starts in the Unplaced tray regardless, since we don't
// guess which historical term any of them actually happened in.
export const PRESET_ENTRY_TERMS: Record<PresetId, TermRef> = {
  // Literal reading of "a sophomore should be 2 years ago": startTerm Fall 2026 minus 2 years.
  'sophomore-on-track': { year: 2024, term: 'FALL' },
  // One year further back than the sophomore case — 3 years in, matching junior standing.
  'junior-failed-gate': { year: 2023, term: 'FALL' },
  // Transfer: this app can only model one continuous on-institution history, and most of a
  // transfer's credits came from elsewhere. A short, recent entry term is realistic (most of their
  // `completed` list starts in the Unplaced tray regardless) rather than pretending we know a
  // 3-year history we don't have.
  'transfer-junior-standing': { year: 2025, term: 'FALL' },
};
