/**
 * Backward-fill heuristic for completed courses' historical term placement. See CLAUDE.md's
 * "Generate Schedule" section for why this exists: the forward scheduler (scheduler.ts) only
 * ever treats `completed` as an eligibility filter — it has no notion of *when* a completed
 * course was taken. This module is the one place that guesses, so the Plan tab's past-term
 * columns aren't left permanently empty until a student manually drags every chip.
 *
 * Deliberately does NOT hard-gate placement on prerequisite satisfaction the way the forward
 * scheduler does: these courses are already completed, so this is best-effort chronological
 * bookkeeping, not a constraint the engine must enforce. Topological order is used only as a
 * placement priority (prereqs sort first). Offering-term and credit-cap constraints are real
 * and are enforced.
 */
import type { CourseGraph } from './graph';
import { advance, retreat, termKey, topoOrderWithin } from './scheduler';
import type { CourseId, TermRef } from './types';

export interface BackfillResult {
  /** Existing manual assignments, unchanged, plus newly auto-placed courses. */
  assignments: Map<CourseId, TermRef>;
  /** Same as the input entryTerm, unless overflow pushed it earlier to fit everything in. */
  entryTerm: TermRef;
}

const MAX_TERMS = 60;

interface SimulationResult {
  placed: Map<CourseId, TermRef>;
  /** termKey of the last term this pass actually touched (placed something in, or reached while
   *  still trying). Used to detect whether the pass ran into/past startTerm. */
  lastTermKey: number;
}

/**
 * One forward pass: place `order` (already topo-sorted, prereqs first) starting at `start`,
 * respecting offering terms and credit caps. `seedCreditsPerTerm` carries the credit totals of
 * courses the student already manually placed, so auto-placement never overloads a term they
 * hand-populated.
 */
function simulate(
  order: CourseId[],
  start: TermRef,
  willTakeSummer: boolean,
  maxCreditsPerTerm: number,
  fullGraph: CourseGraph,
  seedCreditsPerTerm: Map<number, number>,
): SimulationResult {
  const placed = new Map<CourseId, TermRef>();
  const creditsPerTerm = new Map(seedCreditsPerTerm);
  let remaining = order;
  let term = start;
  let lastTermKey = termKey(start);

  for (let guard = 0; guard < MAX_TERMS && remaining.length > 0; guard++) {
    const key = termKey(term);
    let used = creditsPerTerm.get(key) ?? 0;
    const stillRemaining: CourseId[] = [];

    for (const id of remaining) {
      const course = fullGraph.courses.get(id);
      const credits = course?.credits ?? 3;
      // A course with no offering data (or genuinely never offered) can't ever satisfy a
      // terms.includes() check — bypass it rather than leaving the course stuck forever.
      const offeredTerms = course && course.offering.terms.length > 0 ? course.offering.terms : null;
      if (offeredTerms && !offeredTerms.includes(term.term)) {
        stillRemaining.push(id);
        continue;
      }
      // A single item bigger than the whole cap (e.g. a large aggregate custom gen-ed card) must
      // still get placed somewhere — let it occupy an otherwise-empty term by itself rather than
      // blocking forever; it just can't stack on top of anything else already in that term.
      if (used > 0 && used + credits > maxCreditsPerTerm) {
        stillRemaining.push(id);
        continue;
      }
      placed.set(id, term);
      used += credits;
      creditsPerTerm.set(key, used);
    }

    remaining = stillRemaining;
    lastTermKey = key;
    if (remaining.length > 0) term = advance(term, willTakeSummer);
  }

  return { placed, lastTermKey };
}

/**
 * Auto-places completed courses that don't already have a manual `completedTermAssignments`
 * entry into past-term slots between `entryTerm` and `startTerm`. If everything doesn't fit in
 * that span, `entryTerm` is pushed backward (one term at a time, re-simulating each time) until
 * it does, bounded by MAX_TERMS retries. Courses that still can't be placed within that bound are
 * simply left out of the result — they stay in the caller's "unplaced" bucket for manual
 * drag-placement, same as today.
 */
export function backfillCompletedTerms(
  completed: Iterable<CourseId>,
  existingAssignments: Map<CourseId, TermRef>,
  entryTerm: TermRef,
  startTerm: TermRef,
  maxCreditsPerTerm: number,
  willTakeSummer: boolean,
  fullGraph: CourseGraph,
): BackfillResult {
  const toPlace = new Set<CourseId>([...completed].filter((id) => !existingAssignments.has(id)));
  if (toPlace.size === 0) return { assignments: existingAssignments, entryTerm };

  const order = topoOrderWithin(toPlace, fullGraph);

  const seedCreditsPerTerm = new Map<number, number>();
  for (const [id, term] of existingAssignments) {
    const credits = fullGraph.courses.get(id)?.credits ?? 0;
    const key = termKey(term);
    seedCreditsPerTerm.set(key, (seedCreditsPerTerm.get(key) ?? 0) + credits);
  }

  let candidateEntry = entryTerm;
  let result = simulate(order, candidateEntry, willTakeSummer, maxCreditsPerTerm, fullGraph, seedCreditsPerTerm);

  for (let guard = 0; guard < MAX_TERMS && result.lastTermKey >= termKey(startTerm); guard++) {
    candidateEntry = retreat(candidateEntry, willTakeSummer);
    result = simulate(order, candidateEntry, willTakeSummer, maxCreditsPerTerm, fullGraph, seedCreditsPerTerm);
  }

  const assignments = new Map(existingAssignments);
  for (const [id, term] of result.placed) assignments.set(id, term);

  return { assignments, entryTerm: candidateEntry };
}
