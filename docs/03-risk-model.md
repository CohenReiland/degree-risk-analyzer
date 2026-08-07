# 03 — Risk Model

> **STATUS:** A0–A3 and A5–A6 are all implemented and tested (`engine/prereq.ts`, `graph.ts`,
> `scheduler.ts`, `risk.ts`, plus `computeXrayRanking` in `graph.ts` for A6). A4 (true backward-pass
> CPM slack) was skipped for MVP exactly as the time-budget shortcut below recommends — critical
> path is derived from `delayIfFailed > 0`. It's noted in `CLAUDE.md` as a low-priority future
> prototype, not a gap in this phase. All of the "test cases to write first" below exist as real
> specs across `prereq.spec.ts`, `graph.spec.ts`, `scheduler.spec.ts`, `risk.spec.ts`, and
> `ndsu-integration.spec.ts` (159 passing specs total as of Aug 6).

This is the intellectual core. Build it first, before any UI. If this works, there is a product;
if it does not, there is a pretty graph nobody needs.

Everything here is deterministic and explainable. **No LLM anywhere in this file.** Claude is used
for parsing catalog text only. The risk math is plain TypeScript, testable, and fast.

---

## A0 — Prerequisite satisfaction

```
satisfies(node: ReqNode, completed: Set<CourseId>) -> boolean
```

Recursive tree walk:
- `COURSE` → `completed.has(node.course)`
- `AND` → every child satisfies
- `OR` → some child satisfies
- `N_OF` → count of satisfied children >= n
- `STANDING` → derive from earned credits (SOPHOMORE 24+, JUNIOR 60+, SENIOR 90+)
- `CREDITS` → earned credits >= min
- `PLACEMENT` / `NARRATIVE` → **true**, and record an assumption in `warnings`
- `null` → true

Corequisites are evaluated against `completed ∪ coursesPlannedThisTerm`.

---

## A1 — Graph construction and validation

Build a DAG. Nodes are courses, edges point prereq → dependent.

Do this before anything else:

1. **Cycle detection.** Run a topological sort; if it fails, you have a cycle. Real catalogs have
   them, usually from bad data or cross-listing. Break the cycle by dropping the edge with the
   lowest-confidence source and log a warning. Do not let a cycle infinite-loop the scheduler.
2. **Stub creation** for referenced-but-missing courses.
3. **Prune** to the relevant subgraph: courses reachable from the program's requirement set, plus
   their transitive prerequisites. For NDSU CS this is roughly 45 courses out of 150+.

---

## A2 — Earliest-finish scheduler (the baseline)

The foundation everything else calls. Greedy layered simulation.

```
schedule(state: StudentState, program: Program) -> PlanResult
```

```
completed  := state.completed ∪ state.inProgress
term       := state.startTerm
plan       := []
guard      := 0

while requirementsUnmet(program, completed) and guard < 20:
    remaining := unmetRequirementCourses(program, completed)
    eligible  := [c in remaining where
                     satisfies(c.prereq, completed)
                     and term.term in c.offering.terms]

    # priority: courses that unblock the most, and that are scarce
    sort eligible by (criticality(c) desc, downstreamCount(c) desc, c.number asc)

    picked := greedy fill up to state.maxCreditsPerTerm, respecting coreqs

    if picked is empty and remaining is non-empty:
        if no course in remaining is offered in ANY future term:
            mark remaining as unschedulable; break
        # else: nothing offered this term, burn a term and advance
    plan.append({term, picked})
    completed ∪= picked
    term := advance(term, state.willTakeSummer)
    guard++

return { terms: plan, graduationTerm: last term used, termsToGraduate: len(plan) }
```

### `criticality(c)` — the tie-breaker that makes this correct

Naive greedy fills a term with easy 300-levels and defers the fall-only bottleneck, which
overestimates graduation time. Prioritize by **term-constrained longest remaining path**:

```
depth(c) = 0                                     if c has no unmet dependents
         = max over dependents d of
             ( waitTerms(c → d) + depth(d) )
```

where `waitTerms(c → d)` is the number of terms between finishing `c` and the next term `d` is
offered. A fall-only course whose dependent is also fall-only has a wait of 2, not 1. That factor
is exactly what students get blindsided by, and encoding it is what makes this tool non-obvious.

Memoize `depth` over the DAG. It is O(V+E).

### Elective handling

`CHOOSE_CREDITS` requirements do not name specific courses. The scheduler treats the pool as
fungible: at each term, from the pool, pick eligible courses cheapest-first by `depth` until the
credit target is met. This is a heuristic and that is fine. Document it.

### Gen eds

Model as one `CREDIT_BUCKET`. Assume they can always be taken, any term, and use them as filler to
reach `maxCreditsPerTerm`. They almost never sit on the critical path, so this simplification
costs accuracy close to nothing and saves days of modeling.

---

## A3 — Counterfactual delay (THE headline metric)

For each remaining required course `c`:

```
delayIfFailed(c):
    baseline := schedule(state)
    t        := the term where baseline places c
    # simulate: student takes c at term t, fails it, cannot count it,
    # and cannot retake until the next term c is offered after t
    modified := schedule(state) but with constraint:
                  c may not be completed before nextOffering(c, after = t + 1)
    return modified.termsToGraduate - baseline.termsToGraduate
```

Cost is `O(n)` schedule runs where n ≈ 25 remaining courses. Each run is milliseconds. Fine.

This produces the sentence that makes the whole demo land:

> **Fail CSCI 313 and you graduate a year later.** It is required by 5 remaining courses, and the
> next time it runs is fall.

### Why counterfactual instead of a heuristic score

Because it is *true*, and it is checkable. A student can verify it against their own catalog. A
weighted-sum "risk score" is unfalsifiable and reads like a made-up number. The counterfactual is
a simulation result, which is a much stronger claim.

---

## A4 — Slack (critical path method) — **OPTIONAL, SKIP FOR MVP**

> **Time-budget shortcut:** a course is effectively on the critical path exactly when
> `delayIfFailed > 0`, which A3 already computes. Derive the red highlighting from that and skip
> this whole section. Saves ~2 hours and costs almost nothing. Build A4 properly only if you are
> ahead on Aug 9. The rest of this section is the full version for reference.

```
earliestTerm(c) = first term c can be placed given prereqs + offerings
latestTerm(c)   = last term c can be placed without pushing graduationTerm
slack(c)        = latestTerm(c) - earliestTerm(c)   # in terms
```

`latestTerm` is computed by backward pass from the graduation term through the DAG, exactly like
CPM late-start times, but snapping backward to the nearest term the course is actually offered.

**slack == 0 ⟹ on the critical path.** These are the courses you cannot afford to move, and they
are what gets highlighted in red in the graph. This is the visual that makes the video work.

---

## A5 — Composite risk score

Only for sorting and for the one big number on screen. Every component is separately displayed.

Per course, normalized 0-1:

```
w_delay      = 0.50   delayIfFailed / maxObservedDelay
w_downstream = 0.20   downstreamCount / maxDownstream
w_scarcity   = 0.20   1 - (termsOffered / 3)
w_slack      = 0.10   1 - min(slack, 4)/4

score = 100 * Σ (weight * component)
```

Overall student risk:

```
overall = 100 * ( 0.6 * (zeroSlackRemaining / totalRemaining)
                + 0.4 * (maxDelayAmongRemaining / 4) )

band:  <30 LOW   30-60 MODERATE   >60 HIGH
```

Weights are a judgment call and the doc should say so. What must not be a judgment call is
`delayIfFailed`, which is simulated, not weighted.

---

## A6 — Catalog X-ray (no student input)

Same machinery, empty `completed` set, program-level view. Outputs per course:

- **Fan-out** — transitive dependents within the major
- **Chain depth** — longest path rooted at this course
- **Scarcity** — terms offered per year
- **Structural bottleneck score** — fan-out × scarcity × depth

This runs instantly on page load with no interaction, which means the first thing a judge sees is
already an insight. Do not underrate this: many judges will never enter a transcript.

---

## Test cases to write first

Write these as unit tests before the UI exists. They take 30 minutes and save a day.

| Case | Expected |
| --- | --- |
| Empty completed set, NDSU CS BS | 8 terms, no unschedulable |
| Student who has everything but CSCI 445 | 1–2 terms depending on term parity |
| Fail CSCI 161 as a freshman | large delay (it gates most of the major) |
| Fail CSCI 489 as a senior | delay = 2 terms if fall-only, since it is a last-fall capstone |
| Course with `OR` prereq where one branch is done | eligible |
| Course with `AND` prereq where one branch is done | not eligible |
| CSCI 160 vs (CSCI 227 + CSCI 228) `ONE_OF` bundle | either path satisfies core |
| Injected artificial cycle | detected, warned, does not hang |
| Fall-only course whose dependent is fall-only | wait of 2 terms is reflected in `depth` |

---

## Known limitations to state openly in the write-up

Naming these is a credibility move, not a weakness.

1. Term offerings are partly assumed; the app shows confidence per course and lets you correct it.
2. The scheduler is greedy, not optimal. It gives an upper bound on speed, which is the safe
   direction for a risk tool.
3. Course capacity and waitlists are not modeled. A full section behaves like a fall-only course
   and would only increase risk, so our numbers are conservative.
4. We assume a failed course is retaken at the next offering, not deferred further.
