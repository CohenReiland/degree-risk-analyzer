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

  it('renders no assumed-prereq pill when assumedPrereqNote is unset', () => {
    expect(fixture.nativeElement.querySelector('.assumed-prereq')).toBeNull();
  });

  it('renders the assumed-prereq pill with the note as its title when set', async () => {
    const note = 'assumed satisfied — placement requirement "MATH 105 or higher".';
    fixture.componentRef.setInput('assumedPrereqNote', note);
    await fixture.whenStable();

    const pill = fixture.nativeElement.querySelector('.assumed-prereq');
    expect(pill).not.toBeNull();
    expect(pill.textContent.trim()).toBe('prereq assumed');
    expect(pill.getAttribute('title')).toBe(note);
  });

  it('renders the confidence and assumed-prereq pills independently, both at once', async () => {
    fixture.componentRef.setInput('confidence', 'LOW');
    fixture.componentRef.setInput('assumedPrereqNote', 'assumed satisfied — narrative requirement "..." .');
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.confidence')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.assumed-prereq')).not.toBeNull();
  });

  it('renders courseId by default when label is unset', () => {
    expect(fixture.nativeElement.querySelector('.course-id').textContent.trim()).toBe('CSCI 313');
  });

  it('renders label instead of courseId when set', async () => {
    fixture.componentRef.setInput('label', 'Gen-ed (6 cr)');
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.course-id').textContent.trim()).toBe('Gen-ed (6 cr)');
  });
});
