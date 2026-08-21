import { describe, expect, it } from 'vitest';

import {
  COURSELEAF_ALT_TEMPLATE_SAMPLE_HTML,
  COURSELEAF_HOURS_CREDITS_SAMPLE_HTML,
  COURSELEAF_NO_TITLE_CREDITS_SAMPLE_HTML,
  COURSELEAF_PARENS_CREDITS_SAMPLE_HTML,
  COURSELEAF_SAMPLE_HTML,
  COURSELEAF_UNITS_1DIGIT_SAMPLE_HTML,
  COURSELEAF_UNITS_2DIGIT_SAMPLE_HTML,
} from './testing/courseleaf-sample';
import { extractCoursesFromHtml } from './extract-courses';

describe('extractCoursesFromHtml', () => {
  const courses = extractCoursesFromHtml(COURSELEAF_SAMPLE_HTML);
  const byId = (id: string) => courses.find((c) => c.id === id);

  it('finds every course block, in document order', () => {
    expect(courses.map((c) => c.id)).toEqual([
      'CSCI 105',
      'CSCI 114',
      'CSCI 121',
      'CSCI 122',
      'CSCI 159',
      'CSCI 160',
      'CSCI 161',
      'CSCI 170',
      'CSCI 172',
      'CSCI 177',
      'CSCI 189',
      'CSCI 194',
      'CSCI 227',
      'CSCI 277',
      'CSCI 403',
      'CSCI 603',
    ]);
  });

  it('parses a plain course with no prereq/coreq', () => {
    expect(byId('CSCI 105')).toEqual({
      id: 'CSCI 105',
      title: 'Introduction to Cybersecurity',
      credits: 3,
      prereqRaw: null,
      coreqRaw: null,
    });
  });

  it('strips the "Prereq:" label and stops at the clause-ending period, matching the seed convention', () => {
    const c = byId('CSCI 160')!;
    expect(c.title).toBe('Computer Science I');
    expect(c.credits).toBe(4);
    expect(c.prereqRaw).toBe('MATH 105 or higher, or CSCI 159.');
    expect(c.coreqRaw).toBeNull();
  });

  it('parses an AND/OR prereq spanning multiple course references', () => {
    expect(byId('CSCI 161')?.prereqRaw).toBe('CSCI 160 or CSCI 228 or ECE 173.');
  });

  it('does not false-positive on a lowercase, colon-less mention of "prerequisites"', () => {
    const c = byId('CSCI 170')!;
    expect(c.prereqRaw).toBeNull();
    expect(c.coreqRaw).toBeNull();
  });

  it('strips the "Coreq:" label the same way', () => {
    expect(byId('CSCI 227')?.coreqRaw).toBe('MATH 103 or MATH 107.');
    expect(byId('CSCI 227')?.prereqRaw).toBeNull();
  });

  it('captures a cross-listing as an alias and flags it', () => {
    const c = byId('CSCI 277')!;
    expect(c.aliases).toEqual(['MIS 277']);
    expect(c.flags).toContain('CROSS_LISTED');
  });

  it('captures a variable credit range and flags it', () => {
    const c = byId('CSCI 194')!;
    expect(c.credits).toBe(1);
    expect(c.creditsMax).toBe(5);
    expect(c.flags).toContain('VARIABLE_CREDIT');
  });

  it('flags an admin/individual-study course by title', () => {
    expect(byId('CSCI 194')?.flags).toContain('ADMIN');
  });

  it('parses a prereq co-occurring with a dual-listing in the same paragraph, without conflating them', () => {
    const c = byId('CSCI 403')!;
    expect(c.prereqRaw).toBe('CSCI 305 and CSCI 359.');
    expect(c.dualListing).toBe('CSCI 603');
    expect(c.flags ?? []).not.toContain('GRADUATE');
  });

  it('flags a graduate-level (600+) course and links its dual-listing back', () => {
    const c = byId('CSCI 603')!;
    expect(c.flags).toContain('GRADUATE');
    expect(c.dualListing).toBe('CSCI 403');
    expect(c.prereqRaw).toBeNull();
  });

  it('handles a single-credit ("1 Credit.", not "Credits.") course', () => {
    const c = byId('CSCI 189')!;
    expect(c.credits).toBe(1);
    expect(c.creditsMax).toBeUndefined();
  });

  it('returns an empty list for HTML with no course blocks', () => {
    expect(extractCoursesFromHtml('<html><body>no courses here</body></html>')).toEqual([]);
  });
});

describe('extractCoursesFromHtml against a second real CourseLeaf template', () => {
  const courses = extractCoursesFromHtml(COURSELEAF_ALT_TEMPLATE_SAMPLE_HTML);
  const byId = (id: string) => courses.find((c) => c.id === id);

  it('extracts every course despite the extra "noindent" CSS classes', () => {
    expect(courses.map((c) => c.id)).toEqual(['CSCI 100', 'CSCI 110']);
  });

  it('parses a period-free title line ("CSCI 100 Title 3 Credits")', () => {
    expect(byId('CSCI 100')).toMatchObject({ title: 'Computers In Our Society', credits: 3 });
  });

  it('finds a plural "Prerequisites:" line rendered as a sibling courseblockextra paragraph, not inline in courseblockdesc', () => {
    expect(byId('CSCI 110')?.prereqRaw).toBe('MATH 110 or higher (may be taken concurrently).');
  });
});

describe('extractCoursesFromHtml against a third real CourseLeaf template (parenthesized credits)', () => {
  const courses = extractCoursesFromHtml(COURSELEAF_PARENS_CREDITS_SAMPLE_HTML);
  const byId = (id: string) => courses.find((c) => c.id === id);

  it('parses "Title (N credits)" — no leading period, credits lowercase and parenthesized', () => {
    expect(byId('CS 1112')).toMatchObject({ title: 'Computational Thinking and Problem Solving', credits: 3 });
  });

  it('does not misapply the 600+ "graduate" heuristic to a 4-digit course number', () => {
    expect(byId('CS 1112')?.flags ?? []).not.toContain('GRADUATE');
  });

  it('parses a repeatability flag after the course number and a ", max N" note inside the credit range', () => {
    const c = byId('CS 2040')!;
    expect(c.title).toBe('Special Topics');
    expect(c.credits).toBe(1);
    expect(c.creditsMax).toBe(16);
    expect(c.flags).toContain('VARIABLE_CREDIT');
  });
});

describe('extractCoursesFromHtml against a fourth real CourseLeaf template (credits outside the title)', () => {
  const courses = extractCoursesFromHtml(COURSELEAF_NO_TITLE_CREDITS_SAMPLE_HTML);
  const byId = (id: string) => courses.find((c) => c.id === id);

  it('parses a title with the course code as its own link and no credit figure at all', () => {
    expect(byId('CS 1003')).toMatchObject({ title: 'Computer Proficiency', credits: 3 });
  });

  it("pulls credits from a separate 'Credit hours: N' courseblockextra paragraph, not the title", () => {
    expect(byId('CS 1103')?.credits).toBe(3);
  });

  it('does not mistake a parenthetical title flag ("(Q)") for parenthesized credits', () => {
    expect(byId('CS 1103')?.title).toBe('Computer Programming (Q)');
  });

  it('finds a Prerequisites paragraph that appears before courseblockdesc, not just after', () => {
    expect(byId('CS 1103')?.prereqRaw).toBe('MATH 1513 or higher, each with a grade of "C" or better.');
  });
});

describe('extractCoursesFromHtml against a fifth real CourseLeaf template ("Hours" instead of "Credits")', () => {
  const courses = extractCoursesFromHtml(COURSELEAF_HOURS_CREDITS_SAMPLE_HTML);
  const byId = (id: string) => courses.find((c) => c.id === id);

  it('parses a singular "1 Hour." unit the same way NDSU singularizes "1 Credit."', () => {
    expect(byId('NURS 1001')).toMatchObject({ title: 'FYE: Nursing', credits: 1 });
  });

  it('parses a plural "3 Hours." unit', () => {
    expect(byId('NURS 2010')).toMatchObject({ title: 'Health Assessment', credits: 3 });
  });

  it('still finds the prereq under the "Hours" title shape', () => {
    expect(byId('NURS 2010')?.prereqRaw).toBe('NURS 1001 with a grade of "C" or better.');
  });
});

describe('extractCoursesFromHtml against a sixth real CourseLeaf template ("Units" and 2-digit numbers)', () => {
  const courses = extractCoursesFromHtml(COURSELEAF_UNITS_2DIGIT_SAMPLE_HTML);
  const byId = (id: string) => courses.find((c) => c.id === id);

  it('parses a 2-digit course number with "Units" as the credit word', () => {
    expect(byId('EEE 64')).toMatchObject({ title: 'Introduction to Logic Design', credits: 4 });
  });

  it('parses a singular "1 Unit" the same way NDSU singularizes "1 Credit."', () => {
    expect(byId('EEE 64P')).toMatchObject({ title: 'Peer-Assisted Learning EEE 64', credits: 1 });
  });

  it('finds the prereq when title and credits live in separate sibling spans', () => {
    expect(byId('EEE 64')?.prereqRaw).toBe('CSC 15 or CSC 25 or ENGR 50');
  });
});

describe('extractCoursesFromHtml against a seventh real CourseLeaf template (1-digit numbers)', () => {
  const courses = extractCoursesFromHtml(COURSELEAF_UNITS_1DIGIT_SAMPLE_HTML);
  const byId = (id: string) => courses.find((c) => c.id === id);

  it('parses a 1-digit course number ("ENGR 1")', () => {
    expect(byId('ENGR 1')).toMatchObject({ title: 'Introduction to Engineering', credits: 1 });
  });

  it('parses a 1-digit course number with a trailing letter ("CHEM 1E")', () => {
    expect(byId('CHEM 1E')).toMatchObject({ title: 'General Chemistry for Engineering', credits: 4 });
  });
});
