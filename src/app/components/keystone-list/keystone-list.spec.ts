import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { KeystoneList } from './keystone-list';

describe('KeystoneList', () => {
  let component: KeystoneList;
  let fixture: ComponentFixture<KeystoneList>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [KeystoneList],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(KeystoneList);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
