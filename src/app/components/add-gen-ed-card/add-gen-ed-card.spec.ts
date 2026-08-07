import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AddGenEdCard } from './add-gen-ed-card';
import { PlannerStore } from '../../planner-store';

describe('AddGenEdCard', () => {
  let component: AddGenEdCard;
  let fixture: ComponentFixture<AddGenEdCard>;
  let store: PlannerStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddGenEdCard],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(AddGenEdCard);
    component = fixture.componentInstance;
    store = TestBed.inject(PlannerStore);
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders "N of ~TOTAL credits added"', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain(`of ~${store.ctx().totalGenEdCredits} credits added`);
  });

  it('clicking Add calls addCustomGenEdCard with the current credit input value', () => {
    const spy = vi.spyOn(store, 'addCustomGenEdCard');
    const input = fixture.nativeElement.querySelector('input[type="number"]') as HTMLInputElement;
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

    input.value = '12';
    input.dispatchEvent(new Event('change'));
    button.click();

    expect(spy).toHaveBeenCalledWith(12);
  });
});
