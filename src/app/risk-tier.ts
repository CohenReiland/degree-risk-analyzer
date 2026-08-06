export type RiskTier = 'stable' | 'warning' | 'critical';

/** Presentation-only bucketing of the engine's slackTerms count into the design system's
 *  three-tier risk color scale. Not an engine concept — slackTerms === 0 is the only value the
 *  engine treats as meaningful ("critical path"); the warning cutoff here is a display choice. */
export function riskTier(slackTerms: number): RiskTier {
  if (slackTerms === 0) return 'critical';
  if (slackTerms === 1) return 'warning';
  return 'stable';
}
