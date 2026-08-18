/**
 * Serverless relay: POST /api/parse-program { domain, subject, knownCourseIds, rows | html } ->
 * { text }.
 *
 * Stage 4 (E2, auto-detect)'s counterpart to parse-prereqs.ts — same shape (holds
 * ANTHROPIC_API_KEY server-side, returns the model's raw text unvalidated, real client-side
 * validation happens after via src/app/parsing/validate-program.ts), larger max_tokens since a
 * whole Program is a bigger completion than one prereq tree, and a tighter rate limit since this
 * only ever fires once per import (a human clicking "Try auto-detect"), not once per prereq batch.
 *
 * Two mutually-exclusive request shapes, matching program-prompt.ts's ProgramPromptInput union:
 * `rows` (the default/cheap path — extract-program.ts already turned the page into structured
 * rows) or `html` (the fallback catalog-import-store.ts/scripts/ingest-catalog.ts send when that
 * extractor found nothing — the raw, already-trimmed page HTML instead). Each is validated and
 * bounds-checked independently; the two pick a different system prompt + few-shot but share the
 * same caching shape and rate limit.
 */
import {
  buildProgramExampleBlock,
  buildProgramHtmlExampleBlock,
  buildProgramInputBlock,
  PROGRAM_SYSTEM_PROMPT,
  PROGRAM_SYSTEM_PROMPT_HTML,
  type ProgramPromptInput,
} from '../src/app/parsing/program-prompt';
import { MAX_HTML_CHARS } from '../src/app/ingestion/trim-html';
import { clientIp, jsonError, jsonOk, TokenBucket } from './_shared';

export const config = { runtime: 'edge' };

const MODEL = process.env['ANTHROPIC_MODEL'] ?? 'claude-sonnet-4-5';
const MAX_ROWS = 300;
// Budgeted per subject rather than a flat total: a multi-subject major (e.g. Computer Engineering
// cognate-ing in MATH/CHEM/PHYS/ECE alongside its own CSCI courses) can legitimately need well over
// a flat cap's worth of known ids. Subject is derived from each id's own prefix ("MATH 129" ->
// "MATH") rather than a separate field, since knownCourseIds is already namespaced that way and the
// caller (catalog-import-store.ts) doesn't track subject boundaries once ids are merged.
const MAX_KNOWN_IDS_PER_SUBJECT = 200;

// 3 requests/minute/IP — see TokenBucket's own caveat (best-effort, not distributed).
const bucket = new TokenBucket(3, 3 / 60_000);

function isValidPayload(body: unknown): body is ProgramPromptInput {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  const baseOk =
    typeof b['domain'] === 'string' &&
    typeof b['subject'] === 'string' &&
    Array.isArray(b['knownCourseIds']) &&
    b['knownCourseIds'].every((id) => typeof id === 'string');
  if (!baseOk) return false;

  const hasRows = 'rows' in b;
  const hasHtml = 'html' in b;
  if (hasRows === hasHtml) return false; // exactly one of the two must be present
  return hasRows ? Array.isArray(b['rows']) : typeof b['html'] === 'string';
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return jsonError(405, 'BAD_REQUEST', 'POST only');

  if (process.env['INGESTION_ENABLED'] === 'false') {
    return jsonError(503, 'SERVER', 'Catalog ingestion is temporarily disabled.');
  }

  const apiKey = process.env['ANTHROPIC_API_KEY'];
  if (!apiKey) return jsonError(500, 'SERVER', 'ANTHROPIC_API_KEY is not configured.');

  const ip = clientIp(req);
  if (!bucket.take(ip)) {
    const retryAfter = bucket.retryAfterSeconds(ip);
    return jsonError(429, 'RATE_LIMITED', 'Too many auto-detect requests — wait a moment and try again.', {
      'retry-after': String(retryAfter),
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, 'BAD_REQUEST', 'Body must be JSON.');
  }

  if (!isValidPayload(body)) {
    return jsonError(
      400,
      'BAD_REQUEST',
      'Body must be { domain, subject, knownCourseIds: string[], rows: [] } or { domain, subject, knownCourseIds: string[], html: string }.',
    );
  }
  if ('rows' in body) {
    if (body.rows.length === 0 || body.rows.length > MAX_ROWS) {
      return jsonError(400, 'BAD_REQUEST', `rows must be non-empty and at most ${MAX_ROWS} entries.`);
    }
  } else {
    if (body.html.length === 0 || body.html.length > MAX_HTML_CHARS) {
      return jsonError(400, 'BAD_REQUEST', `html must be non-empty and at most ${MAX_HTML_CHARS} characters.`);
    }
  }
  const subjectCount = new Set(body.knownCourseIds.map((id) => id.split(' ')[0])).size || 1;
  const maxKnownIds = subjectCount * MAX_KNOWN_IDS_PER_SUBJECT;
  if (body.knownCourseIds.length > maxKnownIds) {
    return jsonError(
      400,
      'BAD_REQUEST',
      `knownCourseIds must be at most ${MAX_KNOWN_IDS_PER_SUBJECT} entries per subject (${subjectCount} subject(s) detected, ${maxKnownIds} max).`,
    );
  }

  const isHtmlMode = 'html' in body;
  const system = isHtmlMode ? PROGRAM_SYSTEM_PROMPT_HTML : PROGRAM_SYSTEM_PROMPT;
  const exampleBlock = isHtmlMode ? buildProgramHtmlExampleBlock() : buildProgramExampleBlock();

  let upstream: Response;
  try {
    upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8192,
        // Same cache_control rationale as parse-prereqs.ts — the system prompt and the one
        // few-shot are static across every call. This endpoint fires once per import rather than
        // once per batch, so the payoff depends on another import landing within the 5-minute
        // cache TTL; either way it costs nothing extra when it doesn't hit. Rows-mode and
        // html-mode calls populate two separate cache entries (the cache key is content-derived),
        // nothing extra to wire up for that.
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: exampleBlock, cache_control: { type: 'ephemeral' } },
              { type: 'text', text: buildProgramInputBlock(body) },
            ],
          },
        ],
      }),
    });
  } catch {
    return jsonError(504, 'NETWORK', 'Could not reach Claude.');
  }

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    return jsonError(502, 'SERVER', `Claude returned ${upstream.status}: ${detail.slice(0, 200)}`);
  }

  const data = (await upstream.json()) as { content?: Array<{ type: string; text?: string }> };
  const textBlock = data.content?.find((block) => block.type === 'text');
  if (!textBlock?.text) return jsonError(502, 'SERVER', 'Claude response had no text block.');

  return jsonOk({ text: textBlock.text });
}
