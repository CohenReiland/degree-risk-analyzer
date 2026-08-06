import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { GenEdProgress } from './gen-ed-progress';
import { PlannerStore } from '../../planner-store';

describe('GenEdProgress', () => {
  let component: GenEdProgress;
  let fixture: ComponentFixture<GenEdProgress>;
  let store: PlannerStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GenEdProgress],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(GenEdProgress);
    component = fixture.componentInstance;
    store = TestBed.inject(PlannerStore);
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders "N of TOTAL credits done"', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain(`of ${store.ctx().totalGenEdCredits} credits done`);
  });

  it('input change calls setGenEdCreditsCompleted with the new value', () => {
    const spy = vi.spyOn(store, 'setGenEdCreditsCompleted');
    const input = fixture.nativeElement.querySelector('input[type="number"]') as HTMLInputElement;

    input.value = '12';
    input.dispatchEvent(new Event('change'));

    expect(spy).toHaveBeenCalledWith(12);
  });

  it('rejects negative input (does not call the setter)', () => {
    const spy = vi.spyOn(store, 'setGenEdCreditsCompleted');
    const input = fixture.nativeElement.querySelector('input[type="number"]') as HTMLInputElement;

    input.value = '-5';
    input.dispatchEvent(new Event('change'));

    expect(spy).not.toHaveBeenCalled();
  });
});
