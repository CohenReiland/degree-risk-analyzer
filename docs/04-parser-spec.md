# 04 — Catalog Parser Spec

> **STATUS:** Stage 1 (structural extraction) for NDSU CSCI's *seed* data was done by hand, but a
> coded extractor now also exists and is built and shipped: `src/app/ingestion/extract-courses.ts`,
> used both by the live "Add a school" import flow and by `scripts/ingest-catalog.ts` (a Node
> end-to-end pipeline that runs this same extractor against a live URL). Stage 2 (Claude
> prereq-string → tree, validation gate, caching) **is** built and has been run for real:
> `scripts/parse-prereqs.ts` + `src/app/parsing/validate.ts`, output committed at
> `src/assets/data/ndsu-cs-bs.courses.parsed.json`; that same validation/retry/fallback pipeline was
> extracted into `src/app/ingestion/parse-runner.ts` so the live import flow and the offline script
> share one implementation. Full write-up: `docs/11-catalog-ingestion-spec.md`. The "action
> item" below — testing against 2-3 other CourseLeaf schools and screenshotting the output — is now
> possible with zero new code (`npm run ingest:catalog -- --url ... --school ...`), but hasn't
> actually been run against a second school in this environment: the sandbox this was built in has
> no general internet access (only `catalog.ndsu.edu` was reachable), so running it for real against
> other schools and capturing the scale-story screenshot is still an outstanding, user-side step —
> it needs a real `ANTHROPIC_API_KEY` and network access this environment doesn't have.

**This document contains the single strongest competitive advantage in the project.** Read the
CourseLeaf section before deciding to cut it.

---

## The CourseLeaf discovery

NDSU's catalog is built on **CourseLeaf CAT** (Leepfrog Technologies). Confirmed: the catalog
footer and asset paths reference CourseLeaf directly.

CourseLeaf is used by **1,000+ North American colleges and universities**, and every instance
shares the same URL conventions and near-identical HTML:

```
https://catalog.{domain}/course-catalog/descriptions/{subject}/
https://catalog.{domain}/curriculum/undergraduate/{program-slug}/
https://catalog.{domain}/search/?P=CSCI%20313          <- course link format
```

Course entries render as a consistent block:

```html
<strong>CSCI 313. Software Development with Frameworks. 3 Credits.</strong>
<p>Description text... Prereq: <a href="/search/?P=CSCI%20161">CSCI 161</a>.</p>
```

**Implication:** one parser generalizes to most of higher education. This converts our "scale
potential" rubric score from a claim into a demo. During the video we should paste in a second
university's catalog URL and watch a graph build for a school we never hardcoded.

### Action item, do this early

Spend 20 minutes finding 3 other CourseLeaf schools and saving their catalog URLs. Test the parser
against them. If it works on 3 of 3, that sentence goes in the write-up and it is worth more than
any feature.

---

## Two-stage parsing

### Stage 1 — Structural extraction (deterministic, no LLM)

Regex and DOM parsing. Cheap, fast, reliable.

```
/^([A-Z]{2,5})\s+(\d{3}[A-Z]?)\.\s+(.+?)\.\s+([\d\-]+)\s+Credits?\./
   → subject, number, title, credits
```

Then per course block, extract:
- Description text
- `Prereq:` / `Prerequisite:` / `Pre-requisite:` clause → `prereqRaw`
- `Coreq:` / `Corequisite:` clause → `coreqRaw`
- `Cross-listed with X` → alias
- `Dual-listing: X` / `{Also offered for graduate credit - see X}` → grad twin, flag it

**Never send the whole page to an LLM.** Extract structure first, then send only the short prereq
strings for stage 2. Cheaper, faster, and far more reliable.

### Stage 2 — Prereq string → boolean tree (Claude)

Only the `prereqRaw` strings go to Claude, batched. For NDSU CSCI that is ~60 short strings, which
fits in a handful of calls.

---

## The prereq strings are genuinely hard

Real examples pulled from NDSU's catalog. This is not a toy problem, and the difficulty is a
feature: it justifies using Claude and it demonstrates real engineering.

| Raw string | Correct tree |
| --- | --- |
| `Prereq: CSCI 160.` | `COURSE(CSCI 160)` |
| `Prereq: CSCI 213 and CSCI 313.` | `AND[160-style children]` |
| `Prereq: CSCI 161 or CSCI 228.` | `OR[...]` |
| `Prereq: CSCI 105, CSCI 161, CSCI 213, or CSCI 312.` | `OR[...]` — comma list terminating in "or" |
| `Prereq: CSCI 213, CSCI 313 and CSCI 366.` | `AND[...]` — same comma pattern, opposite meaning |
| `Prereq: MATH 166, CSCI 161 and CSCI 222 or MATH 270.` | **AMBIGUOUS.** Flag it. |
| `Prereq: MATH 105 or higher, or CSCI 159.` | `OR[PLACEMENT("MATH 105 or higher"), COURSE(CSCI 159)]` |
| `Prereq: junior standing.` | `STANDING(JUNIOR)` |
| `Prereq: Programming skill in another language.` | `NARRATIVE(...)` |
| `Prereq: Basic database course (e.g. CSCI 366 or CSCI 468).` | `OR[...]` w/ CSCI 468 as a stub |
| `Prereq: CSCI 222, CSCI 459, C/C++ or JAVA.` | `AND[C222, C459, NARRATIVE("C/C++ or JAVA")]` |
| `Coreq: MATH 103 or MATH 107.` | coreq `OR[...]` |
| `Prereq: CSCI 313 and CSCI 312 or CSCI 372.` | **AMBIGUOUS.** Almost certainly `AND[313, OR[312,372]]` |

Note rows 4 and 5: identical comma structure, opposite boolean meaning, disambiguated only by the
final conjunction. A naive split-on-comma parser gets one of them wrong every time. **Do not write
a naive parser and do not let Claude free-form it either** — constrain the output schema.

### Ambiguity is a feature, not a bug

When precedence is genuinely unresolvable, emit the most likely reading **plus** the alternatives,
set `PREREQ_AMBIGUOUS`, and show it in the UI:

> We read CSCI 467's prerequisites as *MATH 166 and CSCI 161 and (CSCI 222 or MATH 270)*.
> Two other readings are possible. Is this right?

Registrars cannot do this. Advisors do it in their heads. Surfacing it is a genuinely novel bit of
product design and it costs almost nothing to build.

---

## Claude prompt design

Model: `claude-sonnet-4-6`. Batch 15–20 strings per call.

System prompt shape:

```
You convert university prerequisite text into a strict JSON boolean tree.

Output ONLY a JSON array. No prose, no markdown fences.

Schema per item:
{
  "input": "<the original string>",
  "tree": <ReqNode>,
  "ambiguous": <bool>,
  "alternates": [<ReqNode>],   // only when ambiguous
  "notes": "<short>"
}

ReqNode is one of:
  {"kind":"COURSE","course":"SUBJ NNN"}
  {"kind":"AND","children":[...]}
  {"kind":"OR","children":[...]}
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
```

Then supply 6–8 few-shot examples drawn from the table above, including at least one ambiguous case
so the model learns the flag is expected rather than a failure.

### Validation gate — do not skip

After Claude returns, run deterministic checks:

1. Every `COURSE` id in the tree appears as a substring in the original input. **Reject any tree
   containing a hallucinated course id.**
2. Output parses as valid JSON against the schema.
3. Tree depth ≤ 5.
4. On failure, retry once, then fall back to `PREREQ_UNPARSED` and store `prereqRaw` for manual
   review. **Never let a bad parse silently poison the graph.**

Cache every result keyed by a hash of the input string. Same string, same tree, zero repeat cost.
The catalog is static, so after one run the entire ingestion is free.

---

## Term offering data — the honest gap

The catalog does **not** publish which terms a course runs, and NDSU's schedule lives behind
Campus Connection (PeopleSoft), which is stateful and hostile to scraping.

**Decision: do not scrape PeopleSoft.** It is a multi-day project with high failure probability.

Instead, three-tier approach:

1. **Catalog-explicit** where available. NDSU actually gives two for free: CSCI 445 is "typically
   taken during the last spring semester" and CSCI 489 "the last fall semester." Parse those.
2. **Manual seed.** Hand-fill offerings for the ~30 CSCI courses in the CS BS. As a senior you
   already know most of these. Budget 45 minutes. Mark them `STUDENT_REPORTED` / `MEDIUM`.
3. **Default assumed** for everything else: `['FALL','SPRING']`, confidence `LOW`, visually flagged.

Then add a small UI affordance: click any course, correct its offering, and watch the whole risk
model recompute live. That turns the data gap into an interactive feature and it demos beautifully.

Write-up framing:

> Term offering data is the one input registrars have that students do not. Critical Path is built
> to consume it the moment a school provides it, and in the meantime it shows students exactly
> which of its assumptions are load-bearing.

---

## Ingestion pipeline summary

```
catalog URL
  → fetch HTML (server-side, avoids CORS)
  → structural regex extraction        [deterministic]
  → prereq strings → Claude → trees    [cached, validated]
  → merge offering data layer          [3-tier]
  → canonicalize ids, create stubs
  → cycle check
  → emit Course[] JSON
```

Persist output to a static JSON file in the repo. **The deployed app reads static JSON, not the
live pipeline.** The pipeline is a build-time script plus an optional live demo endpoint. This
means a network hiccup or a rate limit can never break the judge's experience.
