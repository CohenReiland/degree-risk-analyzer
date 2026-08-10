/**
 * The unit a single school contributes to the app: its catalog, its program requirements, and the
 * demo presets that go with them. `PlannerStore.dataset` reads one of these; `SchoolRegistry` holds
 * the full set (one built-in — NDSU — plus zero or more imported via the catalog-ingestion flow).
 */
import type { Course, CustomCourse, Program, StudentState, TermRef } from '../engine/types';

export interface SchoolPreset {
  id: string;
  label: string;
  description: string;
  state: Omit<StudentState, 'programId'>;
  customCourses: CustomCourse[];
  entryTerm: TermRef;
  /** True for presets derived generically (derive-presets.ts) rather than hand-authored. */
  generated?: boolean;
}

export interface SchoolDataset {
  id: string; // === Program.id
  label: string; // header/switcher display text, e.g. "NDSU Computer Science"
  institution: string;
  courses: Course[];
  program: Program;
  presets: SchoolPreset[];
  defaultPresetId: string;
  origin: 'BUILT_IN' | 'IMPORTED';
  sourceUrl?: string;
  importedAt?: string;
}
