# 01 — Scope

Three tiers. **P0 must be done by Aug 11.** Everything else is optional.

---

## P0 — Must ship (the app is meaningless without these)

| # | Feature | Notes |
| --- | --- | --- |
| P0-1 | Course graph loaded from static JSON | Data already extracted. See `data/`. |
| P0-2 | Prereq boolean evaluator | AND/OR trees, not flat lists. Non-negotiable, real catalogs are boolean. |
| P0-3 | Term-aware earliest-finish scheduler | Given completed courses → projected graduation term |
| P0-4 | Counterfactual delay per remaining course | The headline number. `03-risk-model.md` |
| P0-5 | Keystone Course ranked list | Sorted by delay, then downstream count |
| P0-6 | Interactive prereq graph, critical path highlighted | The visual that sells the video |
| P0-7 | Course completion picker | Checkboxes, grouped by level, with search |
| P0-8 | 3 preset student states | Judge clicks one and immediately sees output |
| P0-9 | Deployed public URL, no auth, no setup | Contest requires a judge can open it |
| P0-10 | **Offering editor** — toggle a course to fall-only, watch risk recompute | Promoted from P1. This is now the demo's centerpiece. See `10-offering-strategy.md`. |
| P0-11 | Offering scenario presets (Optimistic / Realistic) | Lets the video show the delta without clicking 8 toggles |

## P1 — Strong to have (build if P0 is done by Aug 9)

| # | Feature | Notes |
| --- | --- | --- |
| P1-1 | **Claude prereq parser as an offline script** | Genuinely hard NLP. ~2 hrs. Run it against 2-3 other CourseLeaf schools and screenshot the output — that's the scale story for 20% of the cost. |
| P1-2 | Catalog X-ray mode (no student input) | Bottleneck view for a whole major |
| P1-3 | Cost of delay in dollars | `terms_delayed × cost_per_term`, editable |
| P1-4 | Shareable URL state | Encode student state in a query param, no DB needed |


## P2 — Only if miraculously ahead

- **Live in-app catalog ingestion from a pasted URL** (demoted from P1 — needs a serverless
  function for CORS plus a whole UI with loading and error states. Costs the Aug 8-9 weekend.)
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
