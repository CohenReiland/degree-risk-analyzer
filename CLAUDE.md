# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **SCOPE NOTE (updated Aug 10):** Phase 1 (`src/app/engine/`), Phase 2 (the UI build), and Phase 3
> (the offline Claude parser, `scripts/parse-prereqs.ts`, run for real against NDSU catalog data,
> output committed — see "Data flow" below) are all complete and merged — pure TypeScript engine,
> full Angular UI wired to it. The **Aug 17–20 polish phase** — design pass, copy pass, error/empty
> states — is *also* done, and the X-ray tab / cost-of-delay / share-link P1 stretch features are
> built on top of that. Actual build pace ran far ahead of the calendar in `docs/07-timeline.md`;
> see that doc's status update for the full picture. **The entire "manual plan generation" idea on
> the Plan tab is now built**, in two slices: custom gen-ed cards (replacing
> `StudentState.genEdCreditsCompleted` and the `CREDIT_BUCKET` filler mechanism entirely), and the
> "Generate Schedule" button + click-to-inspect — see "Current simplifications" and "Done, for
> reference" below for both.
>
> **Live multi-school catalog ingestion — previously P2/stretch, explicitly deferred — is now built
> front-to-back**, per an explicit "I do not want to scope down" instruction: a user pastes another
> school's CourseLeaf catalog URL into the header's "Add a school" flow and that school becomes
> genuinely usable (selectable, has demo presets, the risk engine runs against it), backed by two
> small stateless Vercel Functions and a local dev-API stand-in for `ng serve`. Full write-up:
> `docs/11-catalog-ingestion-spec.md`. This is also what unblocks deployment — see "Net-new
> screens"/"Live catalog ingestion" below for the build, and `docs/05-architecture.md`'s deployment
> checklist for what's left there. Test suite as of this pass: `ng test` green (unit) and
> `npm run e2e` green (Playwright, both projects) — see "Done, for reference" below for exact
> counts before this feature landed; run the suites directly for current numbers rather than
> trusting a number in this note to stay fresh.
>
> **What's actually left, in priority order:**
> 1. A manual incognito/slow-connection pass (`docs/09-submission-checklist.md`). The Playwright
>    mobile-viewport + console-error automation is done — see "Done, for reference" below.
> 2. Running `scripts/ingest-catalog.ts` against 2–3 other CourseLeaf schools for the scale-story
>    screenshot (`docs/04-parser-spec.md`) — code is done, but this specific step is a manual,
>    user-run action: it needs a real `ANTHROPIC_API_KEY` and costs money, and (per
>    `docs/04-parser-spec.md`'s STATUS block) couldn't be executed from the sandbox this feature was
>    built in, since that environment only had network access to `catalog.ndsu.edu`.
> 3. The 500-word write-up and 2-minute demo video (`docs/09-submission-checklist.md`) — now with a
>    real live-import scale-story moment to show instead of a hedge.
> 4. Deployment and final submission — the code side (`vercel.json`, both API functions, the
>    `dist/degree-risk-analyzer/browser` output path) is done; what's left is the account-level
>    steps only a human can do (connect the GitHub repo to Vercel, paste the real API key into its
>    dashboard, click deploy) — see `docs/05-architecture.md`'s deployment checklist. Still don't
>    start this without being asked; it's unblocked, not pre-approved.
>
> **Week-of-Aug-17 plan (submission deadline Aug 20):** three passes, in order, ahead of the
> submission-mechanics list above. **1. Finish catalog/requirements ingestion** — reworking "Add a
> school" to ask for the degree-requirements URL first, deterministically discover every subject it
> references (e.g. a CS major needing MATH/STAT cognates), and auto-import each of those subjects'
> catalogs before running Stage 4's Program parse, instead of today's catalog-first flow where a
> missing cognate subject silently fails auto-detect. The existing catalog-first flow stays as a
> fallback entry point. **2. A full visual style rework** across the app — not yet scoped in detail.
> **3. Record the 2-minute demo video and submit.** Extraction robustness for oddly-formatted catalog
> pages (a separate, known pain point) is explicitly deferred past this pass.
>
> **Fixed during item 1's verification pass:** `npm run e2e` was hanging for 15–30s per test and
> failing on 5 of 7 `catalog-import.spec.ts` scenarios — not new breakage from the requirements-first
> rework (confirmed pre-existing via `git stash` against clean `HEAD`), but a genuine, previously
> undiscovered production bug in `components/catalog-import/requirement-picker/requirement-picker.ts`'s
> constructor `effect()`: it read `selectedIds()` and then wrote a brand-new `Set` back to that same
> signal every run, and since Angular's default signal equality is reference-based, that write always
> looked like a change — so the effect re-triggered itself forever, pegging the tab's main thread
> hard enough that it stopped responding to anything (which is what actually explained the "loop" a
> 30-minute-stuck `ng test` background run was independently misread as around the same time — that
> one turned out to be an unrelated Vitest worker-teardown hang on this Windows box, unblocked by
> killing the stuck process; the two issues were coincidental, not the same bug). This would have hung
> the browser for real for *any* user who ever completed "Add a school," not just under test mocks —
> fixed by wrapping the read+write in `untracked()` so the effect only reacts to `courses()` changing.
> `ng test` (323 passed/1 skipped) and `npm run e2e` (17/17, ~10s total) are both actually green now.
>
> **Item 2 (visual style rework) is done.** Scoped via a Claude Design project, "UH Wireframes and
> design spec" (`projectId 21ad6f99-491a-4b9a-9abb-016681aba792`) — its `Wireframe Rework.dc.html`
> (three click-through frames explicitly tagged with the real `app-*` component selectors, confirming
> this was a re-skin against the existing structure, not a rebuild) and `New Logo.dc.html` (5 icon
> options; "1d — risk ring on endpoint" was selected) supersede the original "Critical Path Design
> System" project's teal Ink & Ice palette for this pass — see "Design system source of truth" below.
> New palette: `#7C7FFB` indigo accent (was teal `#5FE3D0`), `#39C88E` green stable tier (was neutral
> gray — a deliberate semantic shift in the new spec), `#F0B429` amber warning, `#F0506E` critical,
> Inter + Roboto Mono (was Plus Jakarta Sans + IBM Plex Mono). Same token *names* in `src/styles.css`,
> only values changed, per this file's existing "don't rename tokens as a driveby" convention. A new
> icon-only logo (`public/logo.svg`) sits next to the header wordmark. `prereq-graph.ts`'s hardcoded
> Cytoscape hex values were updated by hand alongside the CSS tokens (canvas can't read CSS custom
> properties — same constraint noted below). `ng test` (367 passed/1 skipped) and `npm run e2e`
> (19/19) both green after the reskin.

## What this is

Critical Path is a Pathfinders Challenge 2026 submission (Category 01: Degree Planning & Discovery).
It reads a university course catalog, builds the prerequisite graph, and computes: *if a student
fails or drops a given course, how many extra terms does graduation take?* Full pitch and rubric
alignment: `docs/00-brief.md`.

The full doc set in `docs/` is the source of truth for design decisions — this file only summarizes
what's needed to be productive; read the relevant doc before making an architectural call.

## Decisions locked (do not revisit without cause)

- **Angular 19+, standalone components, signals for state.** No NgModules.
- **No backend, in the sense that matters.** Static SPA — the risk engine runs entirely client-side,
  with no database, no auth, no persistent server state. See `docs/05-architecture.md`. **Amended by
  the live catalog-ingestion feature** (`docs/11-catalog-ingestion-spec.md`, built): two small
  stateless Vercel Functions now exist (`api/fetch-catalog.ts`, a secret-free CORS relay;
  `api/parse-prereqs.ts`/`api/parse-program.ts`, which do hold `ANTHROPIC_API_KEY`) so a *second*
  school's catalog can be parsed live when a user imports it. This is scoped narrowly — a rate
  limiter and an env-var kill-switch, nothing more — specifically so it doesn't become the kind of
  backend this decision is actually protecting against.
- **Claude is used offline only for NDSU's own build-time data** (`scripts/parse-prereqs.ts`, built
  — see `docs/04-parser-spec.md`). That script's output is a committed JSON file; re-running it
  requires a real `ANTHROPIC_API_KEY` (see `.env.example`) and is not something normal UI/polish
  work needs to touch. **This no longer describes every use of Claude at runtime** — the
  catalog-ingestion relays above do call Claude in the request path, but only for the optional
  "Add a school" flow a user explicitly triggers, never for anything on the default NDSU path a
  judge sees by default.
- **No auth, no database, no live registration integration.** Client-side state + URL query param
  for the default NDSU flow; imported schools additionally persist to `localStorage` (a disclosed,
  deliberate exception — a parsed catalog is too large for a URL param — see
  `docs/11-catalog-ingestion-spec.md`). Full out-of-scope list: `docs/01-scope.md`.

## Commands

```bash
ng serve                  # dev server at localhost:4200
ng build                  # production build -> dist/degree-risk-analyzer
ng test                   # run all specs (Vitest runner via @angular/build:unit-test)
ng test --include=src/app/engine/prereq.spec.ts   # run a single spec file
ng test --filter="satisfies"                      # run tests matching a name pattern
ng test --watch                                   # watch mode
```

There is no lint script configured in this repo.

## Angular CLI is mandatory for scaffolding

**Always generate new components, services, directives, pipes, interfaces, etc. with the Angular
CLI (`ng generate` / `ng g`) instead of hand-writing the files.** This keeps generated files
consistent with `angular.json` schematics config (selectors, standalone flag, style file, spec
file) and keeps `angular.json`/`tsconfig` in sync automatically.

```bash
ng g c components/risk-header      # component
ng g s engine/risk                 # service
ng g interface engine/types/course # interface
ng g pipe ...                      # pipe, directive, etc. — same pattern
```

More generally: prefer an `ng` (or `ng add`) command over a manual edit whenever one exists —
e.g. adding a package that has a schematic, or scaffolding config — rather than hand-editing
`angular.json` or creating boilerplate files by hand.

## Architecture — the one rule that matters

**`src/app/engine/` must import nothing from `@angular/*` and must make no network calls.** It is
pure TypeScript over plain data. This is deliberate (`docs/05-architecture.md`):

1. Tests run as plain Vitest specs — no TestBed, no component harness.
2. The engine can be run and sanity-checked from a script without a UI (`scripts/engine-demo.ts`) —
   this is how it was validated during the engine-only phase, per `docs/07-timeline.md`'s
   "Mon–Thu, engine only, no UI, do not open a browser."
3. If UI work runs out of time later, the engine still demonstrably works on its own.

Everything Angular-specific (components, the `PlannerStore` signals service, Cytoscape wrapper)
consumes the engine's pure functions — it never reaches into engine internals or duplicates logic.

### Engine module breakdown (`docs/03-risk-model.md` is the algorithm spec)

| File | Responsibility |
| --- | --- |
| `engine/types.ts` | Domain types — `Course`, `ReqNode` (boolean prereq tree), `Program`, `StudentState`, computed output types (`PlanResult`, `CourseRisk`, `RiskReport`). Full shapes in `docs/02-data-model.md`. |
| `engine/prereq.ts` | A0: `satisfies(node, completed)` — recursive boolean tree walk over `ReqNode` (AND/OR/N_OF/STANDING/CREDITS/PLACEMENT/NARRATIVE). Prereqs are trees, never flatten to a list — that's the most common and most wrong shortcut. |
| `engine/graph.ts` | A1: build the course DAG, cycle detection (break lowest-confidence edge, warn, never hang), stub courses for referenced-but-missing IDs, prune to the reachable subgraph, memoized `computeGraphMetrics()` (downstream sets + chain depth, one O(V+E) pass). |
| `engine/scheduler.ts` | A2: greedy earliest-finish scheduler (`buildSchedulingContext(program, courses, trackId?)` once, then `schedule(state, ctx, options?) -> PlanResult`), term-aware (a course only fills a term it's actually offered in), prioritized by a term-aware `criticality`/`depth` tiebreaker, not just prereq order. `ScheduleOptions.notBefore` pins a course's earliest term — that's what `risk.ts` uses for the counterfactual. `ScheduleOptions.pinnedTerm` soft-pins a course to an *exact* term (the Plan tab's drag-and-drop), force-placing it even past a normal prereq/offering/credit-cap violation and recording the violation in `PlanResult.pinWarnings` rather than blocking it. |
| `engine/risk.ts` | A3: `delayIfFailed(course, state, ctx, baseline, pinnedTerm?)` — the headline metric. Re-runs the scheduler with the course's completion pushed to its next offering after the baseline term, diffs `termsToGraduate`. Forwards `pinnedTerm` into both the baseline and every counterfactual run, excluding a course's own pin from its own counterfactual (the whole point is simulating it pushed later). `generateRiskReport(state, ctx, options?)` wraps it into the full `RiskReport`. ~25 schedule runs per recompute; cheap. |

Each module has its own `*.spec.ts` (not one combined `engine.spec.ts`) — `prereq.spec.ts`,
`graph.spec.ts`, `scheduler.spec.ts`, `risk.spec.ts` — plus `ndsu-integration.spec.ts`, which runs
the full pipeline against the real NDSU data via `engine/testing/ndsu-fixture.ts`. There's also a
console-only sanity script, `scripts/engine-demo.ts` (`npx tsx scripts/engine-demo.ts`), useful
when debugging the engine without going through the UI.

**Current simplifications in effect for this phase** (see `docs/07-timeline.md` and `docs/03-risk-model.md` A4):
- A4 (backward-pass slack/CPM) is **skipped for MVP**. Critical path is derived as `delayIfFailed > 0`
  instead of a true CPM slack calculation.
  *Worth prototyping later, not in scope now:* replacing this proxy with a real backward-pass CPM slack
  calculation (full spec in `docs/03-risk-model.md`) would make the "N courses with zero slack"
  language in the risk header backed by real math instead of a proxy. Low priority — the current proxy
  is disclosed and already defensible — but worth a spike if a slow week ever shows up.
- Gen-ed credit is tracked via student-added **custom gen-ed cards**, not a single completed-credit
  number. `StudentState.genEdCreditsCompleted` and the old `CREDIT_BUCKET` filler-scheduling logic
  in `engine/scheduler.ts` are gone; program `CREDIT_BUCKET` requirements are now fully inert (never
  scheduled), but `SchedulingContext.totalGenEdCredits` still sums them as a reference target
  (`components/add-gen-ed-card/` shows "N of ~39 credits added" against it). A custom card
  (`CustomCourse` in `engine/types.ts`: just `{ id, credits }`) is converted to a synthetic `Course`
  flagged `CUSTOM` (`customCourseToCourse` in `engine/scheduler.ts`) and scheduled into a term
  exactly like any required course — draggable, pinnable, and completable on the Plan tab the same
  way a real course is, via the same `toggleCompleted`/`setPinnedTerm`/`assignCompletedToTerm`
  machinery (no special-casing needed, since those are already generic over `CourseId`).
  `PlannerStore.customCourses`/`addCustomGenEdCard`/`removeCustomGenEdCard` hold and mutate the list,
  layered onto the catalog the same way `offeringOverrides` already was — deliberately kept off
  `StudentState` (see `docs/02-data-model.md`'s STATUS callout). `CUSTOM`-flagged courses are
  excluded from `RiskReport.courses`/`keystones` (`risk.ts`) and from `computeXrayRanking`
  (`graph.ts`) — they're student-declared, not real catalog data, and must never show up as a
  risk/keystone/bottleneck row. Each preset seeds one pre-completed custom card
  (`PRESET_CUSTOM_COURSES` in `src/app/data/preset-students.ts`) carrying the same credit totals the
  old `genEdCreditsCompleted` values used (18/30/33).
  *Separately, still just an idea, not in scope:* tracking gen-ed progress at the individual
  **catalog** course level (which specific gen-ed a student took, not just a raw credit count) would
  need gen-ed courses added to the parsed catalog data and program requirements, which the parser
  and dataset don't model today. Lower priority than the custom-card approach above, which solves
  the same underlying gap without that cost.
- Term offering data (`Offering.terms`) defaults to `['FALL','SPRING']` with `DEFAULT_ASSUMED`/`LOW`
  confidence when not otherwise known — this is a first-class, visible assumption, not a silent guess.
- **The Plan tab's term layout is a manually-generated snapshot, not a live view.** Every other view
  (header, keystone list, graph, X-ray) still recomputes live off `PlannerStore.report()` on every
  edit. `term-plan` instead reads `PlannerStore.generatedPlan` — a `PlanResult | null` signal that
  only advances via `generateSchedule()` (`generatedPlan.set(this.report().baseline)`), never as a
  side effect of a `computed()`. `generateSchedule()` is called: explicitly by the Plan tab's
  "Generate Schedule" button; internally by `applyPreset()` and the constructor's `loadFromUrl()`
  success path, so picking a preset or opening a shared link still shows a populated grid
  immediately; and internally by the three direct-placement mutators — `setPinnedTerm`, `unpinTerm`,
  and drag-and-drop's underlying calls to them — so dragging a chip updates the grid right away, the
  same as it always has. It is deliberately **not** called from `toggleCompleted`, `setOfferingTerms`,
  `addCustomGenEdCard`, or any of the other "upstream" setters (`setMaxCreditsPerTerm`,
  `setWillTakeSummer`, `setStartTerm`, `setEntryTerm`, `setTrackId`) — completing a course or editing
  offering terms still applies immediately (the checkbox ticks, the header/keystones update live),
  but the Plan tab's chip *positions* stay frozen until Generate Schedule is clicked again.
  `PlannerStore.planIsStale` (`generatedPlan() !== null && generatedPlan() !== report().baseline`) is
  a cheap reference check — Angular's computed memoization means `report()` only returns a new object
  when a real dependency changed — and drives the Plan tab's "Your plan has changed" banner.
  `removeCustomGenEdCard` additionally scrubs the deleted id out of `generatedPlan.terms` directly
  (not just `completed`/`pinnedTerms`/`completedTermAssignments`), so deleting a placed/pinned custom
  card can't leave a dangling chip referencing a course that no longer exists in `store.courses()`.
  This resolves two design questions `docs/06-ui-spec.md` originally left open: **pins/drags apply
  immediately** rather than also waiting for the button (a drag that didn't visibly move would read
  as broken), and **the Plan tab auto-generates on preset load** so it's never empty on first view.
  Click-to-inspect reuses this same live/frozen split cleanly, since it doesn't touch either signal —
  clicking a real course's badge (guarded off for `CUSTOM`-flagged chips, which have no offering
  terms worth editing) just calls the existing `store.selectCourse(id)`, opening the same
  `offering-editor` panel a keystone row or graph node already opens.

### Data flow (build time vs runtime)

```
build time:  catalog data -> scripts/parse-prereqs.ts -> src/assets/data/*.json  (committed)
runtime:     static JSON  -> PlannerStore signals -> computed(report) -> components
```

Seed data lives at `src/assets/data/ndsu-csci-courses.json` and
`src/assets/data/ndsu-cs-bs.program.json` — real NDSU CSCI course/program data with verbatim
prereq strings, extracted from `catalog.ndsu.edu`. Those `prereqRaw` strings are parsed into
`ReqNode` trees by `scripts/parse-prereqs.ts` (`npm run parse:prereqs`, needs `ANTHROPIC_API_KEY`),
which validates every tree Claude returns (schema shape, depth ≤5, no hallucinated course ids —
`src/app/parsing/validate.ts`) before committing the result to
`src/assets/data/ndsu-cs-bs.courses.parsed.json`. `src/app/data/ndsu-cs-bs.dataset.ts` imports that
file directly and is what `PlannerStore` actually consumes at runtime — layering on manual
offering/prereq overrides (`OFFERING_OVERRIDES`/`PREREQ_OVERRIDES`, real data reported by a current
NDSU CS student, e.g. STAT 367 is fall-only and STAT 368 requires it) that aren't the parser's
concern (see `docs/10-offering-strategy.md`).

`src/app/engine/testing/ndsu-fixture.ts` is a **separate, hand-transcribed** version of the same
~50 trees, used only by engine specs (excluded from the app build via `tsconfig.app.json`) — do not
wire it into runtime code. It doubles as ground truth: `src/app/data/ndsu-cs-bs.dataset.spec.ts`
diffs the parser's committed output against it on every `ng test` run, so a bad re-parse would be
caught immediately rather than shipped silently.

## UI architecture (Phase 2 — `docs/05-architecture.md` and `docs/06-ui-spec.md` are the specs)

Guiding constraint from `docs/05`: **a judge opens one URL and it just works** — no login, no
backend, no cold start. `ng build` → static `dist/` → done.

### `PlannerStore` — the one state service

A single root-provided signals service. No NgRx, no other state services — the state is one
object, and `computed()` is the entire reactivity model:

```ts
@Injectable({ providedIn: 'root' })
export class PlannerStore {
  readonly completed = signal<Set<CourseId>>(new Set());
  readonly programId = signal('ndsu-cs-bs');
  readonly maxCredits = signal(15);
  readonly offerings  = signal<OfferingMap>(defaultOfferings);

  readonly graph  = computed(() => buildSchedulingContext(PROGRAM, COURSES, this.trackId()));
  readonly report = computed(() => generateRiskReport(this.studentState(), this.graph()));
  readonly keystones = computed(() => this.report().keystones);
}
```

Illustrative, not literal — `PROGRAM`/`COURSES` above were hardcoded NDSU constants from the
single-school phase; since live catalog ingestion landed, the real `PlannerStore` reads
`this.dataset().program`/`.courses` (`dataset` a computed off `programId` via `SchoolRegistry`), and
`programId` is a real, live signal (`setProgramId()`), not the dead placeholder it names above once
were. See `docs/11-catalog-ingestion-spec.md`'s "Runtime wiring" section for the actual shape.

Toggling one checkbox or one offering-term recomputes the whole `RiskReport` and every view
updates — no manual invalidation, no subscriptions. Components only ever read `PlannerStore`
signals and call engine functions (`buildSchedulingContext`, `generateRiskReport`, `schedule`,
`delayIfFailed`) — they never touch engine internals (`buildGraph`, `computeGraphMetrics`, etc.)
directly. Persist `StudentState` to a URL query param (base64 of a compact form) via
`ActivatedRoute`/`Router` so a plan is shareable with zero backend — imported schools are the one
exception, see the "No auth, no database" decision above.

### Component build order (`docs/07-timeline.md`'s Aug 8–9 weekend — build in this order)

Order matters: build what carries the demo first, so running out of time degrades gracefully.
Generate every one with `ng g c components/<name>` (never hand-write), per the Angular CLI rule
above.

| Order | Component | Role |
| --- | --- | --- |
| 1 | `planner.store.ts` + page shell | Wires the engine to signals; nothing renders without this |
| 2 | `components/risk-header/` | Grad term + risk band — the first thing a judge sees, must render on load with real preset data (no empty/onboarding state) |
| 3 | `components/keystone-list/` | **The money component.** Ranked `CourseRisk[]` cards, sorted `delayIfFailed` desc, top 5 expandable. "Make it good, not fast." |
| 4 | `components/preset-students/` | 3 buttons, written as characters (sophomore on-track / junior who failed a gate course / transfer with scattered credits) — this *is* the demo |
| 5 | `components/course-picker/` | Searchable completion checkboxes, grouped by level |
| 6 | `components/offering-editor/` | **The centerpiece interaction** (docs/06 promotes it above the graph). Fall/Spring/Summer toggle per course; the whole report recomputes live and the header's grad term animates (~400ms) to its new value. Two bulk presets: Optimistic (every course both terms) / Realistic (300/400s alternate, capstones locked). Also doubles as the click-to-inspect panel for the Plan tab (see the `term-plan` row below) via `PlannerStore.selectedCourseId`/`selectCourse(id)` — it's mounted once, globally, in `app.html`, and self-gates its detail panel on whether a course is selected. The offering toggle itself still writes immediately regardless of which tab is open; only the Plan tab's own term layout is gated behind Generate Schedule. |
| 7 | `components/prereq-graph/` | Cytoscape.js + `cytoscape-dagre` wrapper. Critical path in red border/weight (`delayIfFailed > 0`, since A4 is skipped). Hover → highlight downstream subtree via `.successors()`. Init in `ngAfterViewInit` with a sized container; use an `effect()` that **restyles**, not rebuilds, on report change (rebuilding flickers). **Most cuttable piece** — the keystone list + offering editor already carry the demo without it. |
| — | `components/term-plan/` | Secondary "Plan" tab — a continuous timeline: `components/add-gen-ed-card/` for adding custom gen-ed cards, an "Unplaced" tray for completed courses with no assigned term, past terms (`entryTerm`..`startTerm`), a "Now" divider, then the projected schedule from `PlannerStore.generatedPlan` (a frozen snapshot of `PlanResult`, not the live `baseline`) with critical-path courses marked. Every chip has a completion checkbox (same `toggleCompleted()` as the Courses tab) and is a CDK drag source; dropping reassigns via `assignCompletedToTerm`/`unassignCompleted` (past) or `setPinnedTerm` (future) — custom gen-ed cards flow through all of this identically to a real course id, plus their own delete control (`removeCustomGenEdCard`). Clicking a chip's badge (not custom cards) calls `store.selectCourse(id)` to open the shared offering-editor panel. See "Current simplifications" and "Done, for reference" below for the full `generateSchedule()`/`planIsStale` mechanism. |
| — | `components/school-switcher/` | Replaces the header's old decorative program label. A popover over `SchoolRegistry.all()` (NDSU plus whatever's been imported this session) — checkmark on the active school, an "imported" tag + remove control on non-built-in entries, and a final "Add a school from its catalog URL…" row that opens `components/catalog-import/` (mounted once in `app.html` behind `@defer`, see `docs/11-catalog-ingestion-spec.md`). Selecting a school calls `PlannerStore.setProgramId()`, which resets every student-specific signal and re-derives from the new school's own presets. |

**Gate, Sunday night** (`docs/07`): can a stranger open the URL, click a preset, toggle a course
fall-only, and watch the graduation term move? If yes, the submission exists; if no, stop
everything else and finish this before touching the graph or parser.

### Visual direction (`docs/06-ui-spec.md`)

- Engineering/infrastructure-tool look, not "AI app": no purple-to-blue gradients, no
  glassmorphism, no giant centered hero, no emoji in headings.
- Restrained palette — one neutral base, one accent, and **alarm red reserved exclusively for
  "on the critical path."** Never reuse red for anything else.
- Monospace for course codes (`CSCI 313`), humanist sans for prose. Dense but calm — real
  information tools don't pad out with whitespace to look designed.
- Motion only where it explains: subtree highlight on hover, the ~400ms recompute transition.
  No decorative animation.
- Mobile: default view is the Keystone list, graph behind a tab. Color is never the sole
  signal — critical path also gets a label and an icon.
- Copy like a person telling a friend something useful, not a dashboard: "Failing this pushes
  you back a full year," not "Delay coefficient: 2.0." Full table in `docs/06-ui-spec.md`.
- Never state or implausibly imply judgment of the student — "this course is a bottleneck" is
  about the catalog, not "you are at risk."

### Design system source of truth

Component idioms (Card/Switch/Tabs shape, three-tier risk structure) were originally anchored to a
**Claude Design System project named "Critical Path Design System"**
(`projectId 3e8753b2-04e7-49f3-9e2f-99574cacc7db`, accessed via the `/design-sync` skill +
`DesignSync` tool) — that project has real coded components (`Button`, `Badge`, `Tag`, `Card`,
`Switch`, `Tabs`, `Checkbox`, `Input`, `Select`, `Tooltip`, `CourseNode`, `RiskMeter`) with literal
CSS-var usage, and its component *shapes* (no left-border cards, switch-not-checkbox toggles,
underline tabs) still hold today.

**As of the Aug-17 visual style rework, the *palette* source of truth moved** to a different Claude
Design project, **"UH Wireframes and design spec"** (`projectId 21ad6f99-491a-4b9a-9abb-016681aba792`,
same access path) — specifically its `Wireframe Rework.dc.html` (full click-through, every region
tagged with the real `app-*` selector) and `New Logo.dc.html` (the "1d" icon, now `public/logo.svg`).
That project's indigo/green/amber/pink-red palette + Inter/Roboto Mono supersede the original
project's teal Ink & Ice palette + Plus Jakarta Sans/IBM Plex Mono. Re-pull *that* project before any
future palette-alignment pass; re-pull the original project only for component-shape questions.

- **Token naming**: this app's `src/styles.css` uses its own token names (`--bg`, `--fg`, `--border`,
  `--surface`/`--surface-raised`, `--accent`, `--alarm`, `--warn`) rather than the design project's
  semantic names (`--surface-app`, `--text-primary`, `--surface-elevated`, `--status-critical`,
  `--status-warning`, etc.) — same palette, same hex/oklch values, just named differently. This was a
  deliberate choice to avoid a repo-wide rename with zero visual effect; don't "fix" the naming
  mismatch as a driveby, only touch it if a real edit is already touching that line.
- **Three-tier risk color** (stable / warning / critical), matching the design system's
  `--status-stable`/`--status-warning`/`--status-critical` and its `CourseNode`/`Badge` components.
  Bucketed presentation-side in `src/app/risk-tier.ts`'s `riskTier(slackTerms)` — `0` → critical
  (matches the engine's own "critical path" concept), `1` → warning, `2+` → stable. **The warning
  cutoff (`slackTerms === 1`) is a UI-layer display choice, not an engine concept** — the engine only
  ever treats `slackTerms === 0` as meaningful. Used by `keystone-list`, `term-plan`, and
  `prereq-graph` (Cytoscape node border/text color — literal hex, kept in sync with the CSS token
  values by hand since canvas can't read CSS custom properties).
- **Card idiom**: hairline border + `--shadow-card`, no colored left-border accents (tier is signaled
  by border-color or text color instead — `keystone-list`'s cards used to have a 3px colored left
  border, since removed). The stable-tier graph-node border also moved off the generic layout-line
  color to a dedicated `--stable` value, so a "nothing wrong here" node reads as a deliberate tier
  color, not an unstyled default. As of the visual style rework, `--stable` is `#39c88e` (green) —
  a deliberate semantic shift from the original design system's neutral-gray stable tier; see the
  color-role rule below.
- **Switch idiom** (`offering-editor`'s Fall/Spring/Summer toggles): solid accent track + dark thumb
  when checked, muted thumb on an elevated track when off — matches the design system's `Switch`
  component exactly; don't dim the checked-state track color, that was a bug fixed in the alignment
  pass.
- **Tabs idiom**: underline (2px accent `border-bottom` on the active tab), not filled pill buttons.
- **Color-role rule**: accent (`#7c7ffb` indigo as of the visual style rework, was teal `#5fe3d0`)
  means interactive/selected only, never "safe" or "complete" — that reads as `--stable`. As of the
  rework `--stable` is a literal green (`#39c88e`), not the original neutral gray — the new spec's
  own deliberate choice, not a violation of the old "don't imply judgment" rule; it's a different rule
  now. The one deliberate exception is the risk-header's "you're clear to graduate" state, which does
  use accent as a celebratory highlight — that's an intentional one-off per the design brief, not a
  precedent for reusing accent as a fourth risk tier.

**Net-new screens the design system's own handoff notes called for** — an X-ray tab (catalog-wide
bottleneck ranking, no student input), a cost-of-delay dollar figure next to the graduation date, and
a "Share this plan" button + copy toast — **are now built**, in a separate feature pass after this
phase's design/copy/empty-state polish, not folded into it:
- **X-ray tab**: `computeXrayRanking` (`engine/graph.ts`) is a pure, student-independent function over
  the same `GraphMetrics` (`downstream`/`chainDepth`) `computeGraphMetrics` already produces, plus
  offering-term scarcity. `PlannerStore.xray` exposes it; `components/xray-list/` renders it as a 4th
  tab. Score = `blocksCount * offeringScarcity * (chainDepth + 1)`.
- **Cost of delay**: `PlannerStore.costPerTerm`/`setCostPerTerm` (user input, `plan-settings`) and
  `costOfDelay` (computed: `costPerTerm * keystones()[0]?.delayIfFailed`, returning `null` — not `0`
  — until a cost has been entered, so `risk-header` can omit the line rather than show a `$0`
  placeholder). Uses the top-ranked keystone's `delayIfFailed`, not a sum across all critical-path
  courses.
- **Share this plan**: the URL-encoding was already done (`PlannerStore.loadFromUrl`/the router-sync
  effect); this added the missing affordance — a header button that copies `window.location.href` and
  a new `PlannerStore.toastMessage`/`showToastMessage` signal + `components/toast/` rendering it,
  auto-clearing after ~2.5s. No new state service — the toast lives on `PlannerStore`, consistent with
  "one state service."

**Live catalog ingestion** (a *fourth* item from the same handoff notes) is now built — the one item
from that list that does need new infrastructure beyond the client, unlike the three above. See
`docs/11-catalog-ingestion-spec.md` for the full as-built writeup: `src/app/ingestion/` (HTML
extraction, the shared parse-runner, the relay client, the import-dialog state machine),
`api/fetch-catalog.ts`/`api/parse-prereqs.ts`/`api/parse-program.ts` (two small stateless Vercel
Functions — a CORS relay with no secret, plus rate-limited relays that hold `ANTHROPIC_API_KEY`
server-side), `scripts/dev-api.ts` (the same three endpoints locally, so this is fully buildable and
e2e-testable under `ng serve` with no hosting account), `components/catalog-import/` (the 4-state
dialog: URL → loading → build requirements → review/import) and its
`components/catalog-import/requirement-picker/` sub-view (the manual, always-available way to build
a `Program` from the extracted courses), `src/app/data/school-dataset.ts`/`school-registry.ts`
(multi-school runtime wiring — `PlannerStore` now reads whichever `SchoolDataset` is active rather
than hardcoding NDSU), `components/school-switcher/` (the header control this all hangs off of), and
`scripts/ingest-catalog.ts` (the offline Node mirror of the same pipeline, for multi-school
validation and pre-baking a demo-safety-net `BUILT_IN` dataset).

## Current scope (post-polish — everything through `docs/07-timeline.md`'s Aug 17–20 block is done)

Engine (P0), UI (P0/P1), the offline Claude parser (P1-1), the design pass, the copy pass,
error/empty states, the full "manual plan generation on the Plan tab" idea (custom gen-ed
cards, the Generate Schedule button, and click-to-inspect), and **live multi-school catalog
ingestion** (front-to-back, code and e2e tests both — see the "Live catalog ingestion" bullet
above) are **all done and merged**. The app clears the "Sunday-night gate" (`docs/07-timeline.md`):
a stranger can open it, click a preset, toggle a course fall-only, and watch the graduation term
move — and can now also paste in a second school's catalog URL and watch it become usable. What's
left is pure submission mechanics (below) — there is no longer an optional/queued enhancement
sitting ahead of it.

**Done, for reference (don't redo unless a real bug surfaces):**
- **Design pass** — typography, spacing, color, mobile layout, aligned to the Critical Path Design
  System project (see "Design system source of truth" above): token values, three-tier risk color,
  Card/Switch/Tabs idioms.
- **Copy pass** — every label/message reads like a person telling a friend something useful, per
  the before/after table in `docs/06-ui-spec.md`. Never imply judgment of the student — a course is
  a bottleneck, the student isn't "at risk."
- **Error and empty states** — what renders before a preset is picked, an unschedulable-course
  callout, the "clear to graduate" celebratory state. See `06-ui-spec.md`'s empty/error table.
- **X-ray tab, cost-of-delay figure, share-link toast** — see "Design system source of truth" above
  for how each was built.
- **Custom gen-ed cards on the Plan tab** — see the "Current simplifications" gen-ed bullet above for
  the full mechanism (`CustomCourse`, `customCourseToCourse`, `PlannerStore.customCourses`,
  `components/add-gen-ed-card/`). This was the first, self-contained slice of the larger "manual plan
  generation" idea in `docs/06-ui-spec.md`.
- **Plan-tab "Generate Schedule" button + click-to-inspect** — the second and final slice of that
  same idea. See the "The Plan tab's term layout is a manually-generated snapshot" bullet under
  "Current simplifications" above for the full `PlannerStore.generatedPlan`/`generateSchedule()`/
  `planIsStale` mechanism, and the `term-plan`/`offering-editor` rows in the component table above
  for how the UI wires into it. Both design questions the docs originally left open are resolved:
  pins/drags apply immediately rather than waiting for the button, and the Plan tab auto-generates on
  preset load so it's never empty on first view — see `docs/06-ui-spec.md`'s "Manual plan generation
  on the Plan tab (built)" section for the full writeup.
- **Playwright QA sweep** — the automatable half of the QA sweep, per `docs/07-timeline.md`.
  `e2e/console-error-sweep.spec.ts` loads the app, clicks all 3 presets and all 4 tabs (including
  Graph — new coverage `app.spec.ts`'s Vitest unit test can't provide, since jsdom has no real
  canvas context for Cytoscape and that test deliberately avoids the graph tab), and asserts zero
  `console.error`/`pageerror` events. `e2e/mobile-viewport.spec.ts` asserts the Keystone list is the
  default mobile view, the layout is column-stacked below the 900px breakpoint (`src/app/app.css`),
  and there's no horizontal overflow at phone width. Both run via `npm run e2e`
  (`playwright.config.ts`: two projects, `desktop`/`Desktop Chrome` and `mobile`/`Pixel 7`, auto-boots
  `ng serve` on port 4200 via the existing `start` script). Uses Playwright's role/text locators
  (`getByRole('tab', ...)`, `getByRole('button', ...)`) — no `data-testid` convention was introduced,
  since every element under test already has a stable accessible name. The manual
  incognito/slow-connection pass is separate and still pending, see "Actually still open" below.
- **Live multi-school catalog ingestion** — see the "Live catalog ingestion" bullet above for the
  full component/module list. Includes `e2e/catalog-import.spec.ts` (URL → build → import, a bad-URL
  rejection, Escape-to-cancel, all via `page.route` mocks against the real captured NDSU HTML
  fixture — zero network cost) and an extension to `e2e/console-error-sweep.spec.ts` that also opens
  the switcher and the import dialog.

**Actually still open, roughly in priority order:**
1. **Manual incognito/slow-connection pass** — `docs/09-submission-checklist.md`'s checklist. The
   automatable half (mobile viewport + console-error sweep) is done via Playwright, see "Done, for
   reference" below.
2. **Multi-school ingestion validation** — run `scripts/ingest-catalog.ts` against 2–3 other
   CourseLeaf schools and screenshot the output, per `docs/04-parser-spec.md`. The code is done and
   this needs no new engineering, but it is a manual, user-run step: it needs a real
   `ANTHROPIC_API_KEY` and network access to those schools' catalog sites, neither of which the
   sandbox this feature was built in had (only `catalog.ndsu.edu` was reachable there) — it's the
   strongest remaining piece of scale-story evidence for the write-up.
3. **The write-up and video** — not started. `docs/09-submission-checklist.md` has the outline and
   script skeleton; the scale-story beat can now show a real live import instead of a hedge.
4. **Deployment** — the code side is done (`vercel.json`, both API functions, correct output path)
   and this is genuinely unblocked now, but still don't start it without being asked — what's left
   is account-level steps only a human can do (connect the repo to Vercel, paste the real API key
   into its dashboard, click deploy, verify the live URL). This is the literal last blocker before a
   judge can open a URL, so it has to happen before submission regardless of how far ahead
   everything else is.

**Still explicitly out of scope, unchanged from earlier phases:** starting deployment without being
asked (see the scope note at top — the *code* is no longer a blocker, but Claude still shouldn't
create accounts or touch hosting unprompted); and auth/database/live registration integration (never
in scope, see `docs/01-scope.md`). Live multi-school catalog ingestion has moved from "out of scope"
to "done" — see above.

Never cut: the risk header + keystone list + preset students + offering editor. Those four are the
product — see `docs/06-ui-spec.md`'s accessibility note that the keystone list and offering editor
already carry the demo without the prereq graph.
