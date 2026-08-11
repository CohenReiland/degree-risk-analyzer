/**
 * Bounds a raw catalog page's HTML before it's sent to Claude as the Stage 4 (E2) raw-HTML
 * fallback (program-prompt.ts's PROGRAM_SYSTEM_PROMPT_HTML), used only when extract-program.ts's
 * deterministic row extractor finds nothing to work with. Strips the parts of the page that are
 * pure noise (script/style contents, comments) and collapses whitespace, then hard-truncates to
 * MAX_HTML_CHARS — the truncation is what actually bounds cost/tokens, the stripping is just noise
 * reduction on top of it.
 *
 * Deliberately does NOT strip <nav>/<header>/<footer> — unlike script/style, a real requirements
 * table can end up nested inside a mistagged wrapper on a page this app doesn't control, and losing
 * it silently would be worse than sending a bit of extra boilerplate. Same string-only philosophy
 * as extract-program.ts/extract-courses.ts (no DOM parser) so this runs identically in the browser,
 * under Vitest, and in the Vercel Edge runtime (api/parse-program.ts imports MAX_HTML_CHARS to
 * bounds-check a client-submitted `html` field server-side too).
 */

export const MAX_HTML_CHARS = 100_000;

const SCRIPT_OR_STYLE_RE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi;
const COMMENT_RE = /<!--[\s\S]*?-->/g;

export function trimHtmlForModel(html: string, maxChars: number = MAX_HTML_CHARS): string {
  const stripped = html.replace(SCRIPT_OR_STYLE_RE, ' ').replace(COMMENT_RE, ' ');
  const collapsed = stripped.replace(/\s+/g, ' ').trim();
  return collapsed.length > maxChars ? collapsed.slice(0, maxChars) : collapsed;
}
