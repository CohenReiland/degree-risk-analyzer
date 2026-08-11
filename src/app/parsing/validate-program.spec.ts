import { describe, expect, it } from 'vitest';

import { isValidProgramShape, isValidRequirementShape, validateProgram } from './validate-program';
import type { Program } from '../engine/types';

function validProgram(overrides: Partial<Program> = {}): Program {
  return {
    id: 'test-csci',
    institution: 'Test University',
    name: 'Computer Science',
    catalogYear: '2025-2026',
    degreeType: 'B.S.',
    minTotalCredits: 120,
    requirements: [
      { kind: 'COURSE', course: 'CSCI 160' },
      { kind: 'ONE_OF', options: [['CSCI 161'], ['CSCI 162', 'CSCI 163']], label: 'Intro sequence' },
      { kind: 'CREDIT_BUCKET', credits: 39, label: 'General education' },
    ],
    ...overrides,
  };
}

describe('isValidRequirementShape', () => {
  it('accepts every Requirement kind', () => {
    expect(isValidRequirementShape({ kind: 'COURSE', course: 'CSCI 160' })).toBe(true);
    expect(isValidRequirementShape({ kind: 'ONE_OF', options: [['CSCI 160']], label: 'x' })).toBe(true);
    expect(
      isValidRequirementShape({ kind: 'CHOOSE_CREDITS', credits: 9, label: 'x', pool: { explicit: ['CSCI 160'] } }),
    ).toBe(true);
    expect(isValidRequirementShape({ kind: 'CREDIT_BUCKET', credits: 3, label: 'x' })).toBe(true);
  });

  it('rejects an unknown kind', () => {
    expect(isValidRequirementShape({ kind: 'NOPE' })).toBe(false);
  });

  it('rejects ONE_OF with an empty options array', () => {
    expect(isValidRequirementShape({ kind: 'ONE_OF', options: [], label: 'x' })).toBe(false);
  });

  it('rejects CHOOSE_CREDITS with a pool that has neither explicit nor pattern', () => {
    expect(isValidRequirementShape({ kind: 'CHOOSE_CREDITS', credits: 9, label: 'x', pool: {} })).toBe(false);
  });
});

describe('isValidProgramShape', () => {
  it('accepts a well-formed Program', () => {
    expect(isValidProgramShape(validProgram())).toBe(true);
  });

  it('accepts a Program with tracks and rules', () => {
    expect(
      isValidProgramShape(
        validProgram({
          tracks: [{ id: 'std', name: 'Standard', credits: 12, requirements: [{ kind: 'COURSE', course: 'CSCI 400' }] }],
          rules: [{ kind: 'MIN_GPA', value: 2.0 }],
        }),
      ),
    ).toBe(true);
  });

  it('rejects a missing institution', () => {
    const { institution: _institution, ...rest } = validProgram();
    expect(isValidProgramShape(rest)).toBe(false);
  });

  it('rejects a non-positive minTotalCredits', () => {
    expect(isValidProgramShape(validProgram({ minTotalCredits: 0 }))).toBe(false);
  });
});

describe('validateProgram', () => {
  const known = new Set(['CSCI 160', 'CSCI 161', 'CSCI 162', 'CSCI 163']);

  it('accepts a valid program whose course ids are all known', () => {
    const result = validateProgram(validProgram(), known);
    expect(result.ok).toBe(true);
  });

  it('rejects a malformed shape', () => {
    const result = validateProgram({ id: 'x' }, known);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('schema');
  });

  it('rejects a minTotalCredits outside the plausible range', () => {
    const result = validateProgram(validProgram({ minTotalCredits: 9000 }), known);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('credits');
  });

  it('rejects a course id that was not in the known set', () => {
    const result = validateProgram(validProgram({ requirements: [{ kind: 'COURSE', course: 'CSCI 999' }] }), known);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('CSCI 999');
  });

  it('rejects duplicate track ids', () => {
    const program = validProgram({
      tracks: [
        { id: 'std', name: 'A', credits: 12, requirements: [] },
        { id: 'std', name: 'B', credits: 12, requirements: [] },
      ],
    });
    const result = validateProgram(program, known);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('duplicate track');
  });
});
