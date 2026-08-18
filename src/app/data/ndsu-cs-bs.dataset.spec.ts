import { describe, expect, it } from 'vitest';
import { NDSU_CS_BS_COURSES } from './ndsu-cs-bs.dataset';
import { loadNdsuCsBsCourses } from '../engine/testing/ndsu-fixture';

/**
 * Regression check for scripts/parse-prereqs.ts's committed output (ndsu-cs-bs.courses.parsed.json,
 * wired into NDSU_CS_BS_COURSES via ndsu-cs-bs.dataset.ts).
 *
 * engine/testing/ndsu-fixture.ts is hand-transcribed ground truth, validated by 45+ passing engine
 * specs — CLAUDE.md keeps it test-only, never wired into runtime code, but nothing stops a spec
 * file from reading it for comparison. If a future re-run of the parser (a new catalog, a prompt
 * tweak, a model swap) ever silently regresses a tree, this test catches it here instead of a judge
 * catching it in the deployed app.
 */
describe('parsed dataset vs. hand-transcribed ground truth', () => {
  const parsedById = new Map(NDSU_CS_BS_COURSES.map((c) => [c.id, c]));
  const fixtureCourses = loadNdsuCsBsCourses();

  it('produced an entry for every course in the fixture', () => {
    for (const fc of fixtureCourses) {
      expect(parsedById.has(fc.id), `missing parsed course for ${fc.id}`).toBe(true);
    }
  });

  it('every non-null hand-transcribed prereq tree matches the parser output exactly', () => {
    const withPrereq = fixtureCourses.filter((c) => c.prereq !== null);
    expect(withPrereq.length).toBeGreaterThan(0); // sanity: the fixture actually has data to compare

    for (const fc of withPrereq) {
      const parsed = parsedById.get(fc.id);
      expect(parsed?.prereq, `prereq mismatch for ${fc.id}`).toEqual(fc.prereq);
    }
  });

  it('every non-null hand-transcribed coreq tree matches the parser output exactly', () => {
    for (const fc of fixtureCourses) {
      if (fc.coreq === null) continue;
      const parsed = parsedById.get(fc.id);
      expect(parsed?.coreq, `coreq mismatch for ${fc.id}`).toEqual(fc.coreq);
    }
  });

  it('flags both documented ambiguous cases (CSCI 420, CSCI 467) per docs/04-parser-spec.md', () => {
    expect(parsedById.get('CSCI 420')?.flags).toContain('PREREQ_AMBIGUOUS');
    expect(parsedById.get('CSCI 467')?.flags).toContain('PREREQ_AMBIGUOUS');
  });

  it('produced no PREREQ_UNPARSED fallbacks for courses the fixture successfully transcribed', () => {
    for (const fc of fixtureCourses) {
      if (fc.prereq === null && fc.coreq === null) continue;
      const parsed = parsedById.get(fc.id);
      expect(parsed?.flags, `unexpected PREREQ_UNPARSED for ${fc.id}`).not.toContain('PREREQ_UNPARSED');
    }
  });
});

/**
 * Student-reported offering/prereq corrections (OFFERING_OVERRIDES/PREREQ_OVERRIDES in
 * ndsu-cs-bs.dataset.ts) — not catalog-verified, but the real data behind the app's demo story.
 */
describe('student-reported offering and prereq overrides', () => {
  const byId = new Map(NDSU_CS_BS_COURSES.map((c) => [c.id, c]));

  it('CSCI 313 runs both terms (no longer the flagship fall-only assumption)', () => {
    expect(byId.get('CSCI 313')?.offering.terms.sort()).toEqual(['FALL', 'SPRING']);
  });

  it('STAT 367 is fall-only and STAT 368 is spring-only, with 368 requiring 367', () => {
    expect(byId.get('STAT 367')?.offering.terms).toEqual(['FALL']);
    expect(byId.get('STAT 368')?.offering.terms).toEqual(['SPRING']);
    expect(byId.get('STAT 368')?.prereq).toEqual({ kind: 'COURSE', course: 'STAT 367' });
  });

  it('leaves the catalog-explicit CSCI 445/489 offering data untouched', () => {
    expect(byId.get('CSCI 445')?.offering).toEqual(
      expect.objectContaining({ terms: ['SPRING'], source: 'CATALOG_EXPLICIT', confidence: 'HIGH' }),
    );
    expect(byId.get('CSCI 489')?.offering).toEqual(
      expect.objectContaining({ terms: ['FALL'], source: 'CATALOG_EXPLICIT', confidence: 'HIGH' }),
    );
  });
});
