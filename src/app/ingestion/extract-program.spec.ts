import { describe, expect, it } from 'vitest';

import { extractProgramRowsFromHtml } from './extract-program';
import { COURSELEAF_GENED_TABLE_HTML, COURSELEAF_MAJOR_TABLE_HTML } from './testing/courseleaf-program-sample';

describe('extractProgramRowsFromHtml', () => {
  it('extracts bucketed elective categories from the gen-ed table', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_GENED_TABLE_HTML);

    const categories = rows.filter((r) => r.kind === 'CATEGORY');
    expect(categories).toContainEqual({ kind: 'CATEGORY', text: 'Category C: Communication', credits: 12 });
    expect(categories).toContainEqual({ kind: 'CATEGORY', text: 'Category R: Quantitative Reasoning', credits: 3 });

    // Rows with no hourscol figure at all (Category I, Category L) aren't real bucket
    // requirements — they're informational, so they should be skipped, not extracted as 0-credit
    // buckets.
    expect(categories.some((c) => c.text.includes('Category I'))).toBe(false);
    expect(categories.some((c) => c.text.includes('Category L'))).toBe(false);

    const subtotal = rows.find((r) => r.kind === 'SUBTOTAL');
    expect(subtotal).toEqual({ kind: 'SUBTOTAL', text: 'Total Credits 39', credits: 39 });
  });

  it('extracts a section header from the major table', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_MAJOR_TABLE_HTML);
    expect(rows[0]).toEqual({ kind: 'HEADER', text: 'B.S. Computer Science Core Requirements' });
  });

  it('extracts a plain required course with its credits', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_MAJOR_TABLE_HTML);
    const csci161 = rows.find((r) => r.kind === 'COURSE' && r.options?.[0]?.[0] === 'CSCI 161');
    expect(csci161).toMatchObject({ kind: 'COURSE', options: [['CSCI 161']], credits: 4 });
  });

  it('folds an orclass row with a single course into a second option on the preceding COURSE row', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_MAJOR_TABLE_HTML);
    const csci160 = rows.find((r) => r.kind === 'COURSE' && r.options?.[0]?.[0] === 'CSCI 160');
    expect(csci160?.options).toEqual([['CSCI 160'], ['CSCI 227', 'CSCI 228']]);
  });

  it('folds a second orclass row (STAT 368 or STAT 330 & STAT 331) the same way', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_MAJOR_TABLE_HTML);
    const stat368 = rows.find((r) => r.kind === 'COURSE' && r.options?.[0]?.[0] === 'STAT 368');
    expect(stat368?.options).toEqual([['STAT 368'], ['STAT 330', 'STAT 331']]);
    expect(stat368?.credits).toBe(3);
  });

  it('extracts the listsum footer as a SUBTOTAL, not a requirement', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_MAJOR_TABLE_HTML);
    const subtotal = rows.find((r) => r.kind === 'SUBTOTAL');
    expect(subtotal?.text).toBe('Total Credits 73-77');
    // "73-77" -> the first number, a best-effort figure the LLM step / review screen can correct.
    expect(subtotal?.credits).toBe(73);
  });

  it('returns an empty array for HTML with no sc_courselist tables', () => {
    expect(extractProgramRowsFromHtml('<html><body>no tables here</body></html>')).toEqual([]);
  });
});
