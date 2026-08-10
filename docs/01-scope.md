# 01 — Scope

Three tiers. **P0 must be done by Aug 11.** Everything else is optional.

> **STATUS (updated Aug 10):** All of P0 is done except P0-9 (deployment — deliberately deferred, not
> forgotten; see `CLAUDE.md`'s scope note). All of P1 is done. Of P2, **live catalog ingestion has
> since been built** front-to-back (`docs/11-catalog-ingestion-spec.md`) — the table below is left
> as the historical Aug 6 record of that decision, but see the note under P2 for what actually
> happened. The rest of P2 remains undone by design — nothing else in that tier was needed to hit
> P0/P1.

---

## P0 — Must ship (the app is meaningless without these)

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| P0-1 | Course graph loaded from static JSON | ✅ Done | `src/assets/data/*.json`, consumed via `src/app/data/ndsu-cs-bs.dataset.ts`. |
| P0-2 | Prereq boolean evaluator | ✅ Done | `engine/prereq.ts`, `prereq.spec.ts`. |
| P0-3 | Term-aware earliest-finish scheduler | ✅ Done | `engine/scheduler.ts`. |
| P0-4 | Counterfactual delay per remaining course | ✅ Done | `engine/risk.ts`. |
| P0-5 | Keystone Course ranked list | ✅ Done | `components/keystone-list/`. |
| P0-6 | Interactive prereq graph, critical path highlighted | ✅ Done | `components/prereq-graph/`, Cytoscape + dagre. |
| P0-7 | Course completion picker | ✅ Done | `components/course-picker/`. |
| P0-8 | 3 preset student states | ✅ Done | `components/preset-students/`, `src/app/data/preset-students.ts`. |
| P0-9 | Deployed public URL, no auth, no setup | ⏸ Deliberately deferred | Out of scope for the current polish phase per `CLAUDE.md`; still required before final submission. |
| P0-10 | **Offering editor** — toggle a course to fall-only, watch risk recompute | ✅ Done | `components/offering-editor/`. |
| P0-11 | Offering scenario presets (Optimistic / Realistic) | ✅ Done | Built into `offering-editor`. |

## P1 — Strong to have (build if P0 is done by Aug 9)

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| P1-1 | **Claude prereq parser as an offline script** | ✅ Done | `scripts/parse-prereqs.ts`, run for real against the NDSU catalog data; output committed at `src/assets/data/ndsu-cs-bs.courses.parsed.json`. Multi-school screenshot pass (running it against 2-3 other CourseLeaf schools) not yet done — worth doing before the write-up if time allows, since it's the strongest scale-story evidence. |
| P1-2 | Catalog X-ray mode (no student input) | ✅ Done | `engine/graph.ts`'s `computeXrayRanking`, `components/xray-list/`. |
| P1-3 | Cost of delay in dollars | ✅ Done | `PlannerStore.costPerTerm`/`costOfDelay`, shown in `risk-header`. |
| P1-4 | Shareable URL state | ✅ Done | URL query param round-trip in `PlannerStore`, plus a copy-link button + toast (`components/toast/`). |


## P2 — Only if miraculously ahead

Nothing in this tier was needed to hit P0/P1. One item ended up getting built anyway, later, by
explicit instruction, once P0/P1 headroom made it possible without displacing anything above:

- ~~**Live in-app catalog ingestion from a pasted URL**~~ **Built** (was demoted from P1 for needing
  a serverless function for CORS plus a whole UI with loading/error states — that cost turned out to
  be worth paying in a dedicated later pass, after everything else in this document was already
  done). Full as-built writeup: `docs/11-catalog-ingestion-spec.md`.
- "What if I take X this term" drag simulator
- Multi-major comparison ("switching to the Cybersecurity track costs you +1 term")
- Catalog-year diffing
- Summer term modeling
- Course difficulty / historical DFW rates (no public data source, would need crowdsourcing)
- Accounts and persistence

## Explicitly OUT of scope — do not build these

- **User accounts, login, database.** Everything is client-side state plus URL encoding. Adding
  auth costs 2 days and gains zero rubric points, and it makes judging harder.
- **Live registration or Campus Connection integration.** PeopleSoft scraping is a multi-day
  stateful-postback nightmare. See `08-open-questions.md` Q1.
- **General education requirement modeling.** Gen eds are mostly unconstrained by prereqs, so
  they contribute almost nothing to critical path. Model them as a flat credit bucket. This is a
  huge complexity saving and it is defensible.
- **Mobile-native app.** Responsive web only.
- **Any AI chat interface.** Every other entry will have a chatbot. Ours does not, and that is a
  point of differentiation, not a gap.

---

## Cut order under pressure

If behind, cut in this exact sequence. Each cut leaves a coherent product.

1. Cut P1-3 (dollar cost) — one sentence in the write-up instead
2. Cut P1-2 (X-ray mode)
3. Cut A4 slack from the risk model — derive critical path from `delayIfFailed > 0` instead.
   Saves ~2 hrs, loses almost nothing.
4. Cut P1-1 (Claude parser) — hand-convert the 15 prereq strings that matter. The seed JSON
   already has all 47 raw strings sitting there.
5. Cut P0-6 (the graph) down to a static layered SVG, or drop it entirely
6. Reduce preset students from 3 to 1

**Never cut:** P0-2, P0-3, P0-4, P0-10. Those four are the product. Note that the graph is *not*
on that list — the Keystone list plus the offering editor tell the whole story without it.

## Definition of done for P0

A stranger opens the URL on a phone or laptop, clicks "Junior, standard track," sees a projected
graduation term and a ranked list of courses with delay costs, then toggles one course to
fall-only and watches the graduation term move. No sign-up, no upload, no explanation needed.

**Status:** true today in `ng serve`; the only missing piece is "opens the URL" — there is no
deployed URL yet. Everything downstream of that (preset click → risk report → offering toggle →
graduation term moves) works and is covered by specs.
