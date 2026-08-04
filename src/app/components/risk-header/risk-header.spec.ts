import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { RiskHeader } from './risk-header';

describe('RiskHeader', () => {
  let component: RiskHeader;
  let fixture: ComponentFixture<RiskHeader>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RiskHeader],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(RiskHeader);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
