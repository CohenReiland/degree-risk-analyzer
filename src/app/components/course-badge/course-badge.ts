import { Component, computed, input } from '@angular/core';

import type { Offering } from '../../engine/types';

@Component({
  selector: 'app-course-badge',
  imports: [],
  templateUrl: './course-badge.html',
  styleUrl: './course-badge.css',
})
export class CourseBadge {
  readonly courseId = input.required<string>();
  readonly confidence = input<Offering['confidence'] | null>(null);
  readonly assumedPrereqNote = input<string | null>(null);
  readonly label = input<string | null>(null);

  protected readonly confidenceLabel = computed(() => {
    switch (this.confidence()) {
      case 'HIGH':
        return 'known';
      case 'MEDIUM':
        return 'reported';
      case 'LOW':
        return 'assumed';
      default:
        return null;
    }
  });
}
