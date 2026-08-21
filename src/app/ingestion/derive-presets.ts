/**
 * Generic preset fallback for an imported school. Hand-authored schools (NDSU) get real, written
 * "sophomore on track" / "junior who failed a gate course" style presets — an imported school has
 * no one to write those, so this derives two honestly-labeled generic ones instead of leaving the
 * switcher with nothing to click.
 */
import { satisfies } from '../engine/prereq';
import type { Course, CourseId, Program } from '../engine/types';
import type { SchoolPreset } from '../data/school-dataset';

const ENTRY_YEARS_AGO = 2;

function requiredCourseIds(program: Program, catalog: Map<CourseId, Course>): Set<CourseId> {
  const ids = new Set<CourseId>();
  for (const req of program.requirements) {
    if (req.kind === 'COURSE') ids.add(req.course);
    if (req.kind === 'ONE_OF') for (const bundle of req.options) for (const id of bundle) ids.add(id);
  }
  for (const track of program.tracks ?? []) {
    for (const req of track.requirements) {
      if (req.kind === 'COURSE') ids.add(req.course);
      if (req.kind === 'ONE_OF') for (const bundle of req.options) for (const id of bundle) ids.add(id);
    }
  }
  return new Set([...ids].filter((id) => catalog.has(id)));
}

/** Fixed-point walk: repeatedly add any required, under-300-level course whose prereq tree is
 *  already satisfied by what's been added so far. Approximates "a student partway into the
 *  early, low-numbered core" without pretending to know anything real about them. */
function derivePartwayCompleted(program: Program, courses: Course[]): CourseId[] {
  const catalog = new Map(courses.map((c) => [c.id, c]));
  const candidates = [...requiredCourseIds(program, catalog)]
    .map((id) => catalog.get(id))
    .filter((c): c is Course => c !== undefined && Number.parseInt(c.number, 10) < 300);

  const completed = new Set<CourseId>();
  let added = true;
  while (added) {
    added = false;
    for (const course of candidates) {
      if (completed.has(course.id)) continue;
      if (satisfies(course.prereq, { completed, courses: catalog })) {
        completed.add(course.id);
        added = true;
      }
    }
  }
  return [...completed];
}

export function derivePresets(program: Program, courses: Course[]): SchoolPreset[] {
  const startTerm = { year: new Date().getFullYear() + 1, term: 'FALL' as const };
  const partwayCompleted = derivePartwayCompleted(program, courses);
  const genEdCredits = Math.round((program.minTotalCredits ?? 120) / 3);

  return [
    {
      id: 'fresh-start',
      label: 'Fresh start (generated)',
      description: 'Nothing completed yet — the baseline path through this catalog.',
      state: {
        completed: [],
        inProgress: [],
        trackId: program.tracks?.[0]?.id,
        startTerm,
        maxCreditsPerTerm: 15,
        willTakeSummer: false,
      },
      customCourses: [],
      entryTerm: startTerm,
      generated: true,
    },
    {
      id: 'partway-through',
      label: 'Partway through (generated)',
      description: 'Early core courses assumed complete — a rough starting point, not researched.',
      state: {
        // The gen-ed blob is banked credit, not a future requirement — list its id here too (state
        // .completed is the sole source of truth PlannerStore.applyPreset uses to decide which
        // customCourses are already done vs. still schedulable into a future term).
        completed: [...partwayCompleted, 'IMPORTED-GENED-partway'],
        inProgress: [],
        trackId: program.tracks?.[0]?.id,
        startTerm,
        maxCreditsPerTerm: 15,
        willTakeSummer: false,
      },
      customCourses: [{ id: 'IMPORTED-GENED-partway', credits: genEdCredits }],
      entryTerm: { year: startTerm.year - ENTRY_YEARS_AGO, term: 'FALL' },
      generated: true,
    },
  ];
}
