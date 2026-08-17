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

  it('falls back to per-string retry, not a hard failure, when the whole batch response is not JSON', async () => {
    // A malformed/unparseable JSON response for an entire batch (real-world cause found during
    // multi-school validation: a model slip on a prereq string containing embedded quotes, e.g.
    // Oklahoma State's `each with a grade of "C" or better.`) must not abort the whole run — every
    // input in that batch gets retried individually instead, same as a single missing/invalid item
    // within an otherwise-valid batch already does.
    const transport: ParseTransport = vi.fn(async () => 'not json');

    const results = await runPrereqParse(['Prereq: CSCI 999.'], transport);

    expect(results.get('Prereq: CSCI 999.')).toEqual({ tree: null, ambiguous: false, flags: ['PREREQ_UNPARSED'] });
    // 1 batch attempt + 2 individual retry attempts (parseOneWithRetry's own internal retry).
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('recovers a whole batch of inputs individually after a batch-level parse failure', async () => {
    let call = 0;
    const transport: ParseTransport = vi.fn(async (inputs: string[]) => {
      call++;
      if (call === 1) return 'not json'; // the batch call
      // every individual retry succeeds, grounded against its own input's course id
      return respond(
        inputs.map((input) => ({
          input,
          tree: { kind: 'COURSE', course: input.includes('160') ? 'CSCI 160' : 'CSCI 161' },
          ambiguous: false,
        })),
      );
    });

    const results = await runPrereqParse(['Prereq: CSCI 160.', 'Prereq: CSCI 161.'], transport);

    expect(results.get('Prereq: CSCI 160.')?.tree).toEqual({ kind: 'COURSE', course: 'CSCI 160' });
    expect(results.get('Prereq: CSCI 161.')?.tree).toEqual({ kind: 'COURSE', course: 'CSCI 161' });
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
