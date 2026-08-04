/**
 * Runtime course/program data for the CS B.S. UI (Phase 2).
 *
 * The seed JSON (src/assets/data/*.json) only has verbatim `prereqRaw` strings — parsing those into
 * ReqNode trees is the job of the offline Claude parser script (scripts/parse-prereqs.ts, still
 * unbuilt, see CLAUDE.md / docs/04-parser-spec.md). This file relocates the same hand-transcription
 * already done once in engine/testing/ndsu-fixture.ts (a Node-only test fixture that can't be
 * imported into browser code) into a browser-safe module the app can actually bundle and run.
 *
 * TODO: replace with scripts/parse-prereqs.ts output once that P2 parser lands.
 */
import courseSeed from '../../assets/data/ndsu-csci-courses.json';
import programSeed from '../../assets/data/ndsu-cs-bs.program.json';
import type { Course, Offering, Program, ReqNode } from '../engine/types';

const course = (id: string): ReqNode => ({ kind: 'COURSE', course: id });
const and = (...children: ReqNode[]): ReqNode => ({ kind: 'AND', children });
const or = (...children: ReqNode[]): ReqNode => ({ kind: 'OR', children });

const DEFAULT_OFFERING: Offering = { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' };

/** Same transcription as engine/testing/ndsu-fixture.ts — see that file for provenance notes. */
const PREREQS: Record<string, ReqNode | null> = {
  'CSCI 160': or({ kind: 'PLACEMENT', description: 'MATH 105 or higher' }, course('CSCI 159')),
  'CSCI 161': course('CSCI 160'),
  'CSCI 213': or(course('CSCI 161'), course('CSCI 228')),
  'CSCI 222': or(course('CSCI 160'), course('CSCI 228')),
  'CSCI 228': course('CSCI 227'),
  'CSCI 229': course('CSCI 228'),
  'CSCI 305': or(course('CSCI 105'), course('CSCI 161'), course('CSCI 213'), course('CSCI 312')),
  'CSCI 312': course('CSCI 228'),
  'CSCI 313': course('CSCI 161'),
  'CSCI 336': course('CSCI 222'),
  'CSCI 366': course('CSCI 161'),
  'CSCI 372': course('CSCI 161'),
  'CSCI 374': or(course('CSCI 160'), course('CSCI 227')),
  'CSCI 377': course('CSCI 277'),
  'CSCI 403': or(course('CSCI 213'), course('ECE 275'), course('ME 213')),
  'CSCI 408': course('CSCI 359'),
  'CSCI 409': or(course('CSCI 213'), course('ECE 275'), course('ME 213')),
  'CSCI 410': course('CSCI 161'),
  'CSCI 411': course('CSCI 313'),
  'CSCI 412': or(course('CSCI 213'), course('CSCI 313')),
  'CSCI 413': and(course('CSCI 213'), course('CSCI 313')),
  'CSCI 416': course('CSCI 313'),
  'CSCI 419': course('CSCI 313'),
  'CSCI 420': and(course('CSCI 313'), or(course('CSCI 312'), course('CSCI 372'))),
  'CSCI 422': course('CSCI 366'),
  'CSCI 425': or(course('CSCI 122'), course('CSCI 160'), course('CSCI 227'), course('ECE 173'), course('ME 213')),
  'CSCI 426': and(course('CSCI 222'), course('CSCI 372')),
  'CSCI 428': course('CSCI 160'),
  'CSCI 429': or(course('CSCI 161'), course('CSCI 228')),
  'CSCI 436': course('CSCI 372'),
  'CSCI 438': course('STAT 367'),
  'CSCI 445': and(course('CSCI 313'), course('CSCI 366')),
  'CSCI 450': or(course('CSCI 312'), course('CSCI 372')),
  'CSCI 453': course('MATH 265'),
  'CSCI 455': and(course('CSCI 213'), course('CSCI 313'), course('CSCI 366')),
  'CSCI 459': or(course('CSCI 374'), course('ECE 374')),
  'CSCI 462': and(course('CSCI 313'), course('CSCI 366')),
  'CSCI 467': and(course('MATH 166'), course('CSCI 161'), or(course('CSCI 222'), course('MATH 270'))),
  'CSCI 469': and(course('CSCI 222'), course('CSCI 459'), { kind: 'NARRATIVE', text: 'C/C++ or JAVA' }),
  'CSCI 473': { kind: 'STANDING', level: 'JUNIOR' },
  'CSCI 474': or(course('CSCI 374'), course('ECE 374')),
  'CSCI 476': course('CSCI 277'),
  'CSCI 477': course('CSCI 372'),
  'CSCI 479': or(course('CSCI 366'), course('CSCI 468')),
  'CSCI 485': or(course('CSCI 213'), course('ECE 275'), course('ME 213')),
  'CSCI 488': course('CSCI 313'),
  'CSCI 489': or(course('CSCI 312'), course('CSCI 372')),
  'MATH 166': course('MATH 165'),
};

const COREQS: Record<string, ReqNode | null> = {
  'CSCI 227': or(course('MATH 103'), course('MATH 107')),
};

/** Real catalog provenance per docs/10-offering-strategy.md — everything else defaults. */
const OFFERING_OVERRIDES: Record<string, Offering> = {
  'CSCI 445': { terms: ['SPRING'], source: 'CATALOG_EXPLICIT', confidence: 'HIGH', note: 'catalog says typically last spring semester' },
  'CSCI 489': { terms: ['FALL'], source: 'CATALOG_EXPLICIT', confidence: 'HIGH', note: 'catalog says typically last fall semester' },
  // Not in the catalog page's explicit text (seed offering.terms is a placeholder for this one —
  // see _meta.todo in ndsu-csci-courses.json), but it's the project's own flagship example
  // throughout docs/00-brief.md, docs/03-risk-model.md, and docs/06-ui-spec.md's mockup ("blocks 5
  // · fall only"). Recorded as a domain-knowledge assumption, not a verified catalog fact.
  'CSCI 313': { terms: ['FALL'], source: 'STUDENT_REPORTED', confidence: 'MEDIUM', note: 'typically offered fall only' },
};

interface SeedCourse {
  id: string;
  title: string;
  credits: number;
  prereqRaw?: string | null;
  coreqRaw?: string | null;
  aliases?: string[];
  isStub?: boolean;
  offering?: Offering;
}

interface SeedFile {
  courses: SeedCourse[];
  externalStubs: SeedCourse[];
}

function toCourse(seed: SeedCourse): Course {
  const [subject, ...rest] = seed.id.split(' ');
  return {
    id: seed.id,
    subject,
    number: rest.join(' '),
    title: seed.title,
    credits: seed.credits,
    prereq: PREREQS[seed.id] ?? null,
    coreq: COREQS[seed.id] ?? null,
    prereqRaw: seed.prereqRaw ?? null,
    coreqRaw: seed.coreqRaw ?? null,
    offering: OFFERING_OVERRIDES[seed.id] ?? seed.offering ?? DEFAULT_OFFERING,
    flags: seed.isStub ? ['STUB'] : [],
    aliases: seed.aliases,
  };
}

const seed = courseSeed as unknown as SeedFile;

export const NDSU_CS_BS_COURSES: Course[] = [...seed.courses, ...seed.externalStubs].map(toCourse);
export const NDSU_CS_BS_PROGRAM: Program = programSeed as unknown as Program;
