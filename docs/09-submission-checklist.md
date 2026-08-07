# 09 — Submission Checklist

> **STATUS (Aug 6):** The app itself (engine, UI, parser, X-ray, cost of delay, share link) is
> done — see `07-timeline.md`. None of the five required items below are done yet: no write-up
> draft, no video, no deployed URL, no finalized tools list. These five are now the entire critical
> path to submission. The tools list further down is stale (written before the Angular pivot) —
> corrected version below.

Five required items per the official FAQ. Missing any one disqualifies.

- [ ] **Title and category** → "Critical Path" / Category 01: Degree Planning & Discovery
- [ ] **500-word write-up** — what you built, the problem, who it's for
- [ ] **2-minute demo video** — YouTube, Vimeo, or Loom
- [ ] **Working link a judge can open** — live URL (plus the public GitHub repo) — blocked on
      deployment, see `07-timeline.md`
- [ ] **List of every tool used**, AI included

Eligibility confirmed: 18+, enrolled at a US institution, solo entry allowed, project built inside
the Jul 20 – Aug 21 window. NDSU does not need to be a Stellic customer.

---

## Video script skeleton (target 1:50, hard ceiling 2:00)

Write this on the trip. Time it with a stopwatch, out loud. Everyone overruns.

**0:00–0:15 — The hook. Lead with the problem, not the product.**
> "Last year a friend of mine failed one course. One. It pushed his graduation back a full year,
> because that course was only offered in the fall and four other courses needed it. Nobody told
> him that in advance. Nothing tells anyone that."

**0:15–0:30 — What it is, in one sentence.**
> "Critical Path reads your school's course catalog and tells you which courses you cannot afford
> to fail."

**0:30–1:10 — The demo. This is 40 seconds and it is the whole video.**
- Click preset "Junior, on track" → graduation Spring 2027, risk LOW
- Uncheck CSCI 313 → the graph turns red, graduation jumps to **Spring 2028**
- Point at the keystone row: "+2 semesters if you fail it. Five courses need it. Fall only."
- Hover the node so the downstream subtree lights up

**1:10–1:35 — The scale story.**
> "NDSU's catalog runs on CourseLeaf, and so do over a thousand other colleges. Same URL
> structure, same HTML."
- Paste another school's catalog URL, watch a graph build live. **If P1-1 got cut**, show the
  schema and say it is built to ingest any CourseLeaf catalog.

**1:35–1:50 — Land it.**
> "Every degree planner tells you what's next. This tells you what's fragile. Registrars have had
> this data for decades and nobody has pointed it at the question students actually care about."

### Recording rules
- Clean browser profile: no bookmarks bar, no extensions, no notifications
- 1080p minimum, screen recording with a voiceover, no webcam bubble needed
- Do not narrate the UI ("here I click the button"). Narrate the *stakes*.
- Three takes minimum. The third is always the best.
- Verify the finished link plays in incognito before submitting.

---

## 500-word write-up outline

Word budget is tight. Draft long, then cut hard.

**The problem (~130 words)**
One concrete story, then generalize. Name the cost: a lost semester at NDSU is roughly $6–10k plus
delayed salary. Note that the students hit hardest are transfer and first-gen students, who are
exactly who the contest prompt calls out. State plainly that no degree audit tool answers this.

**The insight (~90 words)**
A degree is a project schedule. Prereq chains are task dependencies, term offerings are resource
windows, so critical-path method applies directly. Slack, counterfactual delay, and structural
bottlenecks all fall out. Nobody has pointed CPM at a course catalog.

**What it does (~120 words)**
Interactive prereq graph with the critical path highlighted. Ranked keystone courses with a real
simulated cost: "fail CSCI 313 → +2 semesters." Projected graduation term. Catalog X-ray for a
whole major with zero student input. Emphasize that every number carries a plain-English
explanation rather than being an opaque score.

**How it's built (~90 words)**
Deterministic graph engine in TypeScript: topological sort, term-constrained longest path,
counterfactual re-simulation of the full schedule per course. Claude used only for the genuinely
hard part, turning messy catalog prereq prose into validated boolean trees, with hallucinated
course ids rejected by a deterministic check. No LLM anywhere in the risk math.

**Why it scales (~70 words)**
CourseLeaf runs 1,000+ North American institutions with identical URL structure. Tested against N
schools. The data model is institution-agnostic by design; adding a school is a JSON file.

**Honest limitations (~50 words)**
Term-offering data is partly assumed and the app shows you which parts. The scheduler is greedy,
not optimal, which biases toward optimism, which is the safe direction for a risk tool. Naming
limits builds credibility with judges who are higher-ed professionals and will spot them anyway.

---

## Tools list (draft — keep updated as you build)

> Corrected below — the previous version of this list predated the Angular pivot and named the
> wrong framework/graph library entirely.

- Angular 19+ (standalone components, signals), TypeScript
- Cytoscape.js + `cytoscape-dagre` — prereq graph rendering and layout
- Tailwind CSS (installed; app styling is primarily hand-written CSS against design tokens)
- Vitest — test runner (via `@angular/build:unit-test`)
- Hosting: **not yet chosen** — deployment is deliberately deferred, fill this in once it happens
- **Claude (Anthropic API, `claude-sonnet-4-6`)** — prerequisite text parsing (offline, build-time
  script only, never in the request path)
- **Claude Code** — development assistance
- Data source: NDSU Academic Catalog 2025-2026 (CourseLeaf), publicly available

Be complete and specific here. The FAQ explicitly asks for AI tools to be listed, and under-listing
looks worse than over-listing.

---

## Final pre-submit verification

- [ ] Live URL opens in a fresh incognito window with no login
- [ ] Works on a phone in portrait
- [ ] Preset student buttons produce results within 2 seconds
- [ ] Video link plays for a logged-out viewer
- [ ] GitHub repo is public and the README explains the project
- [ ] Write-up is under 500 words (count it, do not estimate)
- [ ] Every tool listed
- [ ] Submitted **Aug 20**, not Aug 21
