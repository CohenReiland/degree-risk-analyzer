/**
 * A3 — Counterfactual delay, the headline metric. See docs/03-risk-model.md.
 *
 * A4 (true CPM slack) is skipped for this MVP per docs/07-timeline.md: a course is treated as
 * "on the critical path" exactly when delayIfFailed > 0, which this module already computes.
 */
import { advance, nextOfferingAtOrAfter, schedule, type SchedulingContext } from './scheduler';
import type { Course, CourseId, CourseRisk, PlanResult, ReqNode, RiskReport, StudentState, TermRef } from './types';

/**
 * Re-runs the schedule with `course`'s completion pushed to its next offering after the term the
 * baseline plan placed it in, and diffs `termsToGraduate`. Returns 0 for a course that isn't part
 * of the baseline plan (already completed, or the course is never offered again).
 *
 * `pinnedTerm` carries every user-set pin so OTHER courses' placements stay consistent during this
 * simulation — but `course`'s own pin (if any) is deliberately excluded: the whole point of this
 * counterfactual is "what if `course` is pushed later than planned," so a stale pin on `course`
 * itself can't be allowed to override the notBefore constraint this function is simulating.
 */
export function delayIfFailed(
  course: Course,
  state: StudentState,
  ctx: SchedulingContext,
  baseline: PlanResult,
  pinnedTerm: Map<CourseId, TermRef> = new Map(),
): number {
  const placedIn = baseline.terms.find((t) => t.courses.includes(course.id));
  if (!placedIn) return 0;

  const earliestRetake = advance(placedIn.term, state.willTakeSummer);
  const notBeforeTerm = nextOfferingAtOrAfter(course, earliestRetake, state.willTakeSummer);
  if (!notBeforeTerm) return Infinity; // never offered again after failing it

  const otherPins = new Map(pinnedTerm);
  otherPins.delete(course.id);

  const modified = schedule(state, ctx, {
    notBefore: new Map([[course.id, notBeforeTerm]]),
    pinnedTerm: otherPins,
  });
  return modified.termsToGraduate - baseline.termsToGraduate;
}

/**
 * Human-readable notes for every PLACEMENT/NARRATIVE node reachable in a prereq/coreq tree — the
 * "we made an assumption" text required by docs/02-data-model.md. DFS order; returns [] for a null
 * tree or a tree with no such nodes. Shared by RiskReport.warnings (collectStaticAssumptions below)
 * and CourseRisk.assumedPrereqNote (generateRiskReport).
 */
export function collectAssumptionNotes(node: ReqNode | null): string[] {
  if (!node) return [];
  switch (node.kind) {
    case 'PLACEMENT':
      return [`assumed satisfied — placement requirement "${node.description}".`];
    case 'NARRATIVE':
      return [`assumed satisfied — narrative requirement "${node.text}".`];
    case 'AND':
    case 'OR':
    case 'N_OF':
      return node.children.flatMap(collectAssumptionNotes);
    default:
      return [];
  }
}

function collectStaticAssumptions(node: ReqNode | null, courseId: CourseId, warnings: string[]): void {
  for (const note of collectAssumptionNotes(node)) warnings.push(`${courseId}: ${note}`);
}

function buildExplanation(
  courseId: CourseId,
  course: Course,
  delay: number,
  downstreamCount: number,
): string[] {
  const bullets: string[] = [];

  if (delay > 0) {
    bullets.push(`Failing ${courseId} pushes graduation back ${delay} term${delay === 1 ? '' : 's'}.`);
  } else if (Number.isFinite(delay)) {
    bullets.push(`Failing ${courseId} does not change the graduation term — there is slack to retake it.`);
  } else {
    bullets.push(`${courseId} is never offered again after this point — failing it would block graduation entirely.`);
  }

  if (downstreamCount > 0) {
    bullets.push(
      `Required by ${downstreamCount} remaining course${downstreamCount === 1 ? '' : 's'}, directly or indirectly.`,
    );
  }

  const termsOffered = course.offering.terms.length;
  if (termsOffered === 1) {
    bullets.push(`Only offered in ${course.offering.terms[0].toLowerCase()} — missing it costs a full year, not a term.`);
  } else if (termsOffered >= 2) {
    bullets.push(`Offered in ${course.offering.terms.join(' and ').toLowerCase()}, which limits the damage of a miss.`);
  }

  if (course.offering.confidence === 'LOW') {
    bullets.push('Offering terms are assumed, not confirmed — treat this number as a lower bound.');
  }

  return bullets;
}

export interface RiskReportOptions {
  keystoneCount?: number;
  pinnedTerm?: Map<CourseId, TermRef>;
}

/**
 * Runs the full risk analysis for a student: baseline plan, per-course counterfactual delay
 * (~1 schedule() run per remaining course), composite score, and overall risk band.
 */
export function generateRiskReport(
  state: StudentState,
  ctx: SchedulingContext,
  options: RiskReportOptions = {},
): RiskReport {
  const keystoneCount = options.keystoneCount ?? 5;
  const pinnedTerm = options.pinnedTerm ?? new Map<CourseId, TermRef>();
  const baseline = schedule(state, ctx, { pinnedTerm });

  // CUSTOM-flagged courses (student-added gen-ed cards) are scheduled like any other required
  // course, but are not real catalog data — they must never appear as a risk/keystone row.
  const remainingIds = new Set<CourseId>();
  for (const plannedTerm of baseline.terms) {
    for (const id of plannedTerm.courses) {
      if (ctx.graph.courses.get(id)?.flags.includes('CUSTOM')) continue;
      remainingIds.add(id);
    }
  }

  interface Raw {
    id: CourseId;
    course: Course;
    delay: number;
    downstreamCount: number;
    chainDepth: number;
    termsOffered: number;
  }

  const raw: Raw[] = [];
  for (const id of remainingIds) {
    const course = ctx.graph.courses.get(id);
    if (!course) continue;
    const delay = delayIfFailed(course, state, ctx, baseline, pinnedTerm);
    const downstreamCount = [...(ctx.metrics.downstream.get(id) ?? [])].filter((d) => remainingIds.has(d)).length;
    const chainDepth = ctx.metrics.chainDepth.get(id) ?? 0;
    raw.push({ id, course, delay, downstreamCount, chainDepth, termsOffered: course.offering.terms.length });
  }

  const finiteDelays = raw.map((r) => (Number.isFinite(r.delay) ? r.delay : 0));
  const maxDelay = Math.max(1, ...finiteDelays);
  const maxDownstream = Math.max(1, ...raw.map((r) => r.downstreamCount));

  const courses: CourseRisk[] = raw
    .map((r): CourseRisk => {
      const boundedDelay = Number.isFinite(r.delay) ? r.delay : maxDelay;
      const onCriticalPath = r.delay > 0 || !Number.isFinite(r.delay);
      const slackTerms = onCriticalPath ? 0 : 4; // A4 skipped for MVP: slack derived from delayIfFailed
      const offeringScarcity = r.termsOffered > 0 ? 1 / r.termsOffered : 1;

      const delayComponent = boundedDelay / maxDelay;
      const downstreamComponent = r.downstreamCount / maxDownstream;
      const scarcityComponent = Math.max(0, 1 - r.termsOffered / 3);
      const slackComponent = 1 - Math.min(slackTerms, 4) / 4;
      const score = Math.round(
        100 * (0.5 * delayComponent + 0.2 * downstreamComponent + 0.2 * scarcityComponent + 0.1 * slackComponent),
      );
      const assumedNotes = [...collectAssumptionNotes(r.course.prereq), ...collectAssumptionNotes(r.course.coreq)];

      return {
        course: r.id,
        delayIfFailed: r.delay,
        slackTerms,
        downstreamCount: r.downstreamCount,
        chainDepth: r.chainDepth,
        offeringScarcity,
        score: Math.min(100, Math.max(0, score)),
        explanation: buildExplanation(r.id, r.course, r.delay, r.downstreamCount),
        assumedPrereqNote: assumedNotes.length > 0 ? assumedNotes.join(' ') : null,
      };
    })
    .sort((a, b) => b.score - a.score);

  const keystones = [...courses]
    .sort((a, b) => {
      const delayDiff = (Number.isFinite(b.delayIfFailed) ? b.delayIfFailed : Infinity) -
        (Number.isFinite(a.delayIfFailed) ? a.delayIfFailed : Infinity);
      if (delayDiff !== 0) return delayDiff;
      return b.score - a.score;
    })
    .slice(0, keystoneCount);

  const totalRemaining = courses.length;
  const zeroSlackRemaining = courses.filter((c) => c.slackTerms === 0).length;
  const maxDelayAmongRemaining = courses.reduce(
    (max, c) => Math.max(max, Number.isFinite(c.delayIfFailed) ? c.delayIfFailed : max),
    0,
  );
  const overallScoreRaw =
    100 *
    (0.6 * (totalRemaining > 0 ? zeroSlackRemaining / totalRemaining : 0) + 0.4 * Math.min(1, maxDelayAmongRemaining / 4));
  const overallScore = Math.min(100, Math.max(0, Math.round(overallScoreRaw)));
  const band: RiskReport['overallRisk']['band'] = overallScore < 30 ? 'LOW' : overallScore <= 60 ? 'MODERATE' : 'HIGH';
  const drivers = keystones
    .filter((k) => k.delayIfFailed > 0)
    .slice(0, 3)
    .map((k) => `${k.course} (+${Number.isFinite(k.delayIfFailed) ? k.delayIfFailed : '∞'} term${k.delayIfFailed === 1 ? '' : 's'} if failed)`);

  const warnings = [...ctx.graph.warnings];
  for (const id of remainingIds) {
    const course = ctx.graph.courses.get(id);
    if (!course) continue;
    if (course.offering.confidence === 'LOW') {
      warnings.push(`${id}: offering terms are assumed (${course.offering.source}), not confirmed.`);
    }
    if (course.flags.includes('PREREQ_UNPARSED')) warnings.push(`${id}: prerequisite text could not be parsed.`);
    if (course.flags.includes('PREREQ_AMBIGUOUS')) warnings.push(`${id}: prerequisite has multiple valid readings.`);
    collectStaticAssumptions(course.prereq, id, warnings);
    collectStaticAssumptions(course.coreq, id, warnings);
  }

  // Courses the scheduler could never place (e.g. an unsatisfiable prereq chain) never appear in
  // `remainingIds`, but PlanResult.unschedulable must still surface — see docs/02-data-model.md.
  for (const id of baseline.unschedulable) {
    if (remainingIds.has(id)) continue;
    warnings.push(`${id}: could not be scheduled — its prerequisite chain can never be satisfied.`);
    const course = ctx.graph.courses.get(id);
    if (course?.offering.confidence === 'LOW') {
      warnings.push(`${id}: offering terms are assumed (${course.offering.source}), not confirmed.`);
    }
  }

  return {
    baseline,
    courses,
    keystones,
    overallRisk: { score: overallScore, band, drivers },
    warnings,
  };
}
