import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PlannerStore } from './planner-store';
import { NDSU_CS_BS_PRESETS } from './data/ndsu-cs-bs.presets';
import { SchoolRegistry } from './data/school-registry';
import type { SchoolDataset } from './data/school-dataset';

const presetById = (id: string) => NDSU_CS_BS_PRESETS.find((p) => p.id === id)!;

const FAKE_SCHOOL: SchoolDataset = {
  id: 'fake-u-cs-bs',
  label: 'Fake U Computer Science',
  institution: 'Fake University',
  courses: [
    {
      id: 'FAKE 101',
      subject: 'FAKE',
      number: '101',
      title: 'Intro to Fake',
      credits: 3,
      prereq: null,
      coreq: null,
      prereqRaw: null,
      coreqRaw: null,
      offering: { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' },
      flags: [],
    },
  ],
  program: {
    id: 'fake-u-cs-bs',
    institution: 'Fake University',
    name: 'Fake Computer Science',
    catalogYear: '2025-2026',
    degreeType: 'B.S.',
    minTotalCredits: 3,
    requirements: [{ kind: 'COURSE', course: 'FAKE 101' }],
  },
  presets: [
    {
      id: 'fresh-start',
      label: 'Fresh start',
      description: 'Nothing completed.',
      state: {
        completed: [],
        inProgress: [],
        trackId: undefined,
        startTerm: { year: 2027, term: 'FALL' },
        maxCreditsPerTerm: 15,
        willTakeSummer: false,
      },
      customCourses: [],
      entryTerm: { year: 2027, term: 'FALL' },
    },
  ],
  defaultPresetId: 'fresh-start',
  origin: 'IMPORTED',
};

describe('PlannerStore', () => {
  let service: PlannerStore;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    service = TestBed.inject(PlannerStore);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('defaults to the junior-failed-gate preset', () => {
    expect(service.activePreset()).toBe('junior-failed-gate');
    expect(service.completed().has('STAT 367')).toBe(false); // the gate course this preset is built around
    expect(service.completed().has('CSCI 161')).toBe(true);
  });

  it('applyPreset swaps completed courses and clears offering overrides', () => {
    service.setOfferingTerms('CSCI 313', ['FALL']);
    expect(service.offeringOverrides().size).toBe(1);

    service.applyPreset('sophomore-on-track');

    expect(service.activePreset()).toBe('sophomore-on-track');
    expect(service.offeringOverrides().size).toBe(0);
    const preset = presetById('sophomore-on-track');
    // state.completed is the sole source of truth for which customCourses (gen-ed cards) count as
    // done — sophomore-on-track ships some still-remaining ones too, so this is NOT every
    // customCourses id, unlike a preset (e.g. junior-failed-gate) that has banked all of them.
    expect([...service.completed()].sort()).toEqual([...preset.state.completed].sort());
  });

  it('toggleCompleted flips membership and clears the active preset', () => {
    const before = service.completed().has('CSCI 313');
    service.toggleCompleted('CSCI 313');
    expect(service.completed().has('CSCI 313')).toBe(!before);
    expect(service.activePreset()).toBeNull();
  });

  it('setStartTerm updates startTerm and clears the active preset', () => {
    service.setStartTerm({ year: 2030, term: 'SPRING' });
    expect(service.startTerm()).toEqual({ year: 2030, term: 'SPRING' });
    expect(service.activePreset()).toBeNull();
  });

  it('setMaxCreditsPerTerm updates maxCreditsPerTerm and clears the active preset', () => {
    service.setMaxCreditsPerTerm(12);
    expect(service.maxCreditsPerTerm()).toBe(12);
    expect(service.activePreset()).toBeNull();
  });

  it('setWillTakeSummer updates willTakeSummer and clears the active preset', () => {
    expect(service.willTakeSummer()).toBe(false);
    service.setWillTakeSummer(true);
    expect(service.willTakeSummer()).toBe(true);
    expect(service.activePreset()).toBeNull();
  });

  it('changing maxCreditsPerTerm actually recomputes the report, not just the raw signal', () => {
    const before = service.report().baseline.termsToGraduate;
    service.setMaxCreditsPerTerm(3);
    const after = service.report().baseline.termsToGraduate;
    expect(after).toBeGreaterThanOrEqual(before);
  });

  it('addCustomGenEdCard appends a card, clears activePreset, and changes report output', () => {
    const before = service.report().baseline.termsToGraduate;
    service.addCustomGenEdCard(30);
    expect(service.customCourses().length).toBe(presetById('junior-failed-gate').customCourses.length + 1);
    expect(service.activePreset()).toBeNull();
    const after = service.report().baseline.termsToGraduate;
    expect(after).toBeGreaterThanOrEqual(before);
  });

  it('addCustomGenEdCard ignores non-positive or non-finite credit counts', () => {
    const before = service.customCourses().length;
    service.addCustomGenEdCard(0);
    service.addCustomGenEdCard(-5);
    service.addCustomGenEdCard(NaN);
    expect(service.customCourses().length).toBe(before);
  });

  it('removeCustomGenEdCard removes the card and clears completed/pinnedTerms/completedTermAssignments referencing it', () => {
    service.addCustomGenEdCard(6);
    const id = service.customCourses().at(-1)!.id;
    service.toggleCompleted(id);
    service.setPinnedTerm(id, { year: 2028, term: 'FALL' });
    service.assignCompletedToTerm(id, { year: 2025, term: 'FALL' });

    service.removeCustomGenEdCard(id);

    expect(service.customCourses().some((c) => c.id === id)).toBe(false);
    expect(service.completed().has(id)).toBe(false);
    expect(service.pinnedTerms().has(id)).toBe(false);
    expect(service.completedTermAssignments().has(id)).toBe(false);
  });

  it('applyPreset overwrites startTerm/maxCreditsPerTerm/willTakeSummer after a manual override, and seeds customCourses', () => {
    service.setWillTakeSummer(true);
    service.setMaxCreditsPerTerm(3);
    service.setStartTerm({ year: 2099, term: 'SPRING' });

    service.applyPreset('sophomore-on-track');

    const preset = presetById('sophomore-on-track');
    expect(service.startTerm()).toEqual(preset.state.startTerm);
    expect(service.maxCreditsPerTerm()).toBe(preset.state.maxCreditsPerTerm);
    expect(service.willTakeSummer()).toBe(preset.state.willTakeSummer);
    expect(service.customCourses()).toEqual(preset.customCourses);
    // Only the customCourses ids state.completed actually lists count as done — sophomore-on-track
    // ships both kinds (banked and still-remaining gen-ed), so this isn't "every customCourse".
    for (const c of preset.customCourses) {
      expect(service.completed().has(c.id)).toBe(preset.state.completed.includes(c.id));
    }
  });

  it('applyOfferingPreset(REALISTIC) never downgrades the catalog-explicit capstones', () => {
    service.applyOfferingPreset('REALISTIC');
    const overrides = service.offeringOverrides();
    expect(overrides.has('CSCI 445')).toBe(false);
    expect(overrides.has('CSCI 489')).toBe(false);
    expect(service.activeOfferingPreset()).toBe('REALISTIC');
  });

  it('applyOfferingPreset(OPTIMISTIC) sets every course to both terms', () => {
    service.applyOfferingPreset('OPTIMISTIC');
    const overrides = service.offeringOverrides();
    expect(overrides.size).toBeGreaterThan(0);
    for (const terms of overrides.values()) {
      expect(terms.sort()).toEqual(['FALL', 'SPRING']);
    }
  });

  it('setPinnedTerm/unpinTerm round-trip and clear the active preset', () => {
    service.setPinnedTerm('CSCI 313', { year: 2028, term: 'FALL' });
    expect(service.pinnedTerms().get('CSCI 313')).toEqual({ year: 2028, term: 'FALL' });
    expect(service.activePreset()).toBeNull();

    service.applyPreset('junior-failed-gate'); // restore activePreset for a clean unpin check
    service.setPinnedTerm('CSCI 313', { year: 2028, term: 'FALL' });
    service.unpinTerm('CSCI 313');
    expect(service.pinnedTerms().has('CSCI 313')).toBe(false);
    expect(service.activePreset()).toBeNull();
  });

  it('applyPreset resets pinnedTerms to the new preset\'s own (both junior-failed-gate and sophomore-on-track ship their own)', () => {
    expect(service.pinnedTerms().size).toBe(1); // junior-failed-gate's own CSCI 467 -> Spring 2027 pin
    service.setPinnedTerm('CSCI 313', { year: 2028, term: 'FALL' });
    expect(service.pinnedTerms().size).toBe(2);

    service.applyPreset('sophomore-on-track');

    // sophomore-on-track's own two pins, not the manual CSCI 313 pin just set.
    expect(service.pinnedTerms()).toEqual(new Map(presetById('sophomore-on-track').pinnedTerms));
  });

  it('toggleCompleted completing a course drops any stale pin for it', () => {
    service.setPinnedTerm('STAT 367', { year: 2028, term: 'FALL' });
    expect(service.pinnedTerms().has('STAT 367')).toBe(true);

    service.toggleCompleted('STAT 367'); // STAT 367 is not completed in junior-failed-gate

    expect(service.completed().has('STAT 367')).toBe(true);
    expect(service.pinnedTerms().has('STAT 367')).toBe(false);
  });

  it('setEntryTerm updates the signal and clears the active preset', () => {
    service.setEntryTerm({ year: 2020, term: 'SPRING' });
    expect(service.entryTerm()).toEqual({ year: 2020, term: 'SPRING' });
    expect(service.activePreset()).toBeNull();
  });

  it('applyPreset sets entryTerm to the documented default and clears a stale manual completedTermAssignments entry from the previous school/preset', () => {
    service.assignCompletedToTerm('CSCI 161', { year: 2025, term: 'FALL' });
    expect(service.completedTermAssignments().get('CSCI 161')).toEqual({ year: 2025, term: 'FALL' });

    service.applyPreset('sophomore-on-track');

    expect(service.entryTerm()).toEqual(presetById('sophomore-on-track').entryTerm);
    // The stale manual entry from before the preset switch is gone, but generateSchedule() (called
    // internally by applyPreset) now backward-fills the new preset's own completed courses, so the
    // map isn't simply empty — it should cover every completed course, including the seeded
    // custom gen-ed cards (but not sophomore-on-track's still-remaining ones, which aren't completed
    // and so get forward-scheduled into a future term instead of backward-filled here).
    const preset = presetById('sophomore-on-track');
    for (const id of preset.state.completed) {
      expect(service.completedTermAssignments().has(id)).toBe(true);
    }
    expect(service.completedTermAssignments().has('CSCI 161')).toBe(true); // re-placed, not just cleared
  });

  it('assignCompletedToTerm/unassignCompleted round-trip', () => {
    service.assignCompletedToTerm('CSCI 161', { year: 2025, term: 'FALL' }); // completed in junior-failed-gate
    expect(service.completedTermAssignments().get('CSCI 161')).toEqual({ year: 2025, term: 'FALL' });

    service.unassignCompleted('CSCI 161');
    expect(service.completedTermAssignments().has('CSCI 161')).toBe(false);
  });

  it('generateSchedule backfills a newly-completed course without disturbing an existing manual placement', () => {
    // Override the auto-backfilled slot for an already-completed course with a manual choice.
    service.assignCompletedToTerm('CSCI 161', { year: 2099, term: 'SPRING' });
    expect(service.completedTermAssignments().get('CSCI 161')).toEqual({ year: 2099, term: 'SPRING' });

    // Complete a course that wasn't part of the preset — toggleCompleted alone never backfills it.
    service.toggleCompleted('STAT 367');
    expect(service.completedTermAssignments().has('STAT 367')).toBe(false);

    service.generateSchedule();

    // The manual override survives untouched...
    expect(service.completedTermAssignments().get('CSCI 161')).toEqual({ year: 2099, term: 'SPRING' });
    // ...and the newly-completed course now has a real historical slot instead of sitting unplaced.
    expect(service.completedTermAssignments().has('STAT 367')).toBe(true);
  });

  it('resetSchedule restores the active preset\'s own completedPlacements/pinnedTerms, discarding a manual completedTermAssignments override, and rebuilds via generateSchedule', () => {
    // A historical drag-correction alone (unlike setPinnedTerm) doesn't null activePreset, so the
    // preset — junior-failed-gate, which ships its own CSCI 467 -> Spring 2027 pin — stays active.
    service.assignCompletedToTerm('CSCI 161', { year: 2099, term: 'SPRING' });
    expect(service.activePreset()).toBe('junior-failed-gate');
    expect(service.pinnedTerms()).toEqual(new Map([['CSCI 467', { year: 2027, term: 'SPRING' }]]));
    expect(service.completedTermAssignments().get('CSCI 161')).toEqual({ year: 2099, term: 'SPRING' });

    service.resetSchedule();

    // The preset's own pin survives untouched.
    expect(service.pinnedTerms()).toEqual(new Map([['CSCI 467', { year: 2027, term: 'SPRING' }]]));
    // The manual override is gone — the course is now backfilled fresh, not stuck at the old value.
    expect(service.completedTermAssignments().get('CSCI 161')).not.toEqual({ year: 2099, term: 'SPRING' });
    expect(service.completedTermAssignments().has('CSCI 161')).toBe(true);
    // generateSchedule() ran as part of the reset, so the Plan tab isn't left empty.
    expect(service.generatedPlan()).not.toBeNull();
  });

  it('resetSchedule shows a toast only when there was something to clear', () => {
    service.resetSchedule(); // nothing pinned/manually placed yet on the default preset
    expect(service.toastMessage()).toBeNull();

    service.setPinnedTerm('STAT 367', { year: 2028, term: 'FALL' });
    service.resetSchedule();
    expect(service.toastMessage()).not.toBeNull();
  });

  it('resetSchedule does not null activePreset by itself', () => {
    service.applyPreset('sophomore-on-track');
    service.resetSchedule();
    expect(service.activePreset()).toBe('sophomore-on-track');
  });

  it('assignCompletedToTerm is a no-op for a course not in completed()', () => {
    expect(service.completed().has('STAT 367')).toBe(false); // not completed in junior-failed-gate
    service.assignCompletedToTerm('STAT 367', { year: 2025, term: 'FALL' });
    expect(service.completedTermAssignments().has('STAT 367')).toBe(false);
  });

  it('toggleCompleted off clears any completedTermAssignments entry', () => {
    service.assignCompletedToTerm('CSCI 161', { year: 2025, term: 'FALL' });
    expect(service.completedTermAssignments().has('CSCI 161')).toBe(true);

    service.toggleCompleted('CSCI 161'); // was completed, this un-completes it

    expect(service.completed().has('CSCI 161')).toBe(false);
    expect(service.completedTermAssignments().has('CSCI 161')).toBe(false);
  });

  it('pastTerms returns the correct chronological range and is empty when entryTerm is at or after startTerm', () => {
    service.setStartTerm({ year: 2026, term: 'FALL' });
    service.setEntryTerm({ year: 2025, term: 'FALL' });
    expect(service.pastTerms()).toEqual([
      { year: 2025, term: 'FALL' },
      { year: 2026, term: 'SPRING' },
    ]);

    service.setEntryTerm({ year: 2026, term: 'FALL' });
    expect(service.pastTerms()).toEqual([]);
  });

  it('costOfDelay is null until a cost-per-term value is entered', () => {
    expect(service.costPerTerm()).toBeNull();
    expect(service.costOfDelay()).toBeNull();
  });

  it('costOfDelay multiplies cost-per-term by the top keystone delay once set', () => {
    service.setCostPerTerm(1000);
    const topDelay = service.keystones()[0]?.delayIfFailed ?? 0;
    expect(service.costOfDelay()).toBe(1000 * topDelay);
  });

  it('showToastMessage sets and auto-clears the toast after the timeout', () => {
    vi.useFakeTimers();
    service.showToastMessage('Link copied');
    expect(service.toastMessage()).toBe('Link copied');
    vi.advanceTimersByTime(2500);
    expect(service.toastMessage()).toBeNull();
    vi.useRealTimers();
  });

  it('applyPreset (including the constructor default) auto-generates a plan', () => {
    expect(service.generatedPlan()).not.toBeNull();
    expect(service.generatedPlan()).toBe(service.report().baseline);
  });

  it('generateSchedule snapshots the current live baseline into generatedPlan', () => {
    service.generatedPlan.set(null);
    service.generateSchedule();
    expect(service.generatedPlan()).toBe(service.report().baseline);
  });

  it('planIsStale is false right after generating, true after an offering-term edit, false again after a manual regenerate', () => {
    service.generateSchedule();
    expect(service.planIsStale()).toBe(false);

    service.setOfferingTerms('CSCI 313', ['FALL']);
    expect(service.planIsStale()).toBe(true);

    service.generateSchedule();
    expect(service.planIsStale()).toBe(false);
  });

  it('setPinnedTerm moves only the pinned course within the frozen plan, leaving everything else — and planIsStale — for the next Generate Schedule', () => {
    expect(service.completed().has('STAT 367')).toBe(false); // not completed, so it's forward-scheduled
    service.generateSchedule();
    const before = service.generatedPlan()!;
    const originalTerm = before.terms.find((t) => t.courses.includes('STAT 367'))!.term;
    const control = before.terms.flatMap((t) => t.courses).find((id) => id !== 'STAT 367')!;
    const controlTermBefore = before.terms.find((t) => t.courses.includes(control))!.term;

    service.setPinnedTerm('STAT 367', { year: 2028, term: 'FALL' });
    const after = service.generatedPlan()!;

    const newTerm = after.terms.find((t) => t.courses.includes('STAT 367'))!.term;
    expect(newTerm).toEqual({ year: 2028, term: 'FALL' });
    expect(newTerm).not.toEqual(originalTerm);
    // Nothing else got reshuffled by a full recompute.
    expect(after.terms.find((t) => t.courses.includes(control))!.term).toEqual(controlTermBefore);
    // A full recompute (which would rebalance everyone around the new pin) only happens on demand.
    expect(service.planIsStale()).toBe(true);
  });

  it('removeCustomGenEdCard strips the id from an already-generated generatedPlan', () => {
    service.addCustomGenEdCard(6);
    const id = service.customCourses().at(-1)!.id;
    service.generateSchedule();
    const wasPlaced = service.generatedPlan()!.terms.some((t) => t.courses.includes(id));
    expect(wasPlaced).toBe(true);

    service.removeCustomGenEdCard(id);

    const stillPlaced = service.generatedPlan()!.terms.some((t) => t.courses.includes(id));
    expect(stillPlaced).toBe(false);
  });

  describe('multi-school', () => {
    afterEach(() => {
      // registry.add() persists to the real jsdom localStorage, which outlives a single TestBed —
      // scrub it so FAKE_SCHOOL doesn't leak into later tests in this file.
      localStorage.removeItem('criticalpath.schools.v1');
    });

    it('setProgramId to an unknown id sets missingSchoolId and leaves the current school untouched', () => {
      service.setProgramId('does-not-exist');
      expect(service.missingSchoolId()).toBe('does-not-exist');
      expect(service.programId()).toBe('ndsu-cs-bs');
    });

    it('setProgramId to a registered school swaps the dataset and resets student-specific state', () => {
      const registry = TestBed.inject(SchoolRegistry);
      registry.add(FAKE_SCHOOL);
      service.setPinnedTerm('CSCI 313', { year: 2028, term: 'FALL' });

      service.setProgramId('fake-u-cs-bs');

      expect(service.programId()).toBe('fake-u-cs-bs');
      expect(service.missingSchoolId()).toBeNull();
      expect(service.dataset().id).toBe('fake-u-cs-bs');
      expect(service.courses().map((c) => c.id)).toEqual(['FAKE 101']);
      expect(service.pinnedTerms().size).toBe(0);
      expect(service.activePreset()).toBe('fresh-start');
    });

    it('applyPreset no-ops with a toast when the preset id does not exist on the active school', () => {
      const before = service.completed();
      service.applyPreset('not-a-real-preset');
      expect(service.completed()).toBe(before);
      expect(service.toastMessage()).toContain('not-a-real-preset');
    });
  });

  describe('URL round-trip with the g (school) param', () => {
    function encodeTestState(state: { c: string[]; g?: string; p?: string }): string {
      const json = JSON.stringify(state);
      const base64 = btoa(encodeURIComponent(json));
      return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    afterEach(() => {
      window.history.pushState({}, '', '/');
      localStorage.removeItem('criticalpath.schools.v1');
    });

    // Each case needs a brand-new PlannerStore constructed AFTER the URL is set, since
    // loadFromUrl() only runs once, in the constructor — TestBed.inject would otherwise just
    // return the already-constructed singleton from the outer beforeEach.
    function freshServiceAfter(setup: () => void): PlannerStore {
      setup();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      return TestBed.inject(PlannerStore);
    }

    it('a share link with no g param stays on the default school (existing NDSU links unchanged)', () => {
      const token = encodeTestState({ c: ['CSCI 160'] });
      const freshService = freshServiceAfter(() => window.history.pushState({}, '', `/?s=${token}`));

      expect(freshService.programId()).toBe('ndsu-cs-bs');
      expect(freshService.completed().has('CSCI 160')).toBe(true);
      expect(freshService.missingSchoolId()).toBeNull();
    });

    it('a share link naming a registered school switches to it on load', () => {
      const token = encodeTestState({ c: [], g: 'fake-u-cs-bs' });
      const freshService = freshServiceAfter(() => {
        // Registered directly to localStorage (bypassing a TestBed-scoped SchoolRegistry
        // instance) so it's already there when the fresh PlannerStore's own SchoolRegistry loads.
        localStorage.setItem('criticalpath.schools.v1', JSON.stringify({ version: 1, schools: [FAKE_SCHOOL] }));
        window.history.pushState({}, '', `/?s=${token}`);
      });

      expect(freshService.programId()).toBe('fake-u-cs-bs');
      expect(freshService.missingSchoolId()).toBeNull();
    });

    it('a share link naming an unregistered school falls back to the default and sets missingSchoolId', () => {
      const token = encodeTestState({ c: [], g: 'some-school-i-never-imported' });
      const freshService = freshServiceAfter(() => window.history.pushState({}, '', `/?s=${token}`));

      expect(freshService.programId()).toBe('ndsu-cs-bs');
      expect(freshService.missingSchoolId()).toBe('some-school-i-never-imported');
    });
  });
});
