# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **SCOPE NOTE:** This file currently covers only the Phase 1 build — the engine (`src/app/engine/`),
> per `docs/07-timeline.md`'s Aug 3–7 plan ("engine only, no UI"). It does **not** yet document
> component architecture, the `PlannerStore` signals pattern, or UI conventions, because that work
> hasn't started. **Update this file once `src/app/engine/` is complete and the Aug 8–9 UI build
> begins** (see `docs/05-architecture.md` and `docs/06-ui-spec.md` for what to add).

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
2. The engine can be run and sanity-checked from a script before any UI exists (this is the current
   phase — see `docs/07-timeline.md`'s "Mon–Thu, engine only, no UI, do not open a browser").
3. If UI work runs out of time later, the engine still demonstrably works on its own.

Everything Angular-specific (components, the `PlannerStore` signals service, Cytoscape wrapper)
consumes the engine's pure functions — it never reaches into engine internals or duplicates logic.

### Engine module breakdown (`docs/03-risk-model.md` is the algorithm spec)

| File | Responsibility |
| --- | --- |
| `engine/types.ts` | Domain types — `Course`, `ReqNode` (boolean prereq tree), `Program`, `StudentState`, computed output types (`PlanResult`, `CourseRisk`, `RiskReport`). Full shapes in `docs/02-data-model.md`. |
| `engine/prereq.ts` | A0: `satisfies(node, completed)` — recursive boolean tree walk over `ReqNode` (AND/OR/N_OF/STANDING/CREDITS/PLACEMENT/NARRATIVE). Prereqs are trees, never flatten to a list — that's the most common and most wrong shortcut. |
| `engine/graph.ts` | A1: build the course DAG, cycle detection (break lowest-confidence edge, warn, never hang), stub courses for referenced-but-missing IDs, prune to the reachable subgraph. |
| `engine/scheduler.ts` | A2: greedy earliest-finish scheduler (`schedule(state, program) -> PlanResult`), term-aware (a course only fills a term it's actually offered in), prioritized by `criticality`/`depth`, not just prereq order. |
| `engine/risk.ts` | A3: `delayIfFailed(course)` — the headline metric. Re-runs the scheduler with the course's completion pushed to its next offering after the baseline term, diffs `termsToGraduate`. ~25 schedule runs per recompute; cheap. |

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

Seed data currently lives at `src/assets/data/ndsu-csci-courses.seed.json` and
`src/assets/data/ndsu-cs-bs.program.json` — real NDSU CSCI course/program data with verbatim
prereq strings, already extracted from `catalog.ndsu.edu`.

## Current scope (P0 only — `docs/01-scope.md`)

This phase only needs to satisfy the engine-facing parts of P0: course graph from static JSON,
boolean prereq evaluator, term-aware scheduler, and counterfactual delay per course. UI (keystone
list, prereq graph, course picker, offering editor, preset students) is explicitly out of scope
until the next phase.

Never cut, even under time pressure: prereq evaluator (A0), scheduler (A2), counterfactual delay
(A3) — these three are the product.
