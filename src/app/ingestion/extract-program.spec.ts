import { describe, expect, it } from 'vitest';

import { extractDegreeMetaFromHtml, extractProgramRowsFromHtml } from './extract-program';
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

    // A row with an hourscol of literally "0" (an overlap/footnote row) is equally not a real
    // requirement — validate-program.ts's schema rejects any CREDIT_BUCKET with credits <= 0, so
    // letting one through here would tank auto-detect for the whole page over one footnote row.
    expect(categories.some((c) => c.text.includes('Overlap note'))).toBe(false);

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

  it('extracts a course code when the subject/number gap is a raw U+00A0 byte instead of the &nbsp; entity', () => {
    // Real CourseLeaf sites are inconsistent about which one they serve — NDSU's own Computer
    // Engineering curriculum page emits the raw byte where its Computer Science page (the sample
    // above) emits literal entity text. Both must parse the same way.
    const html = `<table class="sc_courselist"><tr><td class="codecol"><a href="/search/?P=ECE%20211" class="bubblelink code">ECE 211</a></td><td>Circuit Analysis I</td><td class="hourscol">4</td></tr></table>`;
    const rows = extractProgramRowsFromHtml(html);
    expect(rows).toEqual([{ kind: 'COURSE', text: 'ECE 211 Circuit Analysis I 4', options: [['ECE 211']], credits: 4 }]);
  });

  it('extracts a 2-digit course code (Sacramento State: "EEE 64")', () => {
    const html2 = '<table class="sc_courselist"><tr><td class="codecol"><a href="/search/?P=EEE%2064" class="bubblelink code">EEE 64</a></td><td>Introduction to Logic Design</td><td class="hourscol">4</td></tr></table>';
    const rows2 = extractProgramRowsFromHtml(html2);
    expect(rows2).toEqual([{ kind: 'COURSE', text: 'EEE 64 Introduction to Logic Design 4', options: [['EEE 64']], credits: 4 }]);
  });

  it('extracts a 1-digit course code (Sacramento State: "ENGR 1")', () => {
    const html3 = '<table class="sc_courselist"><tr><td class="codecol"><a href="/search/?P=ENGR%201" class="bubblelink code">ENGR 1</a></td><td>Introduction to Engineering</td><td class="hourscol">1</td></tr></table>';
    const rows3 = extractProgramRowsFromHtml(html3);
    expect(rows3).toEqual([{ kind: 'COURSE', text: 'ENGR 1 Introduction to Engineering 1', options: [['ENGR 1']], credits: 1 }]);
  });
});

describe('extractDegreeMetaFromHtml', () => {
  it('extracts degree type and minimum credits from the page header pre block', () => {
    // Real markup from NDSU's live Computer Engineering curriculum page — a standard CourseLeaf
    // program-header block, separate from any sc_courselist table.
    const html = '<pre><strong>Degree Type: B.S.Cpr.E\nMinimum Credits Required: 126</strong></pre>';
    expect(extractDegreeMetaFromHtml(html)).toEqual({ degreeType: 'B.S.Cpr.E', minTotalCredits: 126 });
  });

  it('returns nulls when no pre block is present', () => {
    expect(extractDegreeMetaFromHtml('<html><body>no header block here</body></html>')).toEqual({
      degreeType: null,
      minTotalCredits: null,
    });
  });

  it('skips an unrelated pre block and finds the one with Minimum Credits Required', () => {
    const html =
      '<pre>some unrelated code sample</pre><p>...</p><pre><strong>Degree Type: B.S.\nMinimum Credits Required: 120</strong></pre>';
    expect(extractDegreeMetaFromHtml(html)).toEqual({ degreeType: 'B.S.', minTotalCredits: 120 });
  });
});
