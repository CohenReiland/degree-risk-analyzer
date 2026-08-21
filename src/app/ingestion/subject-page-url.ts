/**
 * Real CourseLeaf schools use different URL path conventions for a subject's course-description
 * page — NDSU's own "course-catalog/descriptions", the more common "course-descriptions", the
 * equally common bare "courses", and Sacramento State's "courses-a-z" (found during multi-school
 * ingestion validation — see scripts/ingest-catalog.ts's domainAndSubjectFromUrl doc comment for
 * the same four shapes, used there to *parse* an explicit URL rather than *guess* one).
 * Requirements-first subject discovery has to guess, since it never receives an explicit
 * subject-page URL from the user — this returns every shape to try, most-common-first, so callers
 * can stop at the first one that resolves. Shared between CatalogImportStore (browser) and
 * scripts/ingest-catalog.ts (Node) so a discovered subject resolves the same way in both.
 */
export function subjectPageUrls(domain: string, subject: string): string[] {
  return [
    `https://catalog.${domain}/course-descriptions/${subject}/`,
    `https://catalog.${domain}/courses/${subject}/`,
    `https://catalog.${domain}/course-catalog/descriptions/${subject}/`,
    `https://catalog.${domain}/courses-a-z/${subject}/`,
  ];
}
