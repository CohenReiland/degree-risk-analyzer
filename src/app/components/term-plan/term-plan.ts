import { Component, computed, inject } from '@angular/core';

import { CourseBadge } from '../course-badge/course-badge';
import { PlannerStore } from '../../planner-store';
import type { Course, PlannedTerm, Term } from '../../engine/types';

const TERM_LABEL: Record<Term, string> = { FALL: 'Fall', SPRING: 'Spring', SUMMER: 'Summer' };

@Component({
  selector: 'app-term-plan',
  imports: [CourseBadge],
  templateUrl: './term-plan.html',
  styleUrl: './term-plan.css',
})
export class TermPlan {
  protected readonly store = inject(PlannerStore);

  protected readonly terms = computed(() => this.store.baseline().terms);
  private readonly criticalIds = computed(
    () => new Set(this.store.report().courses.filter((c) => c.slackTerms === 0).map((c) => c.course)),
  );

  private readonly courseLookup = computed(() => {
    const map = new Map<string, Course>();
    for (const c of this.store.courses()) map.set(c.id, c);
    return map;
  });

  protected termLabel(term: PlannedTerm): string {
    return `${TERM_LABEL[term.term.term]} ${term.term.year}`;
  }

  protected isCritical(courseId: string): boolean {
    return this.criticalIds().has(courseId);
  }

  protected confidence(courseId: string) {
    return this.courseLookup().get(courseId)?.offering.confidence ?? null;
  }
}
