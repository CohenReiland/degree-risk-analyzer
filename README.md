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

## Data

| File                                                                 | What's in it                                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [data/ndsu-csci-courses.seed.json](data/ndsu-csci-courses.seed.json) | Real CSCI courses w/ verbatim prereq strings, pulled from the 2025-26 catalog |
| [data/ndsu-cs-bs.program.json](data/ndsu-cs-bs.program.json)         | Real B.S. CS degree requirements incl. all four tracks                        |

These are already extracted from `catalog.ndsu.edu` so day one is not data entry.

## Decisions locked

- **Angular 19+ / Tailwind / Cytoscape.js.** No backend — static SPA, engine runs client-side.
- **Claude is used offline**, as a build-time prereq parser. Never in the request path.
- **Term offerings are a user-controlled variable**, not a claimed fact. The sensitivity analysis
  _is_ the product.
- **~30 hours of total capacity.** Scope is cut to fit. The graph is expendable; the keystone list
  and offering editor are not.

## Hard dates

- **Aug 3** — today, planning
- **Aug 11** — code freeze. App must work end to end before the trip.
- **Aug 12–16** — away, no meaningful dev time
- **Aug 21** — submissions close
