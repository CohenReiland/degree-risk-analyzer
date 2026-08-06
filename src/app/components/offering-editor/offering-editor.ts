import { Component, computed, effect, inject, signal, untracked } from '@angular/core';

import { CourseBadge } from '../course-badge/course-badge';
import { PlannerStore } from '../../planner-store';
import { collectAssumptionNotes } from '../../engine/risk';
import type { Term, TermRef } from '../../engine/types';

const ALL_TERMS: Term[] = ['FALL', 'SPRING', 'SUMMER'];
const TERM_LABEL: Record<TermRef['term'], string> = { FALL: 'Fall', SPRING: 'Spring', SUMMER: 'Summer' };

function formatTerm(term: TermRef | null): string | null {
  return term ? `${TERM_LABEL[term.term]} ${term.year}` : null;
}

@Component({
  selector: 'app-offering-editor',
  imports: [CourseBadge],
  templateUrl: './offering-editor.html',
  styleUrl: './offering-editor.css',
})
export class OfferingEditor {
  protected readonly store = inject(PlannerStore);
  protected readonly terms = ALL_TERMS;

  protected readonly selectedCourse = computed(() => {
    const id = this.store.selectedCourseId();
    if (!id) return null;
    return this.store.courses().find((c) => c.id === id) ?? null;
  });

  /** Grad term as of the moment this panel opened, so the panel can show a before→after line as
   *  the student toggles terms — snapshotted here (not read from the engine) since it only needs
   *  to reflect "what changed while this panel has been open," not any engine-level concept. */
  private readonly baselineTerm = signal<string | null>(null);
  protected readonly currentTermLabel = computed(() => formatTerm(this.store.baseline().graduationTerm));

  constructor() {
    effect(() => {
      const id = this.store.selectedCourseId();
      if (id) {
        untracked(() => this.baselineTerm.set(this.currentTermLabel()));
      }
    });
  }

  protected readonly termChanged = computed(
    () => this.baselineTerm() !== null && this.baselineTerm() !== this.currentTermLabel(),
  );
  protected readonly previousTermLabel = computed(() => this.baselineTerm());

  protected readonly assumedPrereqNote = computed(() => {
    const course = this.selectedCourse();
    if (!course) return null;
    const notes = [...collectAssumptionNotes(course.prereq), ...collectAssumptionNotes(course.coreq)];
    return notes.length > 0 ? notes.join(' ') : null;
  });

  protected isChecked(term: Term): boolean {
    const course = this.selectedCourse();
    return course ? course.offering.terms.includes(term) : false;
  }

  protected toggleTerm(term: Term): void {
    const course = this.selectedCourse();
    if (!course) return;
    const current = course.offering.terms;
    const next = current.includes(term) ? current.filter((t) => t !== term) : [...current, term];
    this.store.setOfferingTerms(course.id, next.length > 0 ? next : current);
  }

  protected close(): void {
    this.store.selectCourse(null);
  }

  protected applyOptimistic(): void {
    this.store.applyOfferingPreset('OPTIMISTIC');
  }

  protected applyRealistic(): void {
    this.store.applyOfferingPreset('REALISTIC');
  }
}
