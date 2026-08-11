import { Component, computed, inject } from '@angular/core';
import { CurrencyPipe } from '@angular/common';

import { GradTermDisplay } from '../grad-term-display/grad-term-display';
import { PlannerStore } from '../../planner-store';

@Component({
  selector: 'app-risk-header',
  imports: [GradTermDisplay, CurrencyPipe],
  templateUrl: './risk-header.html',
  styleUrl: './risk-header.css',
})
export class RiskHeader {
  protected readonly store = inject(PlannerStore);

  protected readonly overallRisk = computed(() => this.store.report().overallRisk);
  protected readonly graduationTerm = computed(() => this.store.baseline().graduationTerm);
  protected readonly termsToGraduate = computed(() => this.store.baseline().termsToGraduate);

  protected readonly totalRemaining = computed(() => this.store.report().courses.length);
  protected readonly isComplete = computed(() => this.totalRemaining() === 0);

  protected readonly zeroSlackCount = computed(
    () => this.store.report().courses.filter((c) => c.slackTerms === 0).length,
  );

  protected readonly sublineDetail = computed(() => {
    const drivers = this.overallRisk().drivers;
    return drivers.length > 0 ? ` — watch ${drivers[0]}` : '';
  });
}
