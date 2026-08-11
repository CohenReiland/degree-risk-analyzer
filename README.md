# Critical Path — Degree Risk Analyzer

**Pathfinders Challenge 2026 submission | Category 01: Degree Planning & Discovery**

> Every degree planner tells you what to take next. None of them tell you where you're fragile.

Critical Path reads a university course catalog, builds the prerequisite graph, and answers a
question no existing tool answers: **if I fail or drop this one course, how much longer does
college take?**

---

## The one-sentence pitch

Critical Path treats your degree like a project schedule, finds the courses with zero slack, and
tells you in terms and dollars what dropping each one costs you.

## Status (as of Aug 6)

The engine, the full UI (risk header, keystone list, prereq graph, offering editor, preset
students, course picker, term plan, X-ray tab), the offline Claude prereq parser, and a design/copy
pass are all built and merged — 159 passing specs across 22 spec files. What's left before
submission: a QA automation sweep (mobile viewport + console-error checks), a deployed public URL
(deliberately not started yet — see `CLAUDE.md`), the write-up, the demo video, and running the
parser against a couple of other CourseLeaf schools for the scale-story screenshot. See
`docs/07-timeline.md` for the full picture of what's done vs. what's left.

## Doc index

| File                                                               | What's in it                                                                       |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [docs/00-brief.md](docs/00-brief.md)                               | Problem, insight, judging-rubric alignment                                         |
| [docs/01-scope.md](docs/01-scope.md)                               | MVP / stretch / explicitly-out, with cut order                                     |
| [docs/02-data-model.md](docs/02-data-model.md)                     | TypeScript types and JSON schemas                                                  |
| [docs/03-risk-model.md](docs/03-risk-model.md)                     | The algorithms. The intellectual core.                                             |
| [docs/04-parser-spec.md](docs/04-parser-spec.md)                   | Catalog ingestion + prereq grammar + Claude prompt design                          |
| [docs/05-architecture.md](docs/05-architecture.md)                 | Stack, repo layout, deployment                                                     |
| [docs/06-ui-spec.md](docs/06-ui-spec.md)                           | Screens, components, the 2-minute demo path                                        |
| [docs/07-timeline.md](docs/07-timeline.md)                         | Day-by-day schedule, built around the Aug 12–16 trip                               |
| [docs/08-open-questions.md](docs/08-open-questions.md)             | Decisions still needed, with recommendations                                       |
| [docs/09-submission-checklist.md](docs/09-submission-checklist.md) | Exact deliverables, video script skeleton, write-up outline                        |
| [docs/10-offering-strategy.md](docs/10-offering-strategy.md)       | **Read this one.** Why the missing term-offering data is the pitch, not a blocker. |
| [docs/11-catalog-ingestion-spec.md](docs/11-catalog-ingestion-spec.md) | Design spec (not built) for live in-app catalog ingestion — see `docs/01-scope.md`'s P2 tier. |

## Data

| File                                                                                     | What's in it                                                                  |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [src/assets/data/ndsu-csci-courses.json](src/assets/data/ndsu-csci-courses.json)          | Real CSCI courses w/ verbatim prereq strings, pulled from the 2025-26 catalog |
| [src/assets/data/ndsu-cs-bs.program.json](src/assets/data/ndsu-cs-bs.program.json)        | Real B.S. CS degree requirements incl. all four tracks                        |
| [src/assets/data/ndsu-cs-bs.courses.parsed.json](src/assets/data/ndsu-cs-bs.courses.parsed.json) | Output of `scripts/parse-prereqs.ts` — the raw strings above parsed into `ReqNode` trees by Claude, validated, committed |

These are already extracted from `catalog.ndsu.edu`, and `src/app/data/ndsu-cs-bs.dataset.ts` is
what the running app actually reads at runtime.

## Decisions locked

- **Angular 19+ / Cytoscape.js.** No backend — static SPA, engine runs client-side. (Tailwind is
  installed but the app styles with hand-written CSS against design tokens, not Tailwind utility
  classes — see `docs/05-architecture.md`.)
- **Claude is used offline**, as a build-time prereq parser. Never in the request path.
- **Term offerings are a user-controlled variable**, not a claimed fact. The sensitivity analysis
  _is_ the product.
- **~30 hours of total capacity.** Scope is cut to fit. The graph is expendable; the keystone list
  and offering editor are not. In practice the build ran well ahead of that budget — see "Status"
  above and `docs/07-timeline.md`.

## Hard dates

- **Aug 3** — kickoff
- **Aug 11** — original planned code freeze date. In practice, everything through the Aug 17–20
  polish phase was done by **Aug 6** — see "Status" above.
- **Aug 12–16** — originally planned as away/no-dev-time; now just slack in the schedule
- **Aug 21** — submissions close
