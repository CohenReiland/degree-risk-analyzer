/**
 * Stage 4 (E2, auto-detect) system prompts: turn a curriculum page into a full Program object.
 * Mirrors prereq-prompt.ts's shape (system prompt + one real few-shot + a batch-message builder)
 * but there's only ever one "item" per call here (one curriculum page), not a batch of course
 * strings — the schema is bigger (Program/Requirement/Track/ProgramRule/CoursePool from
 * engine/types.ts) so it gets the whole call to itself.
 *
 * Two input modes, sharing one output contract (PROGRAM_OUTPUT_SCHEMA/PROGRAM_UNIVERSAL_RULES
 * below, factored out so the two prompts can't drift on what a valid Program looks like):
 *  - rows mode (the default/cheap path): extract-program.ts has already deterministically pulled
 *    requirement rows out of the page's HTML tables; PROGRAM_SYSTEM_PROMPT just asks the model to
 *    structure those rows. The one few-shot is NDSU's own major-requirements table
 *    (testing/courseleaf-program-sample.ts's COURSELEAF_MAJOR_TABLE_HTML, run through
 *    extractProgramRowsFromHtml) mapped to a hand-verified partial Program — real rows, real
 *    output, not an invented example.
 *  - html mode (the fallback, only used when extract-program.ts finds zero rows): the model gets
 *    the page's raw HTML directly and has to find the requirements itself — PROGRAM_SYSTEM_PROMPT_
 *    HTML asks for that instead. Its few-shot is a hand-written HTML snippet (not fixture-imported
 *    — this file is bundled into the api/parse-program.ts Edge function, so it must not pull in
 *    src/app/ingestion/testing/*) describing the same course set as the rows-mode example, so it
 *    can reuse the same FEW_SHOT_OUTPUT.
 */
import type { ExtractedRequirementRow } from '../ingestion/extract-program';

const PROGRAM_OUTPUT_SCHEMA = `Produce exactly one JSON object (no prose, no markdown fences) shaped:
{
  "id": string,               // slug, e.g. "ndsu-cs-bs" — reuse the suggested id you're given
  "institution": string,
  "name": string,              // the program name, e.g. "Computer Science Major (B.S.)"
  "catalogYear": string,       // e.g. "2025-2026" — your best guess if not stated
  "degreeType": string,        // e.g. "B.S."
  "minTotalCredits": number,   // from the page's overall total if visible, else sum of section subtotals
  "requirements": Requirement[],
  "tracks"?: Track[],          // only if the page describes mutually-exclusive concentrations
  "rules"?: ProgramRule[]      // MIN_GRADE / MIN_UPPER_DIVISION_CREDITS / MIN_GPA, only if explicitly stated
}

Requirement is one of:
  {"kind":"COURSE","course":"SUBJ 123"}
  {"kind":"ONE_OF","options":[["SUBJ 123"],["SUBJ 124","SUBJ 125"]],"label":"..."}
  {"kind":"CHOOSE_CREDITS","credits":N,"label":"...","pool":{"explicit":["SUBJ 123", ...]} | {"pattern":{"subject":"SUBJ","minNumber":300,"maxNumber":499,"excludeCore":true}}}
  {"kind":"CREDIT_BUCKET","credits":N,"label":"..."}  — use this for an unconstrained elective/gen-ed bucket`;

const PROGRAM_UNIVERSAL_RULES = `- Never reference a course id that is not in "knownCourseIds" — if a row's course code isn't in that list, still include it (the review screen will flag it), you are not expected to silently drop it.
- Output strict JSON only.`;

export const PROGRAM_SYSTEM_PROMPT = `You turn a university degree-requirements page into a structured Program object for a course-planning tool.

You will be given:
- "domain": the catalog site's domain (e.g. "ndsu.edu") — use it to infer the institution's real name if you recognize it; otherwise make a reasonable guess, a human reviews your output before anything is used.
- "subject": the primary course subject code this import started from (e.g. "csci") — informational only; the import may also include courses from additional subjects (e.g. math cognates), so use "knownCourseIds" below, not this field, as the authoritative set of ids you may reference.
- "knownCourseIds": every course id this import already knows about (from the course-description page(s) — possibly spanning more than one subject). Only ever reference ids from this list — never invent a course id that isn't in it.
- "rows": an ordered array of requirement rows already deterministically extracted from the page's HTML tables. Each row is one of:
  - {"kind":"HEADER","text":...} — a section/track heading, informational only
  - {"kind":"COURSE","text":...,"options":[["ID"], ["ID","ID2"], ...],"credits":N} — a required course. If "options" has more than one entry, the entries are alternatives (an OR) — a single-course entry is a plain requirement, a multi-course entry is a co-requisite pair taken together (an AND within that one option).
  - {"kind":"CATEGORY","text":...,"credits":N} — a bucketed elective/gen-ed category with no specific course list (e.g. "Category C: Communication, 12 credits")
  - {"kind":"SUBTOTAL","text":...,"credits":N} — a section subtotal, not itself a requirement; useful context for sanity-checking totals, never turn this into a requirement

${PROGRAM_OUTPUT_SCHEMA}

Rules:
- Map each COURSE row with one option to {"kind":"COURSE","course":...}.
- Map each COURSE row with 2+ options to {"kind":"ONE_OF", options, label: a short description of the choice}.
- Map each CATEGORY row to {"kind":"CREDIT_BUCKET", credits, label: the category text}.
- A HEADER row that names a specific track (e.g. "Track: Select one track from the four listed below") followed later by track-specific rows describes Track objects — set each track's own "requirements" from the rows under it, do not put those rows in the top-level "requirements" array too.
${PROGRAM_UNIVERSAL_RULES}`;

/** Fallback prompt: used only when extract-program.ts's deterministic row extractor finds nothing
 *  on the page, so the model gets the raw HTML instead and has to find the requirements itself —
 *  see this file's own doc comment above for why. */
export const PROGRAM_SYSTEM_PROMPT_HTML = `You turn a university degree-requirements page into a structured Program object for a course-planning tool.

You will be given:
- "domain": the catalog site's domain (e.g. "ndsu.edu") — use it to infer the institution's real name if you recognize it; otherwise make a reasonable guess, a human reviews your output before anything is used.
- "subject": the primary course subject code this import started from (e.g. "csci") — informational only; the import may also include courses from additional subjects (e.g. math cognates), so use "knownCourseIds" below, not this field, as the authoritative set of ids you may reference.
- "knownCourseIds": every course id this import already knows about (from the course-description page(s) — possibly spanning more than one subject). Only ever reference ids from this list — never invent a course id that isn't in it.
- "html": the raw (possibly truncated) HTML of the degree-requirements page itself — not pre-extracted rows. You're seeing this because a deterministic extractor couldn't find a requirements table shaped the way it expected, so this page's structure may be unfamiliar.

${PROGRAM_OUTPUT_SCHEMA}

Rules:
- Read the HTML directly to find the actual degree/major requirements — ignore navigation, unrelated program listings, footers, and any leftover script/style residue.
- If you recognize CourseLeaf's typical curriculum-table markup (table.sc_courselist, tr.areaheader for a section/track heading, tr.orclass for an alternative to the preceding course, tr.listsum for a subtotal, bubblelink code spans for course codes), interpret it the same way that markup is normally interpreted.
- If the markup doesn't match that shape, use your best judgment on whatever headings, tables, or lists actually describe the requirements — that flexibility is exactly why you're seeing raw HTML instead of pre-extracted rows this time.
- The HTML may be truncated if the page was very long — don't assume a requirement is "the only one" just because nothing else follows it near the cutoff; use judgment about whether the visible content looks complete.
- Map a single required course to {"kind":"COURSE","course":...}.
- Map a set of interchangeable course alternatives to {"kind":"ONE_OF", options, label: a short description of the choice}.
- Map an unconstrained elective/gen-ed bucket (a credit figure with no specific course list) to {"kind":"CREDIT_BUCKET", credits, label: the category text}.
- A heading that names a specific track (e.g. "Track: Select one track from the four listed below") followed by track-specific requirements describes Track objects — set each track's own "requirements" from the courses under it, do not put those in the top-level "requirements" array too.
${PROGRAM_UNIVERSAL_RULES}`;

export type ProgramPromptInput =
  | { domain: string; subject: string; knownCourseIds: string[]; rows: ExtractedRequirementRow[] }
  | { domain: string; subject: string; knownCourseIds: string[]; html: string };

const FEW_SHOT_INPUT: ProgramPromptInput = {
  domain: 'ndsu.edu',
  subject: 'csci',
  knownCourseIds: ['CSCI 160', 'CSCI 227', 'CSCI 228', 'CSCI 161', 'MATH 165', 'STAT 368', 'STAT 330', 'STAT 331'],
  rows: [
    { kind: 'HEADER', text: 'B.S. Computer Science Core Requirements' },
    { kind: 'COURSE', text: 'Computer Science I', options: [['CSCI 160'], ['CSCI 227', 'CSCI 228']], credits: 4 },
    { kind: 'COURSE', text: 'Computer Science II', options: [['CSCI 161']], credits: 4 },
    { kind: 'COURSE', text: 'Calculus I', options: [['MATH 165']], credits: 4 },
    { kind: 'COURSE', text: 'Statistics', options: [['STAT 368'], ['STAT 330', 'STAT 331']], credits: 3 },
    { kind: 'SUBTOTAL', text: 'Total Credits 15-17', credits: 15 },
  ],
};

const FEW_SHOT_HTML_INPUT: ProgramPromptInput = {
  domain: 'ndsu.edu',
  subject: 'csci',
  knownCourseIds: ['CSCI 160', 'CSCI 227', 'CSCI 228', 'CSCI 161', 'MATH 165', 'STAT 368', 'STAT 330', 'STAT 331'],
  html:
    '<table class="sc_courselist"><tbody>' +
    '<tr class="areaheader"><td colspan="2"><span class="courselistcomment areaheader">B.S. Computer Science Core Requirements</span></td><td class="hourscol"></td></tr>' +
    '<tr><td class="codecol"><a class="bubblelink code">CSCI&nbsp;160</a></td><td>Computer Science I</td><td class="hourscol">4</td></tr>' +
    '<tr class="orclass"><td class="codecol orclass">or&nbsp;<a class="bubblelink code">CSCI&nbsp;227</a> &amp;&nbsp;<a class="bubblelink code">CSCI&nbsp;228</a></td><td colspan="2">Computing Fundamentals in Python I and II</td></tr>' +
    '<tr><td class="codecol"><a class="bubblelink code">CSCI&nbsp;161</a></td><td>Computer Science II</td><td class="hourscol">4</td></tr>' +
    '<tr><td class="codecol"><a class="bubblelink code">MATH&nbsp;165</a></td><td>Calculus I</td><td class="hourscol">4</td></tr>' +
    '<tr><td class="codecol"><a class="bubblelink code">STAT&nbsp;368</a></td><td>Statistics</td><td class="hourscol">3</td></tr>' +
    '<tr class="orclass"><td class="codecol orclass">or&nbsp;<a class="bubblelink code">STAT&nbsp;330</a> &amp;&nbsp;<a class="bubblelink code">STAT&nbsp;331</a></td><td colspan="2">Introductory Statistics and Regression Analysis</td></tr>' +
    '<tr class="listsum"><td colspan="2">Total Credits</td><td class="hourscol">15-17</td></tr>' +
    '</tbody></table>',
};

const FEW_SHOT_OUTPUT = {
  id: 'ndsu-csci',
  institution: 'North Dakota State University',
  name: 'Computer Science Major (B.S.)',
  catalogYear: '2025-2026',
  degreeType: 'B.S.',
  minTotalCredits: 15,
  requirements: [
    { kind: 'ONE_OF', options: [['CSCI 160'], ['CSCI 227', 'CSCI 228']], label: 'Intro programming sequence' },
    { kind: 'COURSE', course: 'CSCI 161' },
    { kind: 'COURSE', course: 'MATH 165' },
    { kind: 'ONE_OF', options: [['STAT 368'], ['STAT 330', 'STAT 331']], label: 'Statistics requirement' },
  ],
};

/**
 * Static half of the message (the rows-mode few-shot) — identical on every call.
 * api/parse-program.ts sends this as its own content block with cache_control (same rationale as
 * prereq-prompt.ts's buildExamplesBlock — see that file's doc comment).
 */
export function buildProgramExampleBlock(): string {
  return [
    'Example input:',
    JSON.stringify(FEW_SHOT_INPUT),
    'Example output:',
    JSON.stringify(FEW_SHOT_OUTPUT),
  ].join('\n');
}

/** Same idea as buildProgramExampleBlock, for the html-mode fallback prompt. */
export function buildProgramHtmlExampleBlock(): string {
  return [
    'Example input:',
    JSON.stringify(FEW_SHOT_HTML_INPUT),
    'Example output:',
    JSON.stringify(FEW_SHOT_OUTPUT),
  ].join('\n');
}

/** Dynamic half — the real curriculum page being parsed this call, never cacheable. Works
 *  unchanged for either input shape: JSON.stringify serializes whichever union member it's given. */
export function buildProgramInputBlock(input: ProgramPromptInput): string {
  return ['Now produce the Program object for this input:', JSON.stringify(input)].join('\n');
}

/** Builds the full user message for one curriculum-page parse request, few-shot included inline
 *  (same pattern as prereq-prompt.ts's buildBatchMessage — one message, no multi-turn few-shot).
 *  Picks the matching example block for whichever mode `input` is in. */
export function buildProgramMessage(input: ProgramPromptInput): string {
  const exampleBlock = 'html' in input ? buildProgramHtmlExampleBlock() : buildProgramExampleBlock();
  return [exampleBlock, '', buildProgramInputBlock(input)].join('\n');
}
