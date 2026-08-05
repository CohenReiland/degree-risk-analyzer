/**
 * Sanity-check script for the Phase 1 engine (docs/07-timeline.md's Thursday checkpoint):
 * run the full pipeline against the real NDSU CS B.S. seed data and print the headline metric to
 * the console. No browser, no UI — just proof the engine produces a real, checkable number.
 *
 *   npx tsx scripts/engine-demo.ts
 */
import { generateRiskReport } from '../src/app/engine/risk';
import { buildSchedulingContext, schedule } from '../src/app/engine/scheduler';
import { loadNdsuCsBsCourses, loadNdsuCsBsProgram } from '../src/app/engine/testing/ndsu-fixture';
import type { StudentState } from '../src/app/engine/types';

const program = loadNdsuCsBsProgram();
const courses = loadNdsuCsBsCourses();
const ctx = buildSchedulingContext(program, courses, 'standard');

const state: StudentState = {
  completed: [],
  inProgress: [],
  programId: program.id,
  startTerm: { year: 2026, term: 'FALL' },
  maxCreditsPerTerm: 15,
  willTakeSummer: false,
  genEdCreditsCompleted: 0,
};

const baseline = schedule(state, ctx);
console.log(`Baseline: ${baseline.termsToGraduate} terms to graduate, graduating ${baseline.graduationTerm?.term} ${baseline.graduationTerm?.year}.`);
if (baseline.unschedulable.length > 0) {
  console.log(`Unschedulable: ${baseline.unschedulable.join(', ')}`);
}

const report = generateRiskReport(state, ctx);
console.log(`\nOverall risk: ${report.overallRisk.band} (${report.overallRisk.score}/100)`);
console.log(`Drivers: ${report.overallRisk.drivers.join('; ') || 'none'}`);

console.log('\nKeystone courses:');
for (const k of report.keystones) {
  const delay = Number.isFinite(k.delayIfFailed) ? `+${k.delayIfFailed} term${k.delayIfFailed === 1 ? '' : 's'}` : 'never offered again';
  console.log(`  ${k.course} — fail it, ${delay} (blocks ${k.downstreamCount})`);
  for (const line of k.explanation) console.log(`      - ${line}`);
}

if (report.warnings.length > 0) {
  console.log(`\n${report.warnings.length} warnings (assumed offerings, stubs, cycles):`);
  for (const w of report.warnings.slice(0, 10)) console.log(`  - ${w}`);
  if (report.warnings.length > 10) console.log(`  ...and ${report.warnings.length - 10} more`);
}
