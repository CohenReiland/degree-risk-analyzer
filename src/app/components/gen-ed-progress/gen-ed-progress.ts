import { Component, computed, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';

@Component({
  selector: 'app-gen-ed-progress',
  imports: [],
  templateUrl: './gen-ed-progress.html',
  styleUrl: './gen-ed-progress.css',
})
export class GenEdProgress {
  protected readonly store = inject(PlannerStore);
  protected readonly total = computed(() => this.store.ctx().totalGenEdCredits);

  protected onInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value) || value < 0) return;
    this.store.setGenEdCreditsCompleted(value);
  }
}
