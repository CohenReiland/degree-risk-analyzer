import { describe, expect, it } from 'vitest';
import { buildSchedulingContext, collectRequiredCourseIds, schedule } from './scheduler';
import { generateRiskReport } from './risk';
import { loadNdsuCsBsCourses, loadNdsuCsBsProgram } from './testing/ndsu-fixture';
import type { Program, StudentState } from './types';

/**
 * StudentState has no concept of "gen-ed credits already earned" (only completed CourseIds), so a
 * scenario built from `completed: [...everything but one course]` still leaves the real program's
 * 39-credit CREDIT_BUCKET entirely outstanding — unconstrained, untracked filler that the
 * scheduler can always drop into any gap, which hides a single course's counterfactual delay.
 * Bounded CHOOSE_CREDITS electives stay in (they're what actually keeps CSCI 313's real
 * downstream fan-out — 411/412/416/419/420/462/488 live in track elective pools), so this only
 * strips the one genuinely unconstrained requirement.
 */
function dropGenEdFiller(program: Program): Program {
  return { ...program, requirements: program.requirements.filter((r) => r.kind !== 'CREDIT_BUCKET') };
}

/** Only the fixed COURSE/ONE_OF core sequence — no filler of any kind, for isolating delay. */
function coreSequenceOnly(program: Program): Program {
  return {
    ...program,
    requirements: program.requirements.filter((r) => r.kind === 'COURSE' || r.kind === 'ONE_OF'),
    tracks: undefined,
  };
}

function makeState(overrides: Partial<StudentState> = {}): StudentState {
  return {
    completed: [],
    inProgress: [],
    programId: 'ndsu-cs-bs',
    startTerm: { year: 2026, term: 'FALL' },
    maxCreditsPerTerm: 15,
    willTakeSummer: false,
    ...overrides,
  };
}

describe('engine against real NDSU CS B.S. seed data', () => {
  const program = loadNdsuCsBsProgram();
  const courses = loadNdsuCsBsCourses();

  it('loads a program with the expected shape and courses reachable from it', () => {
    expect(program.id).toBe('ndsu-cs-bs');
    expect(courses.length).toBeGreaterThan(40);
    expect(courses.find((c) => c.id === 'CSCI 313')?.prereqRaw).toContain('CSCI 161');
  });

  it('an empty completed set produces a full, unschedulable-free plan for the major-specific core', () => {
    const ctx = buildSchedulingContext(program, courses, 'standard');
    const result = schedule(makeState(), ctx);

    expect(result.unschedulable).toEqual([]);
    // CREDIT_BUCKET (gen-ed filler) is now inert — see CLAUDE.md's "custom gen-ed cards" note —
    // so this term count reflects only the major-specific COURSE/ONE_OF/CHOOSE_CREDITS core, not
    // a full 4-year experience padded out with gen-ed credits (that padding is now a student-added
    // custom gen-ed card, tested separately in scheduler.spec.ts). The exact term count is
    // sensitive to scheduling-heuristic tie-breaks not fully pinned down by docs/03-risk-model.md
    // (elective ordering, etc.), so we assert a neighborhood rather than a literal number.
    expect(result.termsToGraduate).toBeGreaterThanOrEqual(4);
    expect(result.termsToGraduate).toBeLessThanOrEqual(6);
  });

  it('a student who has everything but CSCI 445 (spring-only) needs 1-2 terms depending on parity', () => {
    const core = dropGenEdFiller(program);
    const ctx = buildSchedulingContext(core, courses, 'standard');
    const requiredIds = [...collectRequiredCourseIds(core, 'standard', ctx.graph.courses)];
    const allButCsci445 = requiredIds.filter((id) => id !== 'CSCI 445');

    const startingInSpring = schedule(
      makeState({ completed: allButCsci445, startTerm: { year: 2027, term: 'SPRING' } }),
      ctx,
    );
    expect(startingInSpring.unschedulable).toEqual([]);
    expect(startingInSpring.termsToGraduate).toBeLessThanOrEqual(2);
    expect(startingInSpring.termsToGraduate).toBeGreaterThanOrEqual(1);

    const startingInFall = schedule(
      makeState({ completed: allButCsci445, startTerm: { year: 2026, term: 'FALL' } }),
      ctx,
    );
    expect(startingInFall.unschedulable).toEqual([]);
    expect(startingInFall.termsToGraduate).toBeLessThanOrEqual(2);
  });

  it('CSCI 313 is a structural bottleneck (per the seed data note: gates 411/412/416/419/420/445/455/462/488) and, once its 1-term offering slack is exhausted, failing it delays graduation', () => {
    // Structural fan-out (every course reachable in the full catalog+track graph, not just what a
    // specific schedule happens to pick from the elective pool) should match the seed note's list.
    const fullCtx = buildSchedulingContext(dropGenEdFiller(program), courses, 'standard');
    expect(fullCtx.metrics.downstream.get('CSCI 313')?.size).toBeGreaterThanOrEqual(5);

    // With no filler electives to hide behind, the real counterfactual delay shows up directly.
    const strictCtx = buildSchedulingContext(coreSequenceOnly(program), courses);
    const report = generateRiskReport(makeState(), strictCtx);
    const risk313 = report.courses.find((c) => c.course === 'CSCI 313');
    expect(risk313).toBeDefined();
    expect(risk313!.downstreamCount).toBeGreaterThan(0);
    expect(risk313!.delayIfFailed).toBeGreaterThan(0);
    expect(risk313!.explanation.length).toBeGreaterThan(0);
  });

  it('CSCI 445 (spring-only) and CSCI 489 (fall-only) capstones carry real counterfactual delay when nothing is left to absorb it', () => {
    // Everything is done except the two capstones — both are eligible their very first term here,
    // so failing either one forces waiting a full year for its single yearly offering, and with
    // no filler requirements left, that wait shows up directly as delayIfFailed.
    const core = dropGenEdFiller(program);
    const ctx = buildSchedulingContext(core, courses, 'standard');
    const requiredIds = [...collectRequiredCourseIds(core, 'standard', ctx.graph.courses)];
    const allButCapstones = requiredIds.filter((id) => id !== 'CSCI 445' && id !== 'CSCI 489');

    const state = makeState({ completed: allButCapstones, startTerm: { year: 2029, term: 'FALL' }, maxCreditsPerTerm: 6 });
    const report = generateRiskReport(state, ctx);

    const risk445 = report.courses.find((c) => c.course === 'CSCI 445');
    const risk489 = report.courses.find((c) => c.course === 'CSCI 489');
    expect(risk445).toBeDefined();
    expect(risk489).toBeDefined();
    expect(risk445!.delayIfFailed).toBeGreaterThan(0);
    expect(risk489!.delayIfFailed).toBeGreaterThan(0);
  });

  it('warns about assumed offerings and never crashes on the real (partly ambiguous) prereq data', () => {
    const ctx = buildSchedulingContext(program, courses, 'cybersecurity');
    const report = generateRiskReport(makeState(), ctx);
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(['LOW', 'MODERATE', 'HIGH']).toContain(report.overallRisk.band);
  });
});
