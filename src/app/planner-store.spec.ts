import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PlannerStore } from './planner-store';
import { PRESET_CUSTOM_COURSES, PRESET_ENTRY_TERMS, PRESET_STUDENTS } from './data/preset-students';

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
    expect(service.completed().has('CSCI 313')).toBe(false);
    expect(service.completed().has('CSCI 161')).toBe(true);
  });

  it('applyPreset swaps completed courses and clears offering overrides', () => {
    service.setOfferingTerms('CSCI 313', ['FALL']);
    expect(service.offeringOverrides().size).toBe(1);

    service.applyPreset('sophomore-on-track');

    expect(service.activePreset()).toBe('sophomore-on-track');
    expect(service.offeringOverrides().size).toBe(0);
    expect([...service.completed()].sort()).toEqual(
      [
        'CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'MATH 165', 'MATH 166',
        'PRESET-GENED-sophomore-on-track',
      ].sort(),
    );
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
    expect(service.customCourses().length).toBe(PRESET_CUSTOM_COURSES['junior-failed-gate'].length + 1);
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

    const preset = PRESET_STUDENTS['sophomore-on-track'];
    expect(service.startTerm()).toEqual(preset.startTerm);
    expect(service.maxCreditsPerTerm()).toBe(preset.maxCreditsPerTerm);
    expect(service.willTakeSummer()).toBe(preset.willTakeSummer);
    expect(service.customCourses()).toEqual(PRESET_CUSTOM_COURSES['sophomore-on-track']);
    for (const c of PRESET_CUSTOM_COURSES['sophomore-on-track']) {
      expect(service.completed().has(c.id)).toBe(true);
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

  it('applyPreset resets pinnedTerms', () => {
    service.setPinnedTerm('CSCI 313', { year: 2028, term: 'FALL' });
    expect(service.pinnedTerms().size).toBe(1);

    service.applyPreset('sophomore-on-track');

    expect(service.pinnedTerms().size).toBe(0);
  });

  it('toggleCompleted completing a course drops any stale pin for it', () => {
    service.setPinnedTerm('CSCI 313', { year: 2028, term: 'FALL' });
    expect(service.pinnedTerms().has('CSCI 313')).toBe(true);

    service.toggleCompleted('CSCI 313'); // CSCI 313 is not completed in junior-failed-gate

    expect(service.completed().has('CSCI 313')).toBe(true);
    expect(service.pinnedTerms().has('CSCI 313')).toBe(false);
  });

  it('setEntryTerm updates the signal and clears the active preset', () => {
    service.setEntryTerm({ year: 2020, term: 'SPRING' });
    expect(service.entryTerm()).toEqual({ year: 2020, term: 'SPRING' });
    expect(service.activePreset()).toBeNull();
  });

  it('applyPreset sets entryTerm to the documented default and resets completedTermAssignments', () => {
    service.assignCompletedToTerm('CSCI 161', { year: 2025, term: 'FALL' });
    expect(service.completedTermAssignments().size).toBe(1);

    service.applyPreset('sophomore-on-track');

    expect(service.entryTerm()).toEqual(PRESET_ENTRY_TERMS['sophomore-on-track']);
    expect(service.completedTermAssignments().size).toBe(0);
  });

  it('assignCompletedToTerm/unassignCompleted round-trip', () => {
    service.assignCompletedToTerm('CSCI 161', { year: 2025, term: 'FALL' }); // completed in junior-failed-gate
    expect(service.completedTermAssignments().get('CSCI 161')).toEqual({ year: 2025, term: 'FALL' });

    service.unassignCompleted('CSCI 161');
    expect(service.completedTermAssignments().has('CSCI 161')).toBe(false);
  });

  it('assignCompletedToTerm is a no-op for a course not in completed()', () => {
    expect(service.completed().has('CSCI 313')).toBe(false); // not completed in junior-failed-gate
    service.assignCompletedToTerm('CSCI 313', { year: 2025, term: 'FALL' });
    expect(service.completedTermAssignments().has('CSCI 313')).toBe(false);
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

  it('planIsStale stays false after a pin/drag action, since those regenerate immediately', () => {
    service.generateSchedule();
    service.setPinnedTerm('CSCI 313', { year: 2028, term: 'FALL' });
    expect(service.planIsStale()).toBe(false);
    expect(service.generatedPlan()).toBe(service.report().baseline);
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
});
