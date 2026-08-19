/**
 * The unit a single school contributes to the app: its catalog, its program requirements, and the
 * demo presets that go with them. `PlannerStore.dataset` reads one of these; `SchoolRegistry` holds
 * the full set (one built-in — NDSU — plus zero or more imported via the catalog-ingestion flow).
 */
import type { Course, CourseId, CustomCourse, Program, StudentState, TermRef } from '../engine/types';

export interface SchoolPreset {
  id: string;
  label: string;
  description: string;
  state: Omit<StudentState, 'programId'>;
  /** Every gen-ed card this preset knows about — both already banked and still owed. Which is which
   *  is decided entirely by state.completed: a card whose id appears there is done (and should also
   *  get a completedPlacements entry below); one that doesn't is untouched, so PlannerStore treats it
   *  exactly like any other zero-prereq course and schedules it into a future term via
   *  generateSchedule() — the same path a live user's own "Add a gen-ed card" click feeds into. */
  customCourses: CustomCourse[];
  entryTerm: TermRef;
  /** True for presets derived generically (derive-presets.ts) rather than hand-authored. */
  generated?: boolean;
  /** Explicit historical term for each completed/custom course, for a hand-authored preset that
   *  wants real semester-by-semester pacing (e.g. CSCI 160 in term 1, CSCI 161 in term 2) instead
   *  of PlannerStore.generateSchedule()'s generic backward-fill guess, which packs strictly by
   *  prereq depth and front-loads every depth-0 item (including all gen-ed cards) into the
   *  earliest terms it can. Courses/cards not listed here still fall back to that guess. */
  completedPlacements?: Array<[CourseId, TermRef]>;
  /** Explicit future-term pin for a remaining (not-yet-completed) course — the same mechanism a
   *  user gets by dragging a course chip onto a specific future term (PlannerStore.setPinnedTerm).
   *  The forward scheduler (engine/scheduler.ts) is a pure greedy bin-packer that always cram-fills
   *  the earliest term it can before moving on, which can leave a later term oddly light even when
   *  a course with no downstream dependents would balance the load better sitting there instead —
   *  use this to nudge one where it actually belongs without changing the scheduler's global
   *  critical-path-first priority for every other preset/school. */
  pinnedTerms?: Array<[CourseId, TermRef]>;
}

export interface SchoolDataset {
  id: string; // === Program.id
  label: string; // header/switcher display text, e.g. "NDSU Computer Science"
  institution: string;
  courses: Course[];
  program: Program;
  presets: SchoolPreset[];
  defaultPresetId: string;
  origin: 'BUILT_IN' | 'IMPORTED';
  sourceUrl?: string;
  importedAt?: string;
}
