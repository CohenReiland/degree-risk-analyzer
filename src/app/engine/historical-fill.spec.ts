import { describe, expect, it } from 'vitest';
import { backfillCompletedTerms } from './historical-fill';
import { buildGraph } from './graph';
import type { Course, Offering, ReqNode, TermRef } from './types';

function offering(terms: Offering['terms']): Offering {
  return { terms, source: 'CATALOG_EXPLICIT', confidence: 'HIGH' };
}

function makeCourse(id: string, opts: Partial<Course> & { prereq?: ReqNode | null } = {}): Course {
  const [subject, number] = id.split(' ').length > 1 ? id.split(' ') : [id, id];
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

const courseNode = (id: string): ReqNode => ({ kind: 'COURSE', course: id });

describe('backfillCompletedTerms', () => {
  it('returns the input unchanged when there is nothing to place', () => {
    const graph = buildGraph([makeCourse('A')]);
    const entryTerm: TermRef = { year: 2025, term: 'FALL' };
    const existing = new Map([['A', { year: 2024, term: 'FALL' } as TermRef]]);

    const result = backfillCompletedTerms(['A'], existing, entryTerm, { year: 2027, term: 'FALL' }, 15, false, graph);

    expect(result.assignments).toBe(existing);
    expect(result.entryTerm).toEqual(entryTerm);
  });

  it('places a single course at entryTerm when it fits comfortably', () => {
    const graph = buildGraph([makeCourse('A')]);
    const entryTerm: TermRef = { year: 2025, term: 'FALL' };

    const result = backfillCompletedTerms(['A'], new Map(), entryTerm, { year: 2027, term: 'FALL' }, 15, false, graph);

    expect(result.assignments.get('A')).toEqual({ year: 2025, term: 'FALL' });
    expect(result.entryTerm).toEqual(entryTerm);
  });

  it('respects offering terms — a fall-only course waits for the next fall slot', () => {
    const a = makeCourse('A', { offering: offering(['FALL']) });
    const graph = buildGraph([a]);

    const result = backfillCompletedTerms(
      ['A'],
      new Map(),
      { year: 2025, term: 'SPRING' },
      { year: 2027, term: 'FALL' },
      15,
      false,
      graph,
    );

    expect(result.assignments.get('A')).toEqual({ year: 2025, term: 'FALL' });
  });

  it('splits courses across terms once the credit cap is hit', () => {
    const graph = buildGraph([makeCourse('A'), makeCourse('B'), makeCourse('C')]);
    const entryTerm: TermRef = { year: 2025, term: 'FALL' };

    const result = backfillCompletedTerms(
      ['A', 'B', 'C'],
      new Map(),
      entryTerm,
      { year: 2030, term: 'FALL' },
      3, // one 3-credit course per term
      false,
      graph,
    );

    expect(result.assignments.get('A')).toEqual({ year: 2025, term: 'FALL' });
    expect(result.assignments.get('B')).toEqual({ year: 2026, term: 'SPRING' });
    expect(result.assignments.get('C')).toEqual({ year: 2026, term: 'FALL' });
  });

  it('respects prerequisite order as a placement priority, not just alphabetical id order', () => {
    // Z is A's prerequisite, so it must be placed first even though 'A' < 'Z' alphabetically.
    const z = makeCourse('Z');
    const a = makeCourse('A', { prereq: courseNode('Z') });
    const graph = buildGraph([z, a]);
    const entryTerm: TermRef = { year: 2025, term: 'FALL' };

    const result = backfillCompletedTerms(
      ['A', 'Z'],
      new Map(),
      entryTerm,
      { year: 2030, term: 'FALL' },
      3, // one course per term, forces an ordering choice
      false,
      graph,
    );

    expect(result.assignments.get('Z')).toEqual({ year: 2025, term: 'FALL' });
    expect(result.assignments.get('A')).toEqual({ year: 2026, term: 'SPRING' });
  });

  it('expands entryTerm backward when completed courses do not fit before startTerm', () => {
    const graph = buildGraph([makeCourse('A'), makeCourse('B')]);
    const sameTerm: TermRef = { year: 2026, term: 'FALL' }; // entryTerm === startTerm: no room at all

    const result = backfillCompletedTerms(['A', 'B'], new Map(), sameTerm, sameTerm, 3, false, graph);

    expect(result.entryTerm).toEqual({ year: 2025, term: 'FALL' });
    expect(result.assignments.get('A')).toEqual({ year: 2025, term: 'FALL' });
    expect(result.assignments.get('B')).toEqual({ year: 2026, term: 'SPRING' });
    // Both land strictly before the original startTerm.
    expect(result.assignments.get('B')).not.toEqual(sameTerm);
  });

  it('places a single item bigger than the whole credit cap in its own term instead of stalling forever', () => {
    // Mirrors a real preset: an 18-credit aggregate gen-ed card against a 15-credit cap.
    const big = makeCourse('GENED', { credits: 18 });
    const graph = buildGraph([big]);
    const entryTerm: TermRef = { year: 2024, term: 'FALL' };

    const result = backfillCompletedTerms(['GENED'], new Map(), entryTerm, { year: 2026, term: 'FALL' }, 15, false, graph);

    expect(result.assignments.get('GENED')).toEqual(entryTerm);
    expect(result.entryTerm).toEqual(entryTerm); // no runaway entryTerm expansion
  });

  it('preserves an existing manual assignment and counts its credits against that term’s cap', () => {
    const x = makeCourse('X');
    const y = makeCourse('Y');
    const graph = buildGraph([x, y]);
    const entryTerm: TermRef = { year: 2025, term: 'FALL' };
    const existing = new Map([['X', entryTerm]]); // X already fills the 3-credit cap for Fall 2025

    const result = backfillCompletedTerms(
      ['X', 'Y'],
      existing,
      entryTerm,
      { year: 2027, term: 'FALL' },
      3,
      false,
      graph,
    );

    expect(result.assignments.get('X')).toEqual(entryTerm); // untouched
    expect(result.assignments.get('Y')).toEqual({ year: 2026, term: 'SPRING' }); // pushed past the full term
  });
});
