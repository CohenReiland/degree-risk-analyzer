import { Component, computed, inject } from '@angular/core';

import { CourseBadge } from '../course-badge/course-badge';
import { PlannerStore } from '../../planner-store';
import { collectAssumptionNotes } from '../../engine/risk';
import type { Term } from '../../engine/types';

const ALL_TERMS: Term[] = ['FALL', 'SPRING', 'SUMMER'];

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
