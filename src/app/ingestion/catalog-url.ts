/**
 * Client-side recognition of a CourseLeaf course-description URL, e.g.
 * https://catalog.ndsu.edu/course-catalog/descriptions/csci/ — UX only (fast rejection with a
 * helpful message before spending a round trip). The server independently re-validates
 * (api/fetch-catalog.ts) since this check is trivially bypassable from the network tab.
 */

const CATALOG_URL_RE =
  /^https:\/\/catalog\.([a-z0-9-]+\.[a-z0-9.-]+)\/course-catalog\/descriptions\/([a-z0-9-]+)\/?$/i;

export type CatalogUrlResult =
  | { ok: true; domain: string; subject: string }
  | { ok: false; reason: 'EMPTY' | 'NOT_HTTPS' | 'SHAPE_MISMATCH' };

export function recognizeCatalogUrl(input: string): CatalogUrlResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: 'EMPTY' };
  if (!/^https:\/\//i.test(trimmed)) return { ok: false, reason: 'NOT_HTTPS' };

  const match = CATALOG_URL_RE.exec(trimmed);
  if (!match) return { ok: false, reason: 'SHAPE_MISMATCH' };

  return { ok: true, domain: match[1].toLowerCase(), subject: match[2].toLowerCase() };
}

/**
 * Host-only recognition — any path under a catalog.<domain> subdomain, not just the
 * course-description shape above. api/fetch-catalog.ts is a shared relay for two different kinds
 * of page (the course-description URL, checked strictly by recognizeCatalogUrl for its own UX
 * message; and the degree-requirements/curriculum URL, which has no fixed path shape — CourseLeaf
 * schools structure that page differently), so the relay's own SSRF/host gate can't require the
 * course-description path without also blocking every legitimate requirements-page URL, NDSU's own
 * included.
 */
const CATALOG_HOST_RE = /^https:\/\/catalog\.([a-z0-9-]+\.[a-z0-9.-]+)\//i;

export type CatalogHostResult = { ok: true; domain: string } | { ok: false; reason: 'EMPTY' | 'NOT_HTTPS' | 'SHAPE_MISMATCH' };

export function recognizeCatalogHost(input: string): CatalogHostResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: 'EMPTY' };
  if (!/^https:\/\//i.test(trimmed)) return { ok: false, reason: 'NOT_HTTPS' };

  const match = CATALOG_HOST_RE.exec(trimmed);
  if (!match) return { ok: false, reason: 'SHAPE_MISMATCH' };

  return { ok: true, domain: match[1].toLowerCase() };
}
