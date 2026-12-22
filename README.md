# Critical Path: Degree Risk Analyzer

**Stellic Pathfinders Challenge 2026 | Honorable Mention | Category: Degree Planning & Discovery**

> Every degree planner tells you what to take next. None of them tell you where you're fragile.

Critical Path reads a university course catalog and builds the prerequisite graph. Then it answers a question no degree-audit tool answers: if I fail or drop this course, how much longer does college take?

- **Live demo:** [Critical Path Link](https://degree-risk-analyzer.vercel.app/)
- **Demo video:** [Critical Path Demo Video](https://youtu.be/sB8hjD7eZcA)

---

## The problem

A student fails one course junior year, and graduation slips a full year. Not because it was hard, but because it was fall-only with four courses downstream of it. Nobody warned them going in. A degree audit only shows what's missing, never what's fragile. One extra semester runs $6-10k in tuition, fees, and living costs, plus a delayed start on their salary. It hits transfer and first-generation students hardest, since they have the least slack to absorb it.

## The idea

A degree is a project schedule. Prerequisites are task dependencies, term offerings are resource windows. So the critical-path method applies directly, and as far as I found, nobody had used it on a course catalog before. That framing surfaces three things no degree planner shows:

1. **Slack**: how many terms a course can slip before graduation itself slips.
2. **Counterfactual delay**: fail course X, how many extra terms does it actually cost?
3. **Structural bottlenecks**: which courses in a major are load-bearing, regardless of any one transcript.

## What it does

- Interactive prerequisite graph with the critical path highlighted
- Keystone course list, e.g. "Fail CSCI 313, add 2 semesters"
- Graduation risk score with a plain-English reason behind every input
- Term-by-term plan with an editable offering calendar (offerings are user-controlled, not a claimed fact)
- Catalog X-ray view of a whole major, no student input needed
- Live "Add a school": paste a catalog URL and it becomes usable in the app. Real courses, real prerequisites, real risk report, no pre-baked data

## Why it scales beyond one school

NDSU's catalog runs on CourseLeaf, the same platform behind 1,000+ North American colleges, with a near-identical URL structure. The parser and data model are institution-agnostic by design, and "Add a school" proves it against real catalogs at runtime, not just NDSU's.

---

## How it's built

- **Angular 19+**, standalone components, signals for state. No NgModules.
- **`src/app/engine/`** is pure TypeScript, zero Angular imports, zero network calls: topological sort, term-constrained longest-path scheduling, counterfactual re-simulation of the full schedule per course. This is the core of the app, and it runs in the browser in milliseconds. No LLM anywhere in the risk math.
- **Cytoscape.js + `cytoscape-dagre`** render and lay out the graph.
- **Two small, stateless Vercel Functions** support the optional live "Add a school" flow only (an SSRF-guarded HTML relay, and a Claude-backed parser for catalog prose). The core app, including NDSU's data, needs no backend, no database, no auth. `ng build` gives a static bundle reading committed JSON.
- **Claude** does the one genuinely hard part: turning messy prerequisite prose ("CSCI 314 or (MATH 165 and permission of instructor)") into validated boolean requirement trees. Every parse is checked against the school's real course list, and hallucinated course IDs get rejected before they reach the risk engine.

## Tools, frameworks, and AI assistants used

Disclosed in full per the Pathfinders Challenge submission requirements:

- **Angular 19+** (standalone components, signals): app framework
- **TypeScript**: throughout, including the pure `engine/` layer
- **Cytoscape.js** + **cytoscape-dagre**: graph rendering and layout
- **@angular/cdk**: drag-and-drop for the term-plan editor
- **Tailwind CSS** / **PostCSS**: part of the Angular build tooling. Production styling is hand-written CSS against a design-token system
- **Vitest** (`@angular/build:unit-test`): unit tests
- **Playwright**: end-to-end tests, desktop + mobile
- **Vercel Functions**: hosting for the two serverless endpoints behind live catalog import
- **Claude (Anthropic API)**: (1) an offline build-time script that parses NDSU's prerequisite and requirement text into structured JSON, and (2) a server-side, rate-limited relay for the live "Add a school" flow. The client-side risk engine never calls an LLM.
- **Claude Code**: used throughout development for implementation, refactoring, and tests
- **Data source:** NDSU Academic Catalog 2025-26 (CourseLeaf), public. Live ingestion supports any CourseLeaf-hosted school by URL

---

## Running it locally

```bash
npm install
npm start      # ng serve — http://localhost:4200
```

The core app (NDSU data, risk engine, graph, keystone list, offering editor, preset students) needs no environment variables and no network access beyond loading the page.

The **live "Add a school" import** flow calls Claude server-side and needs an API key. Create a `.env` file in the project root:

```
ANTHROPIC_API_KEY=sk-...
```

Then run the local API stand-in alongside the dev server:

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
