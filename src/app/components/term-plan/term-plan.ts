import { Component, computed, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';
import type { PlannedTerm, Term } from '../../engine/types';

const TERM_LABEL: Record<Term, string> = { FALL: 'Fall', SPRING: 'Spring', SUMMER: 'Summer' };

@Component({
  selector: 'app-term-plan',
  imports: [],
  templateUrl: './term-plan.html',
  styleUrl: './term-plan.css',
})
export class TermPlan {
  protected readonly store = inject(PlannerStore);

  protected readonly terms = computed(() => this.store.baseline().terms);
  private readonly criticalIds = computed(
    () => new Set(this.store.report().courses.filter((c) => c.slackTerms === 0).map((c) => c.course)),
  );

  protected termLabel(term: PlannedTerm): string {
    return `${TERM_LABEL[term.term.term]} ${term.term.year}`;
  }

  protected isCritical(courseId: string): boolean {
    return this.criticalIds().has(courseId);
  }
}
