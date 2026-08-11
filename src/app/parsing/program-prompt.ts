/**
 * Stage 4 (E2, auto-detect) system prompt: turn a curriculum page's deterministically-extracted
 * requirement rows (extract-program.ts's ExtractedRequirementRow[]) into a full Program object.
 * Mirrors prereq-prompt.ts's shape (system prompt + one real few-shot + a batch-message builder)
 * but there's only ever one "item" per call here (one curriculum page), not a batch of course
 * strings — the schema is bigger (Program/Requirement/Track/ProgramRule/CoursePool from
 * engine/types.ts) so it gets the whole call to itself.
 *
 * The one few-shot is NDSU's own major-requirements table (testing/courseleaf-program-sample.ts's
 * COURSELEAF_MAJOR_TABLE_HTML, run through extractProgramRowsFromHtml) mapped to a hand-verified
 * partial Program — real rows, real output, not an invented example.
 */
import type { ExtractedRequirementRow } from '../ingestion/extract-program';

export const PROGRAM_SYSTEM_PROMPT = `You turn a university degree-requirements page into a structured Program object for a course-planning tool.

You will be given:
- "domain": the catalog site's domain (e.g. "ndsu.edu") — use it to infer the institution's real name if you recognize it; otherwise make a reasonable guess, a human reviews your output before anything is used.
- "subject": the course subject code the surrounding import is scoped to (e.g. "csci").
- "knownCourseIds": every course id this import already knows about (from the course-description page). Only ever reference ids from this list — never invent a course id that isn't in it.
- "rows": an ordered array of requirement rows already deterministically extracted from the page's HTML tables. Each row is one of:
  - {"kind":"HEADER","text":...} — a section/track heading, informational only
  - {"kind":"COURSE","text":...,"options":[["ID"], ["ID","ID2"], ...],"credits":N} — a required course. If "options" has more than one entry, the entries are alternatives (an OR) — a single-course entry is a plain requirement, a multi-course entry is a co-requisite pair taken together (an AND within that one option).
  - {"kind":"CATEGORY","text":...,"credits":N} — a bucketed elective/gen-ed category with no specific course list (e.g. "Category C: Communication, 12 credits")
  - {"kind":"SUBTOTAL","text":...,"credits":N} — a section subtotal, not itself a requirement; useful context for sanity-checking totals, never turn this into a requirement

Produce exactly one JSON object (no prose, no markdown fences) shaped:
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
  {"kind":"CREDIT_BUCKET","credits":N,"label":"..."}  — use this for CATEGORY rows and any unconstrained elective bucket

Rules:
- Map each COURSE row with one option to {"kind":"COURSE","course":...}.
- Map each COURSE row with 2+ options to {"kind":"ONE_OF", options, label: a short description of the choice}.
- Map each CATEGORY row to {"kind":"CREDIT_BUCKET", credits, label: the category text}.
- A HEADER row that names a specific track (e.g. "Track: Select one track from the four listed below") followed later by track-specific rows describes Track objects — set each track's own "requirements" from the rows under it, do not put those rows in the top-level "requirements" array too.
- Never reference a course id that is not in "knownCourseIds" — if a row's course code isn't in that list, still include it (the review screen will flag it), you are not expected to silently drop it.
- Output strict JSON only.`;

export interface ProgramPromptInput {
  domain: string;
  subject: string;
  knownCourseIds: string[];
  rows: ExtractedRequirementRow[];
}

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
 * Static half of the message (the few-shot) — identical on every call. api/parse-program.ts sends
 * this as its own content block with cache_control (same rationale as prereq-prompt.ts's
 * buildExamplesBlock — see that file's doc comment).
 */
export function buildProgramExampleBlock(): string {
  return [
    'Example input:',
    JSON.stringify(FEW_SHOT_INPUT),
    'Example output:',
    JSON.stringify(FEW_SHOT_OUTPUT),
  ].join('\n');
}

/** Dynamic half — the real curriculum page being parsed this call, never cacheable. */
export function buildProgramInputBlock(input: ProgramPromptInput): string {
  return ['Now produce the Program object for this input:', JSON.stringify(input)].join('\n');
}

/** Builds the full user message for one curriculum-page parse request, few-shot included inline
 *  (same pattern as prereq-prompt.ts's buildBatchMessage — one message, no multi-turn few-shot). */
export function buildProgramMessage(input: ProgramPromptInput): string {
  return [buildProgramExampleBlock(), '', buildProgramInputBlock(input)].join('\n');
}
