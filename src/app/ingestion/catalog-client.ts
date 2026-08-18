/**
 * Browser-side client for the two serverless relays (api/fetch-catalog.ts, api/parse-prereqs.ts).
 * Plain fetch, typed errors matching the relays' own { code, detail } error shape (api/_shared.ts)
 * so catalog-import-store.ts can render one honest message per failure mode instead of a generic
 * "something went wrong."
 */
import { Service } from '@angular/core';

import type { ProgramPromptInput } from '../parsing/program-prompt';

export type CatalogClientErrorCode = 'NETWORK' | 'BLOCKED_URL' | 'RATE_LIMITED' | 'SERVER';

export class CatalogClientError extends Error {
  constructor(
    readonly code: CatalogClientErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CatalogClientError';
  }
}

const KNOWN_CODES: readonly CatalogClientErrorCode[] = ['NETWORK', 'BLOCKED_URL', 'RATE_LIMITED', 'SERVER'];

function isKnownCode(value: unknown): value is CatalogClientErrorCode {
  return typeof value === 'string' && (KNOWN_CODES as readonly string[]).includes(value);
}

@Service()
export class CatalogClient {
  /** GET /api/fetch-catalog?url=... -> the raw catalog page HTML as text. */
  async fetchCatalogHtml(url: string): Promise<string> {
    const res = await this.safeFetch(`/api/fetch-catalog?url=${encodeURIComponent(url)}`);
    return res.text();
  }

  /** POST /api/parse-prereqs { inputs } -> Claude's raw text response (unvalidated — the caller
   *  runs it through src/app/ingestion/parse-runner.ts, same as the offline script does). */
  async parsePrereqs(inputs: string[]): Promise<string> {
    const res = await this.safeFetch('/api/parse-prereqs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ inputs }),
    });
    const data = (await res.json()) as { text?: string };
    if (typeof data.text !== 'string') {
      throw new CatalogClientError('SERVER', 'Relay response was missing its text field.');
    }
    return data.text;
  }

  /** POST /api/parse-program { domain, subject, knownCourseIds, rows } -> Claude's raw text
   *  response (unvalidated — the caller runs it through parsing/validate-program.ts). */
  async parseProgram(payload: ProgramPromptInput): Promise<string> {
    const res = await this.safeFetch('/api/parse-program', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { text?: string };
    if (typeof data.text !== 'string') {
      throw new CatalogClientError('SERVER', 'Relay response was missing its text field.');
    }
    return data.text;
  }

  // Requirements-first discovery can legitimately need many more parse-prereqs batches than the
  // relay's per-minute budget allows in one burst (a degree with several cognate subjects — see
  // catalog-import-store.ts's discoverAndImportSubjects, which calls parsePrereqs once per subject,
  // sequentially, against the same shared per-IP bucket). Rather than the whole subject failing the
  // instant the bucket runs dry, honor the relay's Retry-After hint and wait it out — a slower
  // import beats one that silently degrades to "add every subject by hand." Bounded so a genuinely
  // dead server still fails within a few minutes instead of hanging forever.
  private readonly maxRateLimitRetries = 10;

  private async safeFetch(url: string, init?: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, init);
      } catch {
        throw new CatalogClientError('NETWORK', 'Could not reach the server.');
      }
      if (res.ok) return res;

      if (res.status === 429 && attempt < this.maxRateLimitRetries) {
        const hinted = Number(res.headers.get('retry-after'));
        const waitSeconds = Number.isFinite(hinted) && hinted > 0 ? hinted : 5;
        await this.delay(waitSeconds * 1000);
        continue;
      }

      let code: CatalogClientErrorCode = 'SERVER';
      let detail = '';
      try {
        const body = (await res.json()) as { code?: unknown; detail?: unknown };
        if (isKnownCode(body.code)) code = body.code;
        if (typeof body.detail === 'string') detail = body.detail;
      } catch {
        // Non-JSON error body — fall through with a generic SERVER code.
      }
      throw new CatalogClientError(code, detail || `Request failed (${res.status}).`);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
