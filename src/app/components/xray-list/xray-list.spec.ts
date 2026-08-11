import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { XrayList } from './xray-list';

describe('XrayList', () => {
  let component: XrayList;
  let fixture: ComponentFixture<XrayList>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [XrayList],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(XrayList);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
