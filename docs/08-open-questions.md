# 08 — Open Questions

Each has a recommendation so nothing blocks. Overrule any of them.

---

## Resolved during research (no action needed)

**Is the catalog machine-readable?** Yes. `catalog.ndsu.edu` runs CourseLeaf CAT with consistent
HTML and a predictable URL scheme. Prereqs are in a structured `Prereq:` clause with linked course
codes. Real data is already extracted into `data/`. This removes the single biggest schedule risk.

**Are prereqs actually boolean?** Yes, and messily so. See the table in `04-parser-spec.md`. Two
NDSU courses have genuinely ambiguous operator precedence, which is a feature to surface rather
than a bug to hide.

**Should we scrape Campus Connection for term offerings?** No. PeopleSoft with stateful postbacks,
multi-day effort, high failure probability. Use the three-tier offering layer instead.

---

## ~~Q1 — Term offering data~~ RESOLVED — see `10-offering-strategy.md`

You don't know the rotation, and neither does the catalog. That turned out to be the finding, not
the blocker. The product pivots from "here is your risk analysis" to a sensitivity analysis:
default everything to both terms, then let the user toggle a course to fall-only and watch
graduation slip a year. Stronger pitch, no data dependency, and honest.

Action items that remain: send the department email this week, ask other seniors, and optionally
spot-check Campus Connection's guest search by hand. None of them block the build.

---

## ~~Q2 — Live catalog ingestion~~ RESOLVED — demoted to P2, then reversed and built anyway

At 1-2 hrs per weeknight the budget is ~30 hours total, which does not cover a live ingestion
feature with its own UI, loading states, and a serverless CORS proxy. Instead: run the Claude
parser as a **build-time script**, point it at 2-3 other CourseLeaf schools, screenshot the output.
Roughly 80% of the scale credit for 20% of the cost. **Update:** once P0/P1 were done with real
headroom left, this got reversed by explicit instruction and built in full — see
`docs/11-catalog-ingestion-spec.md`. The build-time-script fallback wasn't wasted: it's still what
`scripts/ingest-catalog.ts` does for the offline multi-school validation pass, it just isn't the
*only* path anymore — a live import at runtime works too.

---

## Q3 — Scope of majors covered

Options: CS only, CS + one other NDSU major, or generic-by-ingestion.

**Recommendation:** CS deeply, plus a second major *only* as a byproduct of Q2 working. Depth in
one program demos better than breadth across three half-modeled ones. A judge cannot tell you
modeled three majors; they can absolutely tell your one graph is wrong.

---

## Q4 — Solo or team? (STILL OPEN, and now more relevant)

Teams up to three, split prizes evenly, teammates can be at other schools.

With ~30 hours of solo capacity, a second person is worth more than it was before. The highest-
value split is someone owning the **Aug 17-18 design and copy pass** while you own the engine and
the graph. That is a well-isolated chunk with no merge conflicts against your work.

**Recommendation:** stay solo unless someone specific comes to mind in the next day or two.
Cold-recruiting a teammate costs coordination time you cannot spare, and a $5,000 prize split
three ways is still $1,667 each — the money is not the reason to go solo or not.

---

## Q5 — Should there be an AI chat interface?

**Recommendation: no.** Every entry in this contest will have a chatbot. The absence of one is a
differentiator, and Claude is already doing genuinely hard work in the parser, which is a better
story than "we added a chat box." If you want an LLM touch in the UI, use it to generate the
plain-English `explanation` bullets from computed values, not to answer freeform questions.

---

## Q6 — Naming

"Critical Path" is the working title. It is accurate, it signals the CPM framing, and it sounds
like an engineering tool rather than a student app.

Alternatives if it feels too dry: *Keystone*, *Chokepoint*, *Slack* (taken), *Bottleneck*.

**Recommendation:** keep Critical Path. Revisit only if something better arrives for free.

---

## Q7 — Reaching out to NDSU advising

**Recommendation:** send one short email this week to a CS advisor or to Deborah asking two
things: does the department publish a course rotation, and would they look at a prototype. Best
case you get real offering data and a quotable line for the write-up. Worst case you lose ten
minutes. The contest is judged by higher-ed leaders, so "I showed this to my department" carries
weight.

---

## Answered

- **Stack:** Angular (+ Tailwind + Cytoscape.js). No backend. See `05-architecture.md`.
- **Rotation knowledge:** minimal → drove the pivot in `10-offering-strategy.md`.
- **Weeknight hours:** 1-2, variable → drove the scope cuts in `07-timeline.md`.

## Still open

> **STATUS (Aug 6):** All three below are still genuinely open — none of these were resolved by
> code, and code can't resolve them. Q4 is close to moot now: the design pass Q4 originally
> floated splitting off to a teammate is already done solo (see `CLAUDE.md`'s design-system
> section), so the main remaining argument for recruiting is gone. Q6 and Q7 are still live,
> pre-submission decisions.

- Q4 — solo or recruit someone for the design pass. Largely moot now — the design pass this
  question was about is already done. Revisit only if there's a different reason to want a
  teammate (e.g. splitting the write-up/video work).
- Q6 — final name (working title: Critical Path)
- Q7 — whether to email the department (recommended: yes, this week) — no evidence in the repo
  this was sent; still worth doing before the write-up, since a reply either way is quotable.
