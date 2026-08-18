import { describe, expect, it } from 'vitest';

import { recognizeCatalogHost, recognizeCatalogUrl } from './catalog-url';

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

describe('recognizeCatalogHost', () => {
  it('accepts a course-description URL (still a catalog.<domain> host)', () => {
    expect(recognizeCatalogHost('https://catalog.ndsu.edu/course-catalog/descriptions/csci/')).toEqual({
      ok: true,
      domain: 'ndsu.edu',
    });
  });

  it('accepts a degree-requirements/curriculum URL — the shape recognizeCatalogUrl rejects', () => {
    expect(recognizeCatalogHost('https://catalog.ndsu.edu/curriculum/undergraduate/computer-engineering-major/')).toEqual({
      ok: true,
      domain: 'ndsu.edu',
    });
  });

  it('accepts any other path shape under a catalog.<domain> host', () => {
    expect(recognizeCatalogHost('https://catalog.boisestate.edu/undergraduate/engineering/computer-science/computer-science-bs/')).toEqual(
      { ok: true, domain: 'boisestate.edu' },
    );
  });

  it('rejects an empty string', () => {
    expect(recognizeCatalogHost('')).toEqual({ ok: false, reason: 'EMPTY' });
  });

  it('rejects a non-https URL', () => {
    expect(recognizeCatalogHost('http://catalog.ndsu.edu/curriculum/')).toEqual({ ok: false, reason: 'NOT_HTTPS' });
  });

  it('rejects a host that is not under a catalog. subdomain', () => {
    expect(recognizeCatalogHost('https://ndsu.edu/admissions/')).toEqual({ ok: false, reason: 'SHAPE_MISMATCH' });
  });
});
