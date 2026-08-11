import { Component, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';
import type { Term } from '../../engine/types';

const START_TERM_OPTIONS: Extract<Term, 'FALL' | 'SPRING'>[] = ['FALL', 'SPRING'];

@Component({
  selector: 'app-plan-settings',
  imports: [],
  templateUrl: './plan-settings.html',
  styleUrl: './plan-settings.css',
})
export class PlanSettings {
  protected readonly store = inject(PlannerStore);
  protected readonly startTermOptions = START_TERM_OPTIONS;

  protected onMaxCreditsInput(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value) || value <= 0) return;
    this.store.setMaxCreditsPerTerm(value);
  }

  protected onStartYearInput(event: Event): void {
    const year = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(year)) return;
    this.store.setStartTerm({ year, term: this.store.startTerm().term });
  }

  protected onStartTermSelect(event: Event): void {
    const term = (event.target as HTMLSelectElement).value as Term;
    this.store.setStartTerm({ year: this.store.startTerm().year, term });
  }

  protected onEntryYearInput(event: Event): void {
    const year = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(year)) return;
    this.store.setEntryTerm({ year, term: this.store.entryTerm().term });
  }

  protected onEntryTermSelect(event: Event): void {
    const term = (event.target as HTMLSelectElement).value as Term;
    this.store.setEntryTerm({ year: this.store.entryTerm().year, term });
  }

  protected onWillTakeSummerToggle(event: Event): void {
    this.store.setWillTakeSummer((event.target as HTMLInputElement).checked);
  }

  protected onCostPerTermInput(event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    if (raw === '') {
      this.store.setCostPerTerm(null);
      return;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return;
    this.store.setCostPerTerm(value);
  }
}
