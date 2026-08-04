import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { TermPlan } from './term-plan';

describe('TermPlan', () => {
  let component: TermPlan;
  let fixture: ComponentFixture<TermPlan>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TermPlan],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(TermPlan);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
