import { describe, expect, it, vi } from 'vitest';

import { runPrereqParse, type ParseTransport } from './parse-runner';

function respond(items: Record<string, unknown>[]): string {
  return JSON.stringify(items);
}

describe('runPrereqParse', () => {
  it('parses clean inputs into validated trees', async () => {
    const transport: ParseTransport = vi.fn(async (inputs: string[]) =>
      respond(inputs.map((input) => ({ input, tree: { kind: 'COURSE', course: 'CSCI 160' }, ambiguous: false }))),
    );

    const results = await runPrereqParse(['Prereq: CSCI 160.'], transport);

    expect(results.get('Prereq: CSCI 160.')).toEqual({
      tree: { kind: 'COURSE', course: 'CSCI 160' },
      ambiguous: false,
      alternates: undefined,
      notes: undefined,
      flags: [],
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('flags an ambiguous parse with PREREQ_AMBIGUOUS and keeps its alternates', async () => {
    const transport: ParseTransport = async (inputs) =>
      respond(
        inputs.map((input) => ({
          input,
          tree: { kind: 'COURSE', course: 'CSCI 160' },
          ambiguous: true,
          alternates: [{ kind: 'COURSE', course: 'CSCI 160' }],
          notes: 'unclear',
        })),
      );

    const results = await runPrereqParse(['Prereq: CSCI 160.'], transport);
    const result = results.get('Prereq: CSCI 160.')!;
    expect(result.ambiguous).toBe(true);
    expect(result.flags).toEqual(['PREREQ_AMBIGUOUS']);
    expect(result.alternates).toEqual([{ kind: 'COURSE', course: 'CSCI 160' }]);
  });

  it('propagates a batch-level transport failure (e.g. the whole response is not JSON)', async () => {
    // Per-string retry/fallback only kicks in once a batch response is valid JSON but an individual
    // item within it fails validation (see the hallucination tests below) — a batch call that fails
    // outright (network error, non-JSON response) is not caught here, same as the pre-refactor
    // script: it's the caller's job to treat that as a hard failure, not a per-course one.
    const transport: ParseTransport = vi.fn(async () => 'not json');

    await expect(runPrereqParse(['Prereq: CSCI 999.'], transport)).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('retries once on a hallucinated course id, then succeeds if the retry is clean', async () => {
    let call = 0;
    const transport: ParseTransport = async (inputs) => {
      call++;
      if (call === 1) {
        // First (batch) attempt hallucinates a course id that isn't in the input text.
        return respond(inputs.map((input) => ({ input, tree: { kind: 'COURSE', course: 'CSCI 999' }, ambiguous: false })));
      }
      // Retry attempt returns a grounded tree.
      return respond(inputs.map((input) => ({ input, tree: { kind: 'COURSE', course: 'CSCI 160' }, ambiguous: false })));
    };

    const results = await runPrereqParse(['Prereq: CSCI 160.'], transport);

    expect(results.get('Prereq: CSCI 160.')?.tree).toEqual({ kind: 'COURSE', course: 'CSCI 160' });
    expect(call).toBe(2);
  });

  it('falls back to PREREQ_UNPARSED when every attempt hallucinates', async () => {
    const transport: ParseTransport = async (inputs) =>
      respond(inputs.map((input) => ({ input, tree: { kind: 'COURSE', course: 'CSCI 999' }, ambiguous: false })));

    const results = await runPrereqParse(['Prereq: CSCI 160.'], transport);

    expect(results.get('Prereq: CSCI 160.')).toEqual({ tree: null, ambiguous: false, flags: ['PREREQ_UNPARSED'] });
  });

  it('skips the transport entirely for inputs already present in the cache', async () => {
    const transport: ParseTransport = vi.fn(async () => respond([]));
    const cache = {
      get: vi.fn(() => ({ tree: { kind: 'COURSE' as const, course: 'CSCI 160' }, ambiguous: false, flags: [] })),
      set: vi.fn(),
    };

    const results = await runPrereqParse(['Prereq: CSCI 160.'], transport, cache);

    expect(transport).not.toHaveBeenCalled();
    expect(results.get('Prereq: CSCI 160.')?.tree).toEqual({ kind: 'COURSE', course: 'CSCI 160' });
  });

  it('respects the batchSize option and calls save() after each batch', async () => {
    const transport: ParseTransport = vi.fn(async (inputs: string[]) =>
      respond(inputs.map((input) => ({ input, tree: { kind: 'COURSE', course: input.split(' ')[0] + ' ' + input.split(' ')[1] }, ambiguous: false }))),
    );
    const saved: number[] = [];
    const cache = {
      get: () => undefined,
      set: vi.fn(),
      save: vi.fn(() => saved.push(1)),
    };

    await runPrereqParse(['CSCI 160.', 'CSCI 161.', 'CSCI 162.'], transport, cache, { batchSize: 2 });

    // 3 inputs, batch size 2 -> 2 transport calls (batch of 2, batch of 1).
    expect(transport).toHaveBeenCalledTimes(2);
    expect(saved.length).toBe(2);
  });

  it('reports progress as each input resolves', async () => {
    const transport: ParseTransport = async (inputs) =>
      respond(inputs.map((input) => ({ input, tree: { kind: 'COURSE', course: 'CSCI 160' }, ambiguous: false })));
    const onProgress = vi.fn();

    await runPrereqParse(['CSCI 160.', 'CSCI 161.'], transport, undefined, { onProgress });

    expect(onProgress).toHaveBeenCalledWith(0, 2);
    expect(onProgress).toHaveBeenLastCalledWith(2, 2);
  });
});
