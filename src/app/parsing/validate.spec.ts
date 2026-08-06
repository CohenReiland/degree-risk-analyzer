import { describe, expect, it } from 'vitest';
import {
  extractCourseIds,
  findHallucinatedCourseId,
  isValidReqNodeShape,
  treeDepth,
  validateParsedTree,
} from './validate';
import type { ReqNode } from '../engine/types';

const course = (id: string): ReqNode => ({ kind: 'COURSE', course: id });
const and = (...children: ReqNode[]): ReqNode => ({ kind: 'AND', children });
const or = (...children: ReqNode[]): ReqNode => ({ kind: 'OR', children });

describe('isValidReqNodeShape', () => {
  it('accepts every ReqNode kind', () => {
    const cases: ReqNode[] = [
      course('CSCI 313'),
      and(course('CSCI 213'), course('CSCI 313')),
      or(course('CSCI 161'), course('CSCI 228')),
      { kind: 'N_OF', n: 2, children: [course('CSCI 366'), course('CSCI 372'), course('CSCI 468')] },
      { kind: 'STANDING', level: 'JUNIOR' },
      { kind: 'CREDITS', min: 30 },
      { kind: 'PLACEMENT', description: 'MATH 105 or higher' },
      { kind: 'NARRATIVE', text: 'Programming skill in another language' },
    ];
    for (const tree of cases) expect(isValidReqNodeShape(tree)).toBe(true);
  });

  it('rejects a missing/unknown kind', () => {
    expect(isValidReqNodeShape({ kind: 'NOT_A_KIND', course: 'CSCI 313' })).toBe(false);
    expect(isValidReqNodeShape({ course: 'CSCI 313' })).toBe(false);
  });

  it('rejects an AND/OR with no children', () => {
    expect(isValidReqNodeShape({ kind: 'AND', children: [] })).toBe(false);
  });

  it('rejects a COURSE node with a non-string course id', () => {
    expect(isValidReqNodeShape({ kind: 'COURSE', course: 313 })).toBe(false);
  });

  it('rejects a STANDING node with an invalid level', () => {
    expect(isValidReqNodeShape({ kind: 'STANDING', level: 'FRESHMAN' })).toBe(false);
  });

  it('rejects non-object input', () => {
    expect(isValidReqNodeShape('CSCI 313')).toBe(false);
    expect(isValidReqNodeShape(null)).toBe(false);
    expect(isValidReqNodeShape([course('CSCI 313')])).toBe(false);
  });

  it('rejects a malformed nested child inside an otherwise-valid tree', () => {
    const tree = { kind: 'AND', children: [course('CSCI 213'), { kind: 'COURSE', course: 42 }] };
    expect(isValidReqNodeShape(tree)).toBe(false);
  });
});

describe('treeDepth', () => {
  it('a leaf COURSE node has depth 1', () => {
    expect(treeDepth(course('CSCI 313'))).toBe(1);
  });

  it('counts the longest branch, not the total node count', () => {
    // AND[COURSE, OR[COURSE, COURSE]] -> depth 3 (AND -> OR -> COURSE)
    const tree = and(course('CSCI 313'), or(course('CSCI 312'), course('CSCI 372')));
    expect(treeDepth(tree)).toBe(3);
  });

  it('flags a tree deeper than the 5-level max from docs/04-parser-spec.md', () => {
    const deep = and(
      course('A'),
      and(course('B'), and(course('C'), and(course('D'), and(course('E'), course('F'))))),
    );
    expect(treeDepth(deep)).toBeGreaterThan(5);
  });
});

describe('extractCourseIds', () => {
  it('collects ids from a nested tree, including duplicates', () => {
    const tree = and(course('CSCI 313'), or(course('CSCI 312'), course('CSCI 372')), course('CSCI 313'));
    expect(extractCourseIds(tree)).toEqual(['CSCI 313', 'CSCI 312', 'CSCI 372', 'CSCI 313']);
  });

  it('returns nothing for STANDING/CREDITS/PLACEMENT/NARRATIVE leaves', () => {
    expect(extractCourseIds({ kind: 'STANDING', level: 'JUNIOR' })).toEqual([]);
    expect(extractCourseIds({ kind: 'NARRATIVE', text: 'C/C++ or JAVA' })).toEqual([]);
  });
});

describe('findHallucinatedCourseId', () => {
  it('returns null when every course id is grounded in the source text', () => {
    const tree = course('CSCI 161');
    expect(findHallucinatedCourseId(tree, 'Prereq: CSCI 161.')).toBeNull();
  });

  it('is case- and whitespace-insensitive', () => {
    const tree = course('CSCI 161');
    expect(findHallucinatedCourseId(tree, 'prereq: csci   161.')).toBeNull();
  });

  it('flags a course id invented by the model, per docs/04\'s "reject hallucinated ids" rule', () => {
    const tree = and(course('CSCI 213'), course('CSCI 313'));
    expect(findHallucinatedCourseId(tree, 'Prereq: CSCI 213.')).toBe('CSCI 313');
  });
});

describe('validateParsedTree — the full gate', () => {
  it('accepts a valid, shallow, grounded tree', () => {
    const result = validateParsedTree(and(course('CSCI 313'), course('CSCI 366')), 'Prereq: CSCI 313 and CSCI 366.');
    expect(result.ok).toBe(true);
  });

  it('rejects malformed shapes before attempting any other check', () => {
    const result = validateParsedTree({ kind: 'MYSTERY' }, 'Prereq: CSCI 313.');
    expect(result).toEqual({ ok: false, reason: expect.stringContaining('schema') });
  });

  it('rejects a tree deeper than the configured max', () => {
    const deep = and(course('A'), and(course('B'), and(course('C'), and(course('D'), and(course('E'), course('F'))))));
    const result = validateParsedTree(deep, 'A and B and C and D and E and F', { maxDepth: 5 });
    expect(result).toEqual({ ok: false, reason: expect.stringContaining('depth') });
  });

  it('rejects a hallucinated course id even when the shape and depth are fine', () => {
    const tree = or(course('CSCI 161'), course('CSCI 228'));
    const result = validateParsedTree(tree, 'Prereq: CSCI 161.');
    expect(result).toEqual({ ok: false, reason: expect.stringContaining('hallucination') });
  });

  it('rejects a malformed-JSON-shaped value (e.g. a bare string) without throwing', () => {
    const result = validateParsedTree('not a tree', 'Prereq: CSCI 313.');
    expect(result.ok).toBe(false);
  });
});
