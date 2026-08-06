import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { OfferingEditor } from './offering-editor';

describe('OfferingEditor', () => {
  let component: OfferingEditor;
  let fixture: ComponentFixture<OfferingEditor>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OfferingEditor],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(OfferingEditor);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
