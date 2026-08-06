import { Component, computed, inject } from '@angular/core';

import { PlannerStore } from '../../planner-store';

/**
 * `RiskReport.warnings` also carries one "offering terms are assumed" line per remaining
 * low-confidence course (nearly all of them, for this dataset), and one line per PLACEMENT/
 * NARRATIVE assumption — both are now shown per-course instead (offering confidence and
 * `assumedPrereqNote` via CourseBadge, see keystone-list/term-plan/offering-editor), so repeating
 * them here would just be noise. Only surface the two categories the rest of the UI never
 * mentions: unschedulable requirements and unparsed/ambiguous prereq parses (docs/06-ui-spec.md's
 * "never fail silently" empty/error states).
 */
function isSurfaceWorthy(warning: string): boolean {
  return (
    warning.includes('could not be scheduled') ||
    warning.includes('prerequisite text could not be parsed') ||
    warning.includes('prerequisite has multiple valid readings')
  );
}

@Component({
  selector: 'app-plan-warnings',
  imports: [],
  templateUrl: './plan-warnings.html',
  styleUrl: './plan-warnings.css',
})
export class PlanWarnings {
  protected readonly store = inject(PlannerStore);

  protected readonly warnings = computed(() => this.store.report().warnings.filter(isSurfaceWorthy));
}
