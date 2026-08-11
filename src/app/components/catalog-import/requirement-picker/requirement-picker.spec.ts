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
});
