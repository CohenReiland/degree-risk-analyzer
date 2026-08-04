import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PresetStudents } from './preset-students';

describe('PresetStudents', () => {
  let component: PresetStudents;
  let fixture: ComponentFixture<PresetStudents>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PresetStudents],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(PresetStudents);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
