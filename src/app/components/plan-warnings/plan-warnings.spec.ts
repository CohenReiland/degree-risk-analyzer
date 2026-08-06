import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PlanWarnings } from './plan-warnings';

describe('PlanWarnings', () => {
  let component: PlanWarnings;
  let fixture: ComponentFixture<PlanWarnings>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PlanWarnings],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(PlanWarnings);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('surfaces only unschedulable and unparsed/ambiguous prereq warnings, not offering-assumption noise', () => {
    component['store'].completed.set(new Set());
    const warnings = component['warnings']();
    expect(warnings.every((w: string) => !w.includes('offering terms are assumed'))).toBe(true);
  });
});
