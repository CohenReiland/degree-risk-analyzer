import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CoursePicker } from './course-picker';

describe('CoursePicker', () => {
  let component: CoursePicker;
  let fixture: ComponentFixture<CoursePicker>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CoursePicker],
    }).compileComponents();

    fixture = TestBed.createComponent(CoursePicker);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
