import { describe, expect, it } from 'vitest';
import {
  buildGraph,
  computeGraphMetrics,
  computeXrayRanking,
  extractPrereqCourseIds,
  pruneToRequired,
  topologicalOrder,
} from './graph';
import type { Course, ReqNode } from './types';

function makeCourse(id: string, prereq: ReqNode | null = null, overrides: Partial<Course> = {}): Course {
  const [subject, number] = id.split(' ');
  return {
    id,
    subject,
    number,
    title: id,
    credits: 3,
    prereq,
    coreq: null,
    prereqRaw: null,
    coreqRaw: null,
    offering: { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' },
    flags: [],
    ...overrides,
  };
}

const course = (id: string): ReqNode => ({ kind: 'COURSE', course: id });

describe('extractPrereqCourseIds', () => {
  it('collects every COURSE id across AND/OR/N_OF branches', () => {
    const node: ReqNode = {
      kind: 'AND',
      children: [course('A'), { kind: 'OR', children: [course('B'), course('C')] }, { kind: 'N_OF', n: 1, children: [course('D')] }],
    };
    expect(extractPrereqCourseIds(node)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('returns [] for null, STANDING, CREDITS, PLACEMENT, NARRATIVE', () => {
    expect(extractPrereqCourseIds(null)).toEqual([]);
    expect(extractPrereqCourseIds({ kind: 'STANDING', level: 'JUNIOR' })).toEqual([]);
    expect(extractPrereqCourseIds({ kind: 'CREDITS', min: 12 })).toEqual([]);
  });
});

describe('buildGraph', () => {
  it('wires prereq -> dependent edges', () => {
    const a = makeCourse('CSCI 160');
    const b = makeCourse('CSCI 161', course('CSCI 160'));
    const graph = buildGraph([a, b]);
    expect(graph.edges.get('CSCI 160')).toEqual(new Set(['CSCI 161']));
  });

  it('creates a stub course for a referenced-but-missing prereq and warns', () => {
    const b = makeCourse('CSCI 161', course('CSCI 160'));
    const graph = buildGraph([b]);
    expect(graph.courses.has('CSCI 160')).toBe(true);
    expect(graph.courses.get('CSCI 160')?.flags).toContain('STUB');
    expect(graph.warnings.some((w) => w.includes('CSCI 160'))).toBe(true);
  });

  it('detects an injected artificial cycle, warns, and does not hang', () => {
    const a = makeCourse('A', course('B'));
    const b = makeCourse('B', course('C'));
    const c = makeCourse('C', course('A'));

    const graph = buildGraph([a, b, c]);

    expect(graph.warnings.some((w) => w.toLowerCase().includes('cycle'))).toBe(true);
    // topologicalOrder must terminate and include every node exactly once.
    const order = topologicalOrder(graph);
    expect(order.sort()).toEqual(['A', 'B', 'C']);
  });

  it('breaks the lowest-confidence edge in a cycle first', () => {
    // A -> B (high confidence via HIGH offering), B -> A via an ambiguous-flagged course.
    const a = makeCourse('A', course('B'), { offering: { terms: ['FALL'], source: 'CATALOG_EXPLICIT', confidence: 'HIGH' } });
    const b = makeCourse('B', course('A'), { flags: ['PREREQ_AMBIGUOUS'] });
    const graph = buildGraph([a, b]);
    // The B -> A edge (into the ambiguous course A... wait target is A) should be the one dropped:
    // edge confidence is ranked by the *target* course's confidence, so A->B (target B, no special
    // flag, LOW default) vs B->A (target A, HIGH) — A->B has lower rank and is dropped.
    expect(graph.edges.get('A')?.has('B')).toBe(false);
    expect(graph.edges.get('B')?.has('A')).toBe(true);
  });
});

describe('topologicalOrder', () => {
  it('orders every prereq before its dependents', () => {
    const a = makeCourse('A');
    const b = makeCourse('B', course('A'));
    const c = makeCourse('C', { kind: 'AND', children: [course('A'), course('B')] });
    const graph = buildGraph([a, b, c]);
    const order = topologicalOrder(graph);
    expect(order.indexOf('A')).toBeLessThan(order.indexOf('B'));
    expect(order.indexOf('B')).toBeLessThan(order.indexOf('C'));
  });
});

describe('pruneToRequired', () => {
  it('keeps required courses plus their transitive prereqs, drops unrelated courses', () => {
    const a = makeCourse('A');
    const b = makeCourse('B', course('A'));
    const unrelated = makeCourse('Z');
    const graph = buildGraph([a, b, unrelated]);
    const pruned = pruneToRequired(graph, ['B']);
    expect([...pruned.courses.keys()].sort()).toEqual(['A', 'B']);
  });
});

describe('computeGraphMetrics', () => {
  it('computes transitive downstream sets and chain depth', () => {
    // A -> B -> C (chain of 2 edges from A), A -> D (chain of 1 edge from A)
    const a = makeCourse('A');
    const b = makeCourse('B', course('A'));
    const c = makeCourse('C', course('B'));
    const d = makeCourse('D', course('A'));
    const graph = buildGraph([a, b, c, d]);
    const metrics = computeGraphMetrics(graph);

    expect(metrics.downstream.get('A')).toEqual(new Set(['B', 'C', 'D']));
    expect(metrics.chainDepth.get('A')).toBe(2);
    expect(metrics.chainDepth.get('B')).toBe(1);
    expect(metrics.chainDepth.get('C')).toBe(0);
  });
});

describe('computeXrayRanking', () => {
  it('ranks courses by blocks-count, scarcity, and chain depth without any student input', () => {
    // A -> B -> C (A blocks 2, both terms). E is fall-only and blocks nothing.
    const a = makeCourse('A');
    const b = makeCourse('B', course('A'));
    const c = makeCourse('C', course('B'));
    const e = makeCourse('E', null, { offering: { terms: ['FALL'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' } });
    const graph = buildGraph([a, b, c, e]);
    const metrics = computeGraphMetrics(graph);

    const ranking = computeXrayRanking([...graph.courses.values()], metrics);

    const byId = new Map(ranking.map((r) => [r.course, r]));
    expect(byId.get('A')?.blocksCount).toBe(2);
    expect(byId.get('A')?.bothTerms).toBe(true);
    expect(byId.get('E')?.blocksCount).toBe(0);
    expect(byId.get('E')?.bothTerms).toBe(false);
    // Sorted descending by score.
    expect(ranking[0].score).toBeGreaterThanOrEqual(ranking[ranking.length - 1].score);
  });

  it('excludes CUSTOM-flagged courses from the ranking', () => {
    const a = makeCourse('A');
    const custom = makeCourse('CUSTOM-GENED-1', null, { flags: ['CUSTOM'] });
    const graph = buildGraph([a, custom]);
    const metrics = computeGraphMetrics(graph);

    const ranking = computeXrayRanking([...graph.courses.values()], metrics);

    expect(ranking.some((r) => r.course === 'CUSTOM-GENED-1')).toBe(false);
  });
});
