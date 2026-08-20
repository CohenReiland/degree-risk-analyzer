/**
 * Node end-to-end catalog ingestion pipeline — fetches a school's course-description page (and
 * optionally its curriculum/degree-requirements page), runs the exact same extraction/parsing
 * pipeline the runtime import flow uses (extract-courses.ts, parse-runner.ts, extract-program.ts,
 * program-prompt.ts, validate-program.ts), and writes a SchoolDataset to disk. There's no CORS
 * problem in Node, so this doubles as (a) the multi-school validation pass docs/04-parser-spec.md
 * calls for, and (b) the tool for pre-baking a demo-safety-net BUILT_IN dataset
 * (src/app/data/school-registry.ts's BUILT_IN_DATASETS).
 *
 * Unlike scripts/parse-prereqs.ts (which only re-parses an already hand-transcribed seed file),
 * this script runs the *entire* pipeline starting from a live URL — the offline mirror of what a
 * judge pasting a URL into the "Add a school" dialog gets at runtime, sharing every extraction/
 * parse/validate module with it so an offline-ingested school and a live-imported one never
 * disagree on how a page gets turned into data.
 *
 * Two entry modes, mirroring the runtime store's requirements-first primary flow and catalog-first
 * fallback flow (catalog-import-store.ts's own doc comment):
 *
 *   npm run ingest:catalog -- --requirements-url <curriculum-url> --school <slug> [--label "..."]
 *
 *   Primary/requirements-first: fetches the degree-requirements page, deterministically discovers
 *   every subject it references (discover-subjects.ts's subjectsFromRows/subjectsFromHtml — same
 *   pure helpers the live store's discoverAndImportSubjects() uses), auto-fetches each of those
 *   subjects' course-description pages, then structures the Program from the requirements page's
 *   already-fetched rows/HTML against the now-complete course set. No --url needed at all.
 *
 *   npm run ingest:catalog -- --url <course-description-url> --school <slug> \
 *     [--extra-url <another-subject-course-description-url>]... \
 *     [--program-url <curriculum-url>] [--label "Display Name"]
 *
 *   Fallback/catalog-first: --extra-url is repeatable and mirrors the runtime dialog's manual
 *   multi-subject import (catalog-import-store.ts's addAnotherSubject()) — a real degree usually
 *   references courses from more than one subject (math/gen-ed cognates), so a program built from
 *   only --url's subject would fail validate-program.ts's cross-reference check the same way a
 *   single-subject live import does. Every --extra-url must be on the same catalog domain as --url.
 *   --url's own subject stays the "primary" one for the dataset's id/institution/sourceUrl, same as
 *   the live store's rule.
 *
 * Exactly one of --requirements-url / --url must be given.
 *
 * Examples:
 *   npm run ingest:catalog -- \
 *     --requirements-url https://catalog.boisestate.edu/undergraduate/engineering/computer-science/computer-science-bs/ \
 *     --school boisestate-cs --label "Boise State Computer Science"
 *
 *   npm run ingest:catalog -- \
 *     --url https://catalog.boisestate.edu/course-catalog/descriptions/cs/ \
 *     --extra-url https://catalog.boisestate.edu/course-catalog/descriptions/math/ \
 *     --school boisestate-cs \
 *     --program-url https://catalog.boisestate.edu/undergraduate/engineering/computer-science/computer-science-bs/ \
 *     --label "Boise State Computer Science"
 *
 * Requires ANTHROPIC_API_KEY (see .env.example) — costs money (one Claude call per unique
 * prereq/coreq string, plus one call for the program), so this is a "run it deliberately, review
 * the output" tool, never invoked automatically. Writes:
 *
 *   src/assets/data/<slug>.courses.parsed.json   the parsed Course[] (for inspection/diffing)
 *   src/assets/data/<slug>.program.json          the Program draft — auto-detected from
 *                                                 --program-url if given and it validates, else a
 *                                                 "every extracted course is required" fallback
 *                                                 (mirrors requirement-picker.ts's E1 default)
 *   src/app/data/<slug>.dataset.ts               a BUILT_IN SchoolDataset module, following the
 *                                                 ndsu-cs-bs.dataset.ts pattern exactly
 *
 * The dataset module is written but NOT wired in automatically. Auto-detected program
 * requirements are exactly as trustworthy as the runtime "Try auto-detect" flow — i.e. reviewed,
 * never blindly trusted — so read <slug>.program.json first, then add one import + one array
 * entry to src/app/data/school-registry.ts's BUILT_IN_DATASETS list.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

import { ParseCache } from './parse-prereqs/cache';
import { SYSTEM_PROMPT, buildBatchMessage } from '../src/app/parsing/prereq-prompt';
import {
  PROGRAM_SYSTEM_PROMPT,
  PROGRAM_SYSTEM_PROMPT_HTML,
  buildProgramMessage,
  type ProgramPromptInput,
} from '../src/app/parsing/program-prompt';
import { runPrereqParse, stripJsonFences, type CachedParse, type ParseTransport } from '../src/app/ingestion/parse-runner';
import { extractCoursesFromHtml, type ExtractedCourse } from '../src/app/ingestion/extract-courses';
import { extractDegreeMetaFromHtml, extractProgramRowsFromHtml } from '../src/app/ingestion/extract-program';
import { subjectsFromHtml, subjectsFromRows } from '../src/app/ingestion/discover-subjects';
import { subjectPageUrls } from '../src/app/ingestion/subject-page-url';
import { trimHtmlForModel } from '../src/app/ingestion/trim-html';
import { extractedToCourse } from '../src/app/ingestion/build-course';
import { validateProgram } from '../src/app/parsing/validate-program';
import { derivePresets } from '../src/app/ingestion/derive-presets';
import type { Course, Program } from '../src/app/engine/types';
import type { SchoolDataset } from '../src/app/data/school-dataset';

const MODEL = process.env['ANTHROPIC_MODEL'] ?? 'claude-sonnet-4-5';
const DATA_DIR = join(process.cwd(), 'src', 'assets', 'data');
const DATASET_DIR = join(process.cwd(), 'src', 'app', 'data');

/** Same cap as catalog-import-store.ts's MAX_AUTO_SUBJECTS — bounds worst-case cost against a
 *  malformed requirements page or an over-eager subjectsFromHtml fallback match. See that file's
 *  doc comment for why this is 12, not the original 8. */
const MAX_AUTO_SUBJECTS = 12;

interface CliArgs {
  url: string | null;
  requirementsUrl: string | null;
  school: string;
  programUrl: string | null;
  label: string | null;
  extraUrls: string[];
}

function parseArgs(argv: string[]): CliArgs {
  const get = (flag: string): string | null => {
    const idx = argv.indexOf(flag);
    return idx !== -1 ? (argv[idx + 1] ?? null) : null;
  };
  const getAll = (flag: string): string[] => {
    const values: string[] = [];
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === flag && argv[i + 1]) values.push(argv[i + 1]);
    }
    return values;
  };
  const usage =
    'Usage: npm run ingest:catalog -- --requirements-url <curriculum-url> --school <slug> [--label "Display Name"]\n' +
    '   or: npm run ingest:catalog -- --url <course-description-url> --school <slug> ' +
    '[--extra-url <another-subject-course-description-url>]... [--program-url <curriculum-url>] [--label "Display Name"]';
  const url = get('--url');
  const requirementsUrl = get('--requirements-url');
  const school = get('--school');
  if (!school || (!url && !requirementsUrl) || (url && requirementsUrl)) {
    throw new Error(`${usage}\n\nExactly one of --requirements-url or --url is required, along with --school.`);
  }
  return {
    url,
    requirementsUrl,
    school,
    programUrl: get('--program-url'),
    label: get('--label'),
    extraUrls: getAll('--extra-url'),
  };
}

/** First-seen-wins dedup by id, kept local rather than imported from catalog-import-store.ts —
 *  same "independent, not shared" convention as domainAndSubjectFromUrl above (that store also
 *  pulls in @angular/core, which this plain Node script shouldn't depend on). */
function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (!seen.has(item.id)) seen.set(item.id, item);
  }
  return [...seen.values()];
}

function apiKey(): string {
  const key = process.env['ANTHROPIC_API_KEY'];
  if (!key) {
    throw new Error(
      'ANTHROPIC_API_KEY is not set. Copy .env.example to .env and fill in a real key, then re-run ' +
        '`npm run ingest:catalog` (it loads .env automatically via --env-file-if-exists).',
    );
  }
  return key;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status} ${res.statusText}`);
  return res.text();
}

/** Broader than api/fetch-catalog.ts's re-validation and catalog-url.ts's client check (both still
 *  only accept NDSU's own /course-catalog/descriptions/ path — that narrower check gates the live
 *  "Add a school" UI's auto-discovery, which guesses this same path for cognate subjects it hasn't
 *  been given an explicit URL for, and widening it there would need that guess to try multiple
 *  shapes too). --url/--extra-url are always an explicit, human-supplied URL for a specific subject
 *  page — no guessing involved — so this script-only path can safely accept every path shape real
 *  CourseLeaf schools were found to use during multi-school validation: NDSU's own
 *  "course-catalog/descriptions", the more common "course-descriptions" (Colorado Mesa, Columbus
 *  State, MCLA), the equally common bare "courses" (University of Idaho, Oklahoma State,
 *  University of Oklahoma, Utah Tech), and "courses-a-z" (Sacramento State). Kept independent (not
 *  imported) since this is the one caller allowed to fetch a URL directly. */
function domainAndSubjectFromUrl(url: string): { domain: string; subject: string } {
  const match = /^https:\/\/catalog\.([a-z0-9.-]+)\/(?:course-(?:catalog\/)?descriptions|courses(?:-a-z)?)\/([a-z0-9-]+)\/?$/i.exec(
    url.trim(),
  );
  if (!match) {
    throw new Error(
      `--url doesn't look like a CourseLeaf course-description page (expected .../course-descriptions/<subject>/, .../course-catalog/descriptions/<subject>/, .../courses/<subject>/, or .../courses-a-z/<subject>/): ${url}`,
    );
  }
  return { domain: match[1].toLowerCase(), subject: match[2].toLowerCase() };
}

/** --requirements-url has no fixed path shape (same reasoning as recognizeCatalogHost's doc
 *  comment for the runtime store's requirements-first field) — only the catalog.* host is fixed. */
function domainFromCatalogUrl(url: string): string {
  const match = /^https:\/\/catalog\.([a-z0-9.-]+)\//i.exec(url.trim());
  if (!match) throw new Error(`--requirements-url doesn't look like a catalog page (expected a catalog.<school>.edu host): ${url}`);
  return match[1].toLowerCase();
}

function slugifyDomain(domain: string): string {
  return domain
    .replace(/\.(edu|com|org|net|us|ca)$/i, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .toLowerCase();
}

function makePrereqTransport(client: Anthropic): ParseTransport {
  return async (inputs: string[]): Promise<string> => {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildBatchMessage(inputs) }],
    });
    const textBlock = response.content.find((block) => block.type === 'text');
    if (!textBlock || textBlock.type !== 'text') throw new Error('no text block in Claude response');
    return textBlock.text;
  };
}

async function callClaudeForProgram(client: Anthropic, input: ProgramPromptInput): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 8192,
    system: 'html' in input ? PROGRAM_SYSTEM_PROMPT_HTML : PROGRAM_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: buildProgramMessage(input) }],
  });
  const textBlock = response.content.find((block) => block.type === 'text');
  if (!textBlock || textBlock.type !== 'text') throw new Error('no text block in Claude response');
  return textBlock.text;
}

/** E1's "select every course" fallback (mirrors requirement-picker.ts's build()), used whenever
 *  --program-url is omitted or its auto-detect result fails validation — every ingested school
 *  gets a usable Program either way, the same graceful-degradation guarantee the runtime import
 *  flow makes. */
function fallbackProgram(id: string, institution: string, subject: string, courses: Course[]): Program {
  const minTotalCredits = 120;
  const selectedCredits = courses.reduce((sum, c) => sum + c.credits, 0);
  const genEdCredits = Math.max(0, minTotalCredits - selectedCredits);
  return {
    id,
    institution,
    name: `${subject.toUpperCase()} (auto-selected — review before trusting)`,
    catalogYear: `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
    degreeType: 'B.S.',
    minTotalCredits,
    requirements: [
      ...courses.map((c) => ({ kind: 'COURSE' as const, course: c.id })),
      ...(genEdCredits > 0 ? [{ kind: 'CREDIT_BUCKET' as const, credits: genEdCredits, label: 'General education' }] : []),
    ],
  };
}

function writeDatasetModule(school: string, dataset: SchoolDataset): string {
  const path = join(DATASET_DIR, `${school}.dataset.ts`);
  const constName = `${school.toUpperCase().replace(/-/g, '_')}_DATASET`;
  const contents = `/**
 * Auto-generated by scripts/ingest-catalog.ts against ${dataset.sourceUrl}.
 * NOT wired in automatically — read ${school}.program.json first (auto-detected requirements are
 * exactly as trustworthy as the runtime "Try auto-detect" flow, i.e. reviewed, not blind), then add
 * this dataset to src/app/data/school-registry.ts's BUILT_IN_DATASETS array.
 */
import type { Course, Program } from '../engine/types';
import type { SchoolDataset } from './school-dataset';
import { derivePresets } from '../ingestion/derive-presets';
import parsedCourses from '../../assets/data/${school}.courses.parsed.json';
import programSeed from '../../assets/data/${school}.program.json';

export const ${constName}_COURSES: Course[] = parsedCourses as unknown as Course[];
export const ${constName}_PROGRAM: Program = programSeed as unknown as Program;

export const ${constName}: SchoolDataset = {
  id: ${constName}_PROGRAM.id,
  label: ${JSON.stringify(dataset.label)},
  institution: ${constName}_PROGRAM.institution,
  courses: ${constName}_COURSES,
  program: ${constName}_PROGRAM,
  presets: derivePresets(${constName}_PROGRAM, ${constName}_COURSES),
  defaultPresetId: 'fresh-start',
  origin: 'BUILT_IN',
  sourceUrl: ${JSON.stringify(dataset.sourceUrl)},
  importedAt: ${JSON.stringify(dataset.importedAt)},
};
`;
  writeFileSync(path, contents);
  return path;
}

/** Fetches one subject's course-description page and returns its extracted courses plus which URL
 *  shape actually worked, or null on any failure — tries subjectPageUrls()'s shapes in turn (same
 *  helper the live store's discoverAndImportSubjects() uses, so a subject resolves the same way in
 *  both). A soft failure (every shape fails) mirrors the runtime store, which records an unresolved
 *  subject and moves on rather than aborting the whole ingestion over one bad subject guess. */
async function tryFetchSubject(domain: string, subject: string): Promise<{ url: string; extracted: ExtractedCourse[] } | null> {
  for (const url of subjectPageUrls(domain, subject)) {
    try {
      console.log(`Fetching ${url} ...`);
      const html = await fetchText(url);
      const extracted = extractCoursesFromHtml(html);
      if (extracted.length === 0) {
        console.warn(`  no courses found on ${url} — trying next shape.`);
        continue;
      }
      console.log(`Extracted ${extracted.length} courses from ${subject}.`);
      return { url, extracted };
    } catch (err) {
      console.warn(`  couldn't fetch ${url} (${(err as Error).message}) — trying next shape.`);
    }
  }
  console.warn(`  no working course-description URL found for ${subject.toUpperCase()} — skipping.`);
  return null;
}

/** Requirements-first ingestion: mirrors catalog-import-store.ts's submitRequirementsUrl() +
 *  discoverAndImportSubjects() — fetch the requirements page once, discover every subject it
 *  references, auto-fetch each one, then structure the Program from the same already-fetched
 *  rows/HTML (no second fetch of requirementsUrl needed, unlike the --program-url branch below,
 *  which fetches a URL the script hasn't seen yet). */
async function ingestFromRequirementsUrl(
  requirementsUrl: string,
  client: Anthropic,
): Promise<{ domain: string; subject: string; sourceUrl: string; courses: Course[]; program: Program }> {
  const domain = domainFromCatalogUrl(requirementsUrl);
  console.log(`Fetching ${requirementsUrl} ...`);
  const html = await fetchText(requirementsUrl);

  const rows = extractProgramRowsFromHtml(html);
  const candidateSubjects = rows.length > 0 ? subjectsFromRows(rows) : subjectsFromHtml(html);
  if (candidateSubjects.length === 0) {
    throw new Error("Couldn't find any course references on that page — is it really a degree-requirements/curriculum page?");
  }
  console.log(`Discovered subjects: ${candidateSubjects.join(', ')}`);

  let extracted: ExtractedCourse[] = [];
  const resolvedSubjects: string[] = [];
  const resolvedUrlBySubject = new Map<string, string>();
  for (const subject of candidateSubjects.slice(0, MAX_AUTO_SUBJECTS).map((s) => s.toLowerCase())) {
    const result = await tryFetchSubject(domain, subject);
    if (!result) continue;
    extracted = dedupeById([...extracted, ...result.extracted]);
    resolvedSubjects.push(subject);
    resolvedUrlBySubject.set(subject, result.url);
  }
  if (resolvedSubjects.length === 0) {
    throw new Error("Couldn't automatically import any of this degree's subjects — try --url with a course-description page instead.");
  }

  const parsedByRaw = await parsePrereqs(extracted, client, `${resolvedSubjects[0]}-req`);
  const courses = extracted.map((c) => extractedToCourse(c, parsedByRaw));
  const knownCourseIds = courses.map((c) => c.id);
  const primarySubject = resolvedSubjects[0];

  const input: ProgramPromptInput =
    rows.length > 0
      ? { domain, subject: primarySubject, knownCourseIds, rows }
      : { domain, subject: primarySubject, knownCourseIds, html: trimHtmlForModel(html) };
  if (rows.length === 0) {
    console.log('  no requirement tables found — falling back to sending Claude the raw page HTML.');
  }

  const id = `${slugifyDomain(domain)}-${primarySubject}`;
  const institution = domain;
  // The page's own "Minimum Credits Required" header block, when present, is the authoritative
  // total — summing SUBTOTAL rows (what the LLM sees the same way the deterministic fallback would)
  // double-counts credits that satisfy both a gen-ed category and a major requirement. Same override
  // catalog-import-store.ts's attemptParseProgram() applies at runtime; this script skipped it
  // entirely, so a requirements-first ingest here could carry the same overcounting mistake the
  // runtime store's own tests exist to catch.
  const authoritativeCredits = extractDegreeMetaFromHtml(html).minTotalCredits;
  let program: Program;
  try {
    const text = await callClaudeForProgram(client, input);
    const raw = JSON.parse(stripJsonFences(text)) as unknown;
    const result = validateProgram(raw, new Set(knownCourseIds));
    if (!result.ok) throw new Error(`auto-detect validation failed: ${result.reason}`);
    program = authoritativeCredits !== null ? { ...result.program, minTotalCredits: authoritativeCredits } : result.program;
    console.log('Auto-detected program requirements — still review before trusting (see the .program.json file).');
  } catch (err) {
    console.warn(`Auto-detect failed (${(err as Error).message}); falling back to "every course required".`);
    program = fallbackProgram(id, institution, primarySubject, courses);
  }

  // sourceUrl mirrors the runtime store's convention (sourceUrl keys off importedSubjects()[0].url,
  // the primary subject's own course-description page — never the requirements URL itself). Uses
  // the URL shape that actually resolved for the primary subject, not a reconstructed guess — the
  // shape that worked isn't always subjectPageUrls()'s first candidate.
  const sourceUrl = resolvedUrlBySubject.get(primarySubject)!;
  return { domain, subject: primarySubject, sourceUrl, courses, program };
}

function parsePrereqs(extracted: ExtractedCourse[], client: Anthropic, cacheKey: string): Promise<Map<string, CachedParse>> {
  const uniqueInputs = [
    ...new Set(extracted.flatMap((c) => [c.prereqRaw, c.coreqRaw]).filter((s): s is string => s !== null)),
  ];
  const cache = new ParseCache(join(process.cwd(), 'scripts', 'parse-prereqs', `.cache.${cacheKey}.json`));
  console.log(`Parsing ${uniqueInputs.length} unique prereq/coreq strings...`);
  return runPrereqParse(uniqueInputs, makePrereqTransport(client), cache, {
    onLog: (msg) => console.log(`  ${msg}`),
  });
}

async function main(): Promise<void> {
  const { url, requirementsUrl, school, programUrl, label, extraUrls } = parseArgs(process.argv.slice(2));
  const client = new Anthropic({ apiKey: apiKey() });

  let domain: string;
  let subject: string;
  let sourceUrl: string;
  let courses: Course[];
  let program: Program;

  if (requirementsUrl) {
    const result = await ingestFromRequirementsUrl(requirementsUrl, client);
    domain = result.domain;
    subject = result.subject;
    sourceUrl = result.sourceUrl;
    courses = result.courses;
    program = result.program;
  } else {
    const primary = domainAndSubjectFromUrl(url!);
    domain = primary.domain;
    subject = primary.subject;
    sourceUrl = url!;
    console.log(`Fetching ${url} ...`);
    const html = await fetchText(url!);

    let extracted = extractCoursesFromHtml(html);
    if (extracted.length === 0) {
      throw new Error('No courses found on that page — is it really a course-description page?');
    }
    console.log(`Extracted ${extracted.length} courses from ${subject}.`);

    for (const extraUrl of extraUrls) {
      const extra = domainAndSubjectFromUrl(extraUrl);
      if (extra.domain !== domain) {
        throw new Error(
          `--extra-url ${extraUrl} is on a different domain (${extra.domain}) than --url's (${domain}) — all subjects must be from the same school.`,
        );
      }
      console.log(`Fetching ${extraUrl} ...`);
      const extraHtml = await fetchText(extraUrl);
      const extraExtracted = extractCoursesFromHtml(extraHtml);
      if (extraExtracted.length === 0) {
        throw new Error(`No courses found on --extra-url ${extraUrl} — is it really a course-description page?`);
      }
      console.log(`Extracted ${extraExtracted.length} courses from ${extra.subject}.`);
      extracted = dedupeById([...extracted, ...extraExtracted]);
    }

    const parsedByRaw = await parsePrereqs(extracted, client, school);
    courses = extracted.map((c) => extractedToCourse(c, parsedByRaw));

    const institution = label ?? domain;
    const id = `${slugifyDomain(domain)}-${subject}`;
    const knownCourseIds = courses.map((c) => c.id);

    if (programUrl) {
      console.log(`Fetching ${programUrl} for auto-detect...`);
      try {
        const programHtml = await fetchText(programUrl);
        const rows = extractProgramRowsFromHtml(programHtml);
        const input: ProgramPromptInput =
          rows.length > 0
            ? { domain, subject, knownCourseIds, rows }
            : { domain, subject, knownCourseIds, html: trimHtmlForModel(programHtml) };
        if (rows.length === 0) {
          console.log('  no requirement tables found — falling back to sending Claude the raw page HTML.');
        }
        const text = await callClaudeForProgram(client, input);
        const raw = JSON.parse(stripJsonFences(text)) as unknown;
        const result = validateProgram(raw, new Set(knownCourseIds));
        if (!result.ok) throw new Error(`auto-detect validation failed: ${result.reason}`);
        // Same authoritative-credits override as ingestFromRequirementsUrl() above — see its comment.
        const authoritativeCredits = extractDegreeMetaFromHtml(programHtml).minTotalCredits;
        program = authoritativeCredits !== null ? { ...result.program, minTotalCredits: authoritativeCredits } : result.program;
        console.log('Auto-detected program requirements — still review before trusting (see the .program.json file).');
      } catch (err) {
        console.warn(`Auto-detect failed (${(err as Error).message}); falling back to "every course required".`);
        program = fallbackProgram(id, institution, subject, courses);
      }
    } else {
      program = fallbackProgram(id, institution, subject, courses);
    }
  }

  const institution = label ?? domain;
  const coursesPath = join(DATA_DIR, `${school}.courses.parsed.json`);
  const programPath = join(DATA_DIR, `${school}.program.json`);
  writeFileSync(coursesPath, JSON.stringify(courses, null, 2) + '\n');
  writeFileSync(programPath, JSON.stringify(program, null, 2) + '\n');

  const dataset: SchoolDataset = {
    id: program.id,
    label: label ?? `${institution} ${subject.toUpperCase()}`,
    institution,
    courses,
    program,
    presets: derivePresets(program, courses),
    defaultPresetId: 'fresh-start',
    origin: 'BUILT_IN',
    sourceUrl,
    importedAt: new Date().toISOString(),
  };
  const modulePath = writeDatasetModule(school, dataset);

  const ambiguous = courses.filter((c) => c.flags.includes('PREREQ_AMBIGUOUS')).length;
  const unparsed = courses.filter((c) => c.flags.includes('PREREQ_UNPARSED')).length;

  console.log(`\nWrote:`);
  console.log(`  ${coursesPath}`);
  console.log(`  ${programPath}`);
  console.log(`  ${modulePath}`);
  console.log(
    `\n${courses.length} courses (${courses.length - ambiguous - unparsed} clean, ${ambiguous} ambiguous, ${unparsed} unparsed).`,
  );
  console.log(
    `\nNext step: review ${programPath}, then add "${school}" to BUILT_IN_DATASETS in src/app/data/school-registry.ts if it should ship as a fallback.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
