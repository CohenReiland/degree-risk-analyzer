import { Component, computed, inject, signal } from '@angular/core';

import { PlannerStore } from '../../planner-store';
import type { Course } from '../../engine/types';

interface LevelGroup {
  level: number;
  label: string;
  courses: Course[];
}

@Component({
  selector: 'app-course-picker',
  imports: [],
  templateUrl: './course-picker.html',
  styleUrl: './course-picker.css',
})
export class CoursePicker {
  protected readonly store = inject(PlannerStore);
  protected readonly query = signal('');

  private readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const all = [...this.store.courses()].sort((a, b) => a.id.localeCompare(b.id));
    if (!q) return all;
    return all.filter((c) => c.id.toLowerCase().includes(q) || c.title.toLowerCase().includes(q));
  });

  protected readonly groups = computed<LevelGroup[]>(() => {
    const byLevel = new Map<number, Course[]>();
    for (const course of this.filtered()) {
      const level = Math.floor(Number(course.number.replace(/\D/g, '') || '0') / 100) * 100;
      if (!byLevel.has(level)) byLevel.set(level, []);
      byLevel.get(level)!.push(course);
    }
    return [...byLevel.entries()]
      .sort(([a], [b]) => a - b)
      .map(([level, courses]) => ({ level, label: `${level}-level`, courses }));
  });

  protected isCompleted(id: string): boolean {
    return this.store.completed().has(id);
  }

  protected toggle(id: string): void {
    this.store.toggleCompleted(id);
  }

  protected selectLevel(level: number): void {
    for (const group of this.groups()) {
      if (group.level !== level) continue;
      for (const course of group.courses) {
        if (!this.isCompleted(course.id)) this.store.toggleCompleted(course.id);
      }
    }
  }

  protected onQueryInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }
}
