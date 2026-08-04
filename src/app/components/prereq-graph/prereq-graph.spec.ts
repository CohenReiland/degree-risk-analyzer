import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PrereqGraph } from './prereq-graph';

describe('PrereqGraph', () => {
  let component: PrereqGraph;
  let fixture: ComponentFixture<PrereqGraph>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PrereqGraph],
    }).compileComponents();

    fixture = TestBed.createComponent(PrereqGraph);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
