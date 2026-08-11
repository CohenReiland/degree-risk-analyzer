import { afterEach, describe, expect, it, vi } from 'vitest';

import { CatalogClient, CatalogClientError } from './catalog-client';

describe('CatalogClient', () => {
  const client = new CatalogClient();

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('fetchCatalogHtml', () => {
    it('returns the response body as text on success', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>ok</html>', { status: 200 })));
      const html = await client.fetchCatalogHtml('https://catalog.ndsu.edu/course-catalog/descriptions/csci/');
      expect(html).toBe('<html>ok</html>');
    });

    it('throws a NETWORK error when fetch itself rejects', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new Error('offline');
        }),
      );
      await expect(client.fetchCatalogHtml('https://catalog.ndsu.edu/course-catalog/descriptions/csci/')).rejects.toMatchObject({
        code: 'NETWORK',
      });
    });

    it('surfaces the relay-provided code/detail on a non-ok JSON error body', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify({ code: 'BLOCKED_URL', detail: 'SHAPE_MISMATCH' }), {
              status: 400,
              headers: { 'content-type': 'application/json' },
            }),
        ),
      );
      let caught: unknown;
      try {
        await client.fetchCatalogHtml('https://evil.example/x');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(CatalogClientError);
      expect((caught as CatalogClientError).code).toBe('BLOCKED_URL');
      expect((caught as CatalogClientError).message).toBe('SHAPE_MISMATCH');
    });

    it('falls back to a generic SERVER error when the error body is not JSON', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('<not json>', { status: 502 })));
      await expect(client.fetchCatalogHtml('https://catalog.ndsu.edu/course-catalog/descriptions/csci/')).rejects.toMatchObject({
        code: 'SERVER',
      });
    });
  });

  describe('parsePrereqs', () => {
    it('returns the text field on success', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ text: '[{"input":"x"}]' }), { status: 200 })),
      );
      const text = await client.parsePrereqs(['Prereq: CSCI 160.']);
      expect(text).toBe('[{"input":"x"}]');
    });

    it('throws SERVER when the success response is missing a text field', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
      await expect(client.parsePrereqs(['x'])).rejects.toMatchObject({ code: 'SERVER' });
    });

    it('throws RATE_LIMITED on a 429', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify({ code: 'RATE_LIMITED', detail: 'slow down' }), { status: 429 }),
        ),
      );
      await expect(client.parsePrereqs(['x'])).rejects.toMatchObject({ code: 'RATE_LIMITED', message: 'slow down' });
    });
  });

  describe('parseProgram', () => {
    it('returns the text field on success', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ text: '{"id":"x"}' }), { status: 200 })),
      );
      const text = await client.parseProgram({ domain: 'ndsu.edu', subject: 'csci', knownCourseIds: ['CSCI 160'], rows: [] });
      expect(text).toBe('{"id":"x"}');
    });

    it('throws SERVER when the success response is missing a text field', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
      await expect(
        client.parseProgram({ domain: 'ndsu.edu', subject: 'csci', knownCourseIds: [], rows: [] }),
      ).rejects.toMatchObject({ code: 'SERVER' });
    });
  });
});
