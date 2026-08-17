import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { CatalogImport } from './catalog-import';
import { CatalogImportStore } from '../../ingestion/catalog-import-store';
import { CatalogClient } from '../../ingestion/catalog-client';

describe('CatalogImport', () => {
  let component: CatalogImport;
  let fixture: ComponentFixture<CatalogImport>;
  let store: CatalogImportStore;

  beforeEach(async () => {
    const fakeClient: Partial<CatalogClient> = {
      fetchCatalogHtml: vi.fn(async () => '<html></html>'),
      parsePrereqs: vi.fn(async () => '[]'),
    };

    await TestBed.configureTestingModule({
      imports: [CatalogImport],
      providers: [provideRouter([]), { provide: CatalogClient, useValue: fakeClient }],
    }).compileComponents();

    fixture = TestBed.createComponent(CatalogImport);
    component = fixture.componentInstance;
    store = TestBed.inject(CatalogImportStore);
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders nothing while IDLE', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.import-backdrop')).toBeNull();
  });

  it('shows the requirements-URL form once opened', () => {
    store.open();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type="url"]')).not.toBeNull();
  });

  it('shows an inline error message on the requirements-URL form when the store reports one', async () => {
    store.open();
    store.setRequirementsUrlInput('not a url');
    await store.submitRequirementsUrl();
    fixture.detectChanges();
    const err = fixture.nativeElement.querySelector('.error');
    expect(err?.textContent).toContain('https://');
  });

  it('switches to the course-catalog URL form via the manual-entry escape hatch', () => {
    store.open();
    store.switchToManualEntry();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type="url"]')).not.toBeNull();
  });

  it('shows an inline error message on the course-catalog URL form when the store reports one', async () => {
    store.open();
    store.switchToManualEntry();
    store.setUrlInput('not a url');
    await store.submitUrl();
    fixture.detectChanges();
    const err = fixture.nativeElement.querySelector('.error');
    expect(err?.textContent).toContain('https://');
  });

  it('Escape closes the dialog', () => {
    store.open();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(store.phase()).toBe('IDLE');
  });
});
