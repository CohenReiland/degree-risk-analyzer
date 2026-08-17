/**
 * Shared prereq-parsing pipeline: batch dispatch, JSON-array parsing, per-string validation
 * (src/app/parsing/validate.ts), single retry, and PREREQ_UNPARSED fallback. Both
 * scripts/parse-prereqs.ts (Node, Anthropic SDK) and the runtime import flow
 * (src/app/ingestion/catalog-import-store.ts, via the /api/parse-prereqs relay) call this with a
 * transport of their own — same retry/validation/fallback semantics either way, so a school parsed
 * live and a school parsed offline never disagree on how a failure is handled.
 *
 * A `ParseTransport` takes one batch of raw prereq/coreq strings and returns Claude's raw text
 * response (the model is prompted to return a JSON array; this module owns parsing and validating
 * that array, not the transport — the transport's only job is "send these strings, hand back the
 * text response").
 */
import { validateParsedTree } from '../parsing/validate';
import type { CourseFlag, ReqNode } from '../engine/types';

export interface ParsedPrereqItem {
  input?: unknown;
  tree?: unknown;
  ambiguous?: unknown;
  alternates?: unknown;
  notes?: unknown;
}

export type ParseTransport = (inputs: string[]) => Promise<string>;

export interface CachedParse {
  tree: ReqNode | null;
  ambiguous: boolean;
  alternates?: ReqNode[];
  notes?: string;
  flags: CourseFlag[]; // e.g. ['PREREQ_UNPARSED'] | ['PREREQ_AMBIGUOUS']
}

export interface ParseCacheLike {
  get(input: string): CachedParse | undefined;
  set(input: string, value: CachedParse): void;
  save?(): void;
}

class InMemoryParseCache implements ParseCacheLike {
  private readonly entries = new Map<string, CachedParse>();
  get(input: string): CachedParse | undefined {
    return this.entries.get(input);
  }
  set(input: string, value: CachedParse): void {
    this.entries.set(input, value);
  }
}

/** Factory for a throwaway in-memory cache, for callers that want to hold one instance across
 *  multiple runPrereqParse calls (e.g. catalog-import-store.ts's multi-subject import, where a
 *  prereq string shared across subjects should only be parsed/billed once per session). */
export function createInMemoryParseCache(): ParseCacheLike {
  return new InMemoryParseCache();
}

export interface RunPrereqParseOptions {
  batchSize?: number;
  onLog?: (message: string) => void;
  onProgress?: (done: number, total: number) => void;
}

export function batch<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Strips a leading/trailing markdown code fence a model adds despite being told not to — every
 * prompt in this app (prereq-prompt.ts, program-prompt.ts) says "no markdown fences," and every
 * model call ignores that occasionally anyway. Shared so the same defense applies everywhere a raw
 * model response gets JSON.parse'd: this file's own parseModelArray below, catalog-import-store.ts's
 * tryAutoDetectProgram (the Program object, not an array), and scripts/ingest-catalog.ts's offline
 * mirror of that same call.
 */
export function stripJsonFences(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '');
}

/** Strips accidental markdown fences and parses a JSON array defensively. */
export function parseModelArray(text: string): ParsedPrereqItem[] {
  const parsed = JSON.parse(stripJsonFences(text));
  if (!Array.isArray(parsed)) throw new Error('model response is not a JSON array');
  return parsed as ParsedPrereqItem[];
}

/** Parses a raw transport response into an input->item map. Kept separate from callTransport so a
 *  caller can catch just this step (a malformed JSON response) without also swallowing a failure
 *  thrown by the transport call itself (rate limiting, network errors) — those must keep propagating
 *  as hard failures, not be mistaken for a per-batch parsing hiccup. */
function parseTransportResponse(text: string): Map<string, ParsedPrereqItem> {
  const items = parseModelArray(text);
  const byInput = new Map<string, ParsedPrereqItem>();
  for (const item of items) {
    if (typeof item.input === 'string') byInput.set(item.input, item);
  }
  return byInput;
}

async function callTransport(transport: ParseTransport, inputs: string[]): Promise<Map<string, ParsedPrereqItem>> {
  const text = await transport(inputs);
  return parseTransportResponse(text);
}

function toCachedParse(item: ParsedPrereqItem, input: string): CachedParse {
  const validated = validateParsedTree(item.tree, input);
  if (!validated.ok) throw new Error(validated.reason);

  const ambiguous = item.ambiguous === true;
  return {
    tree: validated.tree,
    ambiguous,
    alternates: Array.isArray(item.alternates) ? (item.alternates as ReqNode[]) : undefined,
    notes: typeof item.notes === 'string' ? item.notes : undefined,
    flags: ambiguous ? ['PREREQ_AMBIGUOUS'] : [],
  };
}

/** Parses+validates one string, retrying once on any failure before falling back to unparsed. */
async function parseOneWithRetry(
  transport: ParseTransport,
  input: string,
  onLog: (message: string) => void,
): Promise<CachedParse> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const results = await callTransport(transport, [input]);
      const item = results.get(input);
      if (!item) throw new Error('model did not return this input');
      return toCachedParse(item, input);
    } catch (err) {
      if (attempt === 0) {
        onLog(`    retrying "${input}" after failure: ${(err as Error).message}`);
        continue;
      }
      onLog(`    FALLBACK to PREREQ_UNPARSED for "${input}": ${(err as Error).message}`);
      return { tree: null, ambiguous: false, flags: ['PREREQ_UNPARSED'] };
    }
  }
  // Unreachable, but keeps TypeScript's control-flow analysis happy.
  return { tree: null, ambiguous: false, flags: ['PREREQ_UNPARSED'] };
}

/**
 * Parses every string in `uniqueInputs`, consulting `cache` first and filling it in as results
 * arrive. Batches uncached strings through `transport`, retries per-string failures individually,
 * and falls back to PREREQ_UNPARSED rather than trust an invalid tree. `cache` defaults to a
 * throwaway in-memory map for one-off callers (e.g. a single runtime import) that don't want
 * cross-run persistence.
 */
export async function runPrereqParse(
  uniqueInputs: string[],
  transport: ParseTransport,
  cache: ParseCacheLike = new InMemoryParseCache(),
  options: RunPrereqParseOptions = {},
): Promise<Map<string, CachedParse>> {
  const batchSize = options.batchSize ?? 18;
  const onLog = options.onLog ?? (() => {});
  const onProgress = options.onProgress ?? (() => {});

  const results = new Map<string, CachedParse>();
  const uncached = uniqueInputs.filter((input) => !cache.get(input));

  onLog(
    `${uniqueInputs.length} unique strings, ${uniqueInputs.length - uncached.length} already cached, ${uncached.length} to parse.`,
  );

  let done = uniqueInputs.length - uncached.length;
  onProgress(done, uniqueInputs.length);

  for (const group of batch(uncached, batchSize)) {
    onLog(`  calling Claude for a batch of ${group.length}...`);
    // The transport call itself is NOT caught here — a genuine transport failure (rate limiting,
    // network error) must propagate and abort the whole run, same as before. Only the JSON-parsing
    // step is defended: a malformed/unparseable response for the whole batch (e.g. a model slip on
    // a string containing embedded quotes) falls back to parsing every input in this batch
    // individually instead of crashing the entire import.
    const text = await transport(group);
    let responses: Map<string, ParsedPrereqItem>;
    try {
      responses = parseTransportResponse(text);
    } catch (err) {
      onLog(`  batch response failed to parse (${(err as Error).message}), retrying individually...`);
      responses = new Map();
    }

    for (const input of group) {
      const item = responses.get(input);
      let result: CachedParse;

      if (!item) {
        onLog(`  no response for "${input}", retrying individually...`);
        result = await parseOneWithRetry(transport, input, onLog);
      } else {
        try {
          result = toCachedParse(item, input);
        } catch (err) {
          onLog(`  validation failed for "${input}" (${(err as Error).message}), retrying individually...`);
          result = await parseOneWithRetry(transport, input, onLog);
        }
      }

      cache.set(input, result);
      results.set(input, result);
      done++;
      onProgress(done, uniqueInputs.length);
    }
    cache.save?.();
  }

  for (const input of uniqueInputs) {
    if (!results.has(input)) {
      const cached = cache.get(input);
      if (cached) results.set(input, cached);
    }
  }

  return results;
}
