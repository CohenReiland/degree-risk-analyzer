import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CourseBadge } from './course-badge';

describe('CourseBadge', () => {
  let component: CourseBadge;
  let fixture: ComponentFixture<CourseBadge>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CourseBadge],
    }).compileComponents();

    fixture = TestBed.createComponent(CourseBadge);
    fixture.componentRef.setInput('courseId', 'CSCI 313');
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
