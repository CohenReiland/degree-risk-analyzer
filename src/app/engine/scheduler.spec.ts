import { describe, expect, it } from 'vitest';
import { advance, buildSchedulingContext, collectRequiredCourseIds, customCourseToCourse, isBefore, schedule, termKey } from './scheduler';
import type { Course, CustomCourse, Offering, Program, ReqNode, StudentState, TermRef } from './types';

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
    coreq: null,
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

describe('advance', () => {
  it('follows Fall -> Spring(y+1) -> [Summer(y+1)] -> Fall(y+1)', () => {
    expect(advance({ year: 2026, term: 'FALL' }, false)).toEqual({ year: 2027, term: 'SPRING' });
    expect(advance({ year: 2027, term: 'SPRING' }, false)).toEqual({ year: 2027, term: 'FALL' });
    expect(advance({ year: 2027, term: 'SPRING' }, true)).toEqual({ year: 2027, term: 'SUMMER' });
    expect(advance({ year: 2027, term: 'SUMMER' }, true)).toEqual({ year: 2027, term: 'FALL' });
  });

  it('termKey/isBefore agree with chronological order', () => {
    const a: TermRef = { year: 2026, term: 'FALL' };
    const b: TermRef = { year: 2027, term: 'SPRING' };
    expect(isBefore(a, b)).toBe(true);
    expect(termKey(a)).toBeLessThan(termKey(b));
  });
});

describe('schedule', () => {
  it('places a two-course linear chain across two terms, one per term', () => {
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
    const result = schedule(makeState(), ctx);

    expect(result.unschedulable).toEqual([]);
    expect(result.termsToGraduate).toBe(2);
    expect(result.terms[0].courses).toEqual(['A']);
    expect(result.terms[1].courses).toEqual(['B']);
  });

  it('an empty completed set finishes a fully-satisfiable program with no unschedulable courses', () => {
    const a = makeCourse('A');
    const b = makeCourse('B', { prereq: courseNode('A') });
    const c = makeCourse('C', { prereq: courseNode('B') });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 9,
      requirements: [
        { kind: 'COURSE', course: 'A' },
        { kind: 'COURSE', course: 'B' },
        { kind: 'COURSE', course: 'C' },
      ],
    };
    const ctx = buildSchedulingContext(program, [a, b, c]);
    const result = schedule(makeState(), ctx);
    expect(result.unschedulable).toEqual([]);
    expect(result.termsToGraduate).toBe(3);
  });

  it('a fall-only course whose dependent is fall-only burns an idle term in between (wait of 2)', () => {
    const a = makeCourse('A', { offering: offering(['FALL']) });
    const b = makeCourse('B', { prereq: courseNode('A'), offering: offering(['FALL']) });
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
    const result = schedule(makeState(), ctx);

    expect(result.termsToGraduate).toBe(3);
    expect(result.terms[0].courses).toEqual(['A']);
    expect(result.terms[1].courses).toEqual([]);
    expect(result.terms[2].courses).toEqual(['B']);
  });

  it('a course with no offering terms is reported unschedulable, and the scheduler does not hang', () => {
    const a = makeCourse('A', { offering: { terms: [], source: 'DEFAULT_ASSUMED', confidence: 'LOW' } });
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
    const result = schedule(makeState(), ctx);
    expect(result.unschedulable).toEqual(['A']);
  });

  it('ONE_OF: CSCI 160 alone satisfies the bundle just as well as CSCI 227 + CSCI 228', () => {
    const c160 = makeCourse('CSCI 160');
    const c227 = makeCourse('CSCI 227');
    const c228 = makeCourse('CSCI 228', { prereq: courseNode('CSCI 227') });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [
        { kind: 'ONE_OF', label: 'Intro sequence', options: [['CSCI 160'], ['CSCI 227', 'CSCI 228']] },
      ],
    };
    const ctx = buildSchedulingContext(program, [c160, c227, c228]);

    const already160 = schedule(makeState({ completed: ['CSCI 160'] }), ctx);
    expect(already160.termsToGraduate).toBe(0);
    expect(already160.unschedulable).toEqual([]);

    const fromScratch = schedule(makeState(), ctx);
    expect(fromScratch.unschedulable).toEqual([]);
    expect(fromScratch.termsToGraduate).toBeGreaterThan(0);
  });

  it('CHOOSE_CREDITS fills from the pool cheapest-first until the credit target is met', () => {
    const elective1 = makeCourse('ELEC 100', { credits: 3 } as Partial<Course>);
    const elective2 = makeCourse('ELEC 200', { credits: 3 } as Partial<Course>);
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 6,
      requirements: [
        { kind: 'CHOOSE_CREDITS', credits: 6, label: 'Electives', pool: { explicit: ['ELEC 100', 'ELEC 200'] } },
      ],
    };
    const ctx = buildSchedulingContext(program, [elective1, elective2]);
    const result = schedule(makeState({ maxCreditsPerTerm: 6 }), ctx);
    expect(result.unschedulable).toEqual([]);
    expect(result.termsToGraduate).toBe(1);
    expect(result.terms[0].courses.sort()).toEqual(['ELEC 100', 'ELEC 200']);
  });

  it('CREDIT_BUCKET (gen eds) is inert — never blocks graduation and adds no filler courses', () => {
    const a = makeCourse('A', { credits: 3 });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 9,
      requirements: [
        { kind: 'COURSE', course: 'A' },
        { kind: 'CREDIT_BUCKET', credits: 3, label: 'Gen ed' },
      ],
    };
    const ctx = buildSchedulingContext(program, [a]);
    expect(ctx.totalGenEdCredits).toBe(3); // still tracked as a reference total for the UI
    const result = schedule(makeState({ maxCreditsPerTerm: 6 }), ctx);
    expect(result.unschedulable).toEqual([]);
    expect(result.termsToGraduate).toBe(1);
    expect(result.terms[0].courses).toEqual(['A']);
    expect(result.terms[0].credits).toBe(3); // no filler credits added
  });

  it('a student who has everything but one spring-only course needs 1 or 2 terms depending on term parity', () => {
    const capstone = makeCourse('CSCI 445', { offering: offering(['SPRING']) });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [{ kind: 'COURSE', course: 'CSCI 445' }],
    };
    const ctx = buildSchedulingContext(program, [capstone]);

    const startingInSpring = schedule(makeState({ startTerm: { year: 2027, term: 'SPRING' } }), ctx);
    expect(startingInSpring.termsToGraduate).toBe(1);

    const startingInFall = schedule(makeState({ startTerm: { year: 2026, term: 'FALL' } }), ctx);
    expect(startingInFall.termsToGraduate).toBe(2);
  });

  it('respects a notBefore constraint (used by the counterfactual delay simulation)', () => {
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
    const result = schedule(makeState(), ctx, {
      notBefore: new Map([['A', { year: 2027, term: 'SPRING' }]]),
    });
    const placedIn = result.terms.find((t) => t.courses.includes('A'));
    expect(placedIn?.term).toEqual({ year: 2027, term: 'SPRING' });
    expect(result.terms[0].courses).toEqual([]); // Fall 2026 is too early, burned as an idle term
  });
});

describe('gen-ed credit bucket (reference-only total)', () => {
  it('SchedulingContext.totalGenEdCredits sums every CREDIT_BUCKET requirement', () => {
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 12,
      requirements: [
        { kind: 'CREDIT_BUCKET', credits: 3, label: 'Bucket 1' },
        { kind: 'CREDIT_BUCKET', credits: 6, label: 'Bucket 2' },
      ],
    };
    const ctx = buildSchedulingContext(program, []);
    expect(ctx.totalGenEdCredits).toBe(9);
  });
});

describe('custom gen-ed courses', () => {
  it('schedules a custom course into a term with credit-cap room, like a required course', () => {
    const a = makeCourse('A', { credits: 3 });
    const cc: CustomCourse = { id: 'CUSTOM-GENED-1', credits: 3 };
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 6,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a, customCourseToCourse(cc)], undefined, [cc.id]);
    const result = schedule(makeState({ maxCreditsPerTerm: 6 }), ctx);

    expect(result.unschedulable).toEqual([]);
    expect(result.terms[0].courses.sort()).toEqual(['A', 'CUSTOM-GENED-1']);
  });

  it('respects maxCreditsPerTerm, spilling into a later term when it does not fit', () => {
    const a = makeCourse('A', { credits: 3 });
    const cc: CustomCourse = { id: 'CUSTOM-GENED-1', credits: 3 };
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 6,
      requirements: [{ kind: 'COURSE', course: 'A' }],
    };
    const ctx = buildSchedulingContext(program, [a, customCourseToCourse(cc)], undefined, [cc.id]);
    const result = schedule(makeState({ maxCreditsPerTerm: 3 }), ctx);

    expect(result.unschedulable).toEqual([]);
    expect(result.terms[0].courses.length).toBe(1);
    expect(result.terms[1].courses.length).toBe(1);
  });

  it('a completed custom course never appears in any planned term', () => {
    const cc: CustomCourse = { id: 'CUSTOM-GENED-1', credits: 3 };
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [],
    };
    const ctx = buildSchedulingContext(program, [customCourseToCourse(cc)], undefined, [cc.id]);
    const result = schedule(makeState({ completed: [cc.id] }), ctx);

    expect(result.terms.every((t) => !t.courses.includes(cc.id))).toBe(true);
    expect(result.termsToGraduate).toBe(0);
  });

  it('can be pinned to an exact term, and records a pinWarnings entry on credit-cap overflow', () => {
    const cc: CustomCourse = { id: 'CUSTOM-GENED-1', credits: 5 };
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 5,
      requirements: [],
    };
    const ctx = buildSchedulingContext(program, [customCourseToCourse(cc)], undefined, [cc.id]);
    const result = schedule(makeState({ maxCreditsPerTerm: 3 }), ctx, {
      pinnedTerm: new Map([[cc.id, { year: 2026, term: 'FALL' }]]),
    });

    expect(result.terms[0].courses).toContain(cc.id);
    expect(result.terms[0].credits).toBeGreaterThan(3);
    expect(result.pinWarnings.some((w) => w.includes(cc.id) && w.includes('credit cap'))).toBe(true);
  });

  it('collectRequiredCourseIds includes a custom id even with no matching Program.requirements entry', () => {
    const cc: CustomCourse = { id: 'CUSTOM-GENED-1', credits: 3 };
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 3,
      requirements: [],
    };
    const catalog = new Map([[cc.id, customCourseToCourse(cc)]]);
    const ids = collectRequiredCourseIds(program, undefined, catalog, [cc.id]);
    expect(ids.has(cc.id)).toBe(true);
  });
});

describe('pinnedTerm (soft-validated exact-term placement)', () => {
  it('force-places a course later than it would naturally land, absent from earlier terms', () => {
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
    // Without a pin, A would land in Fall 2026 (term 0). Pin it to Spring 2027 instead.
    const result = schedule(makeState(), ctx, {
      pinnedTerm: new Map([['A', { year: 2027, term: 'SPRING' }]]),
    });

    expect(result.terms[0].courses).toEqual([]);
    const placedIn = result.terms.find((t) => t.courses.includes('A'));
    expect(placedIn?.term).toEqual({ year: 2027, term: 'SPRING' });
    expect(result.pinWarnings).toEqual([]);
  });

  it('force-places a course with an unmet prereq and records a pinWarnings violation', () => {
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
    // Pin B to term 0, before A (its prereq) has been completed.
    const result = schedule(makeState(), ctx, {
      pinnedTerm: new Map([['B', { year: 2026, term: 'FALL' }]]),
    });

    expect(result.terms[0].courses).toContain('B');
    expect(result.pinWarnings.some((w) => w.includes('B') && w.includes("prerequisite chain isn't completed"))).toBe(true);
  });

  it('force-places a course pinned to a term it is not offered in and records that violation', () => {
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
    const result = schedule(makeState(), ctx, {
      pinnedTerm: new Map([['A', { year: 2026, term: 'FALL' }]]), // A is spring-only
    });

    expect(result.terms[0].courses).toContain('A');
    expect(result.pinWarnings.some((w) => w.includes('A') && w.includes("isn't offered that term"))).toBe(true);
  });

  it('force-places a course that pushes a term over the credit cap and records that violation', () => {
    // Pins run before the credit cap is checked against anything else, so the cleanest way to
    // trigger an overflow is a single pinned course whose own credits already exceed the cap.
    const b = makeCourse('B', { credits: 5 });
    const program: Program = {
      id: 'p',
      institution: 'Test U',
      name: 'Test Program',
      catalogYear: '2026',
      degreeType: 'B.S.',
      minTotalCredits: 5,
      requirements: [{ kind: 'COURSE', course: 'B' }],
    };
    const ctx = buildSchedulingContext(program, [b]);
    const result = schedule(makeState({ maxCreditsPerTerm: 3 }), ctx, {
      pinnedTerm: new Map([['B', { year: 2026, term: 'FALL' }]]),
    });

    expect(result.terms[0].courses).toContain('B');
    expect(result.terms[0].credits).toBeGreaterThan(3);
    expect(result.pinWarnings.some((w) => w.includes('B') && w.includes('credit cap'))).toBe(true);
  });

  it('notBefore wins over a pin on the same course id', () => {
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
    const result = schedule(makeState(), ctx, {
      notBefore: new Map([['A', { year: 2027, term: 'SPRING' }]]),
      pinnedTerm: new Map([['A', { year: 2026, term: 'FALL' }]]), // earlier than notBefore allows
    });

    const placedIn = result.terms.find((t) => t.courses.includes('A'));
    expect(placedIn?.term).toEqual({ year: 2027, term: 'SPRING' }); // notBefore wins, not the pin
    expect(result.pinWarnings.some((w) => w.includes('A'))).toBe(false);
  });

  it('a force-placed pinned course still satisfies a downstream prereq in a later term', () => {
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
    // Force A into term 0 (despite no unmet prereq, this exercises the force-placement path), and
    // confirm B — which needs A — becomes eligible right after.
    const result = schedule(makeState(), ctx, {
      pinnedTerm: new Map([['A', { year: 2026, term: 'FALL' }]]),
    });

    expect(result.terms[0].courses).toContain('A');
    expect(result.terms[1].courses).toContain('B');
    expect(result.unschedulable).toEqual([]);
  });

  it('pinWarnings is [] when no pins are used', () => {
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
    const result = schedule(makeState(), ctx);
    expect(result.pinWarnings).toEqual([]);
  });

  it('a pin whose target term never comes up in the plan produces a warning instead of vanishing silently', () => {
    const a = makeCourse('A', { offering: { terms: [], source: 'DEFAULT_ASSUMED', confidence: 'LOW' } });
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
    // A is never offered at all, so the loop breaks on term 0 without ever reaching this pin target.
    const result = schedule(makeState(), ctx, {
      pinnedTerm: new Map([['A', { year: 2030, term: 'FALL' }]]),
    });

    expect(result.pinWarnings.some((w) => w.includes('A') && w.includes('never came up in the plan'))).toBe(true);
  });
});
