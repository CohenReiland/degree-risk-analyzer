import { describe, expect, it } from 'vitest';

import { subjectsFromHtml, subjectsFromRows } from './discover-subjects';
import { extractProgramRowsFromHtml } from './extract-program';
import { COURSELEAF_GENED_TABLE_HTML, COURSELEAF_MAJOR_TABLE_HTML } from './testing/courseleaf-program-sample';

describe('subjectsFromRows', () => {
  it('returns a single subject for rows that only reference one', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_MAJOR_TABLE_HTML).filter(
      (r) => r.kind !== 'COURSE' || (r.options?.flat() ?? []).every((id) => id.startsWith('CSCI')),
    );
    expect(subjectsFromRows(rows)).toEqual(['CSCI']);
  });

  it('finds every subject across plain courses and orclass alternatives, first-seen order, deduped', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_MAJOR_TABLE_HTML);
    expect(subjectsFromRows(rows)).toEqual(['CSCI', 'MATH', 'STAT']);
  });

  it('ignores CATEGORY/SUBTOTAL/HEADER rows with no course ids', () => {
    const rows = extractProgramRowsFromHtml(COURSELEAF_GENED_TABLE_HTML);
    expect(subjectsFromRows(rows)).toEqual([]);
  });

  it('returns an empty list for an empty row set', () => {
    expect(subjectsFromRows([])).toEqual([]);
  });
});

describe('subjectsFromHtml', () => {
  it('finds course-code-shaped tokens in raw, non-table page text', () => {
    const html = `
      <div class="requirements">
        <h2>B.A. History Requirements</h2>
        <p>Students must complete HIST 101, HIST 220, and one statistics course such as STAT 330.</p>
        <p>A cognate course, PHIL 210, is also required.</p>
      </div>
    `;
    expect(subjectsFromHtml(html)).toEqual(['HIST', 'STAT', 'PHIL']);
  });

  it('returns an empty list when no course-code-shaped tokens appear', () => {
    const html = '<div><h2>General Education Overview</h2><p>See the catalog for details.</p></div>';
    expect(subjectsFromHtml(html)).toEqual([]);
  });

  it('dedupes repeated subjects', () => {
    const html = '<p>HIST 101 and HIST 220 and HIST 315.</p>';
    expect(subjectsFromHtml(html)).toEqual(['HIST']);
  });

  it('finds a 2-digit course number (Sacramento State: "EEE 64")', () => {
    const html = '<p>Complete EEE 64 and ENGR 50.</p>';
    expect(subjectsFromHtml(html)).toEqual(['EEE', 'ENGR']);
  });

  it('finds a 1-digit course number (Sacramento State: "ENGR 1")', () => {
    const html = '<p>Complete ENGR 1 and CHEM 1E.</p>';
    expect(subjectsFromHtml(html)).toEqual(['ENGR', 'CHEM']);
  });
});
