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

// CourseLeaf schools vary in which extra CSS classes they append to these elements (e.g. NDSU
// emits bare class="courseblockdesc", Colorado Mesa emits class="courseblockdesc noindent") — the
// trailing (?:\s[^"]*)? tolerates any of those without also matching an unrelated class that merely
// starts with the same prefix (courseblockdesc vs. courseblockextra), since a real extra class is
// always separated by a space.
const COURSE_BLOCK_RE = /<div class="courseblock(?:\s[^"]*)?">([\s\S]*?)<\/div>/g;
const TITLE_BLOCK_RE = /<p class="courseblocktitle(?:\s[^"]*)?">([\s\S]*?)<\/p>/;
const DESC_BLOCK_RE = /<p class="courseblockdesc(?:\s[^"]*)?">([\s\S]*?)<\/p>/;
// Metadata CourseLeaf sometimes renders as sibling paragraphs after courseblockdesc instead of
// inline within it (Colorado Mesa's "Prerequisites:"/"Terms Typically Offered:" lines each get
// their own <p class="courseblockextra">) — scanned in extractOne() and appended to the
// description text before running PREREQ_RE etc., so both layouts feed the same detection logic.
const EXTRA_BLOCK_RE = /<p class="courseblockextra(?:\s[^"]*)?">([\s\S]*?)<\/p>/g;

// Title line format also varies: NDSU's is period-delimited ("CSCI 105. Title. 3 Credits."),
// Colorado Mesa's has no periods at all ("CSCI 100 Title 3 Credits") — the periods after the course
// number and the title are made optional to cover both; the non-greedy title group still resolves
// unambiguously since the digits-then-unit-word anchor at the end only matches once. Utah Tech uses
// the same period-delimited shape but "Hour(s)" as its unit word instead of "Credit(s)" ("NURS 1001.
// FYE: Nursing. 1 Hour."), and Sacramento State uses "Unit(s)" ("EEE 64. Introduction to Logic
// Design. 4 Units") — real CourseLeaf credit-unit conventions, not typos. Course numbers aren't
// always 3-4 digits either — Sacramento State's are 2 ("EEE 64").
const TITLE_RE = /^([A-Z]{2,5})\s+(\d{1,4}[A-Z]?)\.?\s+(.+?)\.?\s+(\d+)(?:-(\d+))?\s+(?:Credits?|Hours?|Units?)\.?$/;
// A third real shape (University of Idaho): credits parenthesized and lowercase at the end
// ("CS 1120 Computer Science I (4 credits)"), sometimes with a repeatability flag right after the
// course number ("CS 2040 (s) Special Topics (1-16 credits, max 99)") and a trailing note inside the
// parens. Tried only when TITLE_RE doesn't match, so it can't misfire against the period-delimited
// or no-period formats above.
const TITLE_RE_PARENS =
  /^([A-Z]{2,5})\s+(\d{1,4}[A-Z]?)\s+(?:\([a-z]\)\s+)?(.+?)\s+\((\d+)(?:-(\d+))?\s+credits?(?:,.*)?\)$/i;
// A fourth real shape (Oklahoma State): the course code is its own link inside the title paragraph
// ("<a ...>CS 1003</a> Computer Proficiency"), and — unlike every other shape found so far — the
// title line carries no credit figure at all; credits instead live in a separate "Credit hours: N"
// courseblockextra paragraph (CREDIT_HOURS_RE below), the same paragraph-per-metadata-field layout
// this template uses for Prereqs/Contact hours/Levels/etc. Tried only when both credit-bearing title
// shapes above fail to match, since it has no distinguishing anchor of its own (no "Credits" word, no
// parens) — false-positiving here would just mean a course lands without credits, caught below by
// the extraText fallback finding nothing either and the course being dropped.
const TITLE_RE_NO_CREDITS = /^([A-Z]{2,5})\s+(\d{1,4}[A-Z]?)\s+(.+)$/;
const CREDIT_HOURS_RE = /Credit hours:\s*(\d+)(?:-(\d+))?/i;

// Sacramento State labels these "Prerequisite(s):"/"Corequisite(s):" (literal parens around the
// plural), not "Prerequisites:" — the (?:\(s\))? tolerates that alongside the plain "s?" plural.
const PREREQ_RE = /\bPrereq(?:uisite)?(?:\(s\))?s?:\s*(.+?\.)(?:\s|$)/;
const COREQ_RE = /\bCoreq(?:uisite)?(?:\(s\))?s?:\s*(.+?\.)(?:\s|$)/;
// Fallback for when a school's own Prereq/Coreq courseblockextra paragraph has no terminating
// period at all (Sacramento State: "Prerequisite(s): CSC 15 or CSC 25 or ENGR 50", full stop, no
// period) — PREREQ_RE/COREQ_RE above need a period to know where the clause ends when scanning the
// full joined desc+extra text, and without one they'd either fail to match or run on into whatever
// paragraph happens to follow. Tried only per-paragraph, after the primary attempt against the
// joined text comes up empty, so a real period-terminated match elsewhere is never overridden — a
// single isolated paragraph has an unambiguous end (the paragraph boundary itself) even with no
// period, so this can safely capture to the end of the string instead of requiring one.
const PREREQ_RE_PARAGRAPH = /^Prereq(?:uisite)?(?:\(s\))?s?:\s*(.+)$/;
const COREQ_RE_PARAGRAPH = /^Coreq(?:uisite)?(?:\(s\))?s?:\s*(.+)$/;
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
    .filter((part) => /^[A-Z]{2,5}\s+\d{1,4}[A-Z]?$/.test(part));
}

function firstMatch(paragraphs: string[], re: RegExp): RegExpExecArray | null {
  for (const p of paragraphs) {
    const m = re.exec(p);
    if (m) return m;
  }
  return null;
}

function extractOne(blockHtml: string): ExtractedCourse | null {
  const titleMatch = TITLE_BLOCK_RE.exec(blockHtml);
  const descMatch = DESC_BLOCK_RE.exec(blockHtml);
  if (!titleMatch) return null;

  const titleText = htmlToText(titleMatch[1]);
  const parsed = TITLE_RE.exec(titleText) ?? TITLE_RE_PARENS.exec(titleText) ?? TITLE_RE_NO_CREDITS.exec(titleText);
  if (!parsed) return null;

  const [, subject, number, title, titleCreditsLow, titleCreditsHigh] = parsed;

  const extraParagraphs = [...blockHtml.matchAll(EXTRA_BLOCK_RE)].map((m) => htmlToText(m[1]));
  const extraText = extraParagraphs.join(' ');
  const descText = [descMatch ? htmlToText(descMatch[1]) : '', extraText].filter(Boolean).join(' ');

  let credits: number;
  let creditsMax: number | undefined;
  if (titleCreditsLow !== undefined) {
    credits = Number(titleCreditsLow);
    creditsMax = titleCreditsHigh ? Number(titleCreditsHigh) : undefined;
  } else {
    // TITLE_RE_NO_CREDITS matched — its title line carries no credit figure, so look for the
    // "Credit hours: N" courseblockextra paragraph instead. If even that isn't there, this wasn't a
    // real, complete course block; drop it rather than emit a course with a fabricated credit count.
    const creditHoursMatch = CREDIT_HOURS_RE.exec(extraText);
    if (!creditHoursMatch) return null;
    credits = Number(creditHoursMatch[1]);
    creditsMax = creditHoursMatch[2] ? Number(creditHoursMatch[2]) : undefined;
  }

  const prereqMatch =
    PREREQ_RE.exec(descText) ?? firstMatch(extraParagraphs, PREREQ_RE_PARAGRAPH);
  const coreqMatch = COREQ_RE.exec(descText) ?? firstMatch(extraParagraphs, COREQ_RE_PARAGRAPH);
  const crossListedMatch = CROSS_LISTED_RE.exec(descText);
  const dualListingMatch = DUAL_LISTING_RE.exec(descText);

  const aliases = crossListedMatch ? splitCourseList(crossListedMatch[1]) : undefined;
  const dualListing = dualListingMatch ? dualListingMatch[1].trim().replace(/\s+/g, ' ') : undefined;

  const flags: ExtractedCourseFlag[] = [];
  if (creditsMax !== undefined) flags.push('VARIABLE_CREDIT');
  // The 600+ "graduate-level" convention is NDSU's own 3-digit numbering scheme, not a CourseLeaf
  // universal — a school with 4-digit numbers (e.g. Idaho's CS 1112) would otherwise have every
  // course misflagged GRADUATE, which scheduler.ts's elective-filler selection then excludes
  // wholesale. Only apply the heuristic to the numbering scheme it was actually calibrated against.
  if (number.length === 3 && Number(number) >= 600) flags.push('GRADUATE');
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
