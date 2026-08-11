# 11 — Live Catalog Ingestion: Built

**Status: built.** A judge (or a user in the deployed app) can paste another school's CourseLeaf
catalog URL into the "Add a school" dialog and that school becomes genuinely usable — selectable in
the header switcher, has demo presets, and the risk engine runs against it — with zero code changes
and zero manual data entry beyond the review screen described below. This document is the as-built
record; it superseded the original design-only spec (the two blockers that spec called out —
needing a serverless function, and needing somewhere to run one — are both resolved: two small
Vercel Functions plus a local dev-API stand-in for `ng serve`, see "The serverless relay" below).

## The pipeline, end to end

```
Course-description URL
  -> GET /api/fetch-catalog?url=...           (api/fetch-catalog.ts — SSRF-guarded HTML relay)
  -> extractCoursesFromHtml(html)              (src/app/ingestion/extract-courses.ts — pure, no network)
  -> POST /api/parse-prereqs { inputs }        (api/parse-prereqs.ts — holds ANTHROPIC_API_KEY)
  -> runPrereqParse(...)                       (src/app/ingestion/parse-runner.ts — shared with the
                                                 offline scripts/parse-prereqs.ts script)
  -> extractedToCourse(...)                    (src/app/ingestion/build-course.ts)
  = Course[]

Degree-requirements URL (optional, "Try auto-detect")
  -> GET /api/fetch-catalog?url=...            (same relay, URL-agnostic)
  -> extractProgramRowsFromHtml(html)          (src/app/ingestion/extract-program.ts)
     -> found rows:  POST /api/parse-program { rows, ... }        (api/parse-program.ts)
     -> zero rows:   POST /api/parse-program { html: trimHtmlForModel(html), ... }
                                                (src/app/ingestion/trim-html.ts trims/bounds the page
                                                 first; api/parse-program.ts picks a second system
                                                 prompt for this shape — see "Stage 4" below)
  -> validateProgram(raw, knownCourseIds)      (src/app/parsing/validate-program.ts)
  = Program (shown on the review screen; falls through to the manual builder on ANY failure)

Manual requirement picker (always available, E1)
  -> checkbox list over the parsed Course[] + a credits field
  = Program (src/app/components/catalog-import/requirement-picker/)

Program + Course[] -> derivePresets(...) -> SchoolDataset -> SchoolRegistry.add() -> PlannerStore.setProgramId()
```

Every step above is driven by `CatalogImportStore`'s phase machine:
`IDLE -> URL -> FETCHING -> EXTRACTING -> PARSING -> PROGRAM -> REVIEW`, rendered by
`components/catalog-import/` (mounted once in `app.html`, behind `@defer` so its chunk — and the
whole ingestion dependency graph — never loads until a user actually opens it; see "Bundle impact"
below).

## Stage 0 — HTML → Course[] (`src/app/ingestion/extract-courses.ts`)

Pure, regex/string-based, no `DOMParser` — runs identically in the browser, under Vitest (jsdom),
and in a plain Node script (`scripts/ingest-catalog.ts`). Targets CourseLeaf's shared course-listing
markup, verified against NDSU's real catalog page (`testing/courseleaf-sample.ts` is a captured
sample, not synthetic). Per-course title regex:

```
/^([A-Z]{2,5})\s+(\d{3}[A-Z]?)\.\s+(.+?)\.\s+([\d\-]+)\s+Credits?\./
```

`Prereq:`/`Coreq:` clauses are extracted with the label stripped, matching the seed-file convention
`scripts/parse-prereqs.ts` already uses — this keeps the shared parse cache hitting whether a string
came from the hand-transcribed NDSU seed or a live import. A credit range (`"3-4 Credits"`) becomes
`creditsMax` + a `VARIABLE_CREDIT` flag; a course numbered ≥600 gets `GRADUATE`; a dual-listing is
flagged rather than auto-resolved.

## Multi-subject import

A real degree almost never lives inside one subject's course-description page — a CS major
routinely requires math/gen-ed cognates (e.g. `MATH 129`) that only exist on that subject's own
page. Single-subject import meant `validateProgram()`'s cross-reference check (Stage 4, above)
rejected any auto-detected `Program` that referenced one of those courses — `knownCourseIds` simply
didn't contain them. `CatalogImportStore.importedSubjects` (an ordered `{url, domain, subject}[]`,
`[0]` always the "primary" subject) fixes this: the PROGRAM-phase screen has an "add another
subject" field alongside the auto-detect one, running the same `FETCHING -> EXTRACTING -> PARSING`
pipeline as the first subject but appending (first-seen-id-wins dedup) to `extractedCourses`/
`parsedCourses` instead of replacing them. A shared `ParseCacheLike` instance spans the whole import
session, so a prereq/coreq string common to two subjects' pages is only parsed (and billed) once.
Every additional subject must resolve to the same catalog domain as the primary one — enforced
locally in the store before any network call — and re-adding an already-imported subject is
rejected the same way. `sourceUrl`/`domain`/`subject`/`suggestedId` stay keyed to the primary
subject only, so the dataset's recorded source and the requirement-picker's suggested id don't
depend on import order beyond "which subject came first." Removing an already-added subject
mid-import is a deliberately deferred limitation — nothing persists until "Import this school," so
Cancel is already a full escape hatch, and the two local guards above make an accidental add rare.

## Stage 4 — degree requirements

**E1, always available:** `components/catalog-import/requirement-picker/` — a checkbox list over
every extracted course (all selected by default), an editable id/institution/name/degree-type/
catalog-year/credits field set, and a `CREDIT_BUCKET` for whatever credit gap is left after the
selected courses. No LLM involved. This guarantees every imported school is usable regardless of
whether auto-detect below ever fires or succeeds.

**E2, stretch, gated behind "Try auto-detect":** a *second*, separate URL — the curriculum/degree-
requirements page, always a different page from the course-description page on a real CourseLeaf
site. `extract-program.ts` deterministically pre-extracts `table.sc_courselist` requirement rows
(`HEADER`/`COURSE`/`CATEGORY`/`SUBTOTAL`, with `orclass` OR-alternatives folded into the preceding
`COURSE` row's `options`), `parsing/program-prompt.ts` sends them to Claude with a schema covering
`Requirement`/`Track`/`ProgramRule`/`CoursePool`, and `parsing/validate-program.ts` cross-references
every referenced course id against the already-known `Course[]` catalog (the strongest check Stage 4
gets, since the full catalog is known by this point) before it's ever shown. **There's no per-field
flag vocabulary for a `Program` the way courses have `PREREQ_UNPARSED`/`PREREQ_AMBIGUOUS`/`STUB`, so
"trust unless flagged" doesn't apply here — a `Program` either passes every check and reaches the
review screen, or it fails and `tryAutoDetectProgram()` falls straight through to the manual picker,
never touching `programDraft`.** Only NDSU's own curriculum page was directly verified against real
markup (see `extract-program.ts`'s doc comment) — this is exactly why the auto-parser is a stretch
gated behind manual review rather than trusted the way Stage 0's course extractor is.

**Raw-HTML fallback, only when `extractProgramRowsFromHtml` finds zero rows:** rather than failing
straight to the manual picker whenever a page doesn't fit the `table.sc_courselist` shape above,
`tryAutoDetectProgram()` (and `scripts/ingest-catalog.ts`'s offline mirror) instead sends Claude the
page's own raw HTML — trimmed and hard-capped by `src/app/ingestion/trim-html.ts`'s
`trimHtmlForModel()` (`MAX_HTML_CHARS`, currently 100,000 characters) — and `api/parse-program.ts`
picks a second system prompt (`PROGRAM_SYSTEM_PROMPT_HTML` in `parsing/program-prompt.ts`) that asks
the model to find the requirements itself instead of structuring pre-extracted rows. Same output
schema, same `validateProgram` check, same review screen either way — this only changes *how* the
`Program` draft gets built, not how much it's trusted before use. Deliberately used only as a
fallback, not the default: the deterministic rows path is cheaper, faster, and independently
testable without spending anything, so it stays the first thing tried on every auto-detect call.

## The serverless relay

Two stateless Vercel Functions, `api/fetch-catalog.ts` and `api/parse-prereqs.ts`/`api/parse-program.ts`
— plain Web `Request`/`Response` + `fetch`, no Node-specific APIs, so they're portable if the
platform ever changes. Neither holds state or a database; `parse-prereqs`/`parse-program` hold
`ANTHROPIC_API_KEY` (the one piece that can't live client-side) behind an `INGESTION_ENABLED`
kill-switch and a per-IP token bucket (3 req/min for parse-program, 5/min for parse-prereqs — the
program call fires at most once per import, prereq calls are batched but more frequent).
`fetch-catalog` re-validates the URL server-side independently of the client's `catalog-url.ts`
check (https only, reject loopback/private hosts, require a `catalog.*` host — an SSRF guard, not
just UX), 10s timeout, ~4MB cap, `text/plain` response with a day-long cache header.

**`scripts/dev-api.ts`** (`npm run dev:api`) implements all three endpoints from the exact same
shared modules as the production functions, so the whole feature is buildable and e2e-testable
under `ng serve` + `proxy.conf.json` without any hosting account — this is what let every phase of
this feature ship and get manually verified before Vercel was ever touched.

## Runtime wiring — multi-school by default, not NDSU-only

`src/app/data/school-dataset.ts`'s `SchoolDataset` is the unit every part of the app now consumes:
`courses`, `program`, `presets`, and provenance (`origin: 'BUILT_IN' | 'IMPORTED'`). `SchoolRegistry`
(`src/app/data/school-registry.ts`) holds `BUILT_IN_DATASETS` (currently just NDSU) plus whatever a
session has imported, the latter persisted to `localStorage` (`criticalpath.schools.v1`) — a
deliberate, disclosed exception to "all state lives in the URL," since a parsed catalog is too large
for a query param. `PlannerStore.dataset` reads whichever `SchoolDataset` `programId` currently
points at; `setProgramId()` resets every student-specific signal and re-derives from the new
school's own presets. `docs/02-data-model.md` covers the shape in full; `engine/` itself needed
**zero changes** — `buildSchedulingContext`/`generateRiskReport` were already fully generic over
`Program`/`Course[]`.

`components/school-switcher/` replaces the old decorative header label: a popover listing every
`SchoolRegistry` entry (checkmark on the active one, an "imported" tag + remove control on imported
schools), plus the "Add a school from its catalog URL…" row that opens the import dialog.

## Bundle impact

`CatalogImportTrigger` (`src/app/ingestion/catalog-import-trigger.ts`) is a tiny, dependency-free
signal service that eager code (`school-switcher.ts`, `app.ts`) injects instead of the heavy
`CatalogImportStore` — the store itself (and its whole dependency graph: parse-runner, prompts,
extract-courses/-program, catalog-client) is only reachable through the `@defer (when
catalogImportOpen())` block around `<app-catalog-import />` in `app.html`, and watches the trigger
via a constructor `effect()` to start itself once its chunk has actually loaded. Without this split,
Angular's `@defer` code-splitting doesn't apply — any eager `inject()` of the heavy store pulls its
whole graph into the initial bundle regardless of where the *component* is deferred. Confirmed via
`ng build`: initial bundle 915.22kB (pre-existing `cytoscape`/`cytoscape-dagre` overage, unrelated to
this feature — `angular.json`'s budget was raised to 1MB to give this some headroom), lazy
`catalog-import` chunk 36.99kB (the raw-HTML auto-detect fallback's second system prompt/few-shot and
`trim-html.ts` added well under 1kB here).

## Offline validation and the demo-safety net (`scripts/ingest-catalog.ts`)

```bash
npm run ingest:catalog -- --url <course-description-url> --school <slug> \
  [--extra-url <another-subject-course-description-url>]... \
  [--program-url <curriculum-url>] [--label "Display Name"]
```

`--extra-url` (repeatable) mirrors the live store's multi-subject import above — each must be on the
same catalog domain as `--url`, and the combined, deduped course set feeds one shared prereq-parse
cache and one `knownCourseIds` set for the program auto-detect call, same as the runtime flow.

The Node-side mirror of the runtime flow — same extraction/parsing/validation modules, no CORS
problem since it's not a browser — used to (a) validate the pipeline against real CourseLeaf schools
beyond NDSU (`docs/04-parser-spec.md`'s original "2-3 other schools" ask), and (b) optionally
pre-bake a school as a `BUILT_IN` fallback dataset for demo resilience if the live relay is ever
rate-limited. It writes `<slug>.courses.parsed.json`, `<slug>.program.json`, and a
`<slug>.dataset.ts` module (following `ndsu-cs-bs.dataset.ts`'s pattern) — the module is **not**
wired in automatically; a human reads the program JSON (auto-detected requirements get the same
scrutiny here as the runtime "Try auto-detect" flow) before adding one import + one array entry to
`school-registry.ts`'s `BUILT_IN_DATASETS`. Running this against real schools requires a real
`ANTHROPIC_API_KEY` and costs money, so — like `npm run parse:prereqs` — it's a deliberate, manual
step, not something CI or a build runs.

## What this still does not change

- **No backend, no database, no auth.** The two Vercel Functions are stateless relays; imported
  catalogs live in `localStorage`/component state, never a server-side write.
- **Term-offering data.** Imported courses default to the same `DEFAULT_ASSUMED`/`LOW` three-tier
  confidence system the hand-seeded NDSU data uses when it doesn't know something for real —
  correctable in the existing `offering-editor`, which already works on any school since it just
  reads `store.courses()`.
- **Stage 2 parsing, validation, cycle-breaking, stub generation** — entirely unchanged; Stage 0/4
  only replace what used to be a human transcription step.

## e2e coverage

`e2e/catalog-import.spec.ts` drives the full URL → build → import flow (plus a bad-URL rejection, an
Escape-to-cancel case, the raw-HTML auto-detect fallback above — mocked so the curriculum URL
returns a page with no `sc_courselist` table and asserting `/api/parse-program`'s request body
carries `html`, not `rows` — and multi-subject import: adding a second subject then successfully
auto-detecting a `Program` that references a course only the second subject knows about, plus a
domain-mismatch inline rejection with no network call) via `page.route` mocks of
`/api/fetch-catalog`/`/api/parse-prereqs`/`/api/parse-program` against the real captured NDSU HTML
fixture (and a small hand-written MATH fixture, `testing/courseleaf-math-sample.ts`, for the
second-subject cases) — zero network cost, zero Claude spend, runs on both Playwright projects.
`e2e/console-error-sweep.spec.ts` additionally opens the switcher and the import dialog as part of
its zero-console-errors sweep.
