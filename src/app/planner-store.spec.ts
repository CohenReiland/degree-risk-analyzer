import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PlannerStore } from './planner-store';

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
      ['CSCI 160', 'CSCI 161', 'CSCI 213', 'CSCI 222', 'MATH 165', 'MATH 166'].sort(),
    );
  });

  it('toggleCompleted flips membership and clears the active preset', () => {
    const before = service.completed().has('CSCI 313');
    service.toggleCompleted('CSCI 313');
    expect(service.completed().has('CSCI 313')).toBe(!before);
    expect(service.activePreset()).toBeNull();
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
});
