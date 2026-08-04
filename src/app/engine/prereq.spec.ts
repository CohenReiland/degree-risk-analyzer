import { describe, expect, it } from 'vitest';
import { earnedCredits, satisfies, type SatisfiesContext } from './prereq';
import type { Course, ReqNode } from './types';

function makeCourse(id: string, credits = 3): Course {
  const [subject, number] = id.split(' ');
  return {
    id,
    subject,
    number,
    title: id,
    credits,
    prereq: null,
    coreq: null,
    prereqRaw: null,
    coreqRaw: null,
    offering: { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' },
    flags: [],
  };
}

function ctx(completed: string[], courses: Course[] = []): SatisfiesContext {
  return {
    completed: new Set(completed),
    courses: new Map(courses.map((c) => [c.id, c])),
  };
}

describe('satisfies', () => {
  it('null prereq is always satisfied', () => {
    expect(satisfies(null, ctx([]))).toBe(true);
  });

  it('COURSE node requires the exact course to be completed', () => {
    const node: ReqNode = { kind: 'COURSE', course: 'CSCI 160' };
    expect(satisfies(node, ctx(['CSCI 160']))).toBe(true);
    expect(satisfies(node, ctx(['CSCI 161']))).toBe(false);
  });

  it('OR is eligible when one branch is done', () => {
    const node: ReqNode = {
      kind: 'OR',
      children: [
        { kind: 'COURSE', course: 'CSCI 160' },
        { kind: 'COURSE', course: 'CSCI 228' },
      ],
    };
    expect(satisfies(node, ctx(['CSCI 228']))).toBe(true);
    expect(satisfies(node, ctx([]))).toBe(false);
  });

  it('AND is not eligible when only one branch is done', () => {
    const node: ReqNode = {
      kind: 'AND',
      children: [
        { kind: 'COURSE', course: 'CSCI 227' },
        { kind: 'COURSE', course: 'CSCI 228' },
      ],
    };
    expect(satisfies(node, ctx(['CSCI 227']))).toBe(false);
    expect(satisfies(node, ctx(['CSCI 227', 'CSCI 228']))).toBe(true);
  });

  it('N_OF requires at least n satisfied children', () => {
    const node: ReqNode = {
      kind: 'N_OF',
      n: 2,
      children: [
        { kind: 'COURSE', course: 'A' },
        { kind: 'COURSE', course: 'B' },
        { kind: 'COURSE', course: 'C' },
      ],
    };
    expect(satisfies(node, ctx(['A']))).toBe(false);
    expect(satisfies(node, ctx(['A', 'B']))).toBe(true);
    expect(satisfies(node, ctx(['A', 'B', 'C']))).toBe(true);
  });

  it('the CSCI 160 vs (CSCI 227 + CSCI 228) ONE_OF-style bundle: either path satisfies', () => {
    const node: ReqNode = {
      kind: 'OR',
      children: [
        { kind: 'COURSE', course: 'CSCI 160' },
        { kind: 'AND', children: [{ kind: 'COURSE', course: 'CSCI 227' }, { kind: 'COURSE', course: 'CSCI 228' }] },
      ],
    };
    expect(satisfies(node, ctx(['CSCI 160']))).toBe(true);
    expect(satisfies(node, ctx(['CSCI 227', 'CSCI 228']))).toBe(true);
    expect(satisfies(node, ctx(['CSCI 227']))).toBe(false);
  });

  describe('STANDING', () => {
    const courses = [makeCourse('A', 30), makeCourse('B', 30), makeCourse('C', 30)];

    it('derives standing from earned credits', () => {
      expect(satisfies({ kind: 'STANDING', level: 'SOPHOMORE' }, ctx([], courses))).toBe(false);
      expect(satisfies({ kind: 'STANDING', level: 'SOPHOMORE' }, ctx(['A'], courses))).toBe(true);
      expect(satisfies({ kind: 'STANDING', level: 'JUNIOR' }, ctx(['A', 'B'], courses))).toBe(true);
      expect(satisfies({ kind: 'STANDING', level: 'SENIOR' }, ctx(['A', 'B'], courses))).toBe(false);
      expect(satisfies({ kind: 'STANDING', level: 'SENIOR' }, ctx(['A', 'B', 'C'], courses))).toBe(true);
    });
  });

  describe('CREDITS', () => {
    it('requires earned credits >= min', () => {
      const courses = [makeCourse('A', 12)];
      expect(satisfies({ kind: 'CREDITS', min: 15 }, ctx(['A'], courses))).toBe(false);
      expect(satisfies({ kind: 'CREDITS', min: 12 }, ctx(['A'], courses))).toBe(true);
    });
  });

  describe('PLACEMENT / NARRATIVE', () => {
    it('are satisfied by default and recorded as assumptions', () => {
      const warnings: string[] = [];
      const context: SatisfiesContext = { completed: new Set(), courses: new Map(), warnings };
      expect(satisfies({ kind: 'PLACEMENT', description: 'MATH 105 or higher' }, context)).toBe(true);
      expect(satisfies({ kind: 'NARRATIVE', text: 'Programming skill in another language' }, context)).toBe(true);
      expect(warnings).toHaveLength(2);
    });

    it('does not throw when warnings sink is not provided', () => {
      expect(satisfies({ kind: 'PLACEMENT', description: 'x' }, ctx([]))).toBe(true);
    });
  });

  it('earnedCredits sums credits of completed courses present in the catalog', () => {
    const courses = [makeCourse('A', 4), makeCourse('B', 3)];
    expect(earnedCredits(ctx(['A', 'B', 'UNKNOWN'], courses))).toBe(7);
  });
});
