import { Component, computed, inject } from '@angular/core';
import { DragDropModule, type CdkDrag, type CdkDragDrop } from '@angular/cdk/drag-drop';

import { CourseBadge } from '../course-badge/course-badge';
import { AddGenEdCard } from '../add-gen-ed-card/add-gen-ed-card';
import { PlannerStore } from '../../planner-store';
import { termKey } from '../../engine/scheduler';
import { riskTier, type RiskTier } from '../../risk-tier';
import type { Course, CourseId, Term, TermRef } from '../../engine/types';

const TERM_LABEL: Record<Term, string> = { FALL: 'Fall', SPRING: 'Spring', SUMMER: 'Summer' };

interface PastTermView {
  term: TermRef;
  courses: CourseId[];
  credits: number;
}

type DropTarget = TermRef | 'unplaced';

@Component({
  selector: 'app-term-plan',
  imports: [CourseBadge, AddGenEdCard, DragDropModule],
  templateUrl: './term-plan.html',
  styleUrl: './term-plan.css',
})
export class TermPlan {
  protected readonly store = inject(PlannerStore);

  protected readonly terms = computed(() => this.store.generatedPlan()?.terms ?? []);
  protected readonly totalGenEdCredits = computed(() => this.store.ctx().totalGenEdCredits);
  protected readonly addedGenEdCredits = computed(() =>
    this.store.customCourses().reduce((sum, c) => sum + c.credits, 0),
  );
  private readonly slackByCourse = computed(() => new Map(this.store.report().courses.map((c) => [c.course, c.slackTerms])));
  private readonly unschedulableIds = computed(() => new Set(this.store.generatedPlan()?.unschedulable ?? []));

  private readonly courseLookup = computed(() => {
    const map = new Map<string, Course>();
    for (const c of this.store.courses()) map.set(c.id, c);
    return map;
  });

  private readonly assumedNotes = computed(() => {
    const map = new Map<string, string | null>();
    for (const c of this.store.report().courses) map.set(c.course, c.assumedPrereqNote);
    return map;
  });

  protected readonly pastTermViews = computed<PastTermView[]>(() =>
    this.store.pastTerms().map((term) => {
      const courses = [...this.store.completedTermAssignments().entries()]
        .filter(([, t]) => termKey(t) === termKey(term))
        .map(([id]) => id);
      const credits = courses.reduce((sum, id) => sum + (this.courseLookup().get(id)?.credits ?? 0), 0);
      return { term, courses, credits };
    }),
  );

  protected readonly unplacedCompleted = computed(() => {
    const assigned = this.store.completedTermAssignments();
    return [...this.store.completed()].filter((id) => !assigned.has(id)).sort();
  });

  protected readonly pinWarnings = computed(() => this.store.generatedPlan()?.pinWarnings ?? []);

  protected readonly allDropListIds = computed(() => [
    'unplaced',
    ...this.pastTermViews().map((t) => this.termId(t.term)),
    ...this.terms().map((t) => this.termId(t.term)),
  ]);

  protected termLabel(term: TermRef): string {
    return `${TERM_LABEL[term.term]} ${term.year}`;
  }

  /** Past terms are historical record — a student can genuinely have taken more than today's
   *  maxCreditsPerTerm setting in a given semester, so this only flags future/generated terms,
   *  where credits over the cap indicate a real pin-driven overload rather than just history. */
  protected overCap(credits: number, isPast: boolean): boolean {
    return !isPast && credits > this.store.maxCreditsPerTerm();
  }

  protected termId(term: TermRef): string {
    return `term-${term.year}-${term.term}`;
  }

  /** Gen-ed cards sink to the bottom of a term's chip list, real (catalog) courses stay on top in
   *  their existing relative order — so the key major-requirement courses read first at a glance
   *  regardless of the order the underlying data happens to store them in. */
  protected orderedCourses(courses: CourseId[]): CourseId[] {
    const real = courses.filter((id) => !this.isCustom(id));
    const genEd = courses.filter((id) => this.isCustom(id));
    return [...real, ...genEd];
  }

  /** Identity function used only to force every cdkDropList's [cdkDropListData] binding to the
   *  same DropTarget union type — without it, Angular's template type-checker infers each drop
   *  list's data as its own narrower literal type ('unplaced' vs TermRef), which onDrop's shared
   *  CdkDragDrop<DropTarget, ...> parameter type then rejects. */
  protected dropData(target: DropTarget): DropTarget {
    return target;
  }

  protected tier(courseId: string): RiskTier {
    const slack = this.slackByCourse().get(courseId);
    return slack === undefined ? 'stable' : riskTier(slack);
  }

  protected isUnschedulable(courseId: string): boolean {
    return this.unschedulableIds().has(courseId);
  }

  protected confidence(courseId: string) {
    if (this.isCustom(courseId)) return null;
    return this.courseLookup().get(courseId)?.offering.confidence ?? null;
  }

  protected isCustom(courseId: CourseId): boolean {
    return this.courseLookup().get(courseId)?.flags.includes('CUSTOM') ?? false;
  }

  protected displayLabel(courseId: CourseId): string | null {
    const course = this.courseLookup().get(courseId);
    if (!course || !course.flags.includes('CUSTOM')) return null;
    return `Gen-ed (${course.credits} cr)`;
  }

  protected removeCustom(courseId: CourseId): void {
    this.store.removeCustomGenEdCard(courseId);
  }

  protected generate(): void {
    this.store.resetSchedule();
  }

  /** Custom gen-ed cards have no meaningful offering terms to inspect (always offered every term,
   *  no real prereqs) — clicking one still must not fall through to the browser's native
   *  label-click-toggles-checkbox behavior, so preventDefault/stopPropagation always run first;
   *  only opening the offering-editor panel itself is skipped for a custom id. */
  protected inspect(event: Event, courseId: CourseId): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.isCustom(courseId)) return;
    this.store.selectCourse(courseId);
  }

  protected assumedPrereqNote(courseId: string): string | null {
    return this.assumedNotes().get(courseId) ?? null;
  }

  protected onToggleCompleted(id: CourseId): void {
    this.store.toggleCompleted(id);
  }

  protected readonly pastOrUnplacedPredicate = (drag: CdkDrag<CourseId>): boolean => this.store.completed().has(drag.data);
  protected readonly futurePredicate = (drag: CdkDrag<CourseId>): boolean => !this.store.completed().has(drag.data);

  protected onDrop(event: CdkDragDrop<DropTarget, DropTarget, CourseId>): void {
    const courseId = event.item.data;
    const target = event.container.data;
    if (target === 'unplaced') {
      this.store.unassignCompleted(courseId);
      return;
    }
    if (this.store.completed().has(courseId)) {
      this.store.assignCompletedToTerm(courseId, target);
    } else {
      this.store.setPinnedTerm(courseId, target);
    }
  }
}
