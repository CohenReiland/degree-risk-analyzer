import { ComponentFixture, TestBed } from '@angular/core/testing';

import { GradTermDisplay } from './grad-term-display';

describe('GradTermDisplay', () => {
  let component: GradTermDisplay;
  let fixture: ComponentFixture<GradTermDisplay>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GradTermDisplay],
    }).compileComponents();

    fixture = TestBed.createComponent(GradTermDisplay);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
