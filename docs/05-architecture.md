# 05 — Architecture (Angular)

> **STATUS:** Stack, repo layout, and the engine/UI split are all implemented as described below —
> Angular 19+ standalone components, signals-only state in `PlannerStore`, pure `engine/` with no
> Angular imports, Cytoscape + dagre for the graph. One deviation from this doc worth knowing: the
> stack table below lists Tailwind CSS for styling; Tailwind is installed and imported
> (`@import 'tailwindcss'` in `src/styles.css`) but components don't use its utility classes in
> templates — actual styling is hand-written CSS keyed to a design-token system (`--bg`, `--fg`,
> `--accent`, etc. in `src/styles.css`) aligned to the Critical Path Design System, see `CLAUDE.md`'s
> "Design system source of truth" section. Tailwind is effectively vestigial at this point; worth a
> driveby removal if anyone touches build config, not worth a special pass on its own.
> `@angular/cdk` was added later for the Plan tab's drag-and-drop, which this doc doesn't mention.
> **Deployment (the last row of the stack table, and the deployment checklist at the bottom) has not
> happened** — deliberately deferred per `CLAUDE.md`'s scope note, not a gap in this phase's work.
> **Live multi-school catalog ingestion is now built** (`docs/11-catalog-ingestion-spec.md`), which
> amends the "Does this need a backend?" section below: the browser now *does* reach two small
> stateless Vercel Functions (`api/fetch-catalog.ts`, `api/parse-prereqs.ts`/`api/parse-program.ts`)
> for that flow only — the risk engine itself still runs 100% client-side, and the single-school
> build-time parser this section originally described is unchanged. See `docs/11` for the full
> picture; this doc's original text below is left as the historical single-school baseline.

Guiding constraint: **a judge must open one URL and have it work.** No login, no database, no
setup, no cold start.

---

## Does this need a backend?

**No.** Deliberately.

| Concern | Where it lives |
| --- | --- |
| Risk engine | Client-side, pure TypeScript, runs in ~10ms |
| Catalog data | Static JSON compiled into the bundle |
| Student state | In-memory signals + a URL query param |
| Claude prereq parsing | **Build-time Node script on your laptop.** Output is committed JSON. |
| Hosting | Static file host. `ng build` → `dist/` → done. |

For NDSU's own data — the table above — the API key never reaches a browser because the browser
never calls Anthropic. The parser runs once, you commit the result, and the deployed app just reads
a file. This is not a shortcut, it is the right design for that case.

**Amendment (live catalog ingestion, `docs/11-catalog-ingestion-spec.md`, built):** importing a
*second* school at runtime is a different case, and the "no backend" claim above needed an honest
exception for it. Two small stateless Vercel Functions exist: `api/fetch-catalog.ts` (a CORS relay
with no secret, SSRF-guarded) and `api/parse-prereqs.ts`/`api/parse-program.ts` (which do hold
`ANTHROPIC_API_KEY` server-side, since Stage 0/4 prereq and requirement parsing for an imported
school has to happen live, not at build time). This is still not a backend in the sense that matters
for this app's risk profile — no database, no auth, no persistent state, no business logic beyond a
rate limiter and an env-var kill-switch — but the specific sentence "the browser never calls
Anthropic" is no longer true for the ingestion flow. It remains true for the risk engine itself,
which never touches the network.

A backend in the fuller sense (auth, a database, cold starts, secrets sprawling across many
endpoints) would add a whole class of ways the judge's experience can break, in exchange for
nothing the product needs — that reasoning still holds; it's why ingestion got two narrowly-scoped
relay functions instead of a general-purpose API server.

---

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | **Angular 19+, standalone components** | You know it. No NgModules, no boilerplate. |
| Reactivity | **Angular signals** (`signal`, `computed`) | Near-perfect fit — see below |
| Styling | **Tailwind CSS** | Works with Angular out of the box; design is 20% of the score |
| Graph rendering | **Cytoscape.js** + `cytoscape-dagre` | Framework-agnostic, purpose-built for DAGs |
| State | Signals in one root service | No NgRx. The state is one object. |
| Persistence | URL query param via `ActivatedRoute` | Shareable plans, zero backend |
| LLM | Anthropic SDK in a standalone `tsx` script | Build time only |
| Deploy | **Vercel** or **Cloudflare Pages** | Free static hosting, auto-deploy from GitHub |

### Signals are genuinely the right tool here

The entire app is "student state changes → recompute risk → re-render." That is exactly what
`computed()` is for:

```ts
@Injectable({ providedIn: 'root' })
export class PlannerStore {
  readonly completed = signal<Set<CourseId>>(new Set());
  readonly programId = signal('ndsu-cs-bs');
  readonly maxCredits = signal(15);
  readonly offerings  = signal<OfferingMap>(defaultOfferings);

  readonly graph  = computed(() => buildGraph(COURSES, this.offerings()));
  readonly report = computed(() =>
    computeRisk(this.graph(), this.studentState(), PROGRAM)
  );
  readonly keystones = computed(() => this.report().keystones);
}
```

Tick a checkbox, the whole risk report recomputes and every view updates. No subscriptions, no
change-detection wrangling, no manual invalidation. This is cleaner than the React equivalent.

### Cytoscape instead of React Flow

React Flow is React-only, so it is out. Cytoscape.js is the better choice regardless:

- Built for graph data, not for node-editor UIs
- `cytoscape-dagre` gives layered left-to-right DAG layout, which is exactly the visual we want
- Strong styling API — node color by risk band, edge highlight on hover, all declarative
- Handles hover-to-highlight-subtree natively via `.successors()` / `.predecessors()`, which is the
  single best interaction in the app and would otherwise be manual graph traversal

```bash
npm i cytoscape cytoscape-dagre
npm i -D @types/cytoscape
```

Wrap it in one component with a `@ViewChild` on the container div. Init in `ngAfterViewInit`, and
use an `effect()` to re-style (not rebuild) when the risk report changes. Rebuilding the graph on
every checkbox tick will flicker; restyling will not.

**Angular-specific alternatives if Cytoscape fights you:** `ngx-graph` (Angular-native, dagre +
d3 under the hood, less flexible), or hand-rolled SVG with dagre computing positions. Hand-rolled
SVG is the highest-ceiling and highest-cost option; do not start there.

---

## Repo layout

```
critical-path/
├── src/
│   ├── app/
│   │   ├── app.component.ts
│   │   ├── planner.store.ts            # signals, the single source of truth
│   │   ├── components/
│   │   │   ├── risk-header/            # grad term + risk band  (build first)
│   │   │   ├── keystone-list/          # ranked risk list       ← the money component
│   │   │   ├── prereq-graph/           # Cytoscape wrapper
│   │   │   ├── course-picker/          # completion checkboxes + search
│   │   │   ├── term-plan/              # projected schedule
│   │   │   ├── preset-students/        # the 3 demo buttons
│   │   │   └── offering-editor/        # toggle a course's terms  ← key demo moment
│   │   └── engine/                     # PURE. NO ANGULAR IMPORTS.
│   │       ├── types.ts
│   │       ├── prereq.ts               # A0 satisfies()
│   │       ├── graph.ts                # A1 build, cycles, prune, depth
│   │       ├── scheduler.ts            # A2 earliest-finish
│   │       ├── risk.ts                 # A3 counterfactual delay
│   │       └── engine.spec.ts          # unit tests
│   └── assets/data/
│       ├── ndsu-csci-courses.json
│       ├── ndsu-cs-bs.program.json
│       └── offerings.ndsu.json
├── scripts/                            # build-time, never shipped
│   ├── fetch-catalog.ts
│   ├── extract-courses.ts              # deterministic regex layer
│   └── parse-prereqs.ts                # Claude layer + validation
├── docs/                               # commit these; judges may click through
└── angular.json
```

### The one rule that matters

**`src/app/engine/` imports nothing from Angular and makes no network calls.** Pure functions over
plain data. Three payoffs:

1. Tests run with plain Jasmine, no TestBed, no fixtures, no component harness
2. You can run the engine from a `tsx` script and print results to the console before any UI exists
3. If the UI catches fire on Aug 18, the engine still demonstrably works

---

## Data flow

```
build time:  catalog HTML → scripts/*.ts → src/assets/data/*.json  (committed)

runtime:     static JSON  →  PlannerStore signals  →  computed(report)  →  components
```

`computeRisk` runs ~25 schedule simulations per recompute. Measure it once. If it exceeds ~100ms
on a 45-node graph, memoize `depth()` per graph build. It should not.

---

## Deployment checklist

- [ ] Public GitHub repo, Vercel connected (`vercel.json` is committed — buildCommand `npm run
      build`, outputDirectory `dist/degree-risk-analyzer/browser`, SPA rewrite excluding `/api/*`),
      auto-deploy on push to `main`
- [ ] `ANTHROPIC_API_KEY` set in the Vercel dashboard (needed for the catalog-ingestion relay,
      `docs/11-catalog-ingestion-spec.md` — the risk engine itself needs no env vars)
- [ ] `ng build --configuration production`, output `dist/degree-risk-analyzer/browser`
- [ ] Works on a phone in portrait — a judge may open the link on mobile
- [ ] No runtime environment variables needed for the core app (the risk engine, the NDSU dataset,
      sharing a plan via URL) — `ANTHROPIC_API_KEY` above is only reached by the optional
      "Add a school" ingestion flow, everything else works with zero config
- [ ] Renders something useful in under 2 seconds on a cold visit
- [ ] `docs/` committed — visible engineering rigor for a judge who clicks through

---

## Angular-specific gotchas

| Risk | Mitigation |
| --- | --- |
| Cytoscape needs a sized container before `init` | Init in `ngAfterViewInit`, give the div explicit height, call `cy.resize()` on window resize |
| Rebuilding the graph on every state change flickers | `effect()` that restyles existing nodes; only rebuild when the course set itself changes |
| Cytoscape mutations outside Angular's zone | Fine, and actually desirable. Use `NgZone.runOutsideAngular()` for pan/zoom handlers to avoid change-detection churn. |
| Tailwind + Angular setup | `npx tailwindcss init`, add `./src/**/*.{html,ts}` to content. 5 minutes, do it on day one. |
| Bundle size warnings from Cytoscape | Raise the budget in `angular.json`. Not worth optimizing for this project. |
| Default Angular styling looks like a 2019 admin panel | Delete all boilerplate CSS on day one. See `06-ui-spec.md` for direction. |
