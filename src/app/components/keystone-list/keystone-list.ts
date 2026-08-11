import { Component, computed, inject, signal } from '@angular/core';

import { CourseBadge } from '../course-badge/course-badge';
import { PlannerStore } from '../../planner-store';
import { riskTier } from '../../risk-tier';
import type { Course, CourseRisk, Term } from '../../engine/types';

function offeringLabel(terms: Term[]): string {
  if (terms.length >= 3) return 'all year';
  if (terms.length === 2) return 'both terms';
  if (terms.length === 1) return `${terms[0].toLowerCase()} only`;
  return 'not currently offered';
}

@Component({
  selector: 'app-keystone-list',
  imports: [CourseBadge],
  templateUrl: './keystone-list.html',
  styleUrl: './keystone-list.css',
})
export class KeystoneList {
  protected readonly store = inject(PlannerStore);
  protected readonly showAll = signal(false);
  protected readonly expandedId = signal<string | null>(null);

  private readonly courseLookup = computed(() => {
    const map = new Map<string, Course>();
    for (const c of this.store.courses()) map.set(c.id, c);
    return map;
  });

  protected readonly visibleCourses = computed<CourseRisk[]>(() => {
    const report = this.store.report();
    return this.showAll() ? report.courses : report.keystones;
  });

  protected readonly totalRemaining = computed(() => this.store.report().courses.length);

  protected courseTitle(id: string): string {
    return this.courseLookup().get(id)?.title ?? id;
  }

  protected offeringLabel(id: string): string {
    const course = this.courseLookup().get(id);
    return course ? offeringLabel(course.offering.terms) : 'unknown';
  }

  protected confidence(id: string) {
    return this.courseLookup().get(id)?.offering.confidence ?? null;
  }

  protected tier(risk: CourseRisk) {
    return riskTier(risk.slackTerms);
  }

  protected isFinite(n: number): boolean {
    return Number.isFinite(n);
  }

  protected delayLabel(risk: CourseRisk): string {
    if (!Number.isFinite(risk.delayIfFailed)) return 'would block graduation entirely';
    if (risk.delayIfFailed === 0) return 'no change if you fail it';
    return `+${risk.delayIfFailed} semester${risk.delayIfFailed === 1 ? '' : 's'} if you fail it`;
  }

  protected toggleExpanded(id: string): void {
    this.expandedId.set(this.expandedId() === id ? null : id);
  }

  protected editOffering(event: Event, id: string): void {
    event.stopPropagation();
    this.store.selectCourse(id);
  }

  protected toggleShowAll(): void {
    this.showAll.update((v) => !v);
  }
}
