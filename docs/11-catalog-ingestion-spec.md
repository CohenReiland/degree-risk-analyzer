# 11 — Live Catalog Ingestion: Implementation Spec (design only, not built)

**Status: design spec only. No code in this repo implements any part of this document.** CLAUDE.md
lists live multi-school catalog ingestion as P2/stretch, out of scope for the current polish phase,
for two independent reasons that both still hold as of this writing:

1. It needs a serverless function purely to dodge CORS (`docs/05-architecture.md`'s own framing —
   "a single file, not a backend"), which is real backend-adjacent infrastructure this app has never
   had.
2. That function needs somewhere to actually run. CLAUDE.md's scope note explicitly defers all
   hosting/deployment work for this phase ("Deploying to a live URL is explicitly deferred... do not
   set up or touch hosting/deployment until asked"). A spec that can't be exercised in `ng serve`
   without a live deploy isn't something to half-build now — it's something to build in full, later,
   as its own scoped feature pass, once deployment is unblocked.

This document exists so that pass can start from a real spec instead of the scattered notes
currently spread across `docs/01-scope.md`, `docs/04-parser-spec.md`, `docs/05-architecture.md`,
`docs/07-timeline.md`, and `docs/08-open-questions.md`.

## What already exists vs. what's new

The **build-time, single-school pipeline is done** and is the foundation this spec builds on:
`scripts/parse-prereqs.ts` takes a hand-seeded `SeedFile` (raw course strings, see
`src/assets/data/ndsu-csci-courses.json`) and turns `prereqRaw`/`coreqRaw` strings into validated
`ReqNode` trees via a batched Claude call, writing `src/assets/data/ndsu-cs-bs.courses.parsed.json`.
`src/app/parsing/validate.ts` gates every tree Claude returns (schema shape, depth ≤5, no
hallucinated course ids) before it's trusted.

What's missing is everything **upstream** of that seed file: today, `ndsu-csci-courses.json` was
produced by a human reading NDSU's catalog pages and hand-transcribing course blocks. Live ingestion
replaces that manual step with code that fetches a catalog URL and produces the same `SeedFile` shape
automatically — Stage 2 (Claude parsing) and validation are untouched.

## Stage 1 — HTML → SeedCourse[] extractor (new)

`docs/04-parser-spec.md` already sketches this; formalizing it here as a real function signature:

```ts
// New file: src/app/ingestion/extract-courses.ts (pure, no network, no Angular — testable standalone)
export interface ExtractedCourse {
  id: string;            // "CSCI 313"
  title: string;
  credits: number;
  prereqRaw: string | null;
  coreqRaw: string | null;
  aliases?: string[];    // cross-listings
}

export function extractCoursesFromHtml(html: string): ExtractedCourse[]
```

NDSU's catalog runs on CourseLeaf CAT, used by 1,000+ North American schools with near-identical
markup, which is the reason this is worth building at all — one extractor generalizes broadly rather
than being NDSU-specific. Per-course block regex (already validated by hand against real NDSU pages
in `docs/04-parser-spec.md`):

```
/^([A-Z]{2,5})\s+(\d{3}[A-Z]?)\.\s+(.+?)\.\s+([\d\-]+)\s+Credits?\./
   → subject, number, title, credits
```

Followed by per-block text rules against the description paragraph: `Prereq:`/`Prerequisite:` →
`prereqRaw`, `Coreq:`/`Corequisite:` → `coreqRaw`, `Cross-listed with X` → `aliases`, `Dual-listing:
X` → flag as a grad-twin course (out of scope to resolve automatically — flag and let the review
screen, below, handle it manually).

This function's output shape is deliberately the same `SeedCourse` shape `scripts/parse-prereqs.ts`
already consumes, so Stage 2 (the existing Claude parsing + `validate.ts` gate) needs **zero
changes** — extraction only replaces how the seed data is produced, not what happens to it next.

**Testing without a live fetch**: since this is a pure function (HTML string in, `ExtractedCourse[]`
out), it can be unit-tested today against a saved sample catalog page (e.g. a static fixture HTML
file checked into `engine/testing/` or similar), the same way `ndsu-fixture.ts` already provides
offline ground truth for the engine specs — no network access or live deployment required to build
and test this specific piece, which is why the "design doc + scaffold" option would have been viable
if chosen; it wasn't, so this stays spec-only for now.

## The CORS problem and the serverless function

A browser cannot `fetch()` an arbitrary third-party catalog page directly — university catalog
sites don't send CORS headers permitting cross-origin reads, and this app is a static SPA with no
server of its own to proxy through. `docs/05-architecture.md` already commits to the shape of the
fix: **one serverless function, not a backend** — a single endpoint (Vercel Function, Cloudflare
Worker, or equivalent) that does exactly one thing:

```
GET /api/fetch-catalog?url=<catalog-page-url>
  → server-side fetch(url)
  → return raw HTML as text/plain
```

No parsing, no state, no database — parsing stays entirely client-side in `extractCoursesFromHtml`
above, keeping the "no backend" architectural decision intact in spirit (this function holds no
business logic and no data). This is the piece that cannot exist without the deployment step
CLAUDE.md defers: it needs a real hosting platform to run on, and `ng serve` has no equivalent local
stand-in that doesn't itself require picking and configuring that platform ahead of schedule.

## New UI states needed

A live-ingestion flow is a real multi-step UI, not a one-shot action, and needs states this app has
never had before:

1. **URL input** — a text field for a catalog page URL, likely gated to recognized CourseLeaf URL
   patterns (`docs/04-parser-spec.md`'s example: `https://catalog.{domain}/course-catalog/
   descriptions/{subject}/`) with a friendly rejection message for anything else, rather than
   silently failing deep in the pipeline.
2. **Loading state** — this is not instant. Stage 2's Claude calls are batched (`BATCH_SIZE = 18`
   strings/call in `scripts/parse-prereqs.ts:27`), so a full department's worth of courses is several
   sequential API round-trips. Needs real progress feedback ("parsing 40 of 118 prerequisite
   strings..."), not a spinner with no context.
3. **Partial-failure state** — some courses will parse cleanly, some won't. The flag vocabulary
   already exists and needs no new design: `PREREQ_UNPARSED` (Claude parse failed twice, per
   `scripts/parse-prereqs.ts`'s retry-then-fallback logic), `PREREQ_AMBIGUOUS` (parsed, but multiple
   readings were plausible — already has UI precedent in the ambiguity-disclosure language
   `docs/04-parser-spec.md` proposes), `STUB` (a referenced course never actually extracted). A
   results screen listing counts per flag, with the specific courses, is the right shape — reusing
   `course-badge`'s existing confidence-badge visual language (dashed border, warn color) rather than
   inventing a new visual vocabulary for the same underlying concept.
4. **Review/import screen** — before anything touches `PlannerStore`, show what was extracted (course
   count, flagged-course count, a sample of trees) and require an explicit confirм to import. Import
   itself stays client-side only: it becomes a new in-memory dataset the store can point at, not a
   database write — the "no backend, no database" decision holds even after ingestion completes.

## What this explicitly does not change

- **No backend, no database, no auth** — still true. The serverless function is a stateless CORS
  proxy, not application infrastructure; imported catalogs live in browser memory/URL state like
  everything else `PlannerStore` already manages.
- **Term-offering data** — live ingestion does not solve the "which terms does this course run"
  problem (`docs/04-parser-spec.md`'s "honest gap" section). Extracted courses fall back to the same
  three-tier confidence system (`CATALOG_EXPLICIT` > `STUDENT_REPORTED` > `DEFAULT_ASSUMED`) already
  in place for the hand-seeded NDSU data.
- **Stage 2 parsing, validation, cycle-breaking, stub generation** — all unchanged. This spec is
  entirely about replacing the human transcription step that currently produces `SeedCourse[]`, not
  about anything downstream of it.

## Suggested build order, when this is unblocked

1. `extractCoursesFromHtml` as a pure, fully unit-testable function against saved sample HTML — buildable
   and testable today, no deployment dependency.
2. The serverless CORS-proxy function + its deployment — the actual blocked piece.
3. The 4 new UI states (URL input → loading → partial-failure → review/import), wired to (1) and (2).
4. Multi-school validation pass — `docs/04-parser-spec.md`'s original suggestion to test against 2-3
   other CourseLeaf schools before claiming general applicability in any write-up or demo.
