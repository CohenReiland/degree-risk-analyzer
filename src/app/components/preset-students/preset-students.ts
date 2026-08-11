import { Component, computed, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';

@Component({
  selector: 'app-preset-students',
  imports: [],
  templateUrl: './preset-students.html',
  styleUrl: './preset-students.css',
})
export class PresetStudents {
  protected readonly store = inject(PlannerStore);
  protected readonly presets = computed(() => this.store.dataset().presets);

  protected select(id: string): void {
    this.store.applyPreset(id);
  }
}
