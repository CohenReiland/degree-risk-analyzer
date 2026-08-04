/**
 * A0 — Prerequisite satisfaction. See docs/03-risk-model.md.
 *
 * Prereqs are trees, never flattened lists. `satisfies` walks the tree recursively.
 */
import type { Course, CourseId, ReqNode } from './types';

export interface SatisfiesContext {
  /** Courses the student has completed (or is treating as completed, e.g. planned this term). */
  completed: Set<CourseId>;
  /** Full course catalog, used to look up credits for STANDING/CREDITS nodes. */
  courses: Map<CourseId, Course>;
  /** When provided, PLACEMENT/NARRATIVE assumptions are pushed here instead of silently passing. */
  warnings?: string[];
}

const STANDING_MIN_CREDITS: Record<'SOPHOMORE' | 'JUNIOR' | 'SENIOR', number> = {
  SOPHOMORE: 24,
  JUNIOR: 60,
  SENIOR: 90,
};

/** Sum of credits for every completed course found in the catalog. */
export function earnedCredits(ctx: Pick<SatisfiesContext, 'completed' | 'courses'>): number {
  let total = 0;
  for (const id of ctx.completed) {
    const course = ctx.courses.get(id);
    if (course) total += course.credits;
  }
  return total;
}

/**
 * Recursive boolean tree walk over a ReqNode. `null` (no prereq) always satisfies.
 */
export function satisfies(node: ReqNode | null, ctx: SatisfiesContext): boolean {
  if (node === null) return true;

  switch (node.kind) {
    case 'COURSE':
      return ctx.completed.has(node.course);

    case 'AND':
      return node.children.every((child) => satisfies(child, ctx));

    case 'OR':
      return node.children.some((child) => satisfies(child, ctx));

    case 'N_OF': {
      const satisfiedCount = node.children.reduce(
        (count, child) => count + (satisfies(child, ctx) ? 1 : 0),
        0,
      );
      return satisfiedCount >= node.n;
    }

    case 'STANDING':
      return earnedCredits(ctx) >= STANDING_MIN_CREDITS[node.level];

    case 'CREDITS':
      return earnedCredits(ctx) >= node.min;

    case 'PLACEMENT':
      ctx.warnings?.push(`Assumed satisfied (placement): ${node.description}`);
      return true;

    case 'NARRATIVE':
      ctx.warnings?.push(`Assumed satisfied (narrative): ${node.text}`);
      return true;

    default: {
      const exhaustive: never = node;
      throw new Error(`Unhandled ReqNode kind: ${JSON.stringify(exhaustive)}`);
    }
  }
}
