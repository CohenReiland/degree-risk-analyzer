/**
 * A2 — Earliest-finish scheduler (the baseline). See docs/03-risk-model.md.
 *
 * Greedy layered simulation: each term, pick the eligible courses that unblock the most and are
 * scarcest, fill up to the credit cap, and advance. This is the foundation the counterfactual
 * delay engine (risk.ts) calls ~25 times per recompute.
 */
import { buildGraph, computeGraphMetrics, type CourseGraph, type GraphMetrics, pruneToRequired } from './graph';
import { satisfies, type SatisfiesContext } from './prereq';
import type {
  Course,
  CourseId,
  CoursePool,
  CustomCourse,
  Program,
  Requirement,
  StudentState,
  Term,
  TermRef,
  PlanResult,
  PlannedTerm,
} from './types';

/** Converts a student-added custom gen-ed card into a real, schedulable `Course`. Offered every
 *  term since it's unconstrained by definition — no prereqs/coreqs, no catalog data behind it. */
export function customCourseToCourse(cc: CustomCourse): Course {
  return {
    id: cc.id,
    subject: 'GENED',
    number: cc.id,
    title: 'Custom gen-ed credit',
    credits: cc.credits,
    prereq: null,
    coreq: null,
    prereqRaw: null,
    coreqRaw: null,
    offering: { terms: ['FALL', 'SPRING', 'SUMMER'], source: 'STUDENT_REPORTED', confidence: 'HIGH' },
    flags: ['CUSTOM'],
  };
}

// ---------------------------------------------------------------------------
// Term arithmetic
// ---------------------------------------------------------------------------

/**
 * Advance to the next term. Calendar convention: Fall Y -> Spring (Y+1) -> [Summer (Y+1) if
 * enabled] -> Fall (Y+1) -> Spring (Y+2) ... i.e. Spring/Summer/Fall share the same calendar year,
 * and only the Fall -> Spring transition increments the year.
 */
export function advance(term: TermRef, willTakeSummer: boolean): TermRef {
  switch (term.term) {
    case 'FALL':
      return { year: term.year + 1, term: 'SPRING' };
    case 'SPRING':
      return willTakeSummer ? { year: term.year, term: 'SUMMER' } : { year: term.year, term: 'FALL' };
    case 'SUMMER':
      return { year: term.year, term: 'FALL' };
  }
}

/** The literal inverse of `advance()` — the term immediately before `term`. Used by
 *  historical-fill.ts to expand `entryTerm` backward when a student's completed courses don't
 *  fit between the current entryTerm and startTerm. */
export function retreat(term: TermRef, willTakeSummer: boolean): TermRef {
  switch (term.term) {
    case 'SPRING':
      return { year: term.year - 1, term: 'FALL' };
    case 'FALL':
      return willTakeSummer ? { year: term.year, term: 'SUMMER' } : { year: term.year, term: 'SPRING' };
    case 'SUMMER':
      return { year: term.year, term: 'SPRING' };
  }
}

const TERM_RANK: Record<Term, number> = { SPRING: 0, SUMMER: 1, FALL: 2 };

/** Monotonic ordering key consistent with `advance()`. */
export function termKey(term: TermRef): number {
  return term.year * 3 + TERM_RANK[term.term];
}

export function isBefore(a: TermRef, b: TermRef): boolean {
  return termKey(a) < termKey(b);
}

const TERM_DISPLAY: Record<Term, string> = { FALL: 'Fall', SPRING: 'Spring', SUMMER: 'Summer' };
/** "Fall 2026" — used in pinWarnings text; components may reuse this instead of a local term map. */
export function formatTermRef(term: TermRef): string {
  return `${TERM_DISPLAY[term.term]} ${term.year}`;
}

/** First term at or after `from` in which `course` is offered, or null if never offered. */
export function nextOfferingAtOrAfter(course: Course, from: TermRef, willTakeSummer: boolean): TermRef | null {
  if (course.offering.terms.length === 0) return null;
  let t = from;
  for (let i = 0; i <= 12; i++) {
    if (course.offering.terms.includes(t.term)) return t;
    t = advance(t, willTakeSummer);
  }
  return null;
}

/** Terms between `from` (exclusive) and the next term `offeredTerms` includes. Infinity if never. */
function waitTermsAfter(offeredTerms: Term[], from: TermRef, willTakeSummer: boolean): number {
  if (offeredTerms.length === 0) return Infinity;
  let t = advance(from, willTakeSummer);
  for (let i = 1; i <= 12; i++) {
    if (offeredTerms.includes(t.term)) return i;
    t = advance(t, willTakeSummer);
  }
  return Infinity;
}

/**
 * waitTerms(c -> d): best-case terms between finishing `c` and starting `d`, choosing whichever of
 * c's own offered terms minimizes the wait. A fall-only prereq with a fall-only dependent is 2, not 1.
 */
function minWaitTerms(c: Course, d: Course, willTakeSummer: boolean): number {
  if (c.offering.terms.length === 0) return Infinity;
  let best = Infinity;
  const probeYear = 2000; // arbitrary; only the term-type transitions matter
  for (const t of c.offering.terms) {
    const wait = waitTermsAfter(d.offering.terms, { year: probeYear, term: t }, willTakeSummer);
    best = Math.min(best, wait);
  }
  return best;
}

// ---------------------------------------------------------------------------
// Requirement resolution
// ---------------------------------------------------------------------------

function resolveTrackRequirements(program: Program, trackId: string | undefined): Requirement[] {
  const track = program.tracks?.find((t) => t.id === trackId);
  return [...program.requirements, ...(track?.requirements ?? [])];
}

function matchPool(pool: CoursePool, catalog: Map<CourseId, Course>): CourseId[] {
  const ids = new Set<CourseId>(pool.explicit ?? []);
  if (pool.pattern) {
    const { subject, minNumber, maxNumber, excludeCore } = pool.pattern;
    for (const course of catalog.values()) {
      if (course.subject !== subject) continue;
      const num = Number.parseInt(course.number, 10);
      if (minNumber !== undefined && num < minNumber) continue;
      if (maxNumber !== undefined && num > maxNumber) continue;
      if (excludeCore && ids.has(course.id)) continue;
      if (course.flags.includes('GRADUATE') || course.flags.includes('ADMIN')) continue;
      ids.add(course.id);
    }
  }
  return [...ids];
}

/** Every course id any requirement could possibly need — used to prune the graph, not to schedule.
 *  `customCourseIds` are student-declared (custom gen-ed cards), not derived from any `Requirement`
 *  node, so they're unioned in directly rather than resolved from `program`. */
export function collectRequiredCourseIds(
  program: Program,
  trackId: string | undefined,
  catalog: Map<CourseId, Course>,
  customCourseIds: Iterable<CourseId> = [],
): Set<CourseId> {
  const ids = new Set<CourseId>();
  for (const req of resolveTrackRequirements(program, trackId)) {
    switch (req.kind) {
      case 'COURSE':
        ids.add(req.course);
        break;
      case 'ONE_OF':
        for (const bundle of req.options) for (const id of bundle) ids.add(id);
        break;
      case 'CHOOSE_CREDITS':
        for (const id of matchPool(req.pool, catalog)) ids.add(id);
        break;
      case 'CREDIT_BUCKET':
        break;
    }
  }
  for (const id of customCourseIds) ids.add(id);
  return ids;
}

/** Picks the ONE_OF bundle with the most progress already made (ties broken by declaration order). */
function chooseOneOfBundle(options: CourseId[][], completed: Set<CourseId>): CourseId[] {
  let best = options[0] ?? [];
  let bestDone = -1;
  for (const bundle of options) {
    const done = bundle.filter((id) => completed.has(id)).length;
    if (done > bestDone) {
      bestDone = done;
      best = bundle;
    }
  }
  return best.filter((id) => !completed.has(id));
}

interface ElectivePool {
  candidates: CourseId[];
  creditsNeeded: number;
}

interface ResolvedRequirements {
  neededCourses: Set<CourseId>;
  electivePools: ElectivePool[];
}

function resolveRequirements(
  program: Program,
  trackId: string | undefined,
  catalog: Map<CourseId, Course>,
  completed: Set<CourseId>,
  customCourseIds: Iterable<CourseId> = [],
): ResolvedRequirements {
  const neededCourses = new Set<CourseId>();
  const electivePools: ElectivePool[] = [];

  for (const req of resolveTrackRequirements(program, trackId)) {
    switch (req.kind) {
      case 'COURSE':
        if (!completed.has(req.course)) neededCourses.add(req.course);
        break;

      case 'ONE_OF': {
        const alreadyDone = req.options.some((bundle) => bundle.every((id) => completed.has(id)));
        if (!alreadyDone) {
          for (const id of chooseOneOfBundle(req.options, completed)) neededCourses.add(id);
        }
        break;
      }

      case 'CHOOSE_CREDITS': {
        const pool = matchPool(req.pool, catalog);
        const completedCredits = pool
          .filter((id) => completed.has(id))
          .reduce((sum, id) => sum + (catalog.get(id)?.credits ?? 0), 0);
        const creditsNeeded = Math.max(0, req.credits - completedCredits);
        if (creditsNeeded > 0) {
          electivePools.push({ candidates: pool.filter((id) => !completed.has(id)), creditsNeeded });
        }
        break;
      }

      case 'CREDIT_BUCKET':
        break; // inert — gen-ed progress now comes from custom gen-ed cards, not this bucket
    }
  }

  // Custom gen-ed cards (student-declared, not part of the program's requirement tree) are
  // required exactly like a 'COURSE' requirement — this is what makes them flow through the
  // normal eligibility/credit-cap/pin pipeline in schedule() with no special-casing there.
  for (const id of customCourseIds) {
    if (!completed.has(id)) neededCourses.add(id);
  }

  return { neededCourses, electivePools };
}

function totalGenEdCredits(program: Program, trackId: string | undefined): number {
  return resolveTrackRequirements(program, trackId)
    .filter((r): r is Extract<Requirement, { kind: 'CREDIT_BUCKET' }> => r.kind === 'CREDIT_BUCKET')
    .reduce((sum, r) => sum + r.credits, 0);
}

// ---------------------------------------------------------------------------
// Criticality (term-constrained longest remaining path)
// ---------------------------------------------------------------------------

function computeDepth(remaining: Set<CourseId>, graph: CourseGraph, willTakeSummer: boolean): Map<CourseId, number> {
  const order = topoOrderWithin(remaining, graph);
  const depth = new Map<CourseId, number>();

  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const course = graph.courses.get(id);
    if (!course) {
      depth.set(id, 0);
      continue;
    }
    const dependents = [...(graph.edges.get(id) ?? [])].filter((d) => remaining.has(d));
    if (dependents.length === 0) {
      depth.set(id, 0);
      continue;
    }
    let best = 0;
    for (const dId of dependents) {
      const dCourse = graph.courses.get(dId);
      if (!dCourse) continue;
      const wait = minWaitTerms(course, dCourse, willTakeSummer);
      const boundedWait = Number.isFinite(wait) ? wait : 99;
      best = Math.max(best, boundedWait + (depth.get(dId) ?? 0));
    }
    depth.set(id, best);
  }

  return depth;
}

/** Topological order restricted to a subset of ids, reusing the already-cycle-free full graph edges. */
export function topoOrderWithin(subset: Set<CourseId>, graph: CourseGraph): CourseId[] {
  const inDegree = new Map<CourseId, number>();
  for (const id of subset) inDegree.set(id, 0);
  for (const id of subset) {
    for (const d of graph.edges.get(id) ?? []) {
      if (subset.has(d)) inDegree.set(d, (inDegree.get(d) ?? 0) + 1);
    }
  }
  const queue = [...inDegree.entries()].filter(([, deg]) => deg === 0).map(([id]) => id).sort();
  const order: CourseId[] = [];
  let cursor = 0;
  while (cursor < queue.length) {
    const u = queue[cursor++];
    order.push(u);
    const next: CourseId[] = [];
    for (const v of graph.edges.get(u) ?? []) {
      if (!subset.has(v)) continue;
      const deg = (inDegree.get(v) ?? 0) - 1;
      inDegree.set(v, deg);
      if (deg === 0) next.push(v);
    }
    next.sort();
    queue.push(...next);
  }
  return order;
}

// ---------------------------------------------------------------------------
// Scheduling context (built once, reused across the ~25 runs A3 needs)
// ---------------------------------------------------------------------------

export interface SchedulingContext {
  program: Program;
  trackId?: string;
  graph: CourseGraph;
  metrics: GraphMetrics;
  /** Unpruned graph — every course in the catalog, not just those reachable from the active
   *  track's requirements. Used by historical-fill.ts, which needs offering/credit/prereq data
   *  for any completed course, including ones outside the current track's requirement set (e.g.
   *  scattered transfer electives). */
  fullGraph: CourseGraph;
  /** Total CREDIT_BUCKET (gen-ed) credits for this program/track — no longer drives scheduling
   *  (see customCourseIds below); kept only as a reference total for UI display, e.g. "N of ~39
   *  credits added" against the sum of the student's custom gen-ed cards. */
  totalGenEdCredits: number;
  /** Student-declared custom course ids (e.g. custom gen-ed cards) — required exactly like a
   *  catalog 'COURSE' requirement, with no matching Requirement node. */
  customCourseIds: Set<CourseId>;
}

export function buildSchedulingContext(
  program: Program,
  courses: Course[],
  trackId?: string,
  customCourseIds: Iterable<CourseId> = [],
): SchedulingContext {
  const fullGraph = buildGraph(courses);
  const requiredIds = collectRequiredCourseIds(program, trackId, fullGraph.courses, customCourseIds);
  const graph = pruneToRequired(fullGraph, requiredIds);
  const metrics = computeGraphMetrics(graph);
  return {
    program,
    trackId,
    graph,
    metrics,
    fullGraph,
    totalGenEdCredits: totalGenEdCredits(program, trackId),
    customCourseIds: new Set(customCourseIds),
  };
}

export interface ScheduleOptions {
  /** Course -> earliest term it may be counted as completed. Used by risk.ts's counterfactual. */
  notBefore?: Map<CourseId, TermRef>;
  /**
   * Course -> term the user dragged it to (future-term override). Force-places it there even if
   * prereqs/offering/credit-cap would normally forbid it (soft validation); violations land in
   * PlanResult.pinWarnings. Held back from every OTHER term's normal eligibility until its pinned
   * term arrives. If a course id is in BOTH notBefore and pinnedTerm, notBefore always wins for
   * that id in that call (delayIfFailed in risk.ts relies on this).
   */
  pinnedTerm?: Map<CourseId, TermRef>;
}

const MAX_TERMS = 20;

export function schedule(state: StudentState, ctx: SchedulingContext, options: ScheduleOptions = {}): PlanResult {
  const { program, trackId, graph, metrics } = ctx;
  const catalog = graph.courses;
  const notBefore = options.notBefore ?? new Map<CourseId, TermRef>();

  const pinnedTerm = options.pinnedTerm ?? new Map<CourseId, TermRef>();
  const pinWarnings: string[] = [];

  const completed = new Set<CourseId>([...state.completed, ...state.inProgress]);
  let term = state.startTerm;
  const terms: PlannedTerm[] = [];
  const unschedulable: CourseId[] = [];

  for (let guard = 0; guard < MAX_TERMS; guard++) {
    const resolved = resolveRequirements(program, trackId, catalog, completed, ctx.customCourseIds);
    const requirementsRemain =
      resolved.neededCourses.size > 0 || resolved.electivePools.some((p) => p.creditsNeeded > 0);
    if (!requirementsRemain) break;

    const remainingForDepth = new Set<CourseId>(resolved.neededCourses);
    for (const pool of resolved.electivePools) for (const id of pool.candidates) remainingForDepth.add(id);
    const depth = computeDepth(remainingForDepth, graph, state.willTakeSummer);

    const isEligible = (id: CourseId, alreadyPicked: CourseId[]): boolean => {
      const course = catalog.get(id);
      if (!course) return false;
      // notBefore always wins over a pin for the same id (see delayIfFailed in risk.ts) — a course
      // held back from other terms by its own pin must still respect a stricter notBefore bound.
      const pin = notBefore.has(id) ? undefined : pinnedTerm.get(id);
      if (pin && termKey(pin) !== termKey(term)) return false; // held back until its pinned term
      if (!course.offering.terms.includes(term.term)) return false;
      const earliest = notBefore.get(id);
      if (earliest && isBefore(term, earliest)) return false;
      const prereqCtx: SatisfiesContext = { completed, courses: catalog };
      if (!satisfies(course.prereq, prereqCtx)) return false;
      const coreqCtx: SatisfiesContext = { completed: new Set([...completed, ...alreadyPicked]), courses: catalog };
      return satisfies(course.coreq, coreqCtx);
    };

    const picked: CourseId[] = [];
    let creditsUsed = 0;

    // Pin force-placement — a user's explicit drag is the highest-priority claim on this term's
    // room, ahead of even the gen-ed reserve. Force-added regardless of prereq/offering/credit-cap
    // (soft validation): violations are recorded, never blocked. Runs first so the rest of this
    // term's picking correctly sees reduced headroom, rather than piling on top of an already-full
    // term. A course that would have landed here naturally anyway (via the required/elective passes
    // below) never reaches this loop's later iterations needing it, since isEligible's pin-gating
    // above already excludes it from every OTHER term — so it can only be forced here or land here
    // organically, never both.
    for (const [id, pin] of pinnedTerm) {
      if (notBefore.has(id)) continue; // notBefore wins; pin ignored for this course in this call
      if (termKey(pin) !== termKey(term)) continue;
      if (completed.has(id) || picked.includes(id)) continue;

      const course = catalog.get(id);
      if (!course) continue;
      const label = formatTermRef(term);
      if (!course.offering.terms.includes(term.term)) {
        pinWarnings.push(`${id} pinned to ${label}, but it isn't offered that term.`);
      }
      if (!satisfies(course.prereq, { completed, courses: catalog })) {
        pinWarnings.push(`${id} pinned to ${label}, but its prerequisite chain isn't completed by then.`);
      }
      const creditsAfter = creditsUsed + course.credits;
      if (creditsAfter > state.maxCreditsPerTerm) {
        pinWarnings.push(
          `${id} pinned to ${label}, but that pushes the term to ${creditsAfter} credits, over the ${state.maxCreditsPerTerm}-credit cap.`,
        );
      }
      picked.push(id);
      creditsUsed += course.credits;
    }

    const eligibleRequired = [...resolved.neededCourses]
      .filter((id) => isEligible(id, picked))
      .sort((a, b) => {
        const da = depth.get(a) ?? 0;
        const db = depth.get(b) ?? 0;
        if (db !== da) return db - da;
        const downA = metrics.downstream.get(a)?.size ?? 0;
        const downB = metrics.downstream.get(b)?.size ?? 0;
        if (downB !== downA) return downB - downA;
        return a.localeCompare(b);
      });

    for (const id of eligibleRequired) {
      if (picked.includes(id)) continue; // already force-placed by a pin matching this exact term
      const course = catalog.get(id)!;
      if (creditsUsed + course.credits > state.maxCreditsPerTerm) continue;
      if (!isEligible(id, picked)) continue; // coreq may depend on courses picked earlier this loop
      picked.push(id);
      creditsUsed += course.credits;
    }

    for (const pool of resolved.electivePools) {
      if (pool.creditsNeeded <= 0) continue;
      const eligibleElectives = pool.candidates
        .filter((id) => !picked.includes(id) && isEligible(id, picked))
        .sort((a, b) => (depth.get(a) ?? 0) - (depth.get(b) ?? 0));
      let poolCreditsThisTerm = 0;
      for (const id of eligibleElectives) {
        if (poolCreditsThisTerm >= pool.creditsNeeded) break;
        const course = catalog.get(id)!;
        if (creditsUsed + course.credits > state.maxCreditsPerTerm) continue;
        picked.push(id);
        creditsUsed += course.credits;
        poolCreditsThisTerm += course.credits;
      }
    }

    if (picked.length === 0 && resolved.neededCourses.size > 0) {
      const anyEverOffered = [...resolved.neededCourses].some((id) => (catalog.get(id)?.offering.terms.length ?? 0) > 0);
      if (!anyEverOffered) break; // nothing in remaining can ever be scheduled
      // else: nothing offered *this* term specifically — record the empty term and advance
    }

    terms.push({ term, courses: picked, credits: creditsUsed });
    for (const id of picked) completed.add(id);
    term = advance(term, state.willTakeSummer);
  }

  const finalResolved = resolveRequirements(program, trackId, catalog, completed, ctx.customCourseIds);
  for (const id of finalResolved.neededCourses) {
    if (!unschedulable.includes(id)) unschedulable.push(id);
  }

  // Safety net: a pin whose target term never actually came up in the plan (pinned beyond
  // MAX_TERMS, or to a stale term after entryTerm/startTerm changed) silently never force-places —
  // surface that instead of letting it disappear without explanation.
  for (const [id, pin] of pinnedTerm) {
    if (completed.has(id)) continue;
    pinWarnings.push(`${id} was pinned to ${formatTermRef(pin)}, but that term never came up in the plan.`);
  }

  return {
    terms,
    graduationTerm: terms.length > 0 ? terms[terms.length - 1].term : null,
    termsToGraduate: terms.length,
    unschedulable,
    pinWarnings,
  };
}
