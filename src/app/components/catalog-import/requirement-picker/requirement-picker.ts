/**
 * Stage 4 (E1, manual): turn the courses parsed from the catalog page into a real Program by
 * hand — a checkbox per course plus a total-credits number, no LLM involved. This is what
 * guarantees every imported school is usable regardless of whether the Stage-4 auto-parser
 * (Phase E2) ever lands. Selection defaults to "everything checked" since the input list is
 * already scoped to one subject/department, so most rows are required courses; the student
 * un-checks electives/service courses that don't belong in the major requirements.
 */
import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';

import type { Course, Program, Requirement } from '../../../engine/types';

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

@Component({
  selector: 'app-requirement-picker',
  imports: [],
  templateUrl: './requirement-picker.html',
  styleUrl: './requirement-picker.css',
})
export class RequirementPicker {
  readonly courses = input.required<Course[]>();
  readonly suggestedId = input<string | null>(null);
  readonly domain = input<string | null>(null);
  readonly built = output<Program>();

  protected readonly selectedIds = signal<Set<string>>(new Set());

  private readonly idOverride = signal<string | null>(null);
  protected readonly idValue = computed(() => this.idOverride() ?? this.suggestedId() ?? '');

  protected readonly institutionInput = signal('');
  protected readonly nameInput = signal('');
  protected readonly catalogYearInput = signal('2025-2026');
  protected readonly degreeTypeInput = signal('B.S.');
  protected readonly minCreditsInput = signal(120);

  protected readonly selectedCount = computed(() => this.selectedIds().size);

  protected readonly selectedCredits = computed(() => {
    const ids = this.selectedIds();
    return this.courses().reduce((sum, c) => (ids.has(c.id) ? sum + c.credits : sum), 0);
  });

  protected readonly genEdCredits = computed(() => Math.max(0, this.minCreditsInput() - this.selectedCredits()));

  protected readonly canBuild = computed(
    () =>
      this.selectedIds().size > 0 &&
      this.idValue().trim().length > 0 &&
      this.institutionInput().trim().length > 0 &&
      this.nameInput().trim().length > 0 &&
      this.minCreditsInput() > 0,
  );

  private previousCourseIds = new Set<string>();

  constructor() {
    // The course list can grow mid-dialog (multi-subject import adds a subject while this picker
    // is mounted), so this must preserve existing picks rather than reset everything on every
    // change — only ids that are newly appearing since the last run get auto-checked.
    // `untracked` is load-bearing: this effect writes to `selectedIds` via `.set(next)`, and `next`
    // is always a brand-new Set instance, so reading `selectedIds()` as a tracked dependency would
    // make every write re-trigger the effect on itself forever (Angular's default signal equality
    // is reference-based, so a "new but equivalent" Set always looks like a change).
    effect(() => {
      const currentIds = new Set(this.courses().map((c) => c.id));
      untracked(() => {
        const next = new Set([...this.selectedIds()].filter((id) => currentIds.has(id)));
        for (const id of currentIds) {
          if (!this.previousCourseIds.has(id)) next.add(id);
        }
        this.previousCourseIds = currentIds;
        this.selectedIds.set(next);
      });
    });
  }

  protected isSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  protected toggle(id: string): void {
    const next = new Set(this.selectedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedIds.set(next);
  }

  protected selectAll(): void {
    this.selectedIds.set(new Set(this.courses().map((c) => c.id)));
  }

  protected selectNone(): void {
    this.selectedIds.set(new Set());
  }

  protected onIdInput(event: Event): void {
    this.idOverride.set((event.target as HTMLInputElement).value);
  }

  protected onInstitutionInput(event: Event): void {
    this.institutionInput.set((event.target as HTMLInputElement).value);
  }

  protected onNameInput(event: Event): void {
    this.nameInput.set((event.target as HTMLInputElement).value);
  }

  protected onCatalogYearInput(event: Event): void {
    this.catalogYearInput.set((event.target as HTMLInputElement).value);
  }

  protected onDegreeTypeInput(event: Event): void {
    this.degreeTypeInput.set((event.target as HTMLInputElement).value);
  }

  protected onMinCreditsInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(value)) this.minCreditsInput.set(value);
  }

  protected build(): void {
    if (!this.canBuild()) return;

    const requirements: Requirement[] = [...this.selectedIds()].map((course) => ({ kind: 'COURSE', course }));
    const genEd = this.genEdCredits();
    if (genEd > 0) {
      requirements.push({ kind: 'CREDIT_BUCKET', credits: genEd, label: 'General education' });
    }

    this.built.emit({
      id: slugify(this.idValue()) || slugify(this.nameInput()),
      institution: this.institutionInput().trim(),
      name: this.nameInput().trim(),
      catalogYear: this.catalogYearInput().trim() || '2025-2026',
      degreeType: this.degreeTypeInput().trim() || 'B.S.',
      minTotalCredits: this.minCreditsInput(),
      requirements,
    });
  }
}
