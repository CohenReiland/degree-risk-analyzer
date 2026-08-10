/**
 * Merges one Stage-0 extracted course (extract-courses.ts) with its parsed prereq/coreq trees
 * (parse-runner.ts) into a real engine Course — the runtime-import mirror of
 * scripts/parse-prereqs.ts's toCourse(), adapted for ExtractedCourse's richer shape (it already
 * carries aliases/creditsMax/flags/dualListing, which the offline script's seed JSON doesn't).
 *
 * Term-offering data is not the parser's job here either (docs/10-offering-strategy.md) — every
 * imported course starts DEFAULT_ASSUMED/LOW, the same first-class, visible, correctable-in-the-
 * offering-editor assumption the built-in NDSU dataset uses for anything it doesn't know for real.
 */
import type { Course, CourseFlag, Offering } from '../engine/types';
import type { CachedParse } from './parse-runner';
import type { ExtractedCourse } from './extract-courses';

const DEFAULT_OFFERING: Offering = { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' };

export function extractedToCourse(extracted: ExtractedCourse, parsedByRaw: Map<string, CachedParse>): Course {
  const [subject, ...rest] = extracted.id.split(' ');
  const prereqResult = extracted.prereqRaw ? parsedByRaw.get(extracted.prereqRaw) : undefined;
  const coreqResult = extracted.coreqRaw ? parsedByRaw.get(extracted.coreqRaw) : undefined;

  const flags: CourseFlag[] = [...(extracted.flags ?? [])];
  for (const f of [...(prereqResult?.flags ?? []), ...(coreqResult?.flags ?? [])]) {
    if (!flags.includes(f)) flags.push(f);
  }

  return {
    id: extracted.id,
    subject,
    number: rest.join(' '),
    title: extracted.title,
    credits: extracted.credits,
    creditsMax: extracted.creditsMax,
    prereq: prereqResult?.tree ?? null,
    coreq: coreqResult?.tree ?? null,
    prereqRaw: extracted.prereqRaw,
    coreqRaw: extracted.coreqRaw,
    offering: DEFAULT_OFFERING,
    flags,
    aliases: extracted.aliases,
  };
}
