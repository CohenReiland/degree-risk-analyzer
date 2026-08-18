# 11 — Live Catalog Ingestion: Built

**Status: built.** A judge (or a user in the deployed app) can paste another school's degree-
requirements URL into the "Add a school" dialog and that school becomes genuinely usable —
selectable in the header switcher, has demo presets, and the risk engine runs against it — with zero
code changes and zero manual data entry beyond the review screen described below. This document is
the as-built record; it superseded the original design-only spec (the two blockers that spec called
out — needing a serverless function, and needing somewhere to run one — are both resolved: two small
Vercel Functions plus a local dev-API stand-in for `ng serve`, see "The serverless relay" below).

**Aug 17 update — requirements-first is now the primary flow, not a stretch add-on.** The dialog
used to open by asking for a single course-description URL (e.g. the CS subject), with degree-
requirements auto-detect as an optional later step gated behind manually anticipating every cognate
subject (math, stat, etc.) first — a real CS major's requirements page references MATH/STAT course
ids that don't exist yet at that point, so `validateProgram()`'s cross-reference check rejected the
auto-detected `Program` outright unless the user had already guessed to import those subjects too.
The dialog now opens by asking for the degree-requirements page itself, deterministically works out
every subject it references, and auto-fetches each of those subjects' course pages *before* ever
asking Claude to structure the `Program` — so a cognate-subject reference no longer has to be
anticipated by the user at all. The original catalog-first flow (course-description URL first, then
optional manual auto-detect) still exists in full, reachable via an explicit "Or start from a course
catalog instead" escape hatch — see "Two entry paths, one tail" below.

## Two entry paths, one tail

```
PRIMARY — requirements-first, submitRequirementsUrl():

Degree-requirements / curriculum URL
  -> GET /api/fetch-catalog?url=...            (api/fetch-catalog.ts — SSRF-guarded HTML relay)
  -> extractProgramRowsFromHtml(html)           (src/app/ingestion/extract-program.ts)
  -> subjectsFromRows(rows)                     (src/app/ingestion/discover-subjects.ts — pure, no
     -> zero rows: subjectsFromHtml(html)        network; the HTML fallback is best-effort, used only
                                                  when the page doesn't fit CourseLeaf's table shape)
  = subject codes referenced by the degree, e.g. ["CSCI", "MATH", "STAT"]

  -> discoverAndImportSubjects(domain, subjects)  (sequential, up to MAX_AUTO_SUBJECTS = 12; each
       for each subject:                           subject reuses the exact Stage 0 pipeline below —
         GET /api/fetch-catalog?url=.../descriptions/{subject}/                                    a
         -> extractCoursesFromHtml(html)                                                             per-
         -> POST /api/parse-prereqs { inputs } -> runPrereqParse(...) -> extractedToCourse(...)      subject
       a subject that fails (network error, no courses found) is recorded into unresolvedSubjects     failure
       and skipped — never aborts the others                                                          is soft
  = Course[] (deduped across every successfully-discovered subject)

  -> POST /api/parse-program { rows, knownCourseIds, ... }        (api/parse-program.ts)
     (falls back to { html: trimHtmlForModel(html), ... } if extractProgramRowsFromHtml found 0 rows)
  -> validateProgram(raw, knownCourseIds)       (src/app/parsing/validate-program.ts)
  = Program, straight to the review screen on success

  On ANY failure once at least one subject imported successfully: lands on PROGRAM (below) with
  those subjects' courses already populated and unresolvedSubjects surfaced, so "add another
  subject" + the manual picker are the safety net, not a dead end.

FALLBACK — catalog-first, reachable via switchToManualEntry(), submitUrl():

Course-description URL
  -> GET /api/fetch-catalog?url=...            (same relay, URL-agnostic)
  -> extractCoursesFromHtml(html)               (src/app/ingestion/extract-courses.ts — pure, no network)
  -> POST /api/parse-prereqs { inputs }         (api/parse-prereqs.ts — holds ANTHROPIC_API_KEY)
  -> runPrereqParse(...)                        (src/app/ingestion/parse-runner.ts — shared with the
                                                  offline scripts/parse-prereqs.ts script)
  -> extractedToCourse(...)                     (src/app/ingestion/build-course.ts)
  = Course[]

  "Add another subject" (addAnotherSubject, repeatable) and "Try auto-detect" against a degree-
  requirements URL (tryAutoDetectProgram) are both still available from PROGRAM, unchanged — see
  "Multi-subject import" and "Stage 4" below for the mechanics either path shares.

BOTH PATHS CONVERGE:

Manual requirement picker (always available, E1)
  -> checkbox list over the parsed Course[] + a credits field
  = Program (src/app/components/catalog-import/requirement-picker/)

Program + Course[] -> derivePresets(...) -> SchoolDataset -> SchoolRegistry.add() -> PlannerStore.setProgramId()
```

Every step above is driven by `CatalogImportStore`'s phase machine:

```
Primary:  IDLE -> REQUIREMENTS_URL -> FETCHING_REQUIREMENTS -> EXTRACTING_REQUIREMENTS
                -> DISCOVERING_SUBJECTS -> PARSING_PROGRAM -> PROGRAM -> REVIEW
Fallback: REQUIREMENTS_URL -> URL -> FETCHING -> EXTRACTING -> PARSING -> PROGRAM -> REVIEW
```

rendered by `components/catalog-import/` (mounted once in `app.html`, behind `@defer` so its chunk —
and the whole ingestion dependency graph — never loads until a user actually opens it; see "Bundle
impact" below). `PROGRAM` is the same `requirement-picker` sub-view either way, and `REVIEW` is the
same review screen either way — only how the `Program` draft got built differs.

## Stage -1 — subject discovery (`src/app/ingestion/discover-subjects.ts`)

Pure, deterministic, no network, no LLM — same philosophy as Stage 0/4's extractors below, and
reusable from both `CatalogImportStore` and `scripts/ingest-catalog.ts`. Two functions:

- `subjectsFromRows(rows)` — the cheap, common path: every `COURSE` row's `options` from
  `extractProgramRowsFromHtml` (Stage 4, below) already carries real, deterministically-extracted
  course ids, so pulling the subject prefix off each one (`/^([A-Z]{2,5})\s+\d{3}[A-Z]?$/`) and
  deduping in first-seen order needs no LLM round trip at all.
- `subjectsFromHtml(html)` — used only when `extractProgramRowsFromHtml` finds zero rows (the page
  doesn't fit CourseLeaf's `table.sc_courselist` shape). Looser by necessity: a plain
  `/\b([A-Z]{2,5})\s+(\d{3}[A-Z]?)\b/g` scan over the page's stripped text. Deliberately
  over-inclusive rather than under — a false positive just means an extra subject page gets fetched
  and likely comes back `EXTRACT_EMPTY` (soft-skipped, see `discoverAndImportSubjects` below); a
  false negative just falls through to the existing manual "add another subject" safety net.

`CatalogImportStore.discoverAndImportSubjects(domain, subjects)` then fetches
`https://catalog.{domain}/course-catalog/descriptions/{subject}/` for each discovered subject in
sequence (not parallel — respects the same per-IP relay rate limits `addAnotherSubject` already
respects), capped at `MAX_AUTO_SUBJECTS = 12` to bound worst-case cost against a malformed page or an
over-eager `subjectsFromHtml` match. Each subject reuses `runImportPipeline` — the exact
FETCHING → EXTRACTING → PARSING body described in Stage 0 below — unchanged; a per-subject failure
is soft (recorded into `unresolvedSubjects`, loop continues) since one wrong subject guess shouldn't
block every other subject that did resolve.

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
`[0]` always the "primary" subject) is the shared fix underneath *both* entry paths:
`discoverAndImportSubjects` (Stage -1, above) drives it automatically on the primary path, and the
fallback path's PROGRAM-phase screen still has a manual "add another subject" field
(`addAnotherSubject`) doing the exact same append rather than replace — first-seen-id-wins dedup
into `extractedCourses`/`parsedCourses`, same `FETCHING -> EXTRACTING -> PARSING` pipeline
(`runImportPipeline`) as the first subject either way. A shared `ParseCacheLike` instance spans the
whole import session, so a prereq/coreq string common to two subjects' pages is only parsed (and
billed) once. On the manual path, every additional subject must resolve to the same catalog domain
as the primary one — enforced locally in the store before any network call — and re-adding an
already-imported subject is rejected the same way (the automatic discovery path gets this for free,
since it only ever constructs URLs on the domain the requirements page itself came from, and already
skips subjects already in `importedSubjects()`). `sourceUrl`/`domain`/`subject`/`suggestedId` stay
keyed to the primary (first-imported) subject only, so the dataset's recorded source and the
requirement-picker's suggested id don't depend on import order beyond "which subject came first."
Removing an already-added subject mid-import is a deliberately deferred limitation — nothing
persists until "Import this school," so Cancel is already a full escape hatch.

## Stage 4 — degree requirements

**E1, always available:** `components/catalog-import/requirement-picker/` — a checkbox list over
every extracted course (all selected by default), an editable id/institution/name/degree-type/
catalog-year/credits field set, and a `CREDIT_BUCKET` for whatever credit gap is left after the
selected courses. No LLM involved. This guarantees every imported school is usable regardless of
whether auto-detect below ever fires or succeeds.

**E2 — the same requirements-parsing machinery, reached two ways.** On the primary path it runs
automatically as the last step of `submitRequirementsUrl()`, against the requirements/curriculum URL
the user already pasted first; on the fallback path it's still opt-in, gated behind pasting a
*second*, separate URL into "Try auto-detect" (`tryAutoDetectProgram()`) once at least one subject's
course-description page has already been imported. Either way it's the same pipeline:
`extract-program.ts` deterministically pre-extracts `table.sc_courselist` requirement rows
(`HEADER`/`COURSE`/`CATEGORY`/`SUBTOTAL`, with `orclass` OR-alternatives folded into the preceding
`COURSE` row's `options`), `parsing/program-prompt.ts` sends them to Claude with a schema covering
`Requirement`/`Track`/`ProgramRule`/`CoursePool`, and `parsing/validate-program.ts` cross-references
every referenced course id against the already-known `Course[]` catalog (the strongest check Stage 4
gets, since the full catalog is known by this point — on the primary path, that catalog was just
built specifically to satisfy this check, via Stage -1's subject discovery) before it's ever shown.
**There's no per-field flag vocabulary for a `Program` the way courses have
`PREREQ_UNPARSED`/`PREREQ_AMBIGUOUS`/`STUB`, so "trust unless flagged" doesn't apply here — a
`Program` either passes every check and reaches the review screen, or it fails and both
`submitRequirementsUrl()` and `tryAutoDetectProgram()` fall straight through to the manual picker,
never touching `programDraft`.** Only NDSU's own curriculum page was directly verified against real
markup (see `extract-program.ts`'s doc comment) — this is exactly why the auto-parsed result always
lands on a mandatory review screen rather than being trusted the way Stage 0's course extractor is.

**Raw-HTML fallback, only when `extractProgramRowsFromHtml` finds zero rows:** rather than failing
straight to the manual picker whenever a page doesn't fit the `table.sc_courselist` shape above, both
`submitRequirementsUrl()`/`tryAutoDetectProgram()` (and `scripts/ingest-catalog.ts`'s offline mirror)
instead send Claude the page's own raw HTML — trimmed and hard-capped by
`src/app/ingestion/trim-html.ts`'s `trimHtmlForModel()` (`MAX_HTML_CHARS`, currently 100,000
characters) — and `api/parse-program.ts` picks a second system prompt
(`PROGRAM_SYSTEM_PROMPT_HTML` in `parsing/program-prompt.ts`) that asks the model to find the
requirements itself instead of structuring pre-extracted rows. Same output schema, same
`validateProgram` check, same review screen either way — this only changes *how* the `Program` draft
gets built, not how much it's trusted before use. On the primary path this fallback also determines
which subject-discovery function runs (`subjectsFromRows` vs `subjectsFromHtml`, Stage -1) — rows
found or not is decided once, from the same `extractProgramRowsFromHtml` call, and both discovery and
the eventual `parseProgram` call key off that same result.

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

Mirrors both entry paths, one flag apiece:

```bash
# Requirements-first (primary) — mirrors submitRequirementsUrl()/discoverAndImportSubjects():
npm run ingest:catalog -- --requirements-url <curriculum-url> --school <slug> [--label "Display Name"]

# Catalog-first (fallback) — mirrors submitUrl()/addAnotherSubject()/tryAutoDetectProgram():
npm run ingest:catalog -- --url <course-description-url> --school <slug> \
  [--extra-url <another-subject-course-description-url>]... \
  [--program-url <curriculum-url>] [--label "Display Name"]
```

Exactly one of `--requirements-url`/`--url` is required. On `--requirements-url`, subject discovery
and per-subject fetching reuse `discover-subjects.ts`'s exact `subjectsFromRows`/`subjectsFromHtml`
functions (capped at the same `MAX_AUTO_SUBJECTS = 12`), a per-subject fetch failure is soft-skipped
(mirroring `discoverAndImportSubjects()`'s `unresolvedSubjects` handling — logged and skipped, not
fatal), and the `Program` is parsed from the requirements page's already-fetched rows/HTML with no
second fetch, same as the runtime store does. On `--url`, `--extra-url` (repeatable) mirrors the live
store's manual multi-subject import above — each must be on the same catalog domain as `--url`, and
the combined, deduped course set feeds one shared prereq-parse cache and one `knownCourseIds` set for
the `--program-url` auto-detect call, same as the runtime flow.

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

`e2e/catalog-import.spec.ts` covers both entry paths via `page.route` mocks of
`/api/fetch-catalog`/`/api/parse-prereqs`/`/api/parse-program` — zero network cost, zero Claude
spend, runs on both Playwright projects:

- **Requirements-first (primary):** pasting a curriculum URL whose table references three subjects
  (CSCI/MATH/STAT, using the real captured `COURSELEAF_MAJOR_TABLE_HTML` fixture) auto-discovers and
  fetches all three course-description pages with no further user input, lands directly on the
  review screen (no manual institution/program-name entry, unlike the fallback path below), and
  imports successfully.
- **Catalog-first (fallback), each reached via the "Or start from a course catalog instead" escape
  hatch off the requirements-first entry screen:** the full URL → build → import flow; a bad-URL
  rejection; an Escape-to-cancel case; the raw-HTML auto-detect fallback (mocked so the curriculum
  URL returns a page with no `sc_courselist` table and asserting `/api/parse-program`'s request body
  carries `html`, not `rows`); multi-subject import (adding a second subject then successfully
  auto-detecting a `Program` that references a course only the second subject knows about); and a
  domain-mismatch inline rejection with no network call.

Fixtures: the real captured NDSU HTML (`testing/courseleaf-sample.ts`), a hand-written MATH fixture
(`testing/courseleaf-math-sample.ts`), and the real captured curriculum-table fixture
(`testing/courseleaf-program-sample.ts`, `COURSELEAF_MAJOR_TABLE_HTML`) that also backs
`discover-subjects.spec.ts` and `extract-program.spec.ts`.

`e2e/console-error-sweep.spec.ts` additionally opens the switcher and the import dialog as part of
its zero-console-errors sweep.
