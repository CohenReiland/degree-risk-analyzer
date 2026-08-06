/**
 * The three demo preset students from docs/06-ui-spec.md's "Preset students" table.
 */
import type { StudentState, TermRef } from '../engine/types';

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

// Gen-ed (CREDIT_BUCKET, 39 credits) is unconstrained filler the scheduler can pack into any term
// with spare capacity — a deliberate, locked simplification (see CLAUDE.md's "Current
// simplifications" and docs/03-risk-model.md's A4 note). At the default 15 credits/term, that
// filler has enough slack to fully absorb a single course's setback for most students, so
// delayIfFailed legitimately comes out at 0 even for genuinely important courses. A slightly
// heavier 18-credit courseload — plausible for a junior/transfer trying to stay on pace — removes
// enough of that slack for the real critical path to show through. sophomore-on-track keeps the 15
// credit default since it's meant to read as the low-risk happy path either way.
const CATCHING_UP_LOAD = 18;

export const PRESET_STUDENTS: Record<PresetId, StudentState> = {
  'sophomore-on-track': {
    ...BASE,
    genEdCreditsCompleted: 18, // roughly a year's worth done; freshman year is gen-ed-heavy
    completed: ['CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'MATH 165', 'MATH 166'],
  },
  // Everything but CSCI 313 — the video's centerpiece. Courses that themselves require CSCI 313
  // (CSCI 445, CSCI 455) are also necessarily incomplete, since they can't be reached without it.
  'junior-failed-gate': {
    ...BASE,
    maxCreditsPerTerm: CATCHING_UP_LOAD,
    genEdCreditsCompleted: 30, // junior standing, most gen-ed cleared, ~9 of 39 remain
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
    // Gen-eds transfer easily between institutions even when major-specific courses (CSCI 161/213)
    // got skipped — exactly this preset's "scattered credits" premise.
    genEdCreditsCompleted: 33,
    completed: ['CSCI 160', 'CSCI 222', 'CSCI 336', 'MATH 165', 'MATH 166', 'STAT 367'],
  },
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
