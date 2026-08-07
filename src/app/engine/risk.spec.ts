import { describe, expect, it } from 'vitest';
import { buildSchedulingContext, schedule } from './scheduler';
import { collectAssumptionNotes, delayIfFailed, generateRiskReport } from './risk';
import type { Course, Offering, Program, ReqNode, StudentState } from './types';

function offering(terms: Offering['terms'], confidence: Offering['confidence'] = 'HIGH'): Offering {
  return { terms, source: 'CATALOG_EXPLICIT', confidence };
}

function makeCourse(id: string, opts: Partial<Course> & { prereq?: ReqNode | null } = {}): Course {
  const [subject, number] = id.split(' ');
  return {
    id,
    subject,
    number,
    title: id,
    credits: opts.credits ?? 3,
    prereq: opts.prereq ?? null,
    coreq: opts.coreq ?? null,
    prereqRaw: null,
    coreqRaw: null,
    offering: opts.offering ?? offering(['FALL', 'SPRING']),
    flags: opts.flags ?? [],
  };
}

function makeState(overrides: Partial<StudentState> = {}): StudentState {
  return {
    completed: [],
    inProgress: [],
    programId: 'test',
    startTerm: { year: 2026, term: 'FALL' },
    maxCreditsPerTerm: 3,
    willTakeSummer: false,
    ...overrides,
  };
}

const courseNode = (id: string): ReqNode => ({ kind: 'COURSE', course: id });

describe('delayIfFailed / generateRiskReport', () => {
  it('failing a gating freshman course (CSCI 161-like) produces a delay and is the top keystone', () => {
    // CSCI 161 gates four downstream courses, each of which gates nothing further. It is
    // fall-only, like many true gating intro courses, so a fail costs a full extra year, not a
    // semester, and there is nothing else required for the scheduler to fill the gap with.
    const gate = makeCourse('CSCI 161', { offering: offering(['FALL']) });
    const downstream = ['CSCI 213', 'CSCI 222', 'CSCI 313', 'CSCI 336'].map((id) =>
      makeCourse(id, { prereq: courseNode('CSCI 161') }),
    );

    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [
        { kind: 'COURSE', course: 'CSCI 161' },
        ...downstream.map((c) => ({ kind: 'COURSE' as const, course: c.id })),
      ],
    };

    const ctx = buildSchedulingContext(program, [gate, ...downstream]);
    const report = generateRiskReport(makeState({ maxCreditsPerTerm: 3 }), ctx);

    const gateRisk = report.courses.find((c) => c.course === 'CSCI 161')!;
    expect(gateRisk.delayIfFailed).toBeGreaterThan(0);
    expect(gateRisk.downstreamCount).toBe(4);
    expect(report.keystones[0].course).toBe('CSCI 161');
  });

  it('failing a fall-only capstone (CSCI 489-like) as a senior costs 2 terms', () => {
    const capstone = makeCourse('CSCI 489', { offering: offering(['FALL']) });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'CSCI 489' }],
    };
    const ctx = buildSchedulingContext(program, [capstone]);
    const state = makeState({ startTerm: { year: 2029, term: 'FALL' } }); // "senior fall": only this course remains
    const baseline = schedule(state, ctx);

    expect(baseline.termsToGraduate).toBe(1);
    expect(baseline.terms[0].courses).toEqual(['CSCI 489']);

    const delay = delayIfFailed(capstone, state, ctx, baseline);
    expect(delay).toBe(2);
  });

  it('a course with slack (plenty of independent required courses to absorb a delay) reports delayIfFailed 0 and slackTerms > 0', () => {
    // A has generous offering and no dependents. Several other independent, equally-unconstrained
    // required courses fill out the rest of the plan (one per term, since maxCreditsPerTerm only
    // fits one at a time) — that gives the scheduler enough freed-up terms elsewhere to absorb A
    // being pushed back a term without changing the overall termsToGraduate.
    const a = makeCourse('A');
    const buffers = ['B1', 'B2', 'B3', 'B4', 'B5'].map((id) => makeCourse(id));
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 18,
      requirements: [a, ...buffers].map((c) => ({ kind: 'COURSE' as const, course: c.id })),
    };
    const ctx = buildSchedulingContext(program, [a, ...buffers]);
    const state = makeState({ maxCreditsPerTerm: 3 });
    const report = generateRiskReport(state, ctx);
    const aRisk = report.courses.find((c) => c.course === 'A')!;
    expect(aRisk.delayIfFailed).toBe(0);
    expect(aRisk.slackTerms).toBeGreaterThan(0);
  });

  it('every CourseRisk ships a non-empty explanation', () => {
    const a = makeCourse('A');
    const b = makeCourse('B', { prereq: courseNode('A') });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 6,
      requirements: [
        { kind: 'COURSE', course: 'A' },
        { kind: 'COURSE', course: 'B' },
      ],
    };
    const ctx = buildSchedulingContext(program, [a, b]);
    const report = generateRiskReport(makeState(), ctx);
    for (const risk of report.courses) {
      expect(risk.explanation.length).toBeGreaterThan(0);
    }
  });

  it('overallRisk band is LOW/MODERATE/HIGH consistent with its score', () => {
    const a = makeCourse('A');
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a]);
    const report = generateRiskReport(makeState(), ctx);
    expect(['LOW', 'MODERATE', 'HIGH']).toContain(report.overallRisk.band);
    if (report.overallRisk.score < 30) expect(report.overallRisk.band).toBe('LOW');
    if (report.overallRisk.score > 60) expect(report.overallRisk.band).toBe('HIGH');
  });

  it('surfaces stub/cycle warnings from the graph and assumed-offering warnings', () => {
    const a = makeCourse('A', { prereq: courseNode('MISSING 999'), offering: offering(['FALL'], 'LOW') });
    (a.offering as Offering).source = 'DEFAULT_ASSUMED';
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a]);
    const report = generateRiskReport(makeState(), ctx);
    expect(report.warnings.some((w) => w.includes('MISSING 999'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('A') && w.includes('assumed'))).toBe(true);
  });

  it('excludes CUSTOM-flagged courses from courses/keystones even when scheduled in the baseline', () => {
    const a = makeCourse('A');
    const custom = makeCourse('CUSTOM-GENED-1', { flags: ['CUSTOM'] });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a, custom], undefined, ['CUSTOM-GENED-1']);
    const report = generateRiskReport(makeState({ maxCreditsPerTerm: 6 }), ctx);

    expect(report.baseline.terms.some((t) => t.courses.includes('CUSTOM-GENED-1'))).toBe(true);
    expect(report.courses.some((c) => c.course === 'CUSTOM-GENED-1')).toBe(false);
    expect(report.keystones.some((c) => c.course === 'CUSTOM-GENED-1')).toBe(false);
  });
});

describe('collectAssumptionNotes / CourseRisk.assumedPrereqNote', () => {
  it('returns [] for a null tree', () => {
    expect(collectAssumptionNotes(null)).toEqual([]);
  });

  it('returns a one-element array for a single PLACEMENT node', () => {
    const notes = collectAssumptionNotes({ kind: 'PLACEMENT', description: 'MATH 105 or higher' });
    expect(notes).toEqual(['assumed satisfied — placement requirement "MATH 105 or higher".']);
  });

  it('returns a one-element array for a single NARRATIVE node', () => {
    const notes = collectAssumptionNotes({ kind: 'NARRATIVE', text: 'Programming skill in another language' });
    expect(notes).toEqual(['assumed satisfied — narrative requirement "Programming skill in another language".']);
  });

  it('returns [] for COURSE/STANDING/CREDITS nodes', () => {
    expect(collectAssumptionNotes(courseNode('A'))).toEqual([]);
    expect(collectAssumptionNotes({ kind: 'STANDING', level: 'JUNIOR' })).toEqual([]);
    expect(collectAssumptionNotes({ kind: 'CREDITS', min: 60 })).toEqual([]);
  });

  it('recurses through AND/OR/N_OF and only surfaces the PLACEMENT/NARRATIVE leaves', () => {
    const tree: ReqNode = { kind: 'AND', children: [courseNode('A'), { kind: 'PLACEMENT', description: 'placed' }] };
    expect(collectAssumptionNotes(tree)).toEqual(['assumed satisfied — placement requirement "placed".']);
  });

  it('collects every assumption in a tree, not just the first', () => {
    const tree: ReqNode = {
      kind: 'AND',
      children: [
        { kind: 'PLACEMENT', description: 'placed' },
        { kind: 'NARRATIVE', text: 'narrated' },
      ],
    };
    expect(collectAssumptionNotes(tree)).toEqual([
      'assumed satisfied — placement requirement "placed".',
      'assumed satisfied — narrative requirement "narrated".',
    ]);
  });

  it('generateRiskReport sets assumedPrereqNote for a course with a PLACEMENT prereq', () => {
    const a = makeCourse('A', { prereq: { kind: 'PLACEMENT', description: 'MATH 105 or higher' } });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a]);
    const report = generateRiskReport(makeState(), ctx);
    const riskA = report.courses.find((c) => c.course === 'A')!;
    expect(riskA.assumedPrereqNote).not.toBeNull();
    expect(riskA.assumedPrereqNote).toContain('MATH 105 or higher');
  });

  it('generateRiskReport leaves assumedPrereqNote null for an ordinary COURSE prereq', () => {
    const a = makeCourse('A');
    const b = makeCourse('B', { prereq: courseNode('A') });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 6,
      requirements: [
        { kind: 'COURSE', course: 'A' },
        { kind: 'COURSE', course: 'B' },
      ],
    };
    const ctx = buildSchedulingContext(program, [a, b]);
    const report = generateRiskReport(makeState(), ctx);
    const riskB = report.courses.find((c) => c.course === 'B')!;
    expect(riskB.assumedPrereqNote).toBeNull();
  });

  it('checks coreq as well as prereq for assumptions', () => {
    const a = makeCourse('A', { prereq: null, coreq: { kind: 'NARRATIVE', text: 'Programming skill in another language' } });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a]);
    const report = generateRiskReport(makeState(), ctx);
    const riskA = report.courses.find((c) => c.course === 'A')!;
    expect(riskA.assumedPrereqNote).not.toBeNull();
    expect(riskA.assumedPrereqNote).toContain('Programming skill in another language');
  });

  it('regression: RiskReport.warnings wording for a PLACEMENT prereq is unchanged after the refactor', () => {
    const a = makeCourse('A', { prereq: { kind: 'PLACEMENT', description: 'MATH 105 or higher' } });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a]);
    const report = generateRiskReport(makeState(), ctx);
    expect(report.warnings).toContain('A: assumed satisfied — placement requirement "MATH 105 or higher".');
  });
});

describe('pinnedTerm threading through generateRiskReport / delayIfFailed', () => {
  it('generateRiskReport forwards pinnedTerm into the baseline', () => {
    const a = makeCourse('A');
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a]);
    const report = generateRiskReport(makeState(), ctx, {
      pinnedTerm: new Map([['A', { year: 2027, term: 'SPRING' }]]),
    });
    const placedIn = report.baseline.terms.find((t) => t.courses.includes('A'));
    expect(placedIn?.term).toEqual({ year: 2027, term: 'SPRING' });
  });

  it("delayIfFailed ignores a course's own pin for its own counterfactual, while a different course's pin still holds", () => {
    const a = makeCourse('A');
    const b = makeCourse('B');
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 6,
      requirements: [
        { kind: 'COURSE', course: 'A' },
        { kind: 'COURSE', course: 'B' },
      ],
    };
    const ctx = buildSchedulingContext(program, [a, b]);
    const state = makeState();
    const baseline = schedule(state, ctx); // A and B are independent — baseline is 2 terms

    // A is (nonsensically) pinned back to where it started, and B is pinned far into the future.
    // If the self-pin were honored, delayIfFailed would think "A never moved" and could report 0.
    // If B's pin were dropped, B would simply fill the gap A's delay opens up, also masking the
    // delay. Neither can happen: the counterfactual must genuinely re-simulate A being pushed
    // later while B stays held back by its own pin, which forces real idle terms.
    const pins = new Map([
      ['A', baseline.terms[0].term],
      ['B', { year: 2035, term: 'FALL' as const }],
    ]);
    const delay = delayIfFailed(a, state, ctx, baseline, pins);
    expect(delay).toBeGreaterThan(0);
  });

  it('report.baseline.pinWarnings surfaces through generateRiskReport', () => {
    const a = makeCourse('A', { offering: offering(['SPRING']) });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a]);
    const report = generateRiskReport(makeState(), ctx, {
      pinnedTerm: new Map([['A', { year: 2026, term: 'FALL' }]]), // A is spring-only
    });
    expect(report.baseline.pinWarnings.some((w) => w.includes('A') && w.includes("isn't offered that term"))).toBe(true);
  });
});
