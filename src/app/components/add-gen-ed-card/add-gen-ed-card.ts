import { Component, computed, inject, signal } from '@angular/core';

import { PlannerStore } from '../../planner-store';

@Component({
  selector: 'app-add-gen-ed-card',
  imports: [],
  templateUrl: './add-gen-ed-card.html',
  styleUrl: './add-gen-ed-card.css',
})
export class AddGenEdCard {
  protected readonly store = inject(PlannerStore);
  protected readonly total = computed(() => this.store.ctx().totalGenEdCredits);
  protected readonly addedCredits = computed(() =>
    this.store.customCourses().reduce((sum, c) => sum + c.credits, 0),
  );

  protected readonly creditInput = signal(3);

  protected onCreditInputChange(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value)) return;
    this.creditInput.set(value);
  }

  protected addCard(): void {
    this.store.addCustomGenEdCard(this.creditInput());
  }
}
