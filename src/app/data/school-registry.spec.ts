import { TestBed } from '@angular/core/testing';

import { BUILT_IN_DATASETS, DEFAULT_SCHOOL_ID, SchoolRegistry } from './school-registry';
import type { SchoolDataset } from './school-dataset';

const STORAGE_KEY = 'criticalpath.schools.v1';

const FAKE_SCHOOL: SchoolDataset = {
  id: 'fake-u-cs-bs',
  label: 'Fake U Computer Science',
  institution: 'Fake University',
  courses: [],
  program: {
    id: 'fake-u-cs-bs',
    institution: 'Fake University',
    name: 'Fake Computer Science',
    catalogYear: '2025-2026',
    degreeType: 'B.S.',
    minTotalCredits: 3,
    requirements: [],
  },
  presets: [],
  defaultPresetId: 'fresh-start',
  origin: 'IMPORTED',
  importedAt: '2026-01-01T00:00:00.000Z',
};

describe('SchoolRegistry', () => {
  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  function freshRegistry(): SchoolRegistry {
    TestBed.resetTestingModule();
    return TestBed.inject(SchoolRegistry);
  }

  it('always includes the built-in default school', () => {
    const registry = freshRegistry();
    expect(registry.has(DEFAULT_SCHOOL_ID)).toBe(true);
    expect(registry.get(DEFAULT_SCHOOL_ID)?.origin).toBe('BUILT_IN');
  });

  it('add() makes a school available and persists it to localStorage', () => {
    const registry = freshRegistry();
    registry.add(FAKE_SCHOOL);

    expect(registry.has('fake-u-cs-bs')).toBe(true);
    expect(registry.all().map((s) => s.id)).toContain('fake-u-cs-bs');

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(stored.schools.map((s: SchoolDataset) => s.id)).toContain('fake-u-cs-bs');
  });

  it('add() with an id that already exists replaces the old entry rather than duplicating it', () => {
    const registry = freshRegistry();
    registry.add(FAKE_SCHOOL);
    registry.add({ ...FAKE_SCHOOL, label: 'Renamed Fake U' });

    const matches = registry.all().filter((s) => s.id === 'fake-u-cs-bs');
    expect(matches.length).toBe(1);
    expect(matches[0].label).toBe('Renamed Fake U');
  });

  it('remove() drops a school and updates localStorage', () => {
    const registry = freshRegistry();
    registry.add(FAKE_SCHOOL);
    registry.remove('fake-u-cs-bs');

    expect(registry.has('fake-u-cs-bs')).toBe(false);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(stored.schools.map((s: SchoolDataset) => s.id)).not.toContain('fake-u-cs-bs');
  });

  it('picks up schools already persisted to localStorage on construction', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, schools: [FAKE_SCHOOL] }));
    const registry = freshRegistry();

    expect(registry.has('fake-u-cs-bs')).toBe(true);
  });

  it('tolerates corrupt localStorage content instead of throwing', () => {
    localStorage.setItem(STORAGE_KEY, 'not json{{{');
    expect(() => freshRegistry()).not.toThrow();

    const registry = freshRegistry();
    expect(registry.all().map((s) => s.id)).toEqual(BUILT_IN_DATASETS.map((s) => s.id));
  });
});
