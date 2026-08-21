/**
 * Requirements-first subject discovery: given a degree-requirements page (parsed as structured
 * rows, or — when the page doesn't fit CourseLeaf's expected table shape — its raw HTML), figure
 * out which course subjects (e.g. "MATH", "STAT") the degree references so those subjects' own
 * course-description pages can be auto-fetched *before* asking Claude to structure a `Program`.
 * Pure, deterministic, no network, no LLM — matches extract-courses.ts/extract-program.ts's
 * philosophy, and is reusable from both CatalogImportStore and scripts/ingest-catalog.ts.
 */
import type { ExtractedRequirementRow } from './extract-program';
import { stripTags } from './extract-program';

function subjectOf(courseId: string): string | null {
  // 2 to 4 digits — some schools number courses "CS 1120" (Idaho, 4 digits) or "EEE 64" (Sacramento
  // State, 2 digits), not just NDSU's own 3-digit "CSCI 160".
  const match = /^([A-Z]{2,5})\s+\d{1,4}[A-Z]?$/.exec(courseId.trim());
  return match ? match[1] : null;
}

function dedupeOrdered(subjects: Iterable<string>): string[] {
  return [...new Set(subjects)];
}

/**
 * The common, cheap path: every COURSE row's `options` (`extract-program.ts`) already carries real,
 * deterministically-extracted course ids — no LLM call needed to know which subjects they belong to.
 */
export function subjectsFromRows(rows: ExtractedRequirementRow[]): string[] {
  const ids = rows.flatMap((row) => row.options?.flat() ?? []);
  const subjects = ids.map(subjectOf).filter((s): s is string => s !== null);
  return dedupeOrdered(subjects);
}

/**
 * Fallback path, used only when `extractProgramRowsFromHtml` finds zero rows (the page doesn't
 * match CourseLeaf's `table.sc_courselist` shape). Looser than `subjectsFromRows` by necessity —
 * there's no structured row data to key off, just raw page text — so this is best-effort: a false
 * positive just means an extra subject page gets fetched and likely comes back empty (soft-skipped
 * by the caller), a false negative just falls through to the existing manual "add another subject"
 * safety net.
 */
export function subjectsFromHtml(html: string): string[] {
  const text = stripTags(html);
  const codeRe = /\b([A-Z]{2,5})\s+(\d{1,4}[A-Z]?)\b/g;
  const subjects: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = codeRe.exec(text))) subjects.push(match[1]);
  return dedupeOrdered(subjects);
}
