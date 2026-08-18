/**
 * Serverless relay: GET /api/fetch-catalog?url=<CourseLeaf course-description page> -> raw HTML.
 *
 * Exists only because the browser can't fetch a third-party catalog page cross-origin (no CORS
 * header on catalog.*.edu). Holds no secret — this is a CORS proxy, not an LLM relay (that's
 * parse-prereqs.ts). Re-validates the URL server-side (correction #1 in the ingestion plan: the
 * client-side src/app/ingestion/catalog-url.ts check is UX only, trivially bypassable from the
 * network tab) and adds an SSRF guard the client can't meaningfully enforce at all.
 */
import { recognizeCatalogHost } from '../src/app/ingestion/catalog-url';
import { concatChunks, jsonError } from './_shared';

export const config = { runtime: 'edge' };

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 4 * 1024 * 1024;
const CACHE_CONTROL = 'public, max-age=86400';

const LOCALHOST_RE = /(^|\.)localhost$/i;
const RESERVED_TLD_RE = /\.(local|internal|test|invalid|example)$/i;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Hostname-shape SSRF guard — no DNS resolution available in the Edge runtime, so this rejects
 *  the obvious loopback/private-use spellings rather than resolving and checking the real IP. */
function isBlockedDomain(domain: string): boolean {
  return LOCALHOST_RE.test(domain) || RESERVED_TLD_RE.test(domain) || IPV4_RE.test(domain) || domain.includes(':');
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return jsonError(405, 'BAD_REQUEST', 'GET only');

  const target = new URL(req.url).searchParams.get('url');
  if (!target) return jsonError(400, 'BAD_REQUEST', 'Missing ?url=');

  // Host-only check, not the stricter course-description shape — this relay serves both the
  // course-description URL and the degree-requirements/curriculum URL, which has no fixed shape.
  const recognized = recognizeCatalogHost(target);
  if (!recognized.ok) return jsonError(400, 'BLOCKED_URL', recognized.reason);
  if (isBlockedDomain(recognized.domain)) return jsonError(400, 'BLOCKED_URL', 'PRIVATE_HOST');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'CriticalPathCatalogBot/1.0' },
    });
  } catch {
    clearTimeout(timeout);
    return jsonError(504, 'NETWORK', 'Could not reach the catalog page.');
  }
  clearTimeout(timeout);

  if (!upstream.ok) return jsonError(502, 'SERVER', `Upstream returned ${upstream.status}`);

  const reader = upstream.body?.getReader();
  if (!reader) return jsonError(502, 'SERVER', 'Upstream response had no body.');

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      return jsonError(413, 'SERVER', 'Catalog page exceeded the size limit.');
    }
    chunks.push(value);
  }

  const html = new TextDecoder('utf-8').decode(concatChunks(chunks, total));

  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': CACHE_CONTROL },
  });
}
