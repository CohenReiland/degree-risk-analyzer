# Critical Path — Degree Risk Analyzer

**Stellic Pathfinders Challenge 2026 submission | Category: Degree Planning & Discovery**

> Every degree planner tells you what to take next. None of them tell you where you're fragile.

Critical Path reads a university course catalog, builds the prerequisite graph, and answers a
question no existing degree-audit tool answers: **if I fail or drop this one course, how much
longer does college take?**

- **Live demo:** _add deployed URL here_
- **Demo video:** _add video link here_

---

## The problem

A student fails one course in their junior year and graduation slips by a full year — not because
the course was hard, but because it was **fall-only** and had **four other courses downstream** of
it. Nobody told them that in advance. The catalog doesn't say it, and a degree audit only reports
what's missing, never what's fragile. One extra semester costs a student roughly $6–10k in tuition,
fees, and living costs, plus a delayed salary start — and it falls hardest on transfer and
first-generation students, who have the least slack to absorb it.

## The idea

A degree is a **project schedule**. Prerequisite chains are task dependencies; term offerings are
resource windows. That means the critical-path method from project management applies directly —
and nobody had pointed it at a course catalog. Framed that way, three things fall out that no
degree planner currently shows:

1. **Slack** — how many terms a course could be delayed before graduation itself slips.
2. **Counterfactual delay** — if you fail course X, how many extra terms does that actually cost?
3. **Structural bottlenecks** — which courses in a *major* are load-bearing, independent of any
   individual student's transcript.

## What it does

- An interactive prerequisite graph with the critical path highlighted
- A ranked **keystone course** list — "Fail CSCI 313 → +2 semesters"
- A graduation risk score with a plain-English explanation behind every input
- A term-by-term projected plan, with an editable term-offering calendar (offerings are shown as a
  user-controlled variable, not a claimed fact)
- A **catalog X-ray** view of an entire major that needs zero student input
- **Live "Add a school"** — paste another institution's catalog URL and it becomes a fully usable
  school in the app: real courses extracted, real prerequisites parsed, real risk report computed,
  no pre-baked data

## Why it scales beyond one school

NDSU's catalog runs on **CourseLeaf**, the same platform used by 1,000+ North American colleges and
universities with an essentially identical URL structure. The parser and data model are
institution-agnostic by design, and the live "Add a school" flow proves it against real catalogs at
runtime, not just NDSU's.

---

## How it's built

- **Angular 19+**, standalone components, signals for state — no NgModules.
- **`src/app/engine/`** is pure TypeScript with zero Angular imports and zero network calls:
  topological sort, term-constrained longest-path scheduling, and counterfactual re-simulation of
  the full schedule per course. This is the intellectual core of the app and it runs in the browser
  in milliseconds — there is no LLM anywhere in the risk math.
- **Cytoscape.js + `cytoscape-dagre`** render and lay out the prerequisite graph.
- **Two small, stateless Vercel Functions** support the optional live "Add a school" import flow
  only (an SSRF-guarded HTML relay, and a Claude-backed parser for turning catalog prose into
  structured prerequisite/requirement trees). The core app — including NDSU's built-in data — needs
  no backend, no database, and no auth: `ng build` produces a static bundle that reads committed
  JSON.
- **Claude** does the one genuinely hard, non-deterministic part: turning messy catalog prerequisite
  prose ("CSCI 314 or (MATH 165 and permission of instructor)") into validated boolean requirement
  trees. Every parse is checked against the school's actual course list and hallucinated course IDs
  are rejected deterministically before anything reaches the risk engine.

## Tools, frameworks, and AI assistants used

Disclosed in full per the Pathfinders Challenge submission requirements:

- **Angular 19+** (standalone components, signals) — application framework
- **TypeScript** — throughout, including the pure `engine/` risk-modeling layer
- **Cytoscape.js** + **cytoscape-dagre** — prerequisite graph rendering and layout
- **@angular/cdk** — drag-and-drop for the term-plan editor
- **Tailwind CSS** / **PostCSS** — installed as part of the Angular build tooling; production
  styling is hand-written CSS against a design-token system
- **Vitest** (`@angular/build:unit-test`) — unit test runner
- **Playwright** — end-to-end tests (desktop + mobile viewports)
- **Vercel Functions** — hosting for the two small serverless endpoints behind live catalog import
- **Claude (Anthropic API)** — (1) an offline, build-time script that parses NDSU's own prerequisite
  and degree-requirement text into structured data, committed as static JSON, and (2) a
  server-side, rate-limited relay used only by the live "Add a school" import flow to parse another
  school's catalog on request. The client-side risk engine never calls an LLM.
- **Claude Code** — used throughout development as an AI coding assistant (implementation,
  refactoring, and test authoring)
- **Data source:** NDSU Academic Catalog 2025–26 (CourseLeaf), publicly available; live catalog
  ingestion supports any CourseLeaf-hosted school a user provides a URL for

---

## Running it locally

```bash
npm install
npm start      # ng serve — http://localhost:4200
```

The core app (NDSU data, risk engine, graph, keystone list, offering editor, preset students) needs
no environment variables and no network access beyond loading the page.

The **live "Add a school" import** flow calls Claude server-side and needs an API key. Create a
`.env` file in the project root:

```
ANTHROPIC_API_KEY=sk-...
```

then run the local API stand-in alongside the dev server:

```bash
npm run dev:api     # local equivalent of the Vercel Functions, for `ng serve`
```

### Tests

```bash
npm test       # Vitest — 378 passing specs across 38 spec files
npm run e2e    # Playwright, desktop + mobile projects
```

### Build

```bash
npm run build        # -> dist/degree-risk-analyzer
```

---

## License

MIT — see [LICENSE](LICENSE).
