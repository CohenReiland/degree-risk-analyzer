import { Component, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';
import type { PresetId } from '../../data/preset-students';

interface PresetCopy {
  id: PresetId;
  label: string;
  description: string;
}

const PRESETS: PresetCopy[] = [
  { id: 'sophomore-on-track', label: 'Sophomore, on track', description: 'Low risk. The happy path.' },
  {
    id: 'junior-failed-gate',
    label: 'Junior who failed a gate course',
    description: 'Everything done except one course — see what that one course costs.',
  },
  {
    id: 'transfer-junior-standing',
    label: 'Transfer, junior standing',
    description: 'Scattered credits, missing early core — hidden fragility.',
  },
];

@Component({
  selector: 'app-preset-students',
  imports: [],
  templateUrl: './preset-students.html',
  styleUrl: './preset-students.css',
})
export class PresetStudents {
  protected readonly store = inject(PlannerStore);
  protected readonly presets = PRESETS;

  protected select(id: PresetId): void {
    this.store.applyPreset(id);
  }
}
