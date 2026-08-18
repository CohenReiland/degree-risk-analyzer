import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CatalogImportStore } from './catalog-import-store';
import { CatalogClient, CatalogClientError } from './catalog-client';
import { SchoolRegistry } from '../data/school-registry';
import { PlannerStore } from '../planner-store';
import { COURSELEAF_SAMPLE_HTML } from './testing/courseleaf-sample';
import { COURSELEAF_MATH_SAMPLE_HTML } from './testing/courseleaf-math-sample';
import { COURSELEAF_MAJOR_TABLE_HTML } from './testing/courseleaf-program-sample';
import type { Program } from '../engine/types';

/** Trivially-valid parse for any input: a NARRATIVE node names no course id, so it can never
 *  hallucinate and always passes validateParsedTree — good enough for a store-level test that
 *  cares about state-machine plumbing, not real tree correctness (that's extract-courses.spec.ts
 *  and parse-runner.spec.ts's job). */
function fakeParseResponse(inputs: string[]): string {
  return JSON.stringify(inputs.map((input) => ({ input, tree: { kind: 'NARRATIVE', text: input }, ambiguous: false })));
}

function fakeProgram(id: string): Program {
  return {
    id,
    institution: 'Test University',
    name: 'Computer Science',
    catalogYear: '2025-2026',
    degreeType: 'B.S.',
    minTotalCredits: 120,
    requirements: [{ kind: 'COURSE', course: 'CSCI 160' }],
  };
}

describe('CatalogImportStore', () => {
  function setup(clientOverrides: Partial<CatalogClient> = {}) {
    const fakeClient: Partial<CatalogClient> = {
      fetchCatalogHtml: vi.fn(async () => COURSELEAF_SAMPLE_HTML),
      parsePrereqs: vi.fn(async (inputs: string[]) => fakeParseResponse(inputs)),
      ...clientOverrides,
    };

    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: CatalogClient, useValue: fakeClient }],
    });

    return {
      importStore: TestBed.inject(CatalogImportStore),
      client: fakeClient as CatalogClient,
      registry: TestBed.inject(SchoolRegistry),
      plannerStore: TestBed.inject(PlannerStore),
    };
  }

  afterEach(() => {
    localStorage.removeItem('criticalpath.schools.v1');
    TestBed.resetTestingModule();
  });

  it('open() enters the REQUIREMENTS_URL phase; close()/cancel() reset to IDLE', () => {
    const { importStore } = setup();
    expect(importStore.phase()).toBe('IDLE');
    importStore.open();
    expect(importStore.phase()).toBe('REQUIREMENTS_URL');
    importStore.close();
    expect(importStore.phase()).toBe('IDLE');
  });

  it('switchToManualEntry() falls through to the legacy URL phase', () => {
    const { importStore } = setup();
    importStore.open();
    importStore.switchToManualEntry();
    expect(importStore.phase()).toBe('URL');
    importStore.close();
    expect(importStore.phase()).toBe('IDLE');
  });

  it('rejects a non-https URL locally without calling the client', async () => {
    const { importStore, client } = setup();
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('not a url');
    await importStore.submitUrl();

    expect(importStore.error()).toEqual({ code: 'BAD_URL', message: expect.stringContaining('https://') });
    expect(importStore.phase()).toBe('URL');
    expect(client.fetchCatalogHtml).not.toHaveBeenCalled();
  });

  it('rejects a well-formed but non-CourseLeaf URL locally', async () => {
    const { importStore, client } = setup();
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://ndsu.edu/admissions/');
    await importStore.submitUrl();

    expect(importStore.error()).toEqual({ code: 'BAD_URL', message: expect.stringContaining('CourseLeaf') });
    expect(importStore.phase()).toBe('URL');
    expect(client.fetchCatalogHtml).not.toHaveBeenCalled();
  });

  it('walks FETCHING -> EXTRACTING -> PARSING -> PROGRAM on a happy path', async () => {
    const { importStore } = setup();
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    expect(importStore.phase()).toBe('PROGRAM');
    expect(importStore.error()).toBeNull();
    expect(importStore.extractedCourses().length).toBe(16);
    expect(importStore.parsedCourses().length).toBe(16);
    expect(importStore.suggestedId()).toBe('ndsu-csci');
  });

  it('reports EXTRACT_EMPTY and returns to URL when the page has no course blocks', async () => {
    const { importStore } = setup({ fetchCatalogHtml: vi.fn(async () => '<html>no courses</html>') });
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    expect(importStore.phase()).toBe('URL');
    expect(importStore.error()?.code).toBe('EXTRACT_EMPTY');
  });

  it('surfaces a client NETWORK failure and returns to URL', async () => {
    const { importStore } = setup({
      fetchCatalogHtml: vi.fn(async () => {
        throw new CatalogClientError('NETWORK', 'offline');
      }),
    });
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    expect(importStore.phase()).toBe('URL');
    expect(importStore.error()?.code).toBe('NETWORK');
  });

  it('surfaces a parse-time RATE_LIMITED failure and returns to URL', async () => {
    const { importStore } = setup({
      parsePrereqs: vi.fn(async () => {
        throw new CatalogClientError('RATE_LIMITED', 'slow down');
      }),
    });
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    expect(importStore.phase()).toBe('URL');
    expect(importStore.error()).toEqual({ code: 'RATE_LIMITED', message: 'slow down' });
  });

  it('setProgramDraft() enters REVIEW; backToProgram() returns to PROGRAM', async () => {
    const { importStore } = setup();
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    importStore.setProgramDraft(fakeProgram('ndsu-csci'));
    expect(importStore.phase()).toBe('REVIEW');
    expect(importStore.programDraft()?.id).toBe('ndsu-csci');

    importStore.backToProgram();
    expect(importStore.phase()).toBe('PROGRAM');
  });

  it('confirmImport() registers the dataset, switches the active school, and resets to IDLE', async () => {
    const { importStore, registry, plannerStore } = setup();
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();
    importStore.setProgramDraft(fakeProgram('ndsu-csci'));

    importStore.confirmImport();

    expect(registry.has('ndsu-csci')).toBe(true);
    expect(registry.get('ndsu-csci')?.origin).toBe('IMPORTED');
    expect(registry.get('ndsu-csci')?.courses.length).toBe(16);
    expect(plannerStore.programId()).toBe('ndsu-csci');
    expect(importStore.phase()).toBe('IDLE');

    registry.remove('ndsu-csci');
  });

  it('tallies PREREQ_UNPARSED/PREREQ_AMBIGUOUS/STUB flags for the review screen', async () => {
    const { importStore } = setup({
      parsePrereqs: vi.fn(async () => JSON.stringify([])), // every input comes back unmatched -> PREREQ_UNPARSED
    });
    importStore.open();
    importStore.switchToManualEntry();
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    const counts = importStore.flaggedCounts();
    expect(counts['PREREQ_UNPARSED']).toBeGreaterThan(0);
  });

  describe('multi-subject import', () => {
    const csciUrl = 'https://catalog.ndsu.edu/course-catalog/descriptions/csci/';
    const mathUrl = 'https://catalog.ndsu.edu/course-catalog/descriptions/math/';

    function fetchByUrl(overrides: Record<string, string | (() => never)> = {}) {
      return vi.fn(async (url: string) => {
        if (url in overrides) {
          const value = overrides[url];
          return typeof value === 'function' ? value() : value;
        }
        if (url === mathUrl) return COURSELEAF_MATH_SAMPLE_HTML;
        return COURSELEAF_SAMPLE_HTML;
      });
    }

    it('accumulates a second subject, keeping the primary subject for id/domain/sourceUrl', async () => {
      const { importStore } = setup({ fetchCatalogHtml: fetchByUrl() });
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput(csciUrl);
      await importStore.submitUrl();
      const csciCount = importStore.parsedCourses().length;

      importStore.setAddSubjectInput(mathUrl);
      await importStore.addAnotherSubject();

      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.addSubjectError()).toBeNull();
      expect(importStore.parsedCourses().length).toBe(csciCount + 3);
      expect(importStore.importedSubjects()).toEqual([
        { url: csciUrl, domain: 'ndsu.edu', subject: 'csci' },
        { url: mathUrl, domain: 'ndsu.edu', subject: 'math' },
      ]);
      expect(importStore.subject()).toBe('csci');
      expect(importStore.sourceUrl()).toBe(csciUrl);
      expect(importStore.suggestedId()).toBe('ndsu-csci');
      expect(importStore.subjectsLabel()).toBe('CSCI, MATH');
      expect(importStore.addSubjectInput()).toBe('');
    });

    it('rejects adding a subject from a different domain, locally, without a network call', async () => {
      const fetchCatalogHtml = fetchByUrl();
      const { importStore } = setup({ fetchCatalogHtml });
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput(csciUrl);
      await importStore.submitUrl();
      fetchCatalogHtml.mockClear();

      importStore.setAddSubjectInput('https://catalog.example.edu/course-catalog/descriptions/math/');
      await importStore.addAnotherSubject();

      expect(importStore.addSubjectError()).toContain('different school');
      expect(importStore.importedSubjects().length).toBe(1);
      expect(fetchCatalogHtml).not.toHaveBeenCalled();
    });

    it('rejects re-adding an already-imported subject, locally, without a network call', async () => {
      const fetchCatalogHtml = fetchByUrl();
      const { importStore } = setup({ fetchCatalogHtml });
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput(csciUrl);
      await importStore.submitUrl();
      fetchCatalogHtml.mockClear();

      importStore.setAddSubjectInput(csciUrl);
      await importStore.addAnotherSubject();

      expect(importStore.addSubjectError()).toContain('already added');
      expect(importStore.importedSubjects().length).toBe(1);
      expect(fetchCatalogHtml).not.toHaveBeenCalled();
    });

    it('a failed second-subject fetch returns to PROGRAM (not URL) and leaves the first subject untouched', async () => {
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl({
          [mathUrl]: () => {
            throw new CatalogClientError('NETWORK', 'offline');
          },
        }),
      });
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput(csciUrl);
      await importStore.submitUrl();
      const csciCount = importStore.parsedCourses().length;
      const firstError = importStore.error();

      importStore.setAddSubjectInput(mathUrl);
      await importStore.addAnotherSubject();

      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.addSubjectError()).toBe('offline');
      expect(importStore.error()).toBe(firstError);
      expect(importStore.parsedCourses().length).toBe(csciCount);
      expect(importStore.importedSubjects().length).toBe(1);
    });

    it('dedupes an id collision across subjects, first-added subject winning', async () => {
      const duplicateMathHtml = `
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;160.  Duplicate Test.  4 Credits.</strong></p>
<p class="courseblockdesc">
Should be ignored since CSCI 160 is already known from the primary subject.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>MATH&nbsp;103.  College Algebra.  3 Credits.</strong></p>
<p class="courseblockdesc">
Functions and graphs.<br>
</p>
</div>
`;
      const { importStore } = setup({ fetchCatalogHtml: fetchByUrl({ [mathUrl]: duplicateMathHtml }) });
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput(csciUrl);
      await importStore.submitUrl();
      const csciCount = importStore.parsedCourses().length;

      importStore.setAddSubjectInput(mathUrl);
      await importStore.addAnotherSubject();

      expect(importStore.parsedCourses().length).toBe(csciCount + 1); // MATH 103 only, CSCI 160 dropped
      expect(importStore.parsedCourses().find((c) => c.id === 'CSCI 160')?.title).toBe('Computer Science I');
    });

    it('reuses one parse cache across subjects so a shared prereq string is only sent once', async () => {
      const parsePrereqs = vi.fn(async (inputs: string[]) => fakeParseResponse(inputs));
      const { importStore } = setup({ fetchCatalogHtml: fetchByUrl(), parsePrereqs });
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput(csciUrl);
      await importStore.submitUrl();

      importStore.setAddSubjectInput(mathUrl);
      await importStore.addAnotherSubject();

      // CSCI 160 and MATH 165 share byte-identical "Prereq: MATH 105 or higher, or CSCI 159."
      // markup (see courseleaf-math-sample.ts's doc comment) — the shared parseCache should mean
      // it's only ever sent to the transport once across both subject imports.
      const allInputs = parsePrereqs.mock.calls.flatMap(([inputs]: [string[]]) => inputs);
      const shared = allInputs.filter((input) => input === 'MATH 105 or higher, or CSCI 159.');
      expect(shared.length).toBe(1);
    });

    it('the reported bug: auto-detect validates once the second subject brings in the referenced course', async () => {
      const curriculumUrl = 'https://catalog.ndsu.edu/curriculum/undergraduate/computer-science-bs-major/';
      const parseProgram = vi.fn(async (payload: unknown) => {
        expect((payload as { knownCourseIds: string[] }).knownCourseIds).toContain('MATH 129');
        return JSON.stringify({
          id: 'ndsu-csci',
          institution: 'North Dakota State University',
          name: 'Computer Science',
          catalogYear: '2025-2026',
          degreeType: 'B.S.',
          minTotalCredits: 120,
          requirements: [{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'MATH 129' }],
        });
      });
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl({ [curriculumUrl]: COURSELEAF_MAJOR_TABLE_HTML }),
        parseProgram,
      });
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput(csciUrl);
      await importStore.submitUrl();
      importStore.setAddSubjectInput(mathUrl);
      await importStore.addAnotherSubject();

      importStore.setAutoDetectUrl(curriculumUrl);
      await importStore.tryAutoDetectProgram();

      expect(importStore.phase()).toBe('REVIEW');
      expect(importStore.autoDetectError()).toBeNull();
      expect(importStore.programDraft()?.requirements).toEqual([
        { kind: 'COURSE', course: 'CSCI 160' },
        { kind: 'COURSE', course: 'MATH 129' },
      ]);
    });
  });

  describe('requirements-first import (submitRequirementsUrl)', () => {
    const curriculumUrl = 'https://catalog.ndsu.edu/curriculum/undergraduate/computer-science-bs-major/';
    const csciUrl = 'https://catalog.ndsu.edu/course-catalog/descriptions/csci/';
    const mathUrl = 'https://catalog.ndsu.edu/course-catalog/descriptions/math/';
    const statUrl = 'https://catalog.ndsu.edu/course-catalog/descriptions/stat/';

    const STAT_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle"><strong>STAT&nbsp;330.  Introductory Statistics.  3 Credits.</strong></p>
<p class="courseblockdesc">
Descriptive and inferential statistics.<br>
</p>
</div>
`;

    // COURSELEAF_MAJOR_TABLE_HTML's rows reference CSCI, MATH, and STAT (confirmed by
    // discover-subjects.spec.ts) — the same real curriculum-table fixture the legacy
    // tryAutoDetectProgram tests below use, so this exercises the same deterministic-rows path.
    function fetchByUrl(overrides: Record<string, string | (() => never)> = {}) {
      return vi.fn(async (url: string) => {
        if (url in overrides) {
          const value = overrides[url];
          return typeof value === 'function' ? value() : value;
        }
        if (url === curriculumUrl) return COURSELEAF_MAJOR_TABLE_HTML;
        if (url === csciUrl) return COURSELEAF_SAMPLE_HTML;
        if (url === mathUrl) return COURSELEAF_MATH_SAMPLE_HTML;
        if (url === statUrl) return STAT_SAMPLE_HTML;
        throw new Error(`unexpected fetch: ${url}`);
      });
    }

    it('discovers every subject the requirements page references, auto-imports each, and lands in REVIEW', async () => {
      const parseProgram = vi.fn(async (payload: unknown) => {
        const known = (payload as { knownCourseIds: string[] }).knownCourseIds;
        expect(known).toEqual(expect.arrayContaining(['CSCI 160', 'MATH 165', 'STAT 330']));
        return JSON.stringify({
          id: 'ndsu-csci',
          institution: 'North Dakota State University',
          name: 'Computer Science',
          catalogYear: '2025-2026',
          degreeType: 'B.S.',
          minTotalCredits: 120,
          requirements: [
            { kind: 'COURSE', course: 'CSCI 160' },
            { kind: 'COURSE', course: 'MATH 165' },
            { kind: 'COURSE', course: 'STAT 330' },
          ],
        });
      });
      const { importStore } = setup({ fetchCatalogHtml: fetchByUrl(), parseProgram });

      importStore.open();
      expect(importStore.phase()).toBe('REQUIREMENTS_URL');
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      expect(importStore.phase()).toBe('REVIEW');
      expect(importStore.error()).toBeNull();
      expect(importStore.unresolvedSubjects()).toEqual([]);
      expect(importStore.importedSubjects().map((s) => s.subject)).toEqual(['csci', 'math', 'stat']);
      expect(importStore.programDraft()?.requirements).toEqual([
        { kind: 'COURSE', course: 'CSCI 160' },
        { kind: 'COURSE', course: 'MATH 165' },
        { kind: 'COURSE', course: 'STAT 330' },
      ]);
    });

    it('records a subject that fails to auto-import in unresolvedSubjects and still reaches PROGRAM with the rest', async () => {
      const parseProgram = vi.fn(async () =>
        JSON.stringify({
          id: 'ndsu-csci',
          institution: 'North Dakota State University',
          name: 'Computer Science',
          catalogYear: '2025-2026',
          degreeType: 'B.S.',
          minTotalCredits: 120,
          // References a STAT course that never got imported (its fetch fails below) — this is
          // exactly the failure multi-subject discovery is meant to prevent when it *can* resolve
          // the subject; here it can't, so validateProgram should still reject it.
          requirements: [{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'STAT 330' }],
        }),
      );
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl({
          [statUrl]: () => {
            throw new CatalogClientError('NETWORK', 'offline');
          },
        }),
        parseProgram,
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.unresolvedSubjects()).toEqual(['STAT']);
      expect(importStore.autoDetectError()).toContain('validation');
      expect(importStore.programDraft()).toBeNull();
      // CSCI and MATH still imported fine despite STAT failing.
      expect(importStore.importedSubjects().map((s) => s.subject)).toEqual(['csci', 'math']);
      expect(importStore.parsedCourses().length).toBeGreaterThan(0);
    });

    it('resolves a discovered subject via a non-NDSU CourseLeaf URL shape, not just course-catalog/descriptions/', async () => {
      // Most real CourseLeaf schools use catalog.<school>/course-descriptions/<subject>/ or bare
      // .../courses/<subject>/, not NDSU's own .../course-catalog/descriptions/<subject>/ shape
      // (found during multi-school ingestion validation). Discovery has no explicit URL for a
      // subject it only guessed at, so it must try every real shape before giving up.
      const statAltUrl = 'https://catalog.ndsu.edu/course-descriptions/stat/';
      const parseProgram = vi.fn(async () =>
        JSON.stringify({
          id: 'ndsu-csci',
          institution: 'North Dakota State University',
          name: 'Computer Science',
          catalogYear: '2025-2026',
          degreeType: 'B.S.',
          minTotalCredits: 120,
          requirements: [{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'STAT 330' }],
        }),
      );
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => {
          if (url === curriculumUrl) return COURSELEAF_MAJOR_TABLE_HTML;
          if (url === csciUrl) return COURSELEAF_SAMPLE_HTML;
          if (url === mathUrl) return COURSELEAF_MATH_SAMPLE_HTML;
          if (url === statAltUrl) return STAT_SAMPLE_HTML;
          throw new Error(`unexpected fetch: ${url}`); // includes the NDSU-shape statUrl — never tried, since the first shape already resolved
        }),
        parseProgram,
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      expect(importStore.unresolvedSubjects()).toEqual([]);
      expect(importStore.importedSubjects().find((s) => s.subject === 'stat')?.url).toBe(statAltUrl);
      expect(importStore.phase()).toBe('REVIEW');
    });

    it('returns to REQUIREMENTS_URL when every discovered subject fails to import', async () => {
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl({
          [csciUrl]: () => {
            throw new CatalogClientError('NETWORK', 'offline');
          },
          [mathUrl]: () => {
            throw new CatalogClientError('NETWORK', 'offline');
          },
          [statUrl]: () => {
            throw new CatalogClientError('NETWORK', 'offline');
          },
        }),
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      expect(importStore.phase()).toBe('REQUIREMENTS_URL');
      expect(importStore.error()?.code).toBe('EXTRACT_EMPTY');
      expect(importStore.unresolvedSubjects()).toEqual(['CSCI', 'MATH', 'STAT']);
    });

    it('returns to REQUIREMENTS_URL when the requirements page references no courses at all', async () => {
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl({ [curriculumUrl]: '<html>no requirements here</html>' }),
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      expect(importStore.phase()).toBe('REQUIREMENTS_URL');
      expect(importStore.error()?.code).toBe('EXTRACT_EMPTY');
    });

    it('rejects a non-https requirements URL locally without calling the client', async () => {
      const { importStore, client } = setup();
      importStore.open();
      importStore.setRequirementsUrlInput('not a url');
      await importStore.submitRequirementsUrl();

      expect(importStore.error()).toEqual({ code: 'BAD_URL', message: expect.stringContaining('https://') });
      expect(importStore.phase()).toBe('REQUIREMENTS_URL');
      expect(client.fetchCatalogHtml).not.toHaveBeenCalled();
    });

    it('exposes deterministic requiredCourseIds/suggestedTotalCredits for the picker to seed from', async () => {
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl(),
        parseProgram: vi.fn(async () => {
          throw new CatalogClientError('SERVER', 'not exercised by this test');
        }),
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      // COURSELEAF_MAJOR_TABLE_HTML's four COURSE rows, each taking the first listed alternative
      // (CSCI 160's "or CSCI 227 & CSCI 228" and STAT 368's "or STAT 330 & STAT 331" are skipped),
      // plus its one SUBTOTAL row ("Total Credits 73-77" -> 73).
      expect(importStore.requiredCourseIds()).toEqual(['CSCI 160', 'CSCI 161', 'MATH 165', 'STAT 368']);
      expect(importStore.suggestedTotalCredits()).toBe(73);
    });

    it("prefers the page's own authoritative Minimum Credits Required over summing SUBTOTAL rows", async () => {
      // The reported bug: NDSU Computer Engineering's page sums to 146 across its gen-ed (39) and
      // major-requirements (107) tables' own SUBTOTAL footers, but those double-count credits that
      // satisfy both a gen-ed category and a major requirement — the page's own header block states
      // the real total (126) directly.
      const htmlWithDegreeMeta =
        COURSELEAF_MAJOR_TABLE_HTML + '<pre><strong>Degree Type: B.S.Cpr.E\nMinimum Credits Required: 126</strong></pre>';
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl({ [curriculumUrl]: htmlWithDegreeMeta }),
        parseProgram: vi.fn(async () => {
          throw new CatalogClientError('SERVER', 'not exercised by this test');
        }),
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      expect(importStore.suggestedTotalCredits()).toBe(126);
    });

    it("overrides an LLM-produced minTotalCredits with the page's authoritative figure when they disagree", async () => {
      const htmlWithDegreeMeta =
        COURSELEAF_MAJOR_TABLE_HTML + '<pre><strong>Degree Type: B.S.Cpr.E\nMinimum Credits Required: 126</strong></pre>';
      const parseProgram = vi.fn(async () =>
        JSON.stringify({
          id: 'ndsu-csci',
          institution: 'North Dakota State University',
          name: 'Computer Science',
          catalogYear: '2025-2026',
          degreeType: 'B.S.',
          minTotalCredits: 146, // the same overcounting mistake the deterministic fallback would make
          requirements: [{ kind: 'COURSE', course: 'CSCI 160' }],
        }),
      );
      const { importStore } = setup({
        fetchCatalogHtml: fetchByUrl({ [curriculumUrl]: htmlWithDegreeMeta }),
        parseProgram,
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      expect(importStore.phase()).toBe('REVIEW');
      expect(importStore.programDraft()?.minTotalCredits).toBe(126);
    });

    it('the reported bug: adding a subject that previously failed to auto-import clears the stale banner and retries straight into REVIEW', async () => {
      let statShouldFail = true;
      const parseProgram = vi.fn(async () =>
        JSON.stringify({
          id: 'ndsu-csci',
          institution: 'North Dakota State University',
          name: 'Computer Science',
          catalogYear: '2025-2026',
          degreeType: 'B.S.',
          minTotalCredits: 120,
          requirements: [{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'STAT 330' }],
        }),
      );
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => {
          if (url === curriculumUrl) return COURSELEAF_MAJOR_TABLE_HTML;
          if (url === csciUrl) return COURSELEAF_SAMPLE_HTML;
          if (url === mathUrl) return COURSELEAF_MATH_SAMPLE_HTML;
          if (url === statUrl) {
            if (statShouldFail) throw new CatalogClientError('NETWORK', 'offline');
            return STAT_SAMPLE_HTML;
          }
          throw new Error(`unexpected fetch: ${url}`);
        }),
        parseProgram,
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();

      // Matches the reported bug exactly: STAT failed to auto-import, but CSCI/MATH succeeding
      // means the flow still reaches the LLM step, which references a STAT course anyway and gets
      // rejected for it — landing on the manual picker with a "couldn't import STAT" banner.
      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.unresolvedSubjects()).toEqual(['STAT']);
      expect(importStore.programDraft()).toBeNull();

      statShouldFail = false;
      importStore.setAddSubjectInput(statUrl);
      await importStore.addAnotherSubject();

      expect(importStore.unresolvedSubjects()).toEqual([]);
      expect(importStore.phase()).toBe('REVIEW');
      expect(importStore.programDraft()?.requirements).toEqual([
        { kind: 'COURSE', course: 'CSCI 160' },
        { kind: 'COURSE', course: 'STAT 330' },
      ]);
    });

    it('clears the banner for the added subject even when the retry still fails for an unrelated reason', async () => {
      let statShouldFail = true;
      const parseProgram = vi.fn(async () =>
        JSON.stringify({
          id: 'ndsu-csci',
          institution: 'North Dakota State University',
          name: 'Computer Science',
          catalogYear: '2025-2026',
          degreeType: 'B.S.',
          minTotalCredits: 120,
          // Still references a course nothing ever imports -> validation keeps failing even once
          // STAT is added, so this exercises the "retry attempted, still failed" branch.
          requirements: [{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'ENGL 110' }],
        }),
      );
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => {
          if (url === curriculumUrl) return COURSELEAF_MAJOR_TABLE_HTML;
          if (url === csciUrl) return COURSELEAF_SAMPLE_HTML;
          if (url === mathUrl) return COURSELEAF_MATH_SAMPLE_HTML;
          if (url === statUrl) {
            if (statShouldFail) throw new CatalogClientError('NETWORK', 'offline');
            return STAT_SAMPLE_HTML;
          }
          throw new Error(`unexpected fetch: ${url}`);
        }),
        parseProgram,
      });

      importStore.open();
      importStore.setRequirementsUrlInput(curriculumUrl);
      await importStore.submitRequirementsUrl();
      expect(importStore.unresolvedSubjects()).toEqual(['STAT']);

      statShouldFail = false;
      importStore.setAddSubjectInput(statUrl);
      await importStore.addAnotherSubject();

      expect(importStore.unresolvedSubjects()).toEqual([]);
      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.programDraft()).toBeNull();
      expect(importStore.autoDetectError()).toContain('validation');
      expect(importStore.importedSubjects().map((s) => s.subject)).toEqual(['csci', 'math', 'stat']);
    });
  });

  describe('tryAutoDetectProgram (Stage 4 E2, stretch)', () => {
    const curriculumUrl = 'https://catalog.ndsu.edu/curriculum/undergraduate/computer-science-bs-major/';

    function fakeProgramJson(requirements: unknown[]): string {
      return JSON.stringify({
        id: 'ndsu-csci',
        institution: 'North Dakota State University',
        name: 'Computer Science',
        catalogYear: '2025-2026',
        degreeType: 'B.S.',
        minTotalCredits: 120,
        requirements,
      });
    }

    async function openAndFetchCourses(importStore: CatalogImportStore) {
      importStore.open();
      importStore.switchToManualEntry();
      importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
      await importStore.submitUrl();
    }

    it('walks the happy path straight into REVIEW', async () => {
      const parseProgram = vi.fn(async (_payload: unknown) =>
        fakeProgramJson([{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'CSCI 161' }]),
      );
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => (url === curriculumUrl ? COURSELEAF_MAJOR_TABLE_HTML : COURSELEAF_SAMPLE_HTML)),
        parseProgram,
      });
      await openAndFetchCourses(importStore);

      importStore.setAutoDetectUrl(curriculumUrl);
      await importStore.tryAutoDetectProgram();

      expect(importStore.phase()).toBe('REVIEW');
      expect(importStore.programDraft()?.id).toBe('ndsu-csci');
      expect(importStore.autoDetectError()).toBeNull();
      // The deterministic extractor found rows here — confirms the cheap path is used whenever it
      // can be, not the raw-HTML fallback.
      const payload = parseProgram.mock.calls[0][0];
      expect(payload).toHaveProperty('rows');
      expect(payload).not.toHaveProperty('html');
    });

    it('falls back to the raw-HTML path when the extractor finds no requirement tables, and succeeds', async () => {
      const parseProgram = vi.fn(async (_payload: unknown) =>
        fakeProgramJson([{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'CSCI 161' }]),
      );
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => (url === curriculumUrl ? '<html>no tables here</html>' : COURSELEAF_SAMPLE_HTML)),
        parseProgram,
      });
      await openAndFetchCourses(importStore);

      importStore.setAutoDetectUrl(curriculumUrl);
      await importStore.tryAutoDetectProgram();

      expect(importStore.phase()).toBe('REVIEW');
      expect(importStore.autoDetectError()).toBeNull();
      // Proves the fallback branch fired (an `html` payload), not the rows branch.
      const payload = parseProgram.mock.calls[0][0];
      expect(payload).toHaveProperty('html');
      expect(payload).not.toHaveProperty('rows');
    });

    it('sets autoDetectError and stays at PROGRAM when the raw-HTML fallback also fails', async () => {
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => (url === curriculumUrl ? '<html>no tables here</html>' : COURSELEAF_SAMPLE_HTML)),
        parseProgram: vi.fn(async () => fakeProgramJson([{ kind: 'COURSE', course: 'CSCI 999' }])), // unknown course id
      });
      await openAndFetchCourses(importStore);

      importStore.setAutoDetectUrl(curriculumUrl);
      await importStore.tryAutoDetectProgram();

      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.autoDetectPhase()).toBe('ERROR');
      expect(importStore.autoDetectError()).toContain('validation');
      expect(importStore.programDraft()).toBeNull();
    });

    it('sets autoDetectError and stays at PROGRAM when the result references an unknown course', async () => {
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => (url === curriculumUrl ? COURSELEAF_MAJOR_TABLE_HTML : COURSELEAF_SAMPLE_HTML)),
        parseProgram: vi.fn(async () => fakeProgramJson([{ kind: 'COURSE', course: 'CSCI 999' }])),
      });
      await openAndFetchCourses(importStore);

      importStore.setAutoDetectUrl(curriculumUrl);
      await importStore.tryAutoDetectProgram();

      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.autoDetectPhase()).toBe('ERROR');
      expect(importStore.autoDetectError()).toContain('validation');
      expect(importStore.programDraft()).toBeNull();
    });

    it('sets autoDetectError when the relay itself fails', async () => {
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => (url === curriculumUrl ? COURSELEAF_MAJOR_TABLE_HTML : COURSELEAF_SAMPLE_HTML)),
        parseProgram: vi.fn(async () => {
          throw new CatalogClientError('RATE_LIMITED', 'slow down');
        }),
      });
      await openAndFetchCourses(importStore);

      importStore.setAutoDetectUrl(curriculumUrl);
      await importStore.tryAutoDetectProgram();

      expect(importStore.phase()).toBe('PROGRAM');
      expect(importStore.autoDetectError()).toBe('slow down');
    });

    it('strips a markdown code fence around the program JSON instead of treating it as malformed', async () => {
      // PROGRAM_SYSTEM_PROMPT says "no markdown fences," but real model responses ignore that
      // instruction often enough that the prereq path (parse-runner.ts's parseModelArray) already
      // defends against it — this was the one JSON.parse call in the app that didn't.
      const { importStore } = setup({
        fetchCatalogHtml: vi.fn(async (url: string) => (url === curriculumUrl ? COURSELEAF_MAJOR_TABLE_HTML : COURSELEAF_SAMPLE_HTML)),
        parseProgram: vi.fn(async () => '```json\n' + fakeProgramJson([{ kind: 'COURSE', course: 'CSCI 160' }]) + '\n```'),
      });
      await openAndFetchCourses(importStore);

      importStore.setAutoDetectUrl(curriculumUrl);
      await importStore.tryAutoDetectProgram();

      expect(importStore.phase()).toBe('REVIEW');
      expect(importStore.programDraft()?.id).toBe('ndsu-csci');
      expect(importStore.autoDetectError()).toBeNull();
    });
  });
});
