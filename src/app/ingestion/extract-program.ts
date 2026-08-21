/**
 * Stage 4 (E2, auto-detect): deterministic pre-extraction of a CourseLeaf curriculum page's
 * requirement rows, ahead of handing them to Claude (parsing/program-prompt.ts) to structure into
 * a real Program. This is the curriculum-page counterpart to extract-courses.ts's course-
 * description-page extractor, and follows the same philosophy: dumb, regex/string-based,
 * deterministic extraction that runs identically in the browser, under Vitest, and in a plain
 * Node script — the *interpretation* (which rows are a track, what the program's minTotalCredits
 * should be, etc.) is deliberately left to the LLM step and the human review screen, not decided
 * here.
 *
 * Targets `table.sc_courselist`, the row/column markup CourseLeaf's shared curriculum-publishing
 * template emits — verified against NDSU's live Computer Science B.S. page (see
 * testing/courseleaf-program-sample.ts for the exact captured markup this was built against):
 *   - tr.areaheader        -> a section/track heading, not itself a requirement
 *   - tr.orclass            -> an alternative to the immediately preceding COURSE row (an OR
 *                              bundle); one row can itself bundle multiple AND-joined courses
 *                              ("CSCI 227 & CSCI 228" as a single option)
 *   - tr.listsum            -> a subtotal footer, not a requirement
 *   - plain tr w/ a course code link -> a required course
 *   - plain tr w/ only a courselistcomment + hourscol figure, no course code -> a bucketed
 *     elective category (the gen-ed table's "Category C: Communication, 12 credits" rows)
 * sc_courselist/codecol/hourscol/orclass/areaheader/listsum/bubblelink are CourseLeaf's own
 * vendor classes (bubblelink in particular backs their own tooltip JS), not an NDSU customization,
 * so this shape is expected to generalize — but only NDSU was directly verified in this pass
 * (network access to other CourseLeaf catalogs was unavailable in this environment). That's
 * exactly why Stage 4's auto-parser is gated behind "Try auto-detect" with a mandatory review
 * screen and a fallback to the manual requirement picker on anything that doesn't look right,
 * rather than trusted blindly like Stage 0's course extractor is.
 */

export interface ExtractedDegreeMeta {
  degreeType: string | null;
  minTotalCredits: number | null;
}

export type RequirementRowKind = 'HEADER' | 'COURSE' | 'CATEGORY' | 'SUBTOTAL';

export interface ExtractedRequirementRow {
  kind: RequirementRowKind;
  text: string;
  /** COURSE rows only: one or more alternatives; each alternative is an AND-bundle of course ids
   *  ("CSCI 160" -> [["CSCI 160"]]; "CSCI 160 or CSCI 227 & CSCI 228" -> [["CSCI 160"], ["CSCI
   *  227", "CSCI 228"]]). */
  options?: string[][];
  credits?: number | null;
}

const TABLE_RE = /<table[^>]*class="[^"]*\bsc_courselist\b[^"]*"[^>]*>([\s\S]*?)<\/table>/gi;
const ROW_RE = /<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi;
const CLASS_RE = /class="([^"]*)"/;
// The gap between subject and number varies by site (and even by page on the same site): some
// serve the literal "&nbsp;" entity text, others serve an already-decoded U+00A0 byte. \s matches
// U+00A0 per the ECMAScript WhiteSpace production, so the alternation covers both without a
// separate decode step. Verified against a real, live CourseLeaf curriculum page that only ever
// emits the raw byte (NDSU's Computer Engineering major) — the entity-only version of this regex
// matched zero course codes on that page.
// Course numbers aren't always 3 digits — University of Idaho's curriculum pages use 4-digit
// numbers ("CS 1120"), and Sacramento State's use 2-digit numbers ("EEE 64"), both found during
// multi-school requirements-first validation; a narrower digit count matched zero rows on those
// schools' pages (extractProgramRowsFromHtml silently returning empty, same failure mode as an
// unsupported table shape). Matches extract-courses.ts's TITLE_RE_PARENS, which already tolerates
// the same digit-count range for course-description pages.
const CODE_RE = /class="bubblelink code"[^>]*>([A-Z]{2,5})(?:&nbsp;|\s)+(\d{1,4}[A-Z]?)</gi;
const HOURS_RE = /class="hourscol"[^>]*>([^<]*)</i;
const COMMENT_RE = /class="courselistcomment[^"]*"[^>]*>([^<]*)</i;
const PRE_RE = /<pre>([\s\S]*?)<\/pre>/gi;
const DEGREE_TYPE_RE = /Degree Type:\s*([^\n<]+)/i;
const MIN_CREDITS_RE = /Minimum Credits Required:\s*(\d+)/i;

/** Exported for discover-subjects.ts's raw-HTML fallback, which needs the same tag/entity
 *  stripping to scan free-form page text for course-code-shaped tokens. */
export function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCourseCodes(rowHtml: string): string[] {
  const codes: string[] = [];
  const re = new RegExp(CODE_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(rowHtml))) codes.push(`${m[1]} ${m[2]}`);
  return codes;
}

function parseCredits(rowHtml: string): number | null {
  const hoursText = HOURS_RE.exec(rowHtml)?.[1]?.trim() ?? '';
  const m = /\d+/.exec(hoursText);
  return m ? parseInt(m[0], 10) : null;
}

export function extractProgramRowsFromHtml(html: string): ExtractedRequirementRow[] {
  const rows: ExtractedRequirementRow[] = [];
  const tableRe = new RegExp(TABLE_RE.source, 'gi');
  let tableMatch: RegExpExecArray | null;

  while ((tableMatch = tableRe.exec(html))) {
    const rowRe = new RegExp(ROW_RE.source, 'gi');
    let rowMatch: RegExpExecArray | null;
    let currentCourseRow: ExtractedRequirementRow | null = null;

    while ((rowMatch = rowRe.exec(tableMatch[1]))) {
      const [, attrs, body] = rowMatch;
      const classAttr = CLASS_RE.exec(attrs)?.[1] ?? '';

      if (classAttr.includes('listsum')) {
        rows.push({ kind: 'SUBTOTAL', text: stripTags(body), credits: parseCredits(body) });
        currentCourseRow = null;
        continue;
      }

      if (classAttr.includes('areaheader')) {
        rows.push({ kind: 'HEADER', text: stripTags(body) });
        currentCourseRow = null;
        continue;
      }

      const codes = parseCourseCodes(body);

      if (classAttr.includes('orclass')) {
        if (codes.length > 0 && currentCourseRow?.options) {
          currentCourseRow.options.push(codes);
        }
        continue;
      }

      if (codes.length > 0) {
        currentCourseRow = { kind: 'COURSE', text: stripTags(body), options: [codes], credits: parseCredits(body) };
        rows.push(currentCourseRow);
        continue;
      }

      currentCourseRow = null;
      const comment = COMMENT_RE.exec(body)?.[1]?.trim();
      const credits = parseCredits(body);
      // A CATEGORY row with an hourscol of literally "0" is a footnote/overlap note (found on
      // Oklahoma State's CS requirements page: "Courses designated (Q), (H), (N), (S), (D), (G),
      // or (F)", crediting courses already counted elsewhere), not a real schedulable requirement —
      // passing it through produced a Program-schema-invalid CREDIT_BUCKET (validate-program.ts
      // requires credits > 0), tanking auto-detect for the whole page over one footnote row.
      if (comment && credits !== null && credits > 0) {
        rows.push({ kind: 'CATEGORY', text: comment, credits });
      }
    }
  }

  return rows;
}

/**
 * Pulls the page's own "Degree Type: X / Minimum Credits Required: N" block when present — a
 * standard CourseLeaf program-header block (verified against several live NDSU curriculum pages:
 * Computer Engineering, Computer Science B.S., Data Science), rendered as a single
 * `<pre><strong>...</strong></pre>` outside any `sc_courselist` table. This is the authoritative
 * total-credits figure for the degree; summing the page's per-table SUBTOTAL rows instead (the
 * only fallback when this block is absent) overcounts whenever a course satisfies both a gen-ed
 * category and a major requirement, since CourseLeaf tables don't dedupe across each other.
 * Scans every `<pre>` block for one containing "Minimum Credits Required" rather than assuming
 * it's the first `<pre>` on the page, since an unrelated `<pre>` (e.g. in program notes) could
 * otherwise be picked up instead.
 */
export function extractDegreeMetaFromHtml(html: string): ExtractedDegreeMeta {
  const preRe = new RegExp(PRE_RE.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = preRe.exec(html))) {
    const block = match[1];
    if (!MIN_CREDITS_RE.test(block)) continue;
    const degreeType = DEGREE_TYPE_RE.exec(block)?.[1]?.trim() ?? null;
    const creditsText = MIN_CREDITS_RE.exec(block)?.[1];
    return { degreeType, minTotalCredits: creditsText ? parseInt(creditsText, 10) : null };
  }
  return { degreeType: null, minTotalCredits: null };
}
