/**
 * Serverless relay: POST /api/parse-prereqs { inputs: string[] } -> { text: string }.
 *
 * Holds ANTHROPIC_API_KEY server-side — never shipped to the browser (docs/05-architecture.md's
 * amended "browser never calls Anthropic directly" claim). Sends exactly the same batch prompt
 * scripts/parse-prereqs.ts sends offline (src/app/parsing/prereq-prompt.ts), so
 * src/app/ingestion/parse-runner.ts's retry/validation/fallback pipeline behaves identically
 * whether a school is parsed live through this relay or offline through the script. Returns the
 * model's raw text response unvalidated — validation (src/app/parsing/validate.ts) runs
 * client-side, the same module the offline script uses, so a bad parse is caught in one place.
 */
import { buildExamplesBlock, buildItemsBlock, SYSTEM_PROMPT } from '../src/app/parsing/prereq-prompt';
import { clientIp, jsonError, jsonOk, TokenBucket } from './_shared';

export const config = { runtime: 'edge' };

const MODEL = process.env['ANTHROPIC_MODEL'] ?? 'claude-sonnet-4-5';
const MAX_INPUTS = 25;
const MAX_INPUT_LENGTH = 400;

// 5 requests/minute/IP — see TokenBucket's own caveat (best-effort, not distributed).
const bucket = new TokenBucket(5, 5 / 60_000);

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
    return jsonError(429, 'RATE_LIMITED', 'Too many parse requests — wait a moment and try again.', {
      'retry-after': String(retryAfter),
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, 'BAD_REQUEST', 'Body must be JSON.');
  }

  const inputs = (body as { inputs?: unknown } | null)?.inputs;
  if (!Array.isArray(inputs) || inputs.length === 0 || !inputs.every((i) => typeof i === 'string')) {
    return jsonError(400, 'BAD_REQUEST', 'Body must be { inputs: string[] }.');
  }
  if (inputs.length > MAX_INPUTS) {
    return jsonError(400, 'BAD_REQUEST', `At most ${MAX_INPUTS} inputs per request.`);
  }
  if ((inputs as string[]).some((i) => i.length > MAX_INPUT_LENGTH)) {
    return jsonError(400, 'BAD_REQUEST', `Each input must be at most ${MAX_INPUT_LENGTH} characters.`);
  }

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
        max_tokens: 4096,
        // Both blocks below are static across every batch call (same system prompt, same
        // few-shot examples) — cache_control lets repeat batches within one import (and other
        // imports within the 5-minute cache TTL) read them at a fraction of input-token cost
        // instead of paying full price each time. Only the per-batch items block is uncached.
        system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: buildExamplesBlock(), cache_control: { type: 'ephemeral' } },
              { type: 'text', text: buildItemsBlock(inputs as string[]) },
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
