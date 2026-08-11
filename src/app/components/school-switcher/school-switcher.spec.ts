import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { SchoolSwitcher } from './school-switcher';
import { PlannerStore } from '../../planner-store';
import { SchoolRegistry } from '../../data/school-registry';

describe('SchoolSwitcher', () => {
  let component: SchoolSwitcher;
  let fixture: ComponentFixture<SchoolSwitcher>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SchoolSwitcher],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(SchoolSwitcher);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('starts closed and toggle() opens/closes the popover', () => {
    expect(component['isOpen']()).toBe(false);
    component['toggle']();
    expect(component['isOpen']()).toBe(true);
    component['toggle']();
    expect(component['isOpen']()).toBe(false);
  });

  it('lists the default NDSU school plus any imported schools', () => {
    const registry = TestBed.inject(SchoolRegistry);
    expect(registry.all().map((s) => s.id)).toContain('ndsu-cs-bs');
  });

  it('select() switches the active school and closes the popover', () => {
    const store = TestBed.inject(PlannerStore);
    component['toggle']();
    component['select']('ndsu-cs-bs');
    expect(store.programId()).toBe('ndsu-cs-bs');
    expect(component['isOpen']()).toBe(false);
  });
});
