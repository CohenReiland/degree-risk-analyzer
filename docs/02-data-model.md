# 02 — Data Model

> **STATUS:** Implemented essentially as spec'd — `src/app/engine/types.ts` matches every type
> below. A few additions made during the build, not originally spec'd here: `CourseFlag` gained
> `STUB` (referenced-but-missing courses, per the canonicalization rule below) and `CUSTOM`
> (synthesized from a student-added custom gen-ed card — see "Custom gen-ed cards" below), `Course`
> gained `aliases?: CourseId[]`, `PlanResult` gained `pinWarnings: string[]` (soft-validation notes
> for the Plan tab's drag-to-pin interaction) and `graduationTerm` is nullable, and `CourseRisk`
> gained `assumedPrereqNote: string | null`. `StudentState` briefly gained a
> `genEdCreditsCompleted: number` field during the build (a single-number gen-ed-credit-completed
> control) but it has since been **removed**, replaced by the separate `CustomCourse` type below —
> `StudentState` now matches the shape originally spec'd here exactly. None of these are breaking
> changes to the shapes below, just extensions — treat this file as accurate and check `types.ts`
> directly only if you need the exact current field list.

Design principle: **the schema is the scale story.** If a new school is a JSON file conforming to
this, the product is portable by construction. Every type below is institution-agnostic.

---

## Core types

```ts
type Term = 'FALL' | 'SPRING' | 'SUMMER';

/** A specific term instance, e.g. Fall 2026 */
interface TermRef {
  year: number;
  term: Term;
}

type CourseId = string; // canonical form: "CSCI 313" (subject space number)

interface Course {
  id: CourseId;
  subject: string;            // "CSCI"
  number: string;             // "313"
  title: string;
  credits: number;            // use lower bound for variable-credit courses
  creditsMax?: number;        // set when variable, e.g. 1-15
  description?: string;

  prereq: ReqNode | null;     // parsed boolean tree
  coreq: ReqNode | null;
  prereqRaw: string | null;   // verbatim catalog text — ALWAYS keep this
  coreqRaw: string | null;

  offering: Offering;
  flags: CourseFlag[];
}

type CourseFlag =
  | 'VARIABLE_CREDIT'      // 1-15 credits, e.g. field experience
  | 'GRADUATE'             // 600+, exclude from undergrad graphs
  | 'ADMIN'                // seminar/individual study/special topics; not a real scheduled course
  | 'PREREQ_UNPARSED'      // parser could not resolve — surface in UI
  | 'PREREQ_AMBIGUOUS'     // multiple valid readings — surface in UI
  | 'CROSS_LISTED';
```

### Prerequisite trees

Real catalogs are boolean, not lists. Flattening to an array is the single most common mistake and
it silently produces wrong answers. Model as a tree.

```ts
type ReqNode =
  | { kind: 'COURSE'; course: CourseId; minGrade?: string }
  | { kind: 'AND'; children: ReqNode[] }
  | { kind: 'OR'; children: ReqNode[] }
  | { kind: 'N_OF'; n: number; children: ReqNode[] }
  | { kind: 'STANDING'; level: 'SOPHOMORE' | 'JUNIOR' | 'SENIOR' }
  | { kind: 'CREDITS'; min: number; scope?: string }
  | { kind: 'PLACEMENT'; description: string }   // "MATH 105 or higher"
  | { kind: 'NARRATIVE'; text: string };          // "Programming skill in another language"
```

`NARRATIVE` and `PLACEMENT` nodes evaluate to **satisfied by default** but carry a UI badge so the
student knows we made an assumption. Silently guessing is the failure mode; visibly assuming is
fine and actually reads as sophistication.

### Term offering — the weakest data, handle honestly

Course catalogs **do not publish which terms a course runs.** This is the biggest data gap in the
project and the core input to the risk model, so it gets its own type with explicit provenance.

```ts
interface Offering {
  terms: Term[];                  // e.g. ['FALL'] for a fall-only course
  source: OfferingSource;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  note?: string;                  // "catalog says typically last spring"
}

type OfferingSource =
  | 'CATALOG_EXPLICIT'   // catalog literally states it (rare, but CSCI 445/489 do)
  | 'SCHEDULE_OBSERVED'  // scraped/observed from a real term schedule
  | 'STUDENT_REPORTED'   // hand-entered by someone who knows
  | 'DEFAULT_ASSUMED';   // fallback: both fall and spring
```

**Rule:** default to `['FALL','SPRING']` with `DEFAULT_ASSUMED` / `LOW`. The UI must visually
distinguish assumed offerings from known ones. Turning "we don't have this data" into a visible,
correctable feature is much stronger than hiding it.

---

## Program requirements

```ts
interface Program {
  id: string;                 // "ndsu-cs-bs"
  institution: string;
  name: string;
  catalogYear: string;        // "2025-2026"
  degreeType: string;         // "B.S."
  minTotalCredits: number;
  requirements: Requirement[];
  tracks?: Track[];           // mutually exclusive concentrations
  rules?: ProgramRule[];
}

type Requirement =
  | { kind: 'COURSE'; course: CourseId }
  | { kind: 'ONE_OF'; options: CourseId[][]; label: string }  // inner array = a bundle taken together
  | { kind: 'CHOOSE_CREDITS'; credits: number; pool: CoursePool; label: string }
  | { kind: 'CREDIT_BUCKET'; credits: number; label: string }; // gen eds — reference total only, see below

interface CoursePool {
  explicit?: CourseId[];
  pattern?: { subject: string; minNumber?: number; maxNumber?: number; excludeCore?: boolean };
}

interface ProgramRule {
  kind: 'MIN_GRADE' | 'MIN_UPPER_DIVISION_CREDITS' | 'MIN_GPA';
  value: string | number;
  appliesTo?: string;   // "CSCI"
}
```

`ONE_OF` needs the nested-array shape because NDSU has real cases of it: CSCI 160 **or**
(CSCI 227 *and* CSCI 228) as a single core requirement. A flat option list gets this wrong.

---

## Student state

Client-side only. No database.

```ts
interface StudentState {
  completed: CourseId[];
  inProgress: CourseId[];      // currently enrolled, treated as completed for planning
  programId: string;
  trackId?: string;
  startTerm: TermRef;          // current/next term to plan from
  maxCreditsPerTerm: number;   // default 15
  willTakeSummer: boolean;     // default false
}
```

Serialize to a URL query param (base64 of a compact form) so a plan is shareable with zero backend.

### Custom gen-ed cards — not part of `StudentState`

```ts
interface CustomCourse {
  id: CourseId;
  credits: number;
}
```

A student-declared "custom gen-ed card" (see `docs/06-ui-spec.md`'s "Custom gen-ed cards on the
Plan tab" section) — deliberately **not** a field on `StudentState`. It lives as its own
`PlannerStore`-level signal, the same layering `offeringOverrides` already uses: `CustomCourse`
entries are converted to synthetic `Course`s (flagged `CUSTOM`) and merged into the catalog the
scheduler sees, rather than being data about "who the student is." This replaced the earlier
`StudentState.genEdCreditsCompleted` single-number field mentioned in the STATUS callout above.

---

## Computed output types

```ts
interface PlanResult {
  terms: PlannedTerm[];
  graduationTerm: TermRef;
  termsToGraduate: number;
  unschedulable: CourseId[];   // requirements the scheduler could not place — must surface
}

interface PlannedTerm {
  term: TermRef;
  courses: CourseId[];
  credits: number;
}

interface CourseRisk {
  course: CourseId;
  delayIfFailed: number;       // extra terms vs baseline — THE headline metric
  slackTerms: number;          // 0 = on the critical path
  downstreamCount: number;     // transitive dependents among remaining requirements
  chainDepth: number;          // longest prereq chain rooted here
  offeringScarcity: number;    // 1.0 = one term/yr, 0.5 = two, etc.
  score: number;               // 0-100 composite, for sorting only
  explanation: string[];       // plain-English bullets — required, not optional
}

interface RiskReport {
  baseline: PlanResult;
  courses: CourseRisk[];
  keystones: CourseRisk[];     // top N by delayIfFailed
  overallRisk: { score: number; band: 'LOW'|'MODERATE'|'HIGH'; drivers: string[] };
  warnings: string[];          // unparsed prereqs, assumed offerings, cycles
}
```

**Every risk number ships with an `explanation`.** A score with no reasoning is a black box and
judges distrust black boxes. "Fail CSCI 313 → +2 terms, because it is required by 5 remaining
courses and only offered in fall" beats "risk score: 87."

---

## Canonicalization rules

Get these right on day one or spend day three debugging string mismatches.

- Course IDs normalize to `SUBJECT NUMBER`, single space, uppercase: `csci313` → `CSCI 313`
- Strip `&nbsp;` and non-breaking spaces from scraped catalog text before anything else
- Cross-listed courses (`CSCI 371` / `MIS 371`) get one canonical id plus an `aliases: CourseId[]`
- Dual-listed grad twins (`CSCI 413` / `CSCI 613`) are separate courses; filter 600+ out of the
  undergrad graph via the `GRADUATE` flag
- Courses referenced in a prereq but absent from the catalog page (`CSCI 468`, `ECE 275`) become
  **stub courses** with `prereq: null` and no offering. Do not crash, do not silently drop.
