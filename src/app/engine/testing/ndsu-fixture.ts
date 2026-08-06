/**
 * Test-only fixture: turns the real NDSU seed data (src/assets/data/*.json) into engine Course[]
 * + Program objects for integration tests.
 *
 * The seed JSON only has verbatim `prereqRaw` strings — parsing those into ReqNode trees is the
 * job of the offline Claude parser script (scripts/parse-prereqs.ts, not yet built, see CLAUDE.md
 * and docs/04-parser-spec.md). This file is NOT that parser: it is a small hand-transcribed
 * mapping for the ~50 real courses reachable from the CS B.S., written by reading each prereqRaw
 * string once, so the engine can be exercised against real data before the parser exists.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Course, Offering, Program, ReqNode } from '../types';

const DATA_DIR = join(process.cwd(), 'src', 'assets', 'data');

function loadJson<T>(filename: string): T {
  return JSON.parse(readFileSync(join(DATA_DIR, filename), 'utf-8')) as T;
}

const course = (id: string): ReqNode => ({ kind: 'COURSE', course: id });
const and = (...children: ReqNode[]): ReqNode => ({ kind: 'AND', children });
const or = (...children: ReqNode[]): ReqNode => ({ kind: 'OR', children });

const DEFAULT_OFFERING: Offering = { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' };

/** Hand-transcribed from each course's verbatim prereqRaw in ndsu-csci-courses.json. */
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
    offering: seed.offering ?? DEFAULT_OFFERING,
    flags: seed.isStub ? ['STUB'] : [],
    aliases: seed.aliases,
  };
}

export function loadNdsuCsBsCourses(): Course[] {
  const seed = loadJson<SeedFile>('ndsu-csci-courses.json');
  return [...seed.courses, ...seed.externalStubs].map(toCourse);
}

export function loadNdsuCsBsProgram(): Program {
  return loadJson<Program>('ndsu-cs-bs.program.json');
}
