# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **SCOPE NOTE:** Phase 1 (`src/app/engine/`, per `docs/07-timeline.md`'s Aug 3–7 plan) is complete
> and merged — pure TypeScript, no UI, 45 passing specs. This file now also covers Phase 2, the
> Aug 8–9 UI build: component architecture, the `PlannerStore` signals pattern, and UI conventions,
> per `docs/05-architecture.md` and `docs/06-ui-spec.md`. **Update this file again once the UI is
> functional and the Aug 10–11 parser-or-finish phase begins** (see `docs/04-parser-spec.md`).

## What this is

Critical Path is a Pathfinders Challenge 2026 submission (Category 01: Degree Planning & Discovery).
It reads a university course catalog, builds the prerequisite graph, and computes: *if a student
fails or drops a given course, how many extra terms does graduation take?* Full pitch and rubric
alignment: `docs/00-brief.md`.

The full doc set in `docs/` is the source of truth for design decisions — this file only summarizes
what's needed to be productive; read the relevant doc before making an architectural call.

## Decisions locked (do not revisit without cause)

- **Angular 19+, standalone components, signals for state.** No NgModules.
- **No backend.** Static SPA — the risk engine runs entirely client-side. See `docs/05-architecture.md`.
- **Claude is used offline only**, as a build-time prereq-parsing script (`scripts/parse-prereqs.ts`,
  not yet built). It never runs in the request path.
- **No auth, no database, no live registration integration.** Client-side state + URL query param only.
  Full out-of-scope list: `docs/01-scope.md`.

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
| `engine/scheduler.ts` | A2: greedy earliest-finish scheduler (`buildSchedulingContext(program, courses, trackId?)` once, then `schedule(state, ctx, options?) -> PlanResult`), term-aware (a course only fills a term it's actually offered in), prioritized by a term-aware `criticality`/`depth` tiebreaker, not just prereq order. `ScheduleOptions.notBefore` pins a course's earliest term — that's what `risk.ts` uses for the counterfactual. |
| `engine/risk.ts` | A3: `delayIfFailed(course, state, ctx, baseline)` — the headline metric. Re-runs the scheduler with the course's completion pushed to its next offering after the baseline term, diffs `termsToGraduate`. `generateRiskReport(state, ctx)` wraps it into the full `RiskReport`. ~25 schedule runs per recompute; cheap. |

Each module has its own `*.spec.ts` (not one combined `engine.spec.ts`) — `prereq.spec.ts`,
`graph.spec.ts`, `scheduler.spec.ts`, `risk.spec.ts` — plus `ndsu-integration.spec.ts`, which runs
the full pipeline against the real NDSU data via `engine/testing/ndsu-fixture.ts`. There's also a
console-only sanity script, `scripts/engine-demo.ts` (`npx tsx scripts/engine-demo.ts`), useful
when debugging the engine without going through the UI.

**Current simplifications in effect for this phase** (see `docs/07-timeline.md` and `docs/03-risk-model.md` A4):
- A4 (backward-pass slack/CPM) is **skipped for MVP**. Critical path is derived as `delayIfFailed > 0`
  instead of a true CPM slack calculation.
- Gen-ed requirements collapse to one `CREDIT_BUCKET`, assumed takeable any term — they don't sit on
  the critical path and modeling them individually isn't worth the cost.
- Term offering data (`Offering.terms`) defaults to `['FALL','SPRING']` with `DEFAULT_ASSUMED`/`LOW`
  confidence when not otherwise known — this is a first-class, visible assumption, not a silent guess.

### Data flow (build time vs runtime)

```
build time:  catalog data -> (future) scripts/*.ts -> src/assets/data/*.json  (committed)
runtime:     static JSON  -> PlannerStore signals (not yet built) -> computed(report) -> components
```

Seed data currently lives at `src/assets/data/ndsu-csci-courses.json` and
`src/assets/data/ndsu-cs-bs.program.json` — real NDSU CSCI course/program data with verbatim
prereq strings, already extracted from `catalog.ndsu.edu`. The `prereqRaw` strings are **not yet
parsed into `ReqNode` trees** — that's `scripts/parse-prereqs.ts`, still unbuilt (P2, Aug 10–11).
`src/app/engine/testing/ndsu-fixture.ts` hand-transcribes ~50 of them into `ReqNode` trees for
tests only (excluded from the app build via `tsconfig.app.json`) — do not treat it as the parser
or wire it into runtime code.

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

Toggling one checkbox or one offering-term recomputes the whole `RiskReport` and every view
updates — no manual invalidation, no subscriptions. Components only ever read `PlannerStore`
signals and call engine functions (`buildSchedulingContext`, `generateRiskReport`, `schedule`,
`delayIfFailed`) — they never touch engine internals (`buildGraph`, `computeGraphMetrics`, etc.)
directly. Persist `StudentState` to a URL query param (base64 of a compact form) via
`ActivatedRoute`/`Router` so a plan is shareable with zero backend.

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
| 6 | `components/offering-editor/` | **The centerpiece interaction** (docs/06 promotes it above the graph). Fall/Spring/Summer toggle per course; the whole report recomputes live and the header's grad term animates (~400ms) to its new value. Two bulk presets: Optimistic (every course both terms) / Realistic (300/400s alternate, capstones locked). |
| 7 | `components/prereq-graph/` | Cytoscape.js + `cytoscape-dagre` wrapper. Critical path in red border/weight (`delayIfFailed > 0`, since A4 is skipped). Hover → highlight downstream subtree via `.successors()`. Init in `ngAfterViewInit` with a sized container; use an `effect()` that **restyles**, not rebuilds, on report change (rebuilding flickers). **Most cuttable piece** — the keystone list + offering editor already carry the demo without it. |
| — | `components/term-plan/` | Secondary "Plan" tab — term-by-term projected schedule from `PlanResult`, critical-path courses marked |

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

## Current scope (P1 — UI build, `docs/01-scope.md` and `docs/06-ui-spec.md`)

Phase 1 (P0 engine) is done. This phase wires the engine into the Angular UI described above.
In scope now: `PlannerStore`, risk header, keystone list, preset students, course picker,
offering editor, and (time permitting) the Cytoscape prereq graph. Still out of scope: the live
Claude parser as an in-app feature (offline script only, P2), auth/database/live registration
integration (never in scope, see `docs/01-scope.md`).

Never cut, even under time pressure: the risk header + keystone list + preset students + offering
editor. Those four make the gate above pass. The prereq graph is the one piece that's OK to ship
static, simplified, or missing if time runs out — see `docs/06-ui-spec.md`'s accessibility note:
the keystone list and offering editor are already complete on their own.
