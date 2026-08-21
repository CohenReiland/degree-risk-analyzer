# CLAUDE.md

Guidance for Claude Code when working in this repo. `docs/` holds the detailed specs — read the
relevant doc before making an architectural call; this file only covers what's needed day to day.

## What this is

Critical Path is a Pathfinders Challenge 2026 submission (Category 01: Degree Planning &
Discovery). It reads a university course catalog, builds the prerequisite graph, and computes: if
a student fails or drops a given course, how many extra terms does graduation take? Full pitch:
`docs/00-brief.md`.

## Status

Engine, UI, the offline Claude parser, the design/copy/empty-state polish pass, and live
multi-school catalog ingestion are all built and merged — see git log for the real history rather
than `docs/07-timeline.md`'s original calendar, which the project ran well ahead of.

**Working on now: visual design.** Two full redesign attempts this session (Tailwind
utility-class rewrites) were reverted at the user's request — the app is back to the originally
committed "Critical Path Design System" look (dark navy/teal, Plus Jakarta Sans + IBM Plex Mono,
hand-written component CSS, no Tailwind utility classes in templates). One real bug surfaced
during that work and is kept fixed: Tailwind v4's content auto-detection doesn't reliably scan
Angular component templates under this project's Angular CLI/Vite build, so utility classes
silently generated no CSS — `@source './app';` in `src/styles.css` fixes it for whenever utility
classes are used again. No new visual direction has been decided yet — don't start a redesign
without explicit direction.

Never cut, regardless of what else changes: the risk header, keystone list, preset students, and
offering editor. Those four carry the whole demo on their own.

Remaining submission mechanics, not started: a manual incognito/slow-connection pass, multi-school
ingestion validation screenshots, the write-up + demo video, and deployment — see
`docs/09-submission-checklist.md`. Don't start deployment without being asked.

## Decisions locked

- Angular 19+/22, standalone components, signals for state. No NgModules.
- `src/app/engine/` imports nothing from `@angular/*` and makes no network calls — pure
  TypeScript, testable without a UI (`docs/05-architecture.md`).
- No backend beyond two small stateless Vercel Functions for the optional live catalog-import flow
  (`docs/11-catalog-ingestion-spec.md`). No auth, no database, no live registration integration
  (`docs/01-scope.md`).
- Claude runs offline for NDSU's own build-time parsing (`scripts/parse-prereqs.ts`) and live only
  for the user-triggered "Add a school" import — never on the default judge-facing path.

## Commands

```bash
ng serve                                          # dev server at localhost:4200
ng build                                          # production build -> dist/degree-risk-analyzer
ng test                                           # run all specs (Vitest via @angular/build:unit-test)
ng test --include=src/app/engine/prereq.spec.ts   # single spec file
ng test --filter="satisfies"                      # filter by test name
npm run e2e                                       # Playwright (desktop + mobile projects)
```

No lint script configured.

## Angular CLI is mandatory for scaffolding

Always generate new components, services, directives, pipes, interfaces, etc. with `ng generate`
(`ng g`) instead of hand-writing the files — keeps `angular.json`/`tsconfig` schematics config in
sync automatically.

```bash
ng g c components/risk-header      # component
ng g s engine/risk                 # service
ng g interface engine/types/course # interface
```
