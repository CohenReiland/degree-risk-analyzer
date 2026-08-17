import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { RequirementPicker } from './requirement-picker';
import type { Course, Program } from '../../../engine/types';

function course(id: string, credits = 3): Course {
  return {
    id,
    subject: id.split(' ')[0],
    number: id.split(' ')[1],
    title: `Title for ${id}`,
    credits,
    prereq: null,
    coreq: null,
    prereqRaw: null,
    coreqRaw: null,
    offering: { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' },
    flags: [],
  };
}

describe('RequirementPicker', () => {
  let component: RequirementPicker;
  let fixture: ComponentFixture<RequirementPicker>;
  const courses = [course('CSCI 160', 4), course('CSCI 161', 4), course('CSCI 227', 3)];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RequirementPicker],
    }).compileComponents();

    fixture = TestBed.createComponent(RequirementPicker);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('courses', courses);
    fixture.componentRef.setInput('suggestedId', 'test-csci');
    await fixture.whenStable();
  });

  it('should create and default to every course selected', () => {
    expect(component).toBeTruthy();
    expect(component['selectedCount']()).toBe(3);
    expect(component['selectedCredits']()).toBe(11);
  });

  it('toggling a course updates the selected count and credits', () => {
    component['toggle']('CSCI 227');
    expect(component['isSelected']('CSCI 227')).toBe(false);
    expect(component['selectedCount']()).toBe(2);
    expect(component['selectedCredits']()).toBe(8);
  });

  it('growing the courses input (multi-subject import) preserves existing unchecks and auto-checks new courses', async () => {
    component['toggle']('CSCI 227');
    expect(component['isSelected']('CSCI 227')).toBe(false);

    fixture.componentRef.setInput('courses', [...courses, course('MATH 165', 4)]);
    await fixture.whenStable();

    expect(component['isSelected']('CSCI 227')).toBe(false);
    expect(component['isSelected']('CSCI 160')).toBe(true);
    expect(component['isSelected']('MATH 165')).toBe(true);
    expect(component['selectedCount']()).toBe(3);
  });

  it('cannot build until institution/name are filled in', () => {
    expect(component['canBuild']()).toBe(false);
    component['institutionInput'].set('Test University');
    component['nameInput'].set('Computer Science');
    expect(component['canBuild']()).toBe(true);
  });

  it('build() emits a Program with a COURSE requirement per selected course plus a gen-ed bucket', () => {
    let built: Program | undefined;
    component.built.subscribe((program) => (built = program));

    component['toggle']('CSCI 227');
    component['institutionInput'].set('Test University');
    component['nameInput'].set('Computer Science');
    component['minCreditsInput'].set(120);
    component['build']();

    expect(built).toBeDefined();
    expect(built!.id).toBe('test-csci');
    expect(built!.institution).toBe('Test University');
    expect(built!.minTotalCredits).toBe(120);
    expect(built!.requirements).toContainEqual({ kind: 'COURSE', course: 'CSCI 160' });
    expect(built!.requirements).toContainEqual({ kind: 'COURSE', course: 'CSCI 161' });
    expect(built!.requirements).not.toContainEqual({ kind: 'COURSE', course: 'CSCI 227' });
    expect(built!.requirements).toContainEqual({ kind: 'CREDIT_BUCKET', credits: 112, label: 'General education' });
  });

  it('does not build when nothing is selected', () => {
    component['selectNone']();
    expect(component['canBuild']()).toBe(false);
  });

  describe('deterministic seeding (requiredIds/suggestedCredits)', () => {
    it('defaults to select-everything when requiredIds is null', () => {
      expect(component['selectedCount']()).toBe(3);
    });

    // These set requiredIds/suggestedCredits together with the initial courses/suggestedId inputs,
    // before the first whenStable() — matching how catalog-import.html binds them in the real app
    // (store.requiredCourseIds() is already computed by the time parsedCourses() first populates).
    // Reusing the outer beforeEach's fixture wouldn't exercise that: it already stabilizes with
    // requiredIds defaulted to null, at which point every course already counts as "previously
    // seen" and a later setInput('requiredIds', ...) can no longer change what's selected.
    async function createSeededFixture(requiredIds: string[] | null, suggestedCredits: number | null) {
      const seededFixture = TestBed.createComponent(RequirementPicker);
      seededFixture.componentRef.setInput('courses', courses);
      seededFixture.componentRef.setInput('suggestedId', 'test-csci');
      seededFixture.componentRef.setInput('requiredIds', requiredIds);
      seededFixture.componentRef.setInput('suggestedCredits', suggestedCredits);
      await seededFixture.whenStable();
      return seededFixture;
    }

    it('pre-selects only requiredIds when provided, not every course', async () => {
      const seeded = await createSeededFixture(['CSCI 160', 'CSCI 161'], null);
      const seededComponent = seeded.componentInstance;

      expect(seededComponent['isSelected']('CSCI 160')).toBe(true);
      expect(seededComponent['isSelected']('CSCI 161')).toBe(true);
      expect(seededComponent['isSelected']('CSCI 227')).toBe(false);
      expect(seededComponent['selectedCount']()).toBe(2);
    });

    it('seeds minCreditsInput from suggestedCredits once, without clobbering a later manual edit', async () => {
      const seeded = await createSeededFixture(null, 73);
      const seededComponent = seeded.componentInstance;
      expect(seededComponent['minCreditsInput']()).toBe(73);

      seededComponent['onMinCreditsInput']({ target: { value: '90' } } as unknown as Event);
      expect(seededComponent['minCreditsInput']()).toBe(90);

      seeded.componentRef.setInput('suggestedCredits', 73);
      await seeded.whenStable();
      expect(seededComponent['minCreditsInput']()).toBe(90);
    });

    it('a newly-appearing course not in requiredIds stays unchecked as more subjects are added', async () => {
      const seeded = await createSeededFixture(['CSCI 160', 'CSCI 161'], null);
      const seededComponent = seeded.componentInstance;

      seeded.componentRef.setInput('courses', [...courses, course('MATH 165', 4)]);
      await seeded.whenStable();

      expect(seededComponent['isSelected']('MATH 165')).toBe(false);
      expect(seededComponent['selectedCount']()).toBe(2);
    });
  });
});
