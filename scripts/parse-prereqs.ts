/**
 * Offline Claude prereq parser (docs/04-parser-spec.md, P1-1 in docs/01-scope.md).
 *
 * Stage 1 (deterministic structural extraction) is already done for this dataset — the seed JSON
 * at src/assets/data/ndsu-csci-courses.json already has verbatim `prereqRaw`/`coreqRaw` per course.
 * This script is Stage 2 only: send those short strings to Claude, validate every returned tree
 * against the deterministic gate in src/app/parsing/validate.ts, retry once on failure, fall back
 * to PREREQ_UNPARSED rather than trust a bad parse, and write the merged result as a committed
 * Course[] JSON file that the app imports at build time (never a live call — see
 * docs/05-architecture.md). The actual batch/retry/validate/fallback pipeline lives in
 * src/app/ingestion/parse-runner.ts, shared with the runtime import flow's /api/parse-prereqs relay
 * — this script only supplies I/O and an Anthropic-SDK transport.
 *
 *   npm run parse:prereqs
 *   npm run parse:prereqs -- --school <slug>   # src/assets/data/<slug>.seed.json -> <slug>.courses.parsed.json
 *
 * Requires ANTHROPIC_API_KEY (see .env.example). Safe to re-run: results are cached by a hash of
 * the input string, so a second run costs nothing for strings already parsed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

import { ParseCache } from './parse-prereqs/cache';
import { buildBatchMessage, SYSTEM_PROMPT } from '../src/app/parsing/prereq-prompt';
import { runPrereqParse, type CachedParse, type ParseTransport } from '../src/app/ingestion/parse-runner';
import type { Course, CourseFlag, Offering } from '../src/app/engine/types';

const MODEL = process.env['ANTHROPIC_MODEL'] ?? 'claude-sonnet-4-5';
const DATA_DIR = join(process.cwd(), 'src', 'assets', 'data');

const DEFAULT_OFFERING: Offering = { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' };

interface SeedCourse {
  id: string;
  title: string;
  credits: number;
  prereqRaw?: string | null;
  coreqRaw?: string | null;
  aliases?: string[];
  isStub?: boolean;
  offering?: Offering;
}

interface SeedFile {
  courses: SeedCourse[];
  externalStubs: SeedCourse[];
}

interface RawTask {
  courseId: string;
  field: 'prereqRaw' | 'coreqRaw';
  input: string;
}

interface CliArgs {
  school: string | null;
}

function parseArgs(argv: string[]): CliArgs {
  const idx = argv.indexOf('--school');
  return { school: idx !== -1 ? (argv[idx + 1] ?? null) : null };
}

/** Preserves today's exact NDSU filenames when --school is omitted, so existing behavior is unchanged. */
function resolvePaths(school: string | null) {
  if (!school) {
    return {
      seedPath: join(DATA_DIR, 'ndsu-csci-courses.json'),
      outputPath: join(DATA_DIR, 'ndsu-cs-bs.courses.parsed.json'),
      cachePath: join(process.cwd(), 'scripts', 'parse-prereqs', '.cache.json'),
    };
  }
  return {
    seedPath: join(DATA_DIR, `${school}.seed.json`),
    outputPath: join(DATA_DIR, `${school}.courses.parsed.json`),
    cachePath: join(process.cwd(), 'scripts', 'parse-prereqs', `.cache.${school}.json`),
  };
}

function apiKey(): string {
  const key = process.env['ANTHROPIC_API_KEY'];
  if (!key) {
    throw new Error(
      'ANTHROPIC_API_KEY is not set. Copy .env.example to .env and fill in a real key, then re-run ' +
        '`npm run parse:prereqs` (it loads .env automatically via --env-file-if-exists).',
    );
  }
  return key;
}

function loadSeed(seedPath: string): SeedFile {
  return JSON.parse(readFileSync(seedPath, 'utf-8')) as SeedFile;
}

/** Every non-null prereqRaw/coreqRaw string across courses + externalStubs, tagged with its owner. */
function collectRawTasks(seed: SeedFile): RawTask[] {
  const tasks: RawTask[] = [];
  for (const course of [...seed.courses, ...seed.externalStubs]) {
    if (course.prereqRaw) tasks.push({ courseId: course.id, field: 'prereqRaw', input: course.prereqRaw });
    if (course.coreqRaw) tasks.push({ courseId: course.id, field: 'coreqRaw', input: course.coreqRaw });
  }
  return tasks;
}

function makeAnthropicTransport(client: Anthropic): ParseTransport {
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

function toCourse(seed: SeedCourse, parsedByRaw: Map<string, CachedParse>): Course {
  const [subject, ...rest] = seed.id.split(' ');
  const prereqResult = seed.prereqRaw ? parsedByRaw.get(seed.prereqRaw) : undefined;
  const coreqResult = seed.coreqRaw ? parsedByRaw.get(seed.coreqRaw) : undefined;

  const flags: CourseFlag[] = [];
  if (seed.isStub) flags.push('STUB');
  for (const f of [...(prereqResult?.flags ?? []), ...(coreqResult?.flags ?? [])]) {
    if (!flags.includes(f)) flags.push(f);
  }

  return {
    id: seed.id,
    subject,
    number: rest.join(' '),
    title: seed.title,
    credits: seed.credits,
    prereq: prereqResult?.tree ?? null,
    coreq: coreqResult?.tree ?? null,
    prereqRaw: seed.prereqRaw ?? null,
    coreqRaw: seed.coreqRaw ?? null,
    offering: seed.offering ?? DEFAULT_OFFERING,
    flags,
    aliases: seed.aliases,
  };
}

async function main(): Promise<void> {
  const { school } = parseArgs(process.argv.slice(2));
  const { seedPath, outputPath, cachePath } = resolvePaths(school);

  const client = new Anthropic({ apiKey: apiKey() });
  const seed = loadSeed(seedPath);
  const tasks = collectRawTasks(seed);
  const uniqueInputs = [...new Set(tasks.map((t) => t.input))];

  console.log(`Parsing prereqs for ${seed.courses.length} courses + ${seed.externalStubs.length} external stubs.`);
  const cache = new ParseCache(cachePath);
  const transport = makeAnthropicTransport(client);
  const parsedByRaw = await runPrereqParse(uniqueInputs, transport, cache, {
    onLog: (msg) => console.log(msg),
  });

  const courses = [...seed.courses, ...seed.externalStubs].map((c) => toCourse(c, parsedByRaw));
  writeFileSync(outputPath, JSON.stringify(courses, null, 2) + '\n');

  const ambiguous = courses.filter((c) => c.flags.includes('PREREQ_AMBIGUOUS'));
  const unparsed = courses.filter((c) => c.flags.includes('PREREQ_UNPARSED'));

  console.log(`\nWrote ${courses.length} courses to ${outputPath}`);
  console.log(`  ${courses.length - ambiguous.length - unparsed.length} parsed cleanly`);
  console.log(`  ${ambiguous.length} ambiguous: ${ambiguous.map((c) => c.id).join(', ') || 'none'}`);
  console.log(`  ${unparsed.length} unparsed (fell back): ${unparsed.map((c) => c.id).join(', ') || 'none'}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
