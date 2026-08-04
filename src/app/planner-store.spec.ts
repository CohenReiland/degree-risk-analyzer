import { TestBed } from '@angular/core/testing';

import { PlannerStore } from './planner-store';

describe('PlannerStore', () => {
  let service: PlannerStore;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(PlannerStore);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
