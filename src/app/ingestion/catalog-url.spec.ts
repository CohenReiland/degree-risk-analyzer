import { describe, expect, it } from 'vitest';

import { recognizeCatalogUrl } from './catalog-url';

describe('recognizeCatalogUrl', () => {
  it('accepts a real CourseLeaf course-description URL', () => {
    expect(recognizeCatalogUrl('https://catalog.ndsu.edu/course-catalog/descriptions/csci/')).toEqual({
      ok: true,
      domain: 'ndsu.edu',
      subject: 'csci',
    });
  });

  it('accepts the same URL without a trailing slash', () => {
    expect(recognizeCatalogUrl('https://catalog.ndsu.edu/course-catalog/descriptions/csci')).toEqual({
      ok: true,
      domain: 'ndsu.edu',
      subject: 'csci',
    });
  });

  it('trims surrounding whitespace', () => {
    expect(recognizeCatalogUrl('  https://catalog.ndsu.edu/course-catalog/descriptions/csci/  ').ok).toBe(true);
  });

  it('is case-insensitive on the domain/subject segments', () => {
    expect(recognizeCatalogUrl('https://CATALOG.NDSU.EDU/course-catalog/descriptions/CSCI/')).toEqual({
      ok: true,
      domain: 'ndsu.edu',
      subject: 'csci',
    });
  });

  it('rejects an empty string', () => {
    expect(recognizeCatalogUrl('')).toEqual({ ok: false, reason: 'EMPTY' });
  });

  it('rejects a non-https URL', () => {
    expect(recognizeCatalogUrl('http://catalog.ndsu.edu/course-catalog/descriptions/csci/')).toEqual({
      ok: false,
      reason: 'NOT_HTTPS',
    });
  });

  it('rejects a URL that is not a CourseLeaf descriptions page', () => {
    expect(recognizeCatalogUrl('https://ndsu.edu/admissions/')).toEqual({
      ok: false,
      reason: 'SHAPE_MISMATCH',
    });
  });

  it('rejects a catalog homepage with no subject segment', () => {
    expect(recognizeCatalogUrl('https://catalog.ndsu.edu/course-catalog/')).toEqual({
      ok: false,
      reason: 'SHAPE_MISMATCH',
    });
  });
});
