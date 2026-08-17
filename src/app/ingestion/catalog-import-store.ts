/**
 * Drives the catalog-import dialog's state machine end to end. Two entry paths converge on the same
 * PROGRAM/REVIEW tail:
 *
 *   Primary (requirements-first), driven by submitRequirementsUrl():
 *     IDLE -> REQUIREMENTS_URL -> FETCHING_REQUIREMENTS -> EXTRACTING_REQUIREMENTS
 *          -> DISCOVERING_SUBJECTS -> PARSING_PROGRAM -> PROGRAM -> REVIEW
 *     Paste the degree-requirements/curriculum URL first; every subject it references gets
 *     discovered (discover-subjects.ts) and auto-imported (discoverAndImportSubjects()) before the
 *     Program itself is parsed, so a cognate-subject reference (e.g. a CS major needing MATH) no
 *     longer has to be manually anticipated.
 *
 *   Fallback (catalog-first), driven by submitUrl(), reachable via switchToManualEntry():
 *     REQUIREMENTS_URL -> URL -> FETCHING -> EXTRACTING -> PARSING -> PROGRAM -> REVIEW
 *     Paste a course-description URL directly; "add another subject" (addAnotherSubject()) and
 *     "Try auto-detect" (tryAutoDetectProgram()) are both still available from PROGRAM, same as
 *     before this pass. This is the guaranteed-usable path (E1's manual requirement picker) for a
 *     school whose requirements page can't be found or doesn't parse.
 *
 * PROGRAM is the components/catalog-import/requirement-picker sub-view (Phase E) building a full
 * Program object and handing it to setProgramDraft(), which — along with a successful
 * requirements-first parse — is the only way into REVIEW. confirmImport() is the only method that
 * touches anything outside this store: it builds the SchoolDataset, registers it, switches
 * PlannerStore to it, and shows a toast — nothing before that click has side effects on the rest of
 * the app.
 */
import { Service, computed, effect, inject, signal } from '@angular/core';

import { PlannerStore } from '../planner-store';
import { SchoolRegistry } from '../data/school-registry';
import type { SchoolDataset } from '../data/school-dataset';
import type { Course, CourseFlag, Program } from '../engine/types';
import { CatalogClient, CatalogClientError, type CatalogClientErrorCode } from './catalog-client';
import { CatalogImportTrigger } from './catalog-import-trigger';
import { recognizeCatalogHost, recognizeCatalogUrl } from './catalog-url';
import { derivePresets } from './derive-presets';
import { subjectsFromHtml, subjectsFromRows } from './discover-subjects';
import { extractCoursesFromHtml, type ExtractedCourse } from './extract-courses';
import { extractProgramRowsFromHtml } from './extract-program';
import { extractedToCourse } from './build-course';
import {
  createInMemoryParseCache,
  runPrereqParse,
  stripJsonFences,
  type ParseCacheLike,
  type ParseTransport,
} from './parse-runner';
import { trimHtmlForModel } from './trim-html';
import { validateProgram } from '../parsing/validate-program';

export type CatalogImportPhase =
  | 'IDLE'
  | 'REQUIREMENTS_URL'
  | 'FETCHING_REQUIREMENTS'
  | 'EXTRACTING_REQUIREMENTS'
  | 'DISCOVERING_SUBJECTS'
  | 'PARSING_PROGRAM'
  | 'URL'
  | 'FETCHING'
  | 'EXTRACTING'
  | 'PARSING'
  | 'PROGRAM'
  | 'REVIEW';

/** Hard cap on how many subjects a requirements-first import will auto-fetch — bounds worst-case
 *  cost/time against a malformed page or an over-eager subjectsFromHtml fallback match. No real
 *  degree needs anywhere close to this many cognate subjects. */
const MAX_AUTO_SUBJECTS = 8;

export type CatalogImportErrorCode = CatalogClientErrorCode | 'BAD_URL' | 'EXTRACT_EMPTY';

export interface CatalogImportError {
  code: CatalogImportErrorCode;
  message: string;
}

/** One imported course-description subject. The first entry is "primary" — it's what `sourceUrl`/
 *  `domain`/`subject`/`suggestedId` key off, keeping id-suggestion and the dataset's recorded
 *  source URL stable no matter how many additional subjects get added afterward. */
export interface ImportedSubject {
  url: string;
  domain: string;
  subject: string;
}

/** First-seen-wins dedup by id — consistent with the primary (first-imported) subject already
 *  being authoritative elsewhere in this store (id suggestion, sourceUrl). */
function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (!seen.has(item.id)) seen.set(item.id, item);
  }
  return [...seen.values()];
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

/** Same BLOCKED_URL reasons as urlRejectionMessage above, but worded for the requirements-first
 *  entry screen's primary field — that URL has no fixed path shape (recognizeCatalogHost's doc
 *  comment), and unlike autoDetectUrlRejectionMessage below there's no "the one you just imported
 *  from" to refer back to, since this is the very first thing a requirements-first import asks for. */
function requirementsUrlRejectionMessage(reason: string): string {
  switch (reason) {
    case 'EMPTY':
      return 'Paste your degree-requirements page URL to get started.';
    case 'NOT_HTTPS':
      return 'That URL needs to start with https://.';
    case 'PRIVATE_HOST':
      return "That host isn't allowed.";
    case 'SHAPE_MISMATCH':
    default:
      return "That doesn't look like a catalog page — it should be on a catalog.yourschool.edu site, e.g. https://catalog.yourschool.edu/curriculum/undergraduate/your-program/.";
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

/** Same BLOCKED_URL reasons as urlRejectionMessage above, but worded for the "add another
 *  subject" field in the PROGRAM phase. */
function addSubjectUrlRejectionMessage(reason: string): string {
  switch (reason) {
    case 'EMPTY':
      return 'Paste a catalog URL for the additional subject.';
    case 'NOT_HTTPS':
      return 'That URL needs to start with https://.';
    case 'PRIVATE_HOST':
      return "That host isn't allowed.";
    case 'SHAPE_MISMATCH':
    default:
      return "That doesn't look like a CourseLeaf course-description page — it should look like https://catalog.yourschool.edu/course-catalog/descriptions/subject/.";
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

  /** Requirements-first entry (the default): paste the degree-requirements/curriculum URL first,
   *  see submitRequirementsUrl() below. */
  readonly requirementsUrlInput = signal('');
  /** Set while discoverAndImportSubjects() is auto-fetching a discovered subject's course page —
   *  null outside that loop, including during the legacy addAnotherSubject()/submitUrl() paths. */
  readonly discoveryProgress = signal<{ subject: string; done: number; total: number } | null>(null);
  /** Subjects the requirements page referenced that couldn't be auto-imported (network error, no
   *  courses found on the guessed URL, etc.) — surfaced on the PROGRAM phase so the user knows what
   *  to add manually via "add another subject", regardless of whether auto-detect still succeeded
   *  without them. Cleared on reset() and at the start of every submitRequirementsUrl() call. */
  readonly unresolvedSubjects = signal<string[]>([]);

  /** Every imported subject, in import order — [0] is always the primary/first one. */
  readonly importedSubjects = signal<ImportedSubject[]>([]);
  readonly sourceUrl = computed(() => this.importedSubjects()[0]?.url ?? null);
  readonly domain = computed(() => this.importedSubjects()[0]?.domain ?? null);
  readonly subject = computed(() => this.importedSubjects()[0]?.subject ?? null);
  readonly subjectsLabel = computed(() => this.importedSubjects().map((s) => s.subject.toUpperCase()).join(', '));

  readonly addSubjectInput = signal('');
  readonly addSubjectError = signal<string | null>(null);

  readonly extractedCourses = signal<ExtractedCourse[]>([]);
  readonly parsedCourses = signal<Course[]>([]);
  readonly programDraft = signal<Program | null>(null);

  /** Held for the whole import session so a prereq/coreq string shared across subjects only gets
   *  parsed (and billed) once. Recreated in reset() so it never leaks across open/close cycles. */
  private parseCache: ParseCacheLike = createInMemoryParseCache();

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
    this.phase.set('REQUIREMENTS_URL');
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
    this.requirementsUrlInput.set('');
    this.discoveryProgress.set(null);
    this.unresolvedSubjects.set([]);
    this.importedSubjects.set([]);
    this.addSubjectInput.set('');
    this.addSubjectError.set(null);
    this.extractedCourses.set([]);
    this.parsedCourses.set([]);
    this.programDraft.set(null);
    this.autoDetectUrl.set('');
    this.autoDetectPhase.set('IDLE');
    this.autoDetectError.set(null);
    this.parseCache = createInMemoryParseCache();
  }

  setRequirementsUrlInput(value: string): void {
    this.requirementsUrlInput.set(value);
  }

  /** Escape hatch off the requirements-first entry screen: falls through to the legacy
   *  catalog-first flow (paste a course-description URL, then optionally auto-detect or use the
   *  manual picker) for schools whose requirements page can't be found or doesn't parse. */
  switchToManualEntry(): void {
    this.error.set(null);
    this.phase.set('URL');
  }

  /** Requirements-first import: paste the degree-requirements/curriculum URL first, discover every
   *  subject it references (deterministically from the extracted rows when possible, via
   *  discover-subjects.ts's HTML fallback otherwise), auto-fetch each of those subjects' course
   *  pages, then structure the Program against the now-complete course set. Any failure here — the
   *  requirements page itself, or every discovered subject failing to import — returns to
   *  REQUIREMENTS_URL; a failure once courses are already known (the parseProgram/validateProgram
   *  step) instead lands on PROGRAM with those courses populated, same safety net as
   *  tryAutoDetectProgram() below. */
  async submitRequirementsUrl(): Promise<void> {
    const trimmed = this.requirementsUrlInput().trim();
    const recognized = recognizeCatalogHost(trimmed);
    if (!recognized.ok) {
      this.error.set({ code: 'BAD_URL', message: requirementsUrlRejectionMessage(recognized.reason) });
      return;
    }

    this.error.set(null);
    this.unresolvedSubjects.set([]);
    this.phase.set('FETCHING_REQUIREMENTS');

    let html: string;
    try {
      html = await this.client.fetchCatalogHtml(trimmed);
    } catch (err) {
      this.error.set(this.toImportError(err));
      this.phase.set('REQUIREMENTS_URL');
      return;
    }

    this.phase.set('EXTRACTING_REQUIREMENTS');
    const rows = extractProgramRowsFromHtml(html);
    const candidateSubjects = rows.length > 0 ? subjectsFromRows(rows) : subjectsFromHtml(html);

    if (candidateSubjects.length === 0) {
      this.error.set({
        code: 'EXTRACT_EMPTY',
        message: "Couldn't find any course references on that page — double check it's a degree-requirements or curriculum page, not a course-description page.",
      });
      this.phase.set('REQUIREMENTS_URL');
      return;
    }

    this.phase.set('DISCOVERING_SUBJECTS');
    await this.discoverAndImportSubjects(recognized.domain, candidateSubjects);

    if (this.parsedCourses().length === 0) {
      this.error.set({
        code: 'EXTRACT_EMPTY',
        message: "Couldn't automatically import any of this degree's subjects — try starting from a course catalog instead.",
      });
      this.phase.set('REQUIREMENTS_URL');
      return;
    }

    this.phase.set('PARSING_PROGRAM');
    const knownCourseIds = [...new Set(this.parsedCourses().map((c) => c.id))];
    const domain = this.domain() ?? recognized.domain;
    const subject = this.subject() ?? candidateSubjects[0].toLowerCase();

    let text: string;
    try {
      text = await this.client.parseProgram(
        rows.length > 0
          ? { domain, subject, knownCourseIds, rows }
          : { domain, subject, knownCourseIds, html: trimHtmlForModel(html) },
      );
    } catch (err) {
      this.autoDetectError.set(this.toImportError(err).message);
      this.phase.set('PROGRAM');
      return;
    }

    let raw: unknown;
    try {
      raw = JSON.parse(stripJsonFences(text));
    } catch {
      this.autoDetectError.set('The auto-detected result was malformed — try the builder below instead.');
      this.phase.set('PROGRAM');
      return;
    }

    const result = validateProgram(raw, new Set(knownCourseIds));
    if (!result.ok) {
      this.autoDetectError.set(`Auto-detect result failed validation (${result.reason}) — try the builder below instead.`);
      this.phase.set('PROGRAM');
      return;
    }

    this.setProgramDraft(result.program);
  }

  /** Sequentially fetches/extracts/parses each subject not already imported, up to
   *  MAX_AUTO_SUBJECTS, appending successes into extractedCourses/parsedCourses/importedSubjects
   *  exactly like addAnotherSubject() does. A per-subject failure is soft — recorded into
   *  unresolvedSubjects and skipped, never aborts the loop, since a wrong subject guess (from the
   *  HTML fallback's looser matching, or a subject page that just doesn't exist on this domain)
   *  shouldn't block every other subject that *did* resolve. Reuses runImportPipeline unchanged, so
   *  phase transiently visits FETCHING/EXTRACTING/PARSING during each subject the same way
   *  addAnotherSubject's calls already do — the UI distinguishes this from that legacy path by
   *  checking discoveryProgress() is non-null (see catalog-import.ts's loadingLabel). */
  private async discoverAndImportSubjects(domain: string, subjects: string[]): Promise<void> {
    const toFetch = subjects
      .map((s) => s.toLowerCase())
      .filter((s) => !this.importedSubjects().some((imported) => imported.subject === s))
      .slice(0, MAX_AUTO_SUBJECTS);

    const unresolved: string[] = [];
    for (let i = 0; i < toFetch.length; i++) {
      const subject = toFetch[i];
      this.discoveryProgress.set({ subject: subject.toUpperCase(), done: i, total: toFetch.length });
      const url = `https://catalog.${domain}/course-catalog/descriptions/${subject}/`;
      const result = await this.runImportPipeline(url, domain, subject);
      if (!result.ok) {
        unresolved.push(subject.toUpperCase());
        continue;
      }
      this.extractedCourses.set(dedupeById([...this.extractedCourses(), ...result.extracted]));
      this.parsedCourses.set(dedupeById([...this.parsedCourses(), ...result.courses]));
      this.importedSubjects.update((prev) => [...prev, result.subject]);
    }

    this.discoveryProgress.set(null);
    this.unresolvedSubjects.set(unresolved);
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
    const result = await this.runImportPipeline(trimmed, recognized.domain, recognized.subject);
    if (!result.ok) {
      this.error.set(result.error);
      this.phase.set('URL');
      return;
    }

    this.extractedCourses.set(dedupeById([...this.extractedCourses(), ...result.extracted]));
    this.parsedCourses.set(dedupeById([...this.parsedCourses(), ...result.courses]));
    this.importedSubjects.update((prev) => [...prev, result.subject]);
    this.phase.set('PROGRAM');
  }

  setAddSubjectInput(value: string): void {
    this.addSubjectInput.set(value);
  }

  /** Adds one more subject's courses to the pool an import is drawing from — e.g. a math cognate a
   *  CS degree requires but that only lives on the math subject's own course-description page.
   *  Same FETCHING/EXTRACTING/PARSING pipeline as the first subject, just appended rather than
   *  replacing, and any failure returns to PROGRAM (not URL) since the first subject's import is
   *  already complete and shouldn't be disturbed. */
  async addAnotherSubject(): Promise<void> {
    const trimmed = this.addSubjectInput().trim();
    const recognized = recognizeCatalogUrl(trimmed);
    if (!recognized.ok) {
      this.addSubjectError.set(addSubjectUrlRejectionMessage(recognized.reason));
      return;
    }

    const primary = this.importedSubjects()[0];
    if (primary && recognized.domain !== primary.domain) {
      this.addSubjectError.set(
        `That catalog page is on a different school (${recognized.domain}) than the one you started with (${primary.domain}) — add another subject from the same school, or cancel and start over for a different one.`,
      );
      return;
    }
    if (this.importedSubjects().some((s) => s.subject === recognized.subject)) {
      this.addSubjectError.set(`You've already added the ${recognized.subject.toUpperCase()} subject.`);
      return;
    }

    this.addSubjectError.set(null);
    const result = await this.runImportPipeline(trimmed, recognized.domain, recognized.subject);
    if (!result.ok) {
      this.addSubjectError.set(result.error.message);
      this.phase.set('PROGRAM');
      return;
    }

    this.extractedCourses.set(dedupeById([...this.extractedCourses(), ...result.extracted]));
    this.parsedCourses.set(dedupeById([...this.parsedCourses(), ...result.courses]));
    this.importedSubjects.update((prev) => [...prev, result.subject]);
    this.addSubjectInput.set('');
    this.phase.set('PROGRAM');
  }

  /** Shared FETCHING -> EXTRACTING -> PARSING body for both the initial import (submitUrl) and
   *  adding a further subject (addAnotherSubject) — drives `phase`/`progress` identically either
   *  way, but leaves the terminal phase transition and course-list accumulation to the caller,
   *  since the two differ on failure (URL vs PROGRAM) and on how results merge into existing state. */
  private async runImportPipeline(
    url: string,
    domain: string,
    subject: string,
  ): Promise<
    | { ok: true; subject: ImportedSubject; extracted: ExtractedCourse[]; courses: Course[] }
    | { ok: false; error: CatalogImportError }
  > {
    this.phase.set('FETCHING');

    let html: string;
    try {
      html = await this.client.fetchCatalogHtml(url);
    } catch (err) {
      return { ok: false, error: this.toImportError(err) };
    }

    this.phase.set('EXTRACTING');
    const extracted = extractCoursesFromHtml(html);
    if (extracted.length === 0) {
      return {
        ok: false,
        error: {
          code: 'EXTRACT_EMPTY',
          message: "Couldn't find any courses on that page — double check it's a course-description page, not a program or curriculum page.",
        },
      };
    }

    this.phase.set('PARSING');
    const uniqueInputs = [
      ...new Set(extracted.flatMap((c) => [c.prereqRaw, c.coreqRaw]).filter((s): s is string => s !== null)),
    ];
    const transport: ParseTransport = (inputs) => this.client.parsePrereqs(inputs);

    let parsedByRaw;
    try {
      parsedByRaw = await runPrereqParse(uniqueInputs, transport, this.parseCache, {
        onProgress: (done, total) => this.progress.set({ done, total }),
      });
    } catch (err) {
      return { ok: false, error: this.toImportError(err) };
    }

    return {
      ok: true,
      subject: { url, domain, subject },
      extracted,
      courses: extracted.map((c) => extractedToCourse(c, parsedByRaw)),
    };
  }

  private toImportError(err: unknown): CatalogImportError {
    return err instanceof CatalogClientError ? clientErrorMessage(err) : { code: 'SERVER', message: 'Something went wrong.' };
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
