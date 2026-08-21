import { Service, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { DEFAULT_SCHOOL_ID, SchoolRegistry } from './data/school-registry';
import { advance, buildSchedulingContext, customCourseToCourse, termKey } from './engine/scheduler';
import { backfillCompletedTerms } from './engine/historical-fill';
import { generateRiskReport } from './engine/risk';
import { computeXrayRanking } from './engine/graph';
import type { Course, CourseId, CustomCourse, Offering, PlannedTerm, PlanResult, RiskReport, StudentState, Term, TermRef } from './engine/types';

type OfferingPresetId = 'OPTIMISTIC' | 'REALISTIC';

interface EncodedState {
  c: CourseId[];
  o?: [CourseId, Term[]][];
  t?: string;
  p?: string;
  /** School id, omitted when it's the default (NDSU) so existing share links stay unchanged. */
  g?: string;
}

function encodeState(state: EncodedState): string {
  const json = JSON.stringify(state);
  const base64 = btoa(encodeURIComponent(json));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeState(token: string): EncodedState | null {
  try {
    const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(atob(base64));
    return JSON.parse(json) as EncodedState;
  } catch {
    return null;
  }
}

function applyOfferingOverrides(courses: Course[], overrides: Map<CourseId, Term[]>): Course[] {
  if (overrides.size === 0) return courses;
  return courses.map((course) => {
    const terms = overrides.get(course.id);
    if (!terms) return course;
    const offering: Offering = { ...course.offering, terms, source: 'STUDENT_REPORTED', confidence: 'MEDIUM' };
    return { ...course, offering };
  });
}

function dropKey<T>(map: Map<CourseId, T>, id: CourseId): Map<CourseId, T> {
  if (!map.has(id)) return map;
  const next = new Map(map);
  next.delete(id);
  return next;
}

/** Backfill is deterministic, so re-running it from a clean slate reproduces the same result when
 *  nothing was manually overridden — used to decide whether resetSchedule() actually changed
 *  anything a student would notice, as opposed to just re-deriving the same placements. */
function termAssignmentsEqual(a: Map<CourseId, TermRef>, b: Map<CourseId, TermRef>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, term] of a) {
    const other = b.get(id);
    if (!other || termKey(other) !== termKey(term)) return false;
  }
  return true;
}

@Service()
export class PlannerStore {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly registry = inject(SchoolRegistry);

  readonly completed = signal<Set<CourseId>>(new Set());
  readonly inProgress = signal<Set<CourseId>>(new Set());
  readonly programId = signal(DEFAULT_SCHOOL_ID);
  readonly trackId = signal<string | undefined>('standard');
  readonly maxCreditsPerTerm = signal(15);
  readonly willTakeSummer = signal(false);
  readonly customCourses = signal<CustomCourse[]>([]);
  readonly startTerm = signal<TermRef>({ year: 2026, term: 'FALL' });
  readonly offeringOverrides = signal<Map<CourseId, Term[]>>(new Map());
  readonly activePreset = signal<string | null>(null);
  readonly activeOfferingPreset = signal<OfferingPresetId | null>(null);
  readonly selectedCourseId = signal<CourseId | null>(null);
  readonly pinnedTerms = signal<Map<CourseId, TermRef>>(new Map());
  readonly entryTerm = signal<TermRef>({ year: 2025, term: 'FALL' }); // overwritten by applyPreset below
  readonly completedTermAssignments = signal<Map<CourseId, TermRef>>(new Map());
  readonly costPerTerm = signal<number | null>(null);
  readonly toastMessage = signal<string | null>(null);
  /** Set whenever a shared link or setProgramId() names a school id the registry doesn't have
   *  (e.g. someone else's imported-school link opened on a device that never imported it). Drives
   *  a banner; the store falls back to the default school rather than crashing. */
  readonly missingSchoolId = signal<string | null>(null);
  /** null = never generated yet. Frozen snapshot of `baseline` that term-plan renders — only
   *  updates on generateSchedule() or a direct placement action (pin/drag), not on every
   *  completion/offering-term edit. See CLAUDE.md's "Generate Schedule" section. */
  readonly generatedPlan = signal<PlanResult | null>(null);

  /** The active school's full dataset (catalog + program + presets). Falls back to the default
   *  school if programId names something the registry doesn't have. */
  readonly dataset = computed(() => this.registry.get(this.programId()) ?? this.registry.get(DEFAULT_SCHOOL_ID)!);

  readonly courses = computed<Course[]>(() => [
    ...applyOfferingOverrides(this.dataset().courses, this.offeringOverrides()),
    ...this.customCourses().map(customCourseToCourse),
  ]);
  readonly ctx = computed(() =>
    buildSchedulingContext(this.dataset().program, this.courses(), this.trackId(), this.customCourses().map((c) => c.id)),
  );
  readonly studentState = computed<StudentState>(() => ({
    completed: [...this.completed()],
    inProgress: [...this.inProgress()],
    programId: this.programId(),
    trackId: this.trackId(),
    startTerm: this.startTerm(),
    maxCreditsPerTerm: this.maxCreditsPerTerm(),
    willTakeSummer: this.willTakeSummer(),
  }));
  readonly report = computed<RiskReport>(() =>
    generateRiskReport(this.studentState(), this.ctx(), { pinnedTerm: this.pinnedTerms() }),
  );
  readonly keystones = computed(() => this.report().keystones);
  readonly baseline = computed(() => this.report().baseline);
  readonly xray = computed(() => computeXrayRanking([...this.ctx().graph.courses.values()], this.ctx().metrics));
  /** True once a schedule has been generated but a later edit (completion, offering terms, a new
   *  custom card) has made it stale. Relies on computed memoization: report() returns the same
   *  cached object until a real dependency changes, so this is a cheap reference check. */
  readonly planIsStale = computed(() => this.generatedPlan() !== null && this.generatedPlan() !== this.report().baseline);

  /** null (not 0) whenever no cost has been entered, so the UI can omit the line entirely rather
   *  than render a misleading $0 placeholder. */
  readonly costOfDelay = computed(() => {
    const cost = this.costPerTerm();
    const topDelay = this.keystones()[0]?.delayIfFailed;
    if (cost === null || topDelay === undefined || !Number.isFinite(topDelay)) return null;
    return cost * topDelay;
  });

  /** Every term from entryTerm up to (exclusive of) startTerm, oldest first. Presentational only —
   *  never fed into the engine, which only cares about `completed` set membership, not chronology. */
  readonly pastTerms = computed<TermRef[]>(() => {
    const terms: TermRef[] = [];
    let t = this.entryTerm();
    const start = this.startTerm();
    for (let guard = 0; guard < 40 && termKey(t) < termKey(start); guard++) {
      terms.push(t);
      t = advance(t, this.willTakeSummer());
    }
    return terms;
  });

  constructor() {
    if (!this.loadFromUrl()) {
      this.applyPreset(this.dataset().defaultPresetId);
    }

    effect(() => {
      const encoded: EncodedState = {
        c: [...this.completed()].sort(),
        t: this.trackId() !== 'standard' ? this.trackId() : undefined,
        p: this.activePreset() ?? undefined,
        g: this.programId() !== DEFAULT_SCHOOL_ID ? this.programId() : undefined,
      };
      const overrideEntries = [...this.offeringOverrides().entries()];
      if (overrideEntries.length > 0) encoded.o = overrideEntries;

      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { s: encodeState(encoded) },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });
  }

  private loadFromUrl(): boolean {
    // Read directly off window.location rather than ActivatedRoute.snapshot: the router's initial
    // navigation has not necessarily resolved yet when this service is constructed, so the
    // snapshot's query params can still be empty at this point even though the URL already has them.
    const token = new URLSearchParams(window.location.search).get('s');
    if (!token) return false;
    const decoded = decodeState(token);
    if (!decoded) return false;

    // programId is set first so `dataset` (and everything downstream of it) is already correct
    // before any of the other signals below are read.
    if (decoded.g) {
      if (this.registry.has(decoded.g)) {
        this.programId.set(decoded.g);
      } else {
        this.missingSchoolId.set(decoded.g);
      }
    }

    this.completed.set(new Set(decoded.c));
    this.offeringOverrides.set(new Map(decoded.o ?? []));
    this.trackId.set(decoded.t ?? 'standard');
    this.activePreset.set(decoded.p ?? null);
    this.generateSchedule();
    return true;
  }

  /** Snapshots the current live baseline into generatedPlan. Called explicitly by the button, and
   *  internally by applyPreset()/loadFromUrl() (loading a whole new state, not a single edit).
   *  Direct placement actions (pin/drag) go through moveCourseInPlan() instead — a full recompute
   *  here would reshuffle every course in the plan, not just the one the user placed. Completion or
   *  offering-term edits don't call this either; they leave the layout stale until it's called again.
   *
   *  Also backward-fills any completed course that doesn't already have a manual
   *  completedTermAssignments entry into a past-term slot (engine/historical-fill.ts), expanding
   *  entryTerm backward if everything doesn't fit before startTerm. Existing manual placements are
   *  never moved. This is what makes the button actually populate the Plan tab's history for a
   *  student who already has completed courses, instead of leaving them all in the Unplaced tray. */
  generateSchedule(): void {
    this.generatedPlan.set(this.report().baseline);

    const toPlace = [...this.completed()].filter((id) => !this.completedTermAssignments().has(id));
    if (toPlace.length > 0) {
      const result = backfillCompletedTerms(
        toPlace,
        this.completedTermAssignments(),
        this.entryTerm(),
        this.startTerm(),
        this.maxCreditsPerTerm(),
        this.willTakeSummer(),
        this.ctx().fullGraph,
      );
      this.completedTermAssignments.set(result.assignments);
      if (termKey(result.entryTerm) !== termKey(this.entryTerm())) this.entryTerm.set(result.entryTerm);
    }
  }

  /** The Generate Schedule button's action: a full reset. Clears every manual override — future
   *  pins and historical term corrections alike — then rebuilds both halves of the Plan tab from
   *  scratch via generateSchedule(). Distinct from generateSchedule() itself, which internal
   *  callers (applyPreset/loadFromUrl) use to refresh the snapshot without undoing what they just
   *  set. Deliberately doesn't null activePreset — it's already null
   *  whenever a pin exists, and completedTermAssignments changes never touch it either, so nulling
   *  it here would wrongly deselect a preset on a first, no-op click.
   *
   *  "Clean" means back to the active preset's own hand-authored completedPlacements when one is
   *  selected, not the generic backfill guess — otherwise this button would silently blow away a
   *  preset's real semester pacing (e.g. CSCI 160 before CSCI 161) in favor of historical-fill.ts's
   *  depth-only heuristic the moment a user re-clicked it. Only a from-scratch session (no active
   *  preset) falls through to that heuristic, same as before. */
  resetSchedule(): void {
    const preset = this.dataset().presets.find((p) => p.id === this.activePreset());
    const prevPins = this.pinnedTerms();
    const prevAssignments = this.completedTermAssignments();
    this.pinnedTerms.set(new Map(preset?.pinnedTerms ?? []));
    this.completedTermAssignments.set(new Map(preset?.completedPlacements ?? []));
    this.generateSchedule();
    // Backfill is deterministic, so if the rebuilt pins/past-term assignments come out identical
    // to what was already there, this click was a true no-op — stay silent rather than toasting on
    // every press of the button (including the very first press right after loading a preset that
    // itself ships pins, which used to always toast under the old any-pin-exists check).
    if (
      !termAssignmentsEqual(prevPins, this.pinnedTerms()) ||
      !termAssignmentsEqual(prevAssignments, this.completedTermAssignments())
    ) {
      this.showToastMessage('Cleared your manual placements and rebuilt a clean plan.');
    }
  }

  toggleCompleted(id: CourseId): void {
    this.completed.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    this.activePreset.set(null);

    if (this.completed().has(id)) {
      // Now completed: a pin only makes sense for a not-yet-taken course.
      this.pinnedTerms.update((m) => dropKey(m, id));
    } else {
      // No longer completed: no ghost historical-term slot for something not done.
      this.completedTermAssignments.update((m) => dropKey(m, id));
    }
  }

  applyPreset(presetId: string): void {
    const preset = this.dataset().presets.find((p) => p.id === presetId);
    if (!preset) {
      this.showToastMessage(`No preset "${presetId}" for this school.`);
      return;
    }
    this.completed.set(new Set(preset.state.completed));
    this.inProgress.set(new Set(preset.state.inProgress));
    this.trackId.set(preset.state.trackId);
    this.startTerm.set(preset.state.startTerm);
    this.maxCreditsPerTerm.set(preset.state.maxCreditsPerTerm);
    this.willTakeSummer.set(preset.state.willTakeSummer);
    this.entryTerm.set(preset.entryTerm);
    this.offeringOverrides.set(new Map());
    this.activeOfferingPreset.set(null);
    this.pinnedTerms.set(new Map(preset.pinnedTerms ?? []));
    this.completedTermAssignments.set(new Map(preset.completedPlacements ?? []));
    // preset.state.completed is the sole source of truth for which customCourses (gen-ed cards) are
    // already banked vs. still owed — unlike a live user's own "Add" card (always starts un-banked),
    // a preset can ship a mix: some gen-ed already done (listed here and in completedPlacements) and
    // some still remaining, which generateSchedule() below picks up like any other zero-prereq course
    // and schedules into a future term. Don't reintroduce a blanket "every customCourse is completed"
    // update here — that was the actual bug this comment now documents, since it made it impossible
    // for a preset to represent gen-ed still owed.
    this.customCourses.set(preset.customCourses);
    this.activePreset.set(presetId);
    this.generateSchedule();
  }

  /** Switches the active school. Resets every student-specific signal — none of a previous
   *  school's completions/pins/custom cards make sense against a different catalog — then applies
   *  the new school's default preset so the view is never left empty. */
  setProgramId(id: string): void {
    if (!this.registry.has(id)) {
      this.missingSchoolId.set(id);
      return;
    }
    this.missingSchoolId.set(null);
    this.programId.set(id);
    this.completed.set(new Set());
    this.inProgress.set(new Set());
    this.offeringOverrides.set(new Map());
    this.pinnedTerms.set(new Map());
    this.completedTermAssignments.set(new Map());
    this.customCourses.set([]);
    this.selectedCourseId.set(null);
    this.generatedPlan.set(null);
    this.trackId.set(this.dataset().program.tracks?.[0]?.id ?? undefined);
    this.applyPreset(this.dataset().defaultPresetId);
  }

  setOfferingTerms(id: CourseId, terms: Term[]): void {
    this.offeringOverrides.update((m) => new Map(m).set(id, terms));
    this.activePreset.set(null);
    this.activeOfferingPreset.set(null);
  }

  applyOfferingPreset(preset: OfferingPresetId): void {
    const overrides = new Map<CourseId, Term[]>();
    for (const course of this.dataset().courses) {
      if (preset === 'OPTIMISTIC') {
        overrides.set(course.id, ['FALL', 'SPRING']);
        continue;
      }
      // REALISTIC: never downgrade a course whose base dataset offering is already
      // catalog-confirmed (the two locked capstones) — only guess for everything else.
      if (course.offering.source === 'CATALOG_EXPLICIT') continue;
      const level = Number(course.number[0]);
      if (level >= 3) {
        const alternatesFall = Number(course.number.replace(/\D/g, '')) % 2 === 0;
        overrides.set(course.id, alternatesFall ? ['FALL'] : ['SPRING']);
      } else {
        overrides.set(course.id, ['FALL', 'SPRING']);
      }
    }
    this.offeringOverrides.set(overrides);
    this.activeOfferingPreset.set(preset);
  }

  setStartTerm(term: TermRef): void {
    this.startTerm.set(term);
    this.activePreset.set(null);
  }

  setMaxCreditsPerTerm(n: number): void {
    this.maxCreditsPerTerm.set(n);
    this.activePreset.set(null);
  }

  setWillTakeSummer(v: boolean): void {
    this.willTakeSummer.set(v);
    this.activePreset.set(null);
  }

  private nextCustomCourseSeq = 1;

  addCustomGenEdCard(credits: number): void {
    if (!Number.isFinite(credits) || credits <= 0) return;
    const id = `CUSTOM-GENED-${this.nextCustomCourseSeq++}`;
    this.customCourses.update((list) => [...list, { id, credits }]);
    this.activePreset.set(null);
  }

  removeCustomGenEdCard(id: CourseId): void {
    this.customCourses.update((list) => list.filter((c) => c.id !== id));
    this.completed.update((set) => {
      if (!set.has(id)) return set;
      const next = new Set(set);
      next.delete(id);
      return next;
    });
    this.pinnedTerms.update((m) => dropKey(m, id));
    this.completedTermAssignments.update((m) => dropKey(m, id));
    this.activePreset.set(null);
    // Scrub the id out of the frozen grid too — otherwise a deleted card can leave a dangling
    // chip in generatedPlan until the next Generate Schedule click.
    this.generatedPlan.update((plan) =>
      plan ? { ...plan, terms: plan.terms.map((t) => ({ ...t, courses: t.courses.filter((c) => c !== id) })) } : plan,
    );
  }

  setTrackId(id: string): void {
    this.trackId.set(id);
    this.activePreset.set(null);
  }

  selectCourse(id: CourseId | null): void {
    this.selectedCourseId.set(id);
  }

  setPinnedTerm(id: CourseId, term: TermRef): void {
    this.pinnedTerms.update((m) => new Map(m).set(id, term));
    this.activePreset.set(null); // this changes engine output, unlike the historical bookkeeping below
    this.moveCourseInPlan(id, term); // move just this course — a full recompute would reshuffle everyone
  }

  unpinTerm(id: CourseId): void {
    this.pinnedTerms.update((m) => dropKey(m, id));
    this.activePreset.set(null);
    // Leave the chip where it visually sits — without a real recompute there's no "natural" term to
    // snap it back to, and moveCourseInPlan needs a destination it doesn't have here. planIsStale
    // (report().baseline now differs, pin gone) surfaces the Generate Schedule prompt instead.
  }

  /** Moves a single course to a specific term inside the frozen generatedPlan snapshot, without
   *  re-running the scheduler. A drag/pin should only move the course the user actually dragged —
   *  generateSchedule() reruns the whole greedy scheduler and can reshuffle every other course's
   *  placement too, which made building a plan by hand impossible. The rest of the layout only
   *  catches up to the new pin when the user explicitly clicks Generate Schedule (planIsStale tracks
   *  the divergence in the meantime). */
  private moveCourseInPlan(id: CourseId, target: TermRef): void {
    const plan = this.generatedPlan();
    if (!plan) return;
    const credits = this.courses().find((c) => c.id === id)?.credits ?? 0;

    let terms = plan.terms.map((t) =>
      t.courses.includes(id) ? { ...t, courses: t.courses.filter((c) => c !== id), credits: t.credits - credits } : t,
    );
    const targetIndex = terms.findIndex((t) => termKey(t.term) === termKey(target));
    if (targetIndex >= 0) {
      terms = terms.map((t, i) =>
        i === targetIndex ? { ...t, courses: [...t.courses, id], credits: t.credits + credits } : t,
      );
    } else {
      const newTerm: PlannedTerm = { term: target, courses: [id], credits };
      const insertAt = terms.findIndex((t) => termKey(t.term) > termKey(target));
      terms = insertAt === -1 ? [...terms, newTerm] : [...terms.slice(0, insertAt), newTerm, ...terms.slice(insertAt)];
    }
    this.generatedPlan.set({ ...plan, terms });
  }

  setEntryTerm(term: TermRef): void {
    this.entryTerm.set(term);
    this.activePreset.set(null);
  }

  /** Purely presentational — doesn't clear activePreset, matches selectCourse's convention, since
   *  it never changes engine output (only which historical term slot a completed course displays
   *  in) and never touches generatedPlan for the same reason: completedTermAssignments isn't part
   *  of StudentState, so it can't make the frozen future-term layout stale or need regenerating. */
  assignCompletedToTerm(id: CourseId, term: TermRef): void {
    if (!this.completed().has(id)) return; // only completed courses can occupy a history slot
    this.completedTermAssignments.update((m) => new Map(m).set(id, term));
  }

  unassignCompleted(id: CourseId): void {
    this.completedTermAssignments.update((m) => dropKey(m, id));
  }

  setCostPerTerm(value: number | null): void {
    this.costPerTerm.set(value);
  }

  showToastMessage(message: string): void {
    this.toastMessage.set(message);
    setTimeout(() => {
      if (this.toastMessage() === message) this.toastMessage.set(null);
    }, 2500);
  }
}
