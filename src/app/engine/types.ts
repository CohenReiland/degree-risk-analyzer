/**
 * Domain types for the Critical Path risk engine.
 *
 * This module must stay pure TypeScript over plain data: no `@angular/*` imports,
 * no network calls. See docs/02-data-model.md for the full spec these types implement.
 */

export type Term = 'FALL' | 'SPRING' | 'SUMMER';

/** A specific term instance, e.g. Fall 2026 */
export interface TermRef {
  year: number;
  term: Term;
}

/** Canonical form: "CSCI 313" (subject space number) */
export type CourseId = string;

export type CourseFlag =
  | 'VARIABLE_CREDIT' // 1-15 credits, e.g. field experience
  | 'GRADUATE' // 600+, exclude from undergrad graphs
  | 'ADMIN' // seminar/individual study/special topics; not a real scheduled course
  | 'PREREQ_UNPARSED' // parser could not resolve — surface in UI
  | 'PREREQ_AMBIGUOUS' // multiple valid readings — surface in UI
  | 'CROSS_LISTED'
  | 'STUB' // referenced in a prereq but absent from the catalog page
  | 'CUSTOM'; // synthesized from a student-added custom gen-ed card, not real catalog data

export interface Course {
  id: CourseId;
  subject: string; // "CSCI"
  number: string; // "313"
  title: string;
  credits: number; // use lower bound for variable-credit courses
  creditsMax?: number; // set when variable, e.g. 1-15
  description?: string;

  prereq: ReqNode | null; // parsed boolean tree
  coreq: ReqNode | null;
  prereqRaw: string | null; // verbatim catalog text — ALWAYS keep this
  coreqRaw: string | null;

  offering: Offering;
  flags: CourseFlag[];

  aliases?: CourseId[];
}

// ---------------------------------------------------------------------------
// Prerequisite trees
// ---------------------------------------------------------------------------

export type ReqNode =
  | { kind: 'COURSE'; course: CourseId; minGrade?: string }
  | { kind: 'AND'; children: ReqNode[] }
  | { kind: 'OR'; children: ReqNode[] }
  | { kind: 'N_OF'; n: number; children: ReqNode[] }
  | { kind: 'STANDING'; level: 'SOPHOMORE' | 'JUNIOR' | 'SENIOR' }
  | { kind: 'CREDITS'; min: number; scope?: string }
  | { kind: 'PLACEMENT'; description: string } // "MATH 105 or higher"
  | { kind: 'NARRATIVE'; text: string }; // "Programming skill in another language"

// ---------------------------------------------------------------------------
// Term offering
// ---------------------------------------------------------------------------

export type OfferingSource =
  | 'CATALOG_EXPLICIT' // catalog literally states it (rare, but CSCI 445/489 do)
  | 'SCHEDULE_OBSERVED' // scraped/observed from a real term schedule
  | 'STUDENT_REPORTED' // hand-entered by someone who knows
  | 'DEFAULT_ASSUMED'; // fallback: both fall and spring

export interface Offering {
  terms: Term[]; // e.g. ['FALL'] for a fall-only course
  source: OfferingSource;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  note?: string; // "catalog says typically last spring"
}

// ---------------------------------------------------------------------------
// Program requirements
// ---------------------------------------------------------------------------

export interface CoursePool {
  explicit?: CourseId[];
  pattern?: { subject: string; minNumber?: number; maxNumber?: number; excludeCore?: boolean };
}

export type Requirement =
  | { kind: 'COURSE'; course: CourseId }
  | { kind: 'ONE_OF'; options: CourseId[][]; label: string } // inner array = a bundle taken together
  | { kind: 'CHOOSE_CREDITS'; credits: number; pool: CoursePool; label: string }
  | { kind: 'CREDIT_BUCKET'; credits: number; label: string }; // gen eds — unconstrained filler

export interface ProgramRule {
  kind: 'MIN_GRADE' | 'MIN_UPPER_DIVISION_CREDITS' | 'MIN_GPA';
  value: string | number;
  appliesTo?: string; // "CSCI"
  note?: string;
}

export interface Track {
  id: string;
  name: string;
  credits: number;
  requirements: Requirement[];
}

export interface Program {
  id: string; // "ndsu-cs-bs"
  institution: string;
  name: string;
  catalogYear: string; // "2025-2026"
  degreeType: string; // "B.S."
  minTotalCredits: number;
  requirements: Requirement[];
  tracks?: Track[]; // mutually exclusive concentrations
  rules?: ProgramRule[];
}

// ---------------------------------------------------------------------------
// Student state
// ---------------------------------------------------------------------------

export interface StudentState {
  completed: CourseId[];
  inProgress: CourseId[]; // currently enrolled, treated as completed for planning
  programId: string;
  trackId?: string;
  startTerm: TermRef; // current/next term to plan from
  maxCreditsPerTerm: number; // default 15
  willTakeSummer: boolean; // default false
}

/** A student-added, credit-bearing entry (e.g. a custom gen-ed card) — not real catalog data.
 *  Converted to a synthetic `Course` (via `customCourseToCourse` in scheduler.ts) and scheduled
 *  like any other required course. Lives outside `StudentState`, layered on the same way
 *  `offeringOverrides` layers onto the catalog course list — see PlannerStore. */
export interface CustomCourse {
  id: CourseId;
  credits: number;
}

// ---------------------------------------------------------------------------
// Computed output types
// ---------------------------------------------------------------------------

export interface PlannedTerm {
  term: TermRef;
  courses: CourseId[];
  credits: number;
}

export interface PlanResult {
  terms: PlannedTerm[];
  graduationTerm: TermRef | null;
  termsToGraduate: number;
  unschedulable: CourseId[]; // requirements the scheduler could not place — must surface
  pinWarnings: string[]; // soft-validation notes for ScheduleOptions.pinnedTerm force-placements; [] if unused
}

export interface CourseRisk {
  course: CourseId;
  delayIfFailed: number; // extra terms vs baseline — THE headline metric
  slackTerms: number; // 0 = on the critical path
  downstreamCount: number; // transitive dependents among remaining requirements
  chainDepth: number; // longest prereq chain rooted here
  offeringScarcity: number; // 1.0 = one term/yr, 0.5 = two, etc.
  score: number; // 0-100 composite, for sorting only
  explanation: string[]; // plain-English bullets — required, not optional
  assumedPrereqNote: string | null; // non-null if the prereq/coreq tree has a PLACEMENT/NARRATIVE node
}

export interface RiskReport {
  baseline: PlanResult;
  courses: CourseRisk[];
  keystones: CourseRisk[]; // top N by delayIfFailed
  overallRisk: { score: number; band: 'LOW' | 'MODERATE' | 'HIGH'; drivers: string[] };
  warnings: string[]; // unparsed prereqs, assumed offerings, cycles
}
