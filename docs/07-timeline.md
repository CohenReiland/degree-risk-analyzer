# 07 — Timeline

> **STATUS UPDATE (Aug 6):** The plan below was written against a calendar that assumed roughly
> 1–2 dev-hours per weeknight. Actual pace ran far ahead of that: everything scheduled through
> **Aug 20** (engine, full UI build, offline Claude parser, design pass, copy pass, error/empty
> states, plus all of the P1 stretch features — X-ray, cost of delay, shareable URL) is **already
> done**, as of Aug 6, three days after the Aug 3 kickoff. The day-by-day breakdown below is kept for
> the historical record and because the risk register and "one rule" at the bottom are still good
> advice, but it no longer describes what's left to do. See "What's actually left" just below for
> that.
>
> **Aug 10 update:** the paragraph below called live catalog ingestion P2 and deferred it past this
> timeline entirely. That call was later reversed by explicit instruction ("I do not want to scope
> down") — it's now built front-to-back, code and tests both, see `docs/11-catalog-ingestion-spec.md`
> and `CLAUDE.md`'s scope note. It cost no calendar time from this plan's Aug 20 freeze; it happened
> in a later pass after everything below.
>
> **What's actually left:**
> - **Deployment** — the code side is done (`vercel.json`, both API relay functions, correct output
>   path). What's left is account-level steps only a human can do; still don't start those without
>   being asked (`CLAUDE.md`'s scope note). This needs to happen before submission regardless of how
>   early the app is otherwise ready; there's no rubric credit for a URL nobody can open.
> - **QA sweep** — the automatable half (Playwright: mobile viewport + console-error sweeps, plus
>   the catalog-import flow) is done, `e2e/` + `playwright.config.ts`, run via `npm run e2e`. The
>   incognito/slow-connection checks in `docs/06-ui-spec.md` remain a manual pass, not yet done.
> - **Multi-school ingestion validation** — running `scripts/ingest-catalog.ts` against 2-3 other
>   CourseLeaf schools and screenshotting the output, per `docs/04-parser-spec.md`. Highest-value
>   remaining task for the write-up's scale claim; needs no new code, but does need a real
>   `ANTHROPIC_API_KEY` and live network access to those schools, which a manual/user step, not
>   something automatable in every environment (see `docs/04-parser-spec.md`'s STATUS block).
> - **The 500-word write-up and 2-minute video** — not started. Per the original plan these were
>   meant to happen during the Aug 12–16 trip; given the compressed timeline they can start whenever
>   convenient, but should still happen close to submission so the video reflects the final UI —
>   including the now-built live-import scale-story moment.
> - **Submission itself** — `docs/09-submission-checklist.md`'s final checklist.
> - Everything else in this document's day-by-day plan (Aug 4 through Aug 20) is done and doesn't
>   need revisiting unless a bug surfaces.

**Hard constraints:**
- Away **Aug 12–16**, no meaningful dev time
- Weeknights are **1–2 hours**, variable
- No weekend between returning and the deadline

That makes **Aug 11 the real code freeze**, and it makes the Aug 8–9 weekend the single most
important block in the project.

---

## The honest budget

| Block | Hours |
| --- | --- |
| Aug 3 (today) | 2 |
| Aug 4–7 (4 weeknights @ 1.5) | 6 |
| **Aug 8–9 (weekend)** | **10–14** |
| Aug 10–11 (2 weeknights) | 3 |
| Aug 12–16 (trip) | 0 code, ~2 writing |
| Aug 17–20 (4 weeknights) | 6 |
| **Total** | **~30 hours** |

Thirty hours is enough for P0 and nothing else. Plan accordingly: **the live catalog ingestion
feature is now P2**, not P1. See the scope change below.

---

## Scope change forced by the budget

The Claude parser stays, but as an **offline script only**, not a live in-app feature.

- ~2 hours: script that reads the 47 raw prereq strings, calls Claude, validates, writes JSON
- 0 hours of UI, API routes, loading states, or error handling
- You still get the full "Claude does the genuinely hard NLP" story
- You can still run it against 2–3 other CourseLeaf schools and **screenshot the output** for the
  scale claim

That is roughly 80% of the rubric credit for 20% of the cost. Building it as a live in-app feature
would eat the entire Aug 8–9 weekend, which is the weekend the UI needs.

### Second simplification worth taking

`03-risk-model.md` describes slack (A4) as a separate backward CPM pass. **Skip it.** A course is
effectively on the critical path exactly when `delayIfFailed > 0`, which you already compute in A3.
Derive the red highlighting from that. Saves ~2 hours and loses almost nothing.

---

## Aug 3 (Sun, today) — 2 hrs, setup only

- [ ] **Register at stellic.com/pathfinders.** Do this first, it gates the credits.
- [ ] `ng new critical-path` + Tailwind + push to a public GitHub repo
- [ ] Connect Vercel or Cloudflare Pages, deploy the default page. **Live URL on day one.**
- [ ] Copy `docs/` and `data/` into the repo, commit
- [ ] Delete all Angular boilerplate CSS and the default landing template
- [ ] **Send the email to the CS department** about course rotation (`10-offering-strategy.md`)

## Aug 4–7 (Mon–Thu, ~6 hrs total) — engine only, no UI

One focused thing per night. If a night gets away from you, drop the next item, not the order.

- **Mon:** `engine/types.ts` + `engine/prereq.ts` (`satisfies` over ReqNode trees) + tests
- **Tue:** `engine/graph.ts` — build DAG, cycle detection, prune, memoized `depth()`
- **Wed:** `engine/scheduler.ts` — earliest-finish with term constraints
- **Thu:** `engine/risk.ts` — counterfactual delay per course, ranked output

Run it from a `tsx` script and print to the console. **Do not open a browser this week.**

> **Checkpoint, Thursday night:** the console prints something like
> `CSCI 313 — fail it, +2 semesters (blocks 5, fall only)`.
> If that number appears and survives a sanity check, the project is real. If it does not, spend
> Saturday here and push the UI to Sunday. The engine is not optional; the graph is.

## Aug 8–9 (Sat–Sun, 10–14 hrs) — the build weekend

Everything visual happens here. Order matters: build the components that carry the product first,
so that running out of time degrades gracefully.

- **Sat AM:** `PlannerStore` signals, page shell, risk header (grad term + risk band)
- **Sat PM:** **Keystone list.** The money component. Make it good, not fast.
- **Sat eve:** preset students (3 buttons) + course picker checkboxes
- **Sun AM:** **Offering editor** — toggle a course to fall-only, watch everything recompute.
  This is the demo's centerpiece now, so it outranks the graph.
- **Sun PM:** Cytoscape graph, dagre layout, node coloring, hover-to-highlight-subtree
- **Sun eve:** deploy, test on a phone, fix whatever is broken

> **Gate, Sunday night:** can a stranger open the URL, click a preset, toggle a course to
> fall-only, and watch the graduation term move? If yes → the submission exists. If no → cancel
> everything else and finish it Mon/Tue.

## Aug 10–11 (Mon–Tue, ~3 hrs) — parser or finish, then FREEZE

- **Mon:** if the gate passed, write the offline Claude parser (~2 hrs). If it did not, finish P0.
- **Tue:** **FREEZE. No new features after tonight.**
  - [ ] Incognito test, phone test, slow connection test
  - [ ] Scenario presets (Optimistic / Realistic offerings)
  - [ ] **Record a rough throwaway screen capture.** Insurance: if everything breaks later, you
        still have footage of a working app.
  - [ ] Push, verify the deployed URL

## Aug 12–16 — away, ~2 hrs of writing on your phone

- [ ] 500-word write-up draft (outline in `09-submission-checklist.md`)
- [ ] 2-minute video script, timed out loud with a stopwatch

Highest-value low-energy work available, and it means you return to production work only.

## Aug 17–20 (Mon–Thu, ~6 hrs) — polish, record, submit

- **Mon:** design pass. Typography, spacing, color, mobile. No logic changes.
- **Tue:** copy pass (see the table in `06-ui-spec.md`) + error and empty states
- **Wed:** record the video. Clean browser, 3 takes minimum, upload unlisted, verify in incognito.
- **Thu:** **SUBMIT.** Do not wait for Friday.

## Aug 21 (Fri) — buffer only

Exists to absorb disaster, not to hold work.

---

## Risk register

| Risk | Probability | Mitigation |
| --- | --- | --- |
| Engine overruns 6 hrs of weeknights | **High** | Skip A4 slack (derive from A3). Cut the X-ray view. Take Saturday morning if needed. |
| Cytoscape eats Sunday | Medium | The Keystone list and offering editor already carry the demo. Ship a static layered SVG or no graph at all rather than sacrificing them. |
| Claude parser fights you Aug 10 | Medium | Hard timebox to one evening. The seed JSON already has all 47 raw strings; hand-convert the 15 that matter and move on. |
| Post-trip motivation collapse | **High** | The Aug 11 freeze means remaining work is polish, which is far easier to start when tired than logic is. |
| Weeknights turn out to be 1 hr, not 2 | Medium | The Aug 8–9 weekend has enough slack to absorb about 4 lost weeknight hours. Beyond that, cut the graph. |
| Deploy breaks late | Low | Deployed day one, pushed continuously. Never a big-bang deploy. |

---

## The one rule

**Working and ugly beats broken and beautiful.** Polishing a working app is a two-evening job you
can do tired. Debugging core logic the night before the deadline is how projects die.
