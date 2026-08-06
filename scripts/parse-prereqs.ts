/**
 * Offline Claude prereq parser (docs/04-parser-spec.md, P1-1 in docs/01-scope.md).
 *
 * Stage 1 (deterministic structural extraction) is already done for this dataset — the seed JSON
 * at src/assets/data/ndsu-csci-courses.json already has verbatim `prereqRaw`/`coreqRaw` per course.
 * This script is Stage 2 only: send those short strings to Claude, validate every returned tree
 * against the deterministic gate in src/app/parsing/validate.ts, retry once on failure, fall back
 * to PREREQ_UNPARSED rather than trust a bad parse, and write the merged result as a committed
 * Course[] JSON file that the app imports at build time (never a live call — see
 * docs/05-architecture.md).
 *
 *   npm run parse:prereqs
 *
 * Requires ANTHROPIC_API_KEY (see .env.example). Safe to re-run: results are cached by a hash of
 * the input string, so a second run costs nothing for strings already parsed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

import { ParseCache, type CachedParse } from './parse-prereqs/cache';
import { buildBatchMessage, SYSTEM_PROMPT } from './parse-prereqs/prompt';
import { validateParsedTree } from '../src/app/parsing/validate';
import type { Course, CourseFlag, Offering, ReqNode } from '../src/app/engine/types';

const MODEL = process.env['ANTHROPIC_MODEL'] ?? 'claude-sonnet-4-5';
const BATCH_SIZE = 18;
const DATA_DIR = join(process.cwd(), 'src', 'assets', 'data');
const SEED_PATH = join(DATA_DIR, 'ndsu-csci-courses.json');
const OUTPUT_PATH = join(DATA_DIR, 'ndsu-cs-bs.courses.parsed.json');
const CACHE_PATH = join(process.cwd(), 'scripts', 'parse-prereqs', '.cache.json');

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

interface ModelResponseItem {
  input?: unknown;
  tree?: unknown;
  ambiguous?: unknown;
  alternates?: unknown;
  notes?: unknown;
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

function loadSeed(): SeedFile {
  return JSON.parse(readFileSync(SEED_PATH, 'utf-8')) as SeedFile;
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

function batch<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Strips accidental markdown fences and parses a JSON array defensively. */
function parseModelArray(text: string): ModelResponseItem[] {
  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '');
  const parsed = JSON.parse(stripped);
  if (!Array.isArray(parsed)) throw new Error('model response is not a JSON array');
  return parsed as ModelResponseItem[];
}

async function callClaude(client: Anthropic, inputs: string[]): Promise<Map<string, ModelResponseItem>> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: buildBatchMessage(inputs) }],
  });

  const textBlock = response.content.find((block) => block.type === 'text');
  if (!textBlock || textBlock.type !== 'text') throw new Error('no text block in Claude response');

  const items = parseModelArray(textBlock.text);
  const byInput = new Map<string, ModelResponseItem>();
  for (const item of items) {
    if (typeof item.input === 'string') byInput.set(item.input, item);
  }
  return byInput;
}

/** Parses+validates one string, retrying once on any failure before falling back to unparsed. */
async function parseOneWithRetry(client: Anthropic, input: string): Promise<CachedParse> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const results = await callClaude(client, [input]);
      const item = results.get(input);
      if (!item) throw new Error('model did not return this input');

      const validated = validateParsedTree(item.tree, input);
      if (!validated.ok) throw new Error(validated.reason);

      const ambiguous = item.ambiguous === true;
      const flags: CourseFlag[] = ambiguous ? ['PREREQ_AMBIGUOUS'] : [];
      return {
        tree: validated.tree,
        ambiguous,
        alternates: Array.isArray(item.alternates) ? (item.alternates as ReqNode[]) : undefined,
        notes: typeof item.notes === 'string' ? item.notes : undefined,
        flags,
      };
    } catch (err) {
      if (attempt === 0) {
        console.log(`    retrying "${input}" after failure: ${(err as Error).message}`);
        continue;
      }
      console.log(`    FALLBACK to PREREQ_UNPARSED for "${input}": ${(err as Error).message}`);
      return { tree: null, ambiguous: false, flags: ['PREREQ_UNPARSED'] };
    }
  }
  // Unreachable, but keeps TypeScript's control-flow analysis happy.
  return { tree: null, ambiguous: false, flags: ['PREREQ_UNPARSED'] };
}

async function parseAll(client: Anthropic, cache: ParseCache, uniqueInputs: string[]): Promise<Map<string, CachedParse>> {
  const results = new Map<string, CachedParse>();
  const uncached = uniqueInputs.filter((input) => !cache.get(input));

  console.log(`${uniqueInputs.length} unique strings, ${uniqueInputs.length - uncached.length} already cached, ${uncached.length} to parse.`);

  for (const group of batch(uncached, BATCH_SIZE)) {
    console.log(`  calling Claude for a batch of ${group.length}...`);
    const responses = await callClaude(client, group);

    for (const input of group) {
      const item = responses.get(input);
      let result: CachedParse;

      if (!item) {
        console.log(`  no response for "${input}", retrying individually...`);
        result = await parseOneWithRetry(client, input);
      } else {
        const validated = validateParsedTree(item.tree, input);
        if (validated.ok) {
          const ambiguous = item.ambiguous === true;
          result = {
            tree: validated.tree,
            ambiguous,
            alternates: Array.isArray(item.alternates) ? (item.alternates as ReqNode[]) : undefined,
            notes: typeof item.notes === 'string' ? item.notes : undefined,
            flags: ambiguous ? ['PREREQ_AMBIGUOUS'] : [],
          };
        } else {
          console.log(`  validation failed for "${input}" (${validated.reason}), retrying individually...`);
          result = await parseOneWithRetry(client, input);
        }
      }

      cache.set(input, result);
      results.set(input, result);
    }
    cache.save();
  }

  for (const input of uniqueInputs) {
    if (!results.has(input)) {
      const cached = cache.get(input);
      if (cached) results.set(input, cached);
    }
  }

  return results;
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
  const client = new Anthropic({ apiKey: apiKey() });
  const seed = loadSeed();
  const tasks = collectRawTasks(seed);
  const uniqueInputs = [...new Set(tasks.map((t) => t.input))];

  console.log(`Parsing prereqs for ${seed.courses.length} courses + ${seed.externalStubs.length} external stubs.`);
  const cache = new ParseCache(CACHE_PATH);
  const parsedByRaw = await parseAll(client, cache, uniqueInputs);

  const courses = [...seed.courses, ...seed.externalStubs].map((c) => toCourse(c, parsedByRaw));
  writeFileSync(OUTPUT_PATH, JSON.stringify(courses, null, 2) + '\n');

  const ambiguous = courses.filter((c) => c.flags.includes('PREREQ_AMBIGUOUS'));
  const unparsed = courses.filter((c) => c.flags.includes('PREREQ_UNPARSED'));

  console.log(`\nWrote ${courses.length} courses to ${OUTPUT_PATH}`);
  console.log(`  ${courses.length - ambiguous.length - unparsed.length} parsed cleanly`);
  console.log(`  ${ambiguous.length} ambiguous: ${ambiguous.map((c) => c.id).join(', ') || 'none'}`);
  console.log(`  ${unparsed.length} unparsed (fell back): ${unparsed.map((c) => c.id).join(', ') || 'none'}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
