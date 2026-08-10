/**
 * Stage 0 of catalog ingestion: turn a raw CourseLeaf course-description page into a flat list of
 * courses. String/regex based (no DOMParser) so this exact function runs unmodified in the browser,
 * under Vitest (jsdom), and in a plain Node script (scripts/ingest-catalog.ts) — see
 * docs/11-catalog-ingestion-spec.md.
 *
 * `prereqRaw`/`coreqRaw` are emitted with the "Prereq:"/"Coreq:" label stripped, matching the
 * convention already committed in src/assets/data/ndsu-csci-courses.json — required so the shared
 * sha256(raw)-keyed parse cache actually hits for courses this extractor re-derives.
 */

export type ExtractedCourseFlag = 'VARIABLE_CREDIT' | 'GRADUATE' | 'ADMIN' | 'CROSS_LISTED';

export interface ExtractedCourse {
  id: string;
  title: string;
  credits: number;
  prereqRaw: string | null;
  coreqRaw: string | null;
  aliases?: string[];
  creditsMax?: number;
  dualListing?: string;
  flags?: ExtractedCourseFlag[];
}

const COURSE_BLOCK_RE = /<div class="courseblock">([\s\S]*?)<\/div>/g;
const TITLE_BLOCK_RE = /<p class="courseblocktitle">([\s\S]*?)<\/p>/;
const DESC_BLOCK_RE = /<p class="courseblockdesc">([\s\S]*?)<\/p>/;

const TITLE_RE = /^([A-Z]{2,5})\s+(\d{3}[A-Z]?)\.\s+(.+?)\.\s+(\d+)(?:-(\d+))?\s+Credits?\.?$/;

const PREREQ_RE = /\bPrereq(?:uisite)?:\s*(.+?\.)(?:\s|$)/;
const COREQ_RE = /\bCoreq(?:uisite)?:\s*(.+?\.)(?:\s|$)/;
const CROSS_LISTED_RE = /\bCross-listed with\s+([^.]+)\./i;
const DUAL_LISTING_RE = /\bDual-listing:\s*([^.]+)\./i;

const ADMIN_TITLE_RE = /individual study|special topics|selected topics|independent study|seminar/i;

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "MIS 277 and TL 277" / "MIS 277, TL 277" -> ["MIS 277", "TL 277"] */
function splitCourseList(text: string): string[] {
  return text
    .split(/,|\band\b/i)
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter((part) => /^[A-Z]{2,5}\s+\d{3}[A-Z]?$/.test(part));
}

function extractOne(blockHtml: string): ExtractedCourse | null {
  const titleMatch = TITLE_BLOCK_RE.exec(blockHtml);
  const descMatch = DESC_BLOCK_RE.exec(blockHtml);
  if (!titleMatch) return null;

  const titleText = htmlToText(titleMatch[1]);
  const parsed = TITLE_RE.exec(titleText);
  if (!parsed) return null;

  const [, subject, number, title, creditsLow, creditsHigh] = parsed;
  const credits = Number(creditsLow);
  const creditsMax = creditsHigh ? Number(creditsHigh) : undefined;

  const descText = descMatch ? htmlToText(descMatch[1]) : '';

  const prereqMatch = PREREQ_RE.exec(descText);
  const coreqMatch = COREQ_RE.exec(descText);
  const crossListedMatch = CROSS_LISTED_RE.exec(descText);
  const dualListingMatch = DUAL_LISTING_RE.exec(descText);

  const aliases = crossListedMatch ? splitCourseList(crossListedMatch[1]) : undefined;
  const dualListing = dualListingMatch ? dualListingMatch[1].trim().replace(/\s+/g, ' ') : undefined;

  const flags: ExtractedCourseFlag[] = [];
  if (creditsMax !== undefined) flags.push('VARIABLE_CREDIT');
  if (Number(number) >= 600) flags.push('GRADUATE');
  if (ADMIN_TITLE_RE.test(title)) flags.push('ADMIN');
  if (aliases && aliases.length > 0) flags.push('CROSS_LISTED');

  return {
    id: `${subject} ${number}`,
    title,
    credits,
    prereqRaw: prereqMatch ? prereqMatch[1].trim() : null,
    coreqRaw: coreqMatch ? coreqMatch[1].trim() : null,
    ...(aliases && aliases.length > 0 ? { aliases } : {}),
    ...(creditsMax !== undefined ? { creditsMax } : {}),
    ...(dualListing ? { dualListing } : {}),
    ...(flags.length > 0 ? { flags } : {}),
  };
}

export function extractCoursesFromHtml(html: string): ExtractedCourse[] {
  const courses: ExtractedCourse[] = [];
  for (const match of html.matchAll(COURSE_BLOCK_RE)) {
    const course = extractOne(match[1]);
    if (course) courses.push(course);
  }
  return courses;
}
