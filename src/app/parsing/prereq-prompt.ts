/**
 * Claude prompt design for the prereq parser (docs/04-parser-spec.md's "Claude prompt design"
 * section, ported near-verbatim). Only the short prereqRaw/coreqRaw strings ever go to Claude —
 * never the whole catalog page.
 */

export const SYSTEM_PROMPT = `You convert university prerequisite text into a strict JSON boolean tree.

Output ONLY a JSON array. No prose, no markdown fences.

Schema per item:
{
  "input": "<the original string, copied exactly>",
  "tree": <ReqNode>,
  "ambiguous": <bool>,
  "alternates": [<ReqNode>],   // only when ambiguous
  "notes": "<short>"
}

ReqNode is one of:
  {"kind":"COURSE","course":"SUBJ NNN"}
  {"kind":"AND","children":[...]}
  {"kind":"OR","children":[...]}
  {"kind":"N_OF","n":<int>,"children":[...]}
  {"kind":"STANDING","level":"SOPHOMORE"|"JUNIOR"|"SENIOR"}
  {"kind":"CREDITS","min":<int>}
  {"kind":"PLACEMENT","description":"..."}
  {"kind":"NARRATIVE","text":"..."}

Rules:
- Course ids normalize to "SUBJ NNN", uppercase, single space.
- A comma list ending in "or" is an OR over all items.
- A comma list ending in "and" is an AND over all items.
- If precedence between and/or is genuinely unclear, set ambiguous:true and
  put the alternate readings in alternates.
- Never invent a course id that is not in the input text.
- Non-course requirements become STANDING, CREDITS, PLACEMENT, or NARRATIVE. Never drop them.
- A course-equivalency or test-score threshold phrased as "X or higher"/"X or above" is PLACEMENT,
  not NARRATIVE. Reserve NARRATIVE for free-text skill/experience requirements that name no course
  or threshold (e.g. "Programming skill in another language", "C/C++ or JAVA").
- Return exactly one array item per input string, in the same order they were given.`;

/** Few-shot examples drawn from docs/04-parser-spec.md's table, including two ambiguous cases. */
export const FEW_SHOT_EXAMPLES: Array<{ input: string; output: Record<string, unknown> }> = [
  {
    input: 'Prereq: CSCI 160.',
    output: { input: 'Prereq: CSCI 160.', tree: { kind: 'COURSE', course: 'CSCI 160' }, ambiguous: false },
  },
  {
    input: 'Prereq: CSCI 213 and CSCI 313.',
    output: {
      input: 'Prereq: CSCI 213 and CSCI 313.',
      tree: { kind: 'AND', children: [{ kind: 'COURSE', course: 'CSCI 213' }, { kind: 'COURSE', course: 'CSCI 313' }] },
      ambiguous: false,
    },
  },
  {
    input: 'Prereq: CSCI 161 or CSCI 228.',
    output: {
      input: 'Prereq: CSCI 161 or CSCI 228.',
      tree: { kind: 'OR', children: [{ kind: 'COURSE', course: 'CSCI 161' }, { kind: 'COURSE', course: 'CSCI 228' }] },
      ambiguous: false,
    },
  },
  {
    input: 'Prereq: CSCI 105, CSCI 161, CSCI 213, or CSCI 312.',
    output: {
      input: 'Prereq: CSCI 105, CSCI 161, CSCI 213, or CSCI 312.',
      tree: {
        kind: 'OR',
        children: [
          { kind: 'COURSE', course: 'CSCI 105' },
          { kind: 'COURSE', course: 'CSCI 161' },
          { kind: 'COURSE', course: 'CSCI 213' },
          { kind: 'COURSE', course: 'CSCI 312' },
        ],
      },
      ambiguous: false,
      notes: "comma list ending in 'or' => OR over all items",
    },
  },
  {
    input: 'Prereq: CSCI 213, CSCI 313 and CSCI 366.',
    output: {
      input: 'Prereq: CSCI 213, CSCI 313 and CSCI 366.',
      tree: {
        kind: 'AND',
        children: [
          { kind: 'COURSE', course: 'CSCI 213' },
          { kind: 'COURSE', course: 'CSCI 313' },
          { kind: 'COURSE', course: 'CSCI 366' },
        ],
      },
      ambiguous: false,
      notes: "same comma pattern as the previous example, opposite meaning: ends in 'and' => AND",
    },
  },
  {
    input: 'Prereq: MATH 166, CSCI 161 and CSCI 222 or MATH 270.',
    output: {
      input: 'Prereq: MATH 166, CSCI 161 and CSCI 222 or MATH 270.',
      tree: {
        kind: 'AND',
        children: [
          { kind: 'COURSE', course: 'MATH 166' },
          { kind: 'COURSE', course: 'CSCI 161' },
          { kind: 'OR', children: [{ kind: 'COURSE', course: 'CSCI 222' }, { kind: 'COURSE', course: 'MATH 270' }] },
        ],
      },
      ambiguous: true,
      alternates: [
        {
          kind: 'AND',
          children: [
            { kind: 'COURSE', course: 'MATH 166' },
            { kind: 'OR', children: [{ kind: 'COURSE', course: 'CSCI 161' }, { kind: 'COURSE', course: 'CSCI 222' }] },
            { kind: 'COURSE', course: 'MATH 270' },
          ],
        },
      ],
      notes: 'and/or precedence is genuinely unresolvable from the text alone',
    },
  },
  {
    input: 'Prereq: CSCI 313 and CSCI 312 or CSCI 372.',
    output: {
      input: 'Prereq: CSCI 313 and CSCI 312 or CSCI 372.',
      tree: {
        kind: 'AND',
        children: [
          { kind: 'COURSE', course: 'CSCI 313' },
          { kind: 'OR', children: [{ kind: 'COURSE', course: 'CSCI 312' }, { kind: 'COURSE', course: 'CSCI 372' }] },
        ],
      },
      ambiguous: true,
      alternates: [
        {
          kind: 'OR',
          children: [
            { kind: 'AND', children: [{ kind: 'COURSE', course: 'CSCI 313' }, { kind: 'COURSE', course: 'CSCI 312' }] },
            { kind: 'COURSE', course: 'CSCI 372' },
          ],
        },
      ],
      notes: "and/or precedence is unresolvable from the text alone; AND[313, OR[312,372]] is the more likely reading of the two",
    },
  },
  {
    input: 'Prereq: MATH 105 or higher, or CSCI 159.',
    output: {
      input: 'Prereq: MATH 105 or higher, or CSCI 159.',
      tree: {
        kind: 'OR',
        children: [{ kind: 'PLACEMENT', description: 'MATH 105 or higher' }, { kind: 'COURSE', course: 'CSCI 159' }],
      },
      ambiguous: false,
      notes: 'a placement-level statement ("X or higher") is PLACEMENT, not NARRATIVE',
    },
  },
  {
    input: 'Prereq: junior standing.',
    output: { input: 'Prereq: junior standing.', tree: { kind: 'STANDING', level: 'JUNIOR' }, ambiguous: false },
  },
  {
    input: 'Prereq: CSCI 222, CSCI 459, C/C++ or JAVA.',
    output: {
      input: 'Prereq: CSCI 222, CSCI 459, C/C++ or JAVA.',
      tree: {
        kind: 'AND',
        children: [
          { kind: 'COURSE', course: 'CSCI 222' },
          { kind: 'COURSE', course: 'CSCI 459' },
          { kind: 'NARRATIVE', text: 'C/C++ or JAVA' },
        ],
      },
      ambiguous: false,
      notes: 'mixed: AND of courses plus a NARRATIVE node for the language requirement',
    },
  },
];

/**
 * Static half of the batch message — identical on every call. Callers that want prompt caching
 * (api/parse-prereqs.ts) send this as its own content block with cache_control so repeat batches
 * within the same import only pay to write it once.
 */
export function buildExamplesBlock(): string {
  const examples = FEW_SHOT_EXAMPLES.map((ex) => JSON.stringify(ex.output)).join('\n');
  return [
    'Examples of correct output (one JSON object per line, this is illustrative — your real output is a single JSON array):',
    examples,
  ].join('\n');
}

/** Dynamic half of the batch message — the strings to parse this call, never cacheable. */
export function buildItemsBlock(inputs: string[]): string {
  const items = inputs.map((s) => JSON.stringify(s)).join('\n');
  return [
    'Now parse these input strings. Return a JSON array with exactly one item per input, in order:',
    items,
  ].join('\n');
}

/** Builds the user message for one batch of raw prereq/coreq strings. */
export function buildBatchMessage(inputs: string[]): string {
  return [buildExamplesBlock(), '', buildItemsBlock(inputs)].join('\n');
}
