import { Component, computed, effect, input, signal } from '@angular/core';

import type { TermRef } from '../../engine/types';

const TERM_LABEL: Record<TermRef['term'], string> = { FALL: 'Fall', SPRING: 'Spring', SUMMER: 'Summer' };

@Component({
  selector: 'app-grad-term-display',
  imports: [],
  templateUrl: './grad-term-display.html',
  styleUrl: './grad-term-display.css',
})
export class GradTermDisplay {
  readonly term = input<TermRef | null>(null);

  protected readonly changing = signal(false);
  protected readonly label = computed(() => {
    const t = this.term();
    return t ? `${TERM_LABEL[t.term]} ${t.year}` : 'Not scheduled';
  });

  constructor() {
    let previous: string | undefined;
    effect(() => {
      const current = this.label();
      if (previous !== undefined && previous !== current) {
        this.changing.set(true);
        setTimeout(() => this.changing.set(false), 400);
      }
      previous = current;
    });
  }
}
