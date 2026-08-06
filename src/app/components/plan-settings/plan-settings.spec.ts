import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PlanSettings } from './plan-settings';
import { PlannerStore } from '../../planner-store';

describe('PlanSettings', () => {
  let component: PlanSettings;
  let fixture: ComponentFixture<PlanSettings>;
  let store: PlannerStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PlanSettings],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(PlanSettings);
    component = fixture.componentInstance;
    store = TestBed.inject(PlannerStore);
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders the current store values', () => {
    const creditsInput = fixture.nativeElement.querySelectorAll('input[type="number"]')[0] as HTMLInputElement;
    const yearInput = fixture.nativeElement.querySelector('.year') as HTMLInputElement;
    const termSelect = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    const summerCheckbox = fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;

    expect(Number(creditsInput.value)).toBe(store.maxCreditsPerTerm());
    expect(Number(yearInput.value)).toBe(store.startTerm().year);
    expect(termSelect.value).toBe(store.startTerm().term);
    expect(summerCheckbox.checked).toBe(store.willTakeSummer());
  });

  it('only renders Fall/Spring options for both term selects, never Summer', () => {
    const selects = [...fixture.nativeElement.querySelectorAll('select')] as HTMLSelectElement[];
    expect(selects.length).toBe(2); // start term + entry term
    for (const select of selects) {
      const options = [...select.querySelectorAll('option')] as HTMLOptionElement[];
      expect(options.map((o) => o.value)).toEqual(['FALL', 'SPRING']);
    }
  });

  it('changing the max-credits input calls setMaxCreditsPerTerm with the new value', () => {
    const spy = vi.spyOn(store, 'setMaxCreditsPerTerm');
    const creditsInput = fixture.nativeElement.querySelectorAll('input[type="number"]')[0] as HTMLInputElement;

    creditsInput.value = '12';
    creditsInput.dispatchEvent(new Event('change'));

    expect(spy).toHaveBeenCalledWith(12);
  });

  it('changing the start-term select calls setStartTerm with the new term and the existing year', () => {
    const spy = vi.spyOn(store, 'setStartTerm');
    const existingYear = store.startTerm().year;
    const termSelect = fixture.nativeElement.querySelector('select') as HTMLSelectElement;

    termSelect.value = 'SPRING';
    termSelect.dispatchEvent(new Event('change'));

    expect(spy).toHaveBeenCalledWith({ year: existingYear, term: 'SPRING' });
  });

  it('changing the start-year input calls setStartTerm with the new year and the existing term', () => {
    const spy = vi.spyOn(store, 'setStartTerm');
    const existingTerm = store.startTerm().term;
    const yearInput = fixture.nativeElement.querySelector('.year') as HTMLInputElement;

    yearInput.value = '2031';
    yearInput.dispatchEvent(new Event('change'));

    expect(spy).toHaveBeenCalledWith({ year: 2031, term: existingTerm });
  });

  it('toggling the summer checkbox calls setWillTakeSummer with the new checked state', () => {
    const spy = vi.spyOn(store, 'setWillTakeSummer');
    const summerCheckbox = fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;

    summerCheckbox.checked = true;
    summerCheckbox.dispatchEvent(new Event('change'));

    expect(spy).toHaveBeenCalledWith(true);
  });

  it('renders the current entryTerm value', () => {
    const entrySelect = fixture.nativeElement.querySelectorAll('select')[1] as HTMLSelectElement;
    const entryYearInput = fixture.nativeElement.querySelectorAll('.year')[1] as HTMLInputElement;

    expect(entrySelect.value).toBe(store.entryTerm().term);
    expect(Number(entryYearInput.value)).toBe(store.entryTerm().year);
  });

  it('changing the entry-term select calls setEntryTerm with the new term and the existing year', () => {
    const spy = vi.spyOn(store, 'setEntryTerm');
    const existingYear = store.entryTerm().year;
    const entrySelect = fixture.nativeElement.querySelectorAll('select')[1] as HTMLSelectElement;

    entrySelect.value = 'SPRING';
    entrySelect.dispatchEvent(new Event('change'));

    expect(spy).toHaveBeenCalledWith({ year: existingYear, term: 'SPRING' });
  });

  it('changing the entry-year input calls setEntryTerm with the new year and the existing term', () => {
    const spy = vi.spyOn(store, 'setEntryTerm');
    const existingTerm = store.entryTerm().term;
    const entryYearInput = fixture.nativeElement.querySelectorAll('.year')[1] as HTMLInputElement;

    entryYearInput.value = '2020';
    entryYearInput.dispatchEvent(new Event('change'));

    expect(spy).toHaveBeenCalledWith({ year: 2020, term: existingTerm });
  });
});
