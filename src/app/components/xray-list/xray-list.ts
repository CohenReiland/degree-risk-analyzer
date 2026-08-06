import { Component, computed, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';
import type { Course } from '../../engine/types';

@Component({
  selector: 'app-xray-list',
  imports: [],
  templateUrl: './xray-list.html',
  styleUrl: './xray-list.css',
})
export class XrayList {
  protected readonly store = inject(PlannerStore);

  private readonly courseLookup = computed(() => {
    const map = new Map<string, Course>();
    for (const c of this.store.courses()) map.set(c.id, c);
    return map;
  });

  protected readonly ranking = computed(() => this.store.xray());

  protected courseTitle(id: string): string {
    return this.courseLookup().get(id)?.title ?? id;
  }
}
