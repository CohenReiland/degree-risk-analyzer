/**
 * Shared helpers for the two serverless relay functions (fetch-catalog.ts, parse-prereqs.ts).
 * Underscore-prefixed so Vercel's file-system router (every other file under api/ becomes a
 * route) skips this one — see https://vercel.com/docs/functions naming rules.
 *
 * Both relays are plain Web Request/Response + fetch, no Node-specific APIs, so they run the same
 * way under Vercel's Edge runtime and under scripts/dev-api.ts's local Node http adapter.
 */

export type RelayErrorCode = 'BLOCKED_URL' | 'NETWORK' | 'SERVER' | 'RATE_LIMITED' | 'BAD_REQUEST';

export function jsonError(status: number, code: RelayErrorCode, detail?: string, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify({ code, detail }), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  });
}

export function jsonOk(body: unknown, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  });
}

export function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'unknown';
}

/**
 * Best-effort per-IP token bucket. In-memory only, scoped to one warm function instance — this
 * is NOT a distributed limit across serverless instances/regions (no backend/DB per CLAUDE.md's
 * "no backend" decision), so under real multi-instance load it's a soft throttle rather than a
 * hard guarantee. Good enough to blunt an accidental retry loop or a single abusive client; the
 * real spend guard is INGESTION_ENABLED plus a dashboard-configured Anthropic spend limit.
 */
export class TokenBucket {
  private readonly buckets = new Map<string, { tokens: number; last: number }>();

  constructor(
    private readonly capacity: number,
    private readonly refillPerMs: number,
  ) {}

  take(key: string): boolean {
    const now = Date.now();
    const bucket = this.buckets.get(key) ?? { tokens: this.capacity, last: now };
    const elapsed = now - bucket.last;
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsed * this.refillPerMs);
    bucket.last = now;

    if (bucket.tokens < 1) {
      this.buckets.set(key, bucket);
      return false;
    }
    bucket.tokens -= 1;
    this.buckets.set(key, bucket);
    return true;
  }

  /** How many seconds until `key` next has a token available, for a Retry-After header on the 429
   *  this bucket just caused — lets a well-behaved client (CatalogClient) pace itself to the
   *  server's actual capacity instead of hardcoding a guess that has to be kept in sync with
   *  whatever capacity/refillPerMs this bucket was constructed with. */
  retryAfterSeconds(key: string): number {
    const now = Date.now();
    const bucket = this.buckets.get(key) ?? { tokens: this.capacity, last: now };
    const elapsed = now - bucket.last;
    const tokens = Math.min(this.capacity, bucket.tokens + elapsed * this.refillPerMs);
    if (tokens >= 1) return 0;
    return Math.max(1, Math.ceil((1 - tokens) / this.refillPerMs / 1000));
  }
}
