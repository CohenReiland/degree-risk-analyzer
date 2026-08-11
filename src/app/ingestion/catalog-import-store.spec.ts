import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CatalogImportStore } from './catalog-import-store';
import { CatalogClient, CatalogClientError } from './catalog-client';
import { SchoolRegistry } from '../data/school-registry';
import { PlannerStore } from '../planner-store';
import { COURSELEAF_SAMPLE_HTML } from './testing/courseleaf-sample';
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

  it('open() enters the URL phase; close()/cancel() reset to IDLE', () => {
    const { importStore } = setup();
    expect(importStore.phase()).toBe('IDLE');
    importStore.open();
    expect(importStore.phase()).toBe('URL');
    importStore.close();
    expect(importStore.phase()).toBe('IDLE');
  });

  it('rejects a non-https URL locally without calling the client', async () => {
    const { importStore, client } = setup();
    importStore.open();
    importStore.setUrlInput('not a url');
    await importStore.submitUrl();

    expect(importStore.error()).toEqual({ code: 'BAD_URL', message: expect.stringContaining('https://') });
    expect(importStore.phase()).toBe('URL');
    expect(client.fetchCatalogHtml).not.toHaveBeenCalled();
  });

  it('rejects a well-formed but non-CourseLeaf URL locally', async () => {
    const { importStore, client } = setup();
    importStore.open();
    importStore.setUrlInput('https://ndsu.edu/admissions/');
    await importStore.submitUrl();

    expect(importStore.error()).toEqual({ code: 'BAD_URL', message: expect.stringContaining('CourseLeaf') });
    expect(importStore.phase()).toBe('URL');
    expect(client.fetchCatalogHtml).not.toHaveBeenCalled();
  });

  it('walks FETCHING -> EXTRACTING -> PARSING -> PROGRAM on a happy path', async () => {
    const { importStore } = setup();
    importStore.open();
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
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    expect(importStore.phase()).toBe('URL');
    expect(importStore.error()).toEqual({ code: 'RATE_LIMITED', message: 'slow down' });
  });

  it('setProgramDraft() enters REVIEW; backToProgram() returns to PROGRAM', async () => {
    const { importStore } = setup();
    importStore.open();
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
    importStore.setUrlInput('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
    await importStore.submitUrl();

    const counts = importStore.flaggedCounts();
    expect(counts['PREREQ_UNPARSED']).toBeGreaterThan(0);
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
