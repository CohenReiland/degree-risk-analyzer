/**
 * Drives the catalog-import dialog's state machine end to end:
 *
 *   IDLE -> URL -> FETCHING -> EXTRACTING -> PARSING -> PROGRAM -> REVIEW
 *
 * URL/FETCHING/EXTRACTING/PARSING are driven by submitUrl(). PROGRAM is the
 * components/catalog-import/requirement-picker sub-view (Phase E) building a full Program object
 * and handing it to setProgramDraft(), which is the only way into REVIEW. confirmImport() is the
 * only method that touches anything outside this store: it builds the SchoolDataset, registers it,
 * switches PlannerStore to it, and shows a toast — nothing before that click has side effects on
 * the rest of the app.
 */
import { Service, computed, effect, inject, signal } from '@angular/core';

import { PlannerStore } from '../planner-store';
import { SchoolRegistry } from '../data/school-registry';
import type { SchoolDataset } from '../data/school-dataset';
import type { Course, CourseFlag, Program } from '../engine/types';
import { CatalogClient, CatalogClientError, type CatalogClientErrorCode } from './catalog-client';
import { CatalogImportTrigger } from './catalog-import-trigger';
import { recognizeCatalogUrl } from './catalog-url';
import { derivePresets } from './derive-presets';
import { extractCoursesFromHtml, type ExtractedCourse } from './extract-courses';
import { extractProgramRowsFromHtml } from './extract-program';
import { extractedToCourse } from './build-course';
import { runPrereqParse, stripJsonFences, type ParseTransport } from './parse-runner';
import { trimHtmlForModel } from './trim-html';
import { validateProgram } from '../parsing/validate-program';

export type CatalogImportPhase = 'IDLE' | 'URL' | 'FETCHING' | 'EXTRACTING' | 'PARSING' | 'PROGRAM' | 'REVIEW';

export type CatalogImportErrorCode = CatalogClientErrorCode | 'BAD_URL' | 'EXTRACT_EMPTY';

export interface CatalogImportError {
  code: CatalogImportErrorCode;
  message: string;
}

function slugifyDomain(domain: string): string {
  return domain
    .replace(/\.(edu|com|org|net|us|ca)$/i, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .toLowerCase();
}

function urlRejectionMessage(reason: string): string {
  switch (reason) {
    case 'EMPTY':
      return 'Paste a catalog URL to get started.';
    case 'NOT_HTTPS':
      return 'That URL needs to start with https://.';
    case 'PRIVATE_HOST':
      return "That host isn't allowed.";
    case 'SHAPE_MISMATCH':
    default:
      return "That doesn't look like a CourseLeaf course-description page — it should look like https://catalog.yourschool.edu/course-catalog/descriptions/subject/.";
  }
}

/** Same BLOCKED_URL reasons as urlRejectionMessage above, but worded for the auto-detect
 *  degree-requirements field — that URL has no fixed path shape, so the message can't point at
 *  one the way the course-description field's can (see recognizeCatalogHost's doc comment). */
function autoDetectUrlRejectionMessage(reason: string): string {
  switch (reason) {
    case 'EMPTY':
      return 'Paste the degree-requirements page URL to try auto-detect.';
    case 'NOT_HTTPS':
      return 'That URL needs to start with https://.';
    case 'PRIVATE_HOST':
      return "That host isn't allowed.";
    case 'SHAPE_MISMATCH':
    default:
      return "That doesn't look like a catalog page — it should be on the same catalog.yourschool.edu site as the course-description page you just imported from.";
  }
}

function clientErrorMessage(err: CatalogClientError): CatalogImportError {
  if (err.code === 'BLOCKED_URL') {
    return { code: 'BAD_URL', message: urlRejectionMessage(err.message) };
  }
  const fallback: Record<Exclude<CatalogClientErrorCode, 'BLOCKED_URL'>, string> = {
    NETWORK: "Couldn't reach the server — check your connection and try again.",
    RATE_LIMITED: 'Too many parse requests — wait a moment and try again.',
    SERVER: 'Something went wrong on the server. Try again in a bit.',
  };
  return { code: err.code, message: err.message || fallback[err.code as Exclude<CatalogClientErrorCode, 'BLOCKED_URL'>] };
}

@Service()
export class CatalogImportStore {
  private readonly client = inject(CatalogClient);
  private readonly registry = inject(SchoolRegistry);
  private readonly store = inject(PlannerStore);
  private readonly trigger = inject(CatalogImportTrigger);

  readonly phase = signal<CatalogImportPhase>('IDLE');
  readonly urlInput = signal('');
  readonly error = signal<CatalogImportError | null>(null);
  readonly progress = signal<{ done: number; total: number } | null>(null);

  readonly sourceUrl = signal<string | null>(null);
  readonly domain = signal<string | null>(null);
  readonly subject = signal<string | null>(null);

  readonly extractedCourses = signal<ExtractedCourse[]>([]);
  readonly parsedCourses = signal<Course[]>([]);
  readonly programDraft = signal<Program | null>(null);

  /** Stage 4 (E2, stretch): "Try auto-detect" against a *second* URL — the curriculum/degree-
   *  requirements page, which is always a different page from the course-description page
   *  fetched above. Entirely optional and never blocks anything: on any failure this leaves
   *  `phase` at PROGRAM so the manual requirement picker (E1) is still right there. */
  readonly autoDetectUrl = signal('');
  readonly autoDetectPhase = signal<'IDLE' | 'LOADING' | 'ERROR'>('IDLE');
  readonly autoDetectError = signal<string | null>(null);

  /** A sensible starting point for the requirement picker's id/institution fields — never used
   *  silently, the human confirms or edits it there before REVIEW is reachable. */
  readonly suggestedId = computed(() => {
    const domain = this.domain();
    const subject = this.subject();
    return domain && subject ? `${slugifyDomain(domain)}-${subject}` : null;
  });

  readonly flaggedCounts = computed<Partial<Record<CourseFlag, number>>>(() => {
    const counts: Partial<Record<CourseFlag, number>> = {};
    for (const course of this.parsedCourses()) {
      for (const flag of course.flags) {
        if (flag === 'PREREQ_UNPARSED' || flag === 'PREREQ_AMBIGUOUS' || flag === 'STUB') {
          counts[flag] = (counts[flag] ?? 0) + 1;
        }
      }
    }
    return counts;
  });

  constructor() {
    // school-switcher.ts and app.ts only ever touch the lightweight CatalogImportTrigger (see its
    // own doc comment for why) — this is what turns "the trigger flipped on" into this store's
    // actual state-machine start once the deferred chunk carrying this store has loaded.
    effect(() => {
      if (this.trigger.isOpen() && this.phase() === 'IDLE') {
        this.open();
      }
    });
  }

  open(): void {
    this.reset();
    this.phase.set('URL');
    this.trigger.open();
  }

  close(): void {
    this.reset();
    this.trigger.close();
  }

  cancel(): void {
    this.reset();
    this.trigger.close();
  }

  private reset(): void {
    this.phase.set('IDLE');
    this.urlInput.set('');
    this.error.set(null);
    this.progress.set(null);
    this.sourceUrl.set(null);
    this.domain.set(null);
    this.subject.set(null);
    this.extractedCourses.set([]);
    this.parsedCourses.set([]);
    this.programDraft.set(null);
    this.autoDetectUrl.set('');
    this.autoDetectPhase.set('IDLE');
    this.autoDetectError.set(null);
  }

  setUrlInput(value: string): void {
    this.urlInput.set(value);
  }

  async submitUrl(): Promise<void> {
    const trimmed = this.urlInput().trim();
    const recognized = recognizeCatalogUrl(trimmed);
    if (!recognized.ok) {
      this.error.set({ code: 'BAD_URL', message: urlRejectionMessage(recognized.reason) });
      return;
    }

    this.error.set(null);
    this.phase.set('FETCHING');

    let html: string;
    try {
      html = await this.client.fetchCatalogHtml(trimmed);
    } catch (err) {
      this.failToUrl(err);
      return;
    }

    this.phase.set('EXTRACTING');
    const extracted = extractCoursesFromHtml(html);
    if (extracted.length === 0) {
      this.error.set({
        code: 'EXTRACT_EMPTY',
        message: "Couldn't find any courses on that page — double check it's a course-description page, not a program or curriculum page.",
      });
      this.phase.set('URL');
      return;
    }

    this.extractedCourses.set(extracted);
    this.sourceUrl.set(trimmed);
    this.domain.set(recognized.domain);
    this.subject.set(recognized.subject);

    this.phase.set('PARSING');
    const uniqueInputs = [
      ...new Set(extracted.flatMap((c) => [c.prereqRaw, c.coreqRaw]).filter((s): s is string => s !== null)),
    ];
    const transport: ParseTransport = (inputs) => this.client.parsePrereqs(inputs);

    let parsedByRaw;
    try {
      parsedByRaw = await runPrereqParse(uniqueInputs, transport, undefined, {
        onProgress: (done, total) => this.progress.set({ done, total }),
      });
    } catch (err) {
      this.failToUrl(err);
      return;
    }

    this.parsedCourses.set(extracted.map((c) => extractedToCourse(c, parsedByRaw)));
    this.phase.set('PROGRAM');
  }

  private failToUrl(err: unknown): void {
    this.error.set(err instanceof CatalogClientError ? clientErrorMessage(err) : { code: 'SERVER', message: 'Something went wrong.' });
    this.phase.set('URL');
  }

  setProgramDraft(program: Program): void {
    this.programDraft.set(program);
    this.phase.set('REVIEW');
  }

  setAutoDetectUrl(value: string): void {
    this.autoDetectUrl.set(value);
  }

  /** Fetches the curriculum page and deterministically pre-extracts its requirement rows
   *  (extract-program.ts). If that finds nothing — the page doesn't fit the CourseLeaf table shape
   *  it looks for — falls back to sending Claude the raw (trimmed) page HTML directly instead
   *  (program-prompt.ts's PROGRAM_SYSTEM_PROMPT_HTML), so an unfamiliar page still gets a shot at
   *  auto-detect rather than an immediate error. Either way, sends the result to the relay for
   *  structuring and validates it (validate-program.ts) before ever calling setProgramDraft() — on
   *  any failure along the way (including a failed fallback) this sets autoDetectError and leaves
   *  `phase` at PROGRAM, never touching programDraft, so the manual requirement picker underneath
   *  is completely unaffected. */
  async tryAutoDetectProgram(): Promise<void> {
    const url = this.autoDetectUrl().trim();
    if (!url) return;

    this.autoDetectPhase.set('LOADING');
    this.autoDetectError.set(null);

    try {
      const html = await this.client.fetchCatalogHtml(url);
      const rows = extractProgramRowsFromHtml(html);
      const knownCourseIds = [...new Set(this.parsedCourses().map((c) => c.id))];
      const domain = this.domain() ?? '';
      const subject = this.subject() ?? '';

      const text = await this.client.parseProgram(
        rows.length > 0
          ? { domain, subject, knownCourseIds, rows }
          : { domain, subject, knownCourseIds, html: trimHtmlForModel(html) },
      );

      let raw: unknown;
      try {
        raw = JSON.parse(stripJsonFences(text));
      } catch {
        throw new Error('The auto-detected result was malformed — try the builder below instead.');
      }

      const result = validateProgram(raw, new Set(knownCourseIds));
      if (!result.ok) {
        throw new Error(`Auto-detect result failed validation (${result.reason}) — try the builder below instead.`);
      }

      this.autoDetectPhase.set('IDLE');
      this.setProgramDraft(result.program);
    } catch (err) {
      this.autoDetectPhase.set('ERROR');
      if (err instanceof CatalogClientError && err.code === 'BLOCKED_URL') {
        this.autoDetectError.set(autoDetectUrlRejectionMessage(err.message));
      } else {
        this.autoDetectError.set(
          err instanceof CatalogClientError
            ? clientErrorMessage(err).message
            : err instanceof Error
              ? err.message
              : 'Auto-detect failed — try the builder below instead.',
        );
      }
    }
  }

  backToProgram(): void {
    this.phase.set('PROGRAM');
  }

  confirmImport(): void {
    const program = this.programDraft();
    const url = this.sourceUrl();
    if (!program || !url) return;

    const courses = this.parsedCourses();
    const presets = derivePresets(program, courses);
    const dataset: SchoolDataset = {
      id: program.id,
      label: `${program.institution} ${program.name}`,
      institution: program.institution,
      courses,
      program,
      presets,
      defaultPresetId: presets[0].id,
      origin: 'IMPORTED',
      sourceUrl: url,
      importedAt: new Date().toISOString(),
    };

    this.registry.add(dataset);
    this.store.setProgramId(dataset.id);
    this.store.showToastMessage(`Imported ${dataset.label} — stays in your browser.`);
    this.reset();
    this.trigger.close();
  }
}
