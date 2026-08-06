/**
 * Deterministic validation gate for scripts/parse-prereqs.ts (docs/04-parser-spec.md).
 *
 * Pure TypeScript, no Angular imports, no network calls — lives under src/app/ only so `ng test`
 * discovers validate.spec.ts (see tsconfig.app.json's exclude for src/app/parsing/**, which keeps
 * this out of the shipped browser bundle; it's build-time-only code, same as scripts/).
 *
 * "Do not skip" per docs/04-parser-spec.md: every tree Claude returns must pass all three checks
 * below before it's trusted. Any failure is a validation error, never a silent guess.
 */
import type { ReqNode } from '../engine/types';

export const MAX_TREE_DEPTH = 5;

const VALID_KINDS = new Set(['COURSE', 'AND', 'OR', 'N_OF', 'STANDING', 'CREDITS', 'PLACEMENT', 'NARRATIVE']);
const VALID_STANDING_LEVELS = new Set(['SOPHOMORE', 'JUNIOR', 'SENIOR']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks the shape matches the ReqNode union in src/app/engine/types.ts — schema check #2. */
export function isValidReqNodeShape(value: unknown): value is ReqNode {
  if (!isPlainObject(value)) return false;
  const kind = value['kind'];
  if (typeof kind !== 'string' || !VALID_KINDS.has(kind)) return false;

  switch (kind) {
    case 'COURSE': {
      const course = value['course'];
      const minGrade = value['minGrade'];
      return typeof course === 'string' && course.length > 0 && (minGrade === undefined || typeof minGrade === 'string');
    }
    case 'AND':
    case 'OR': {
      const children = value['children'];
      return Array.isArray(children) && children.length > 0 && children.every(isValidReqNodeShape);
    }
    case 'N_OF': {
      const n = value['n'];
      const children = value['children'];
      return typeof n === 'number' && Array.isArray(children) && children.length > 0 && children.every(isValidReqNodeShape);
    }
    case 'STANDING': {
      const level = value['level'];
      return typeof level === 'string' && VALID_STANDING_LEVELS.has(level);
    }
    case 'CREDITS': {
      const min = value['min'];
      const scope = value['scope'];
      return typeof min === 'number' && (scope === undefined || typeof scope === 'string');
    }
    case 'PLACEMENT': {
      const description = value['description'];
      return typeof description === 'string' && description.length > 0;
    }
    case 'NARRATIVE': {
      const text = value['text'];
      return typeof text === 'string' && text.length > 0;
    }
    default:
      return false;
  }
}

/** Longest path from root to a leaf, counting the root as depth 1 — depth check #3. */
export function treeDepth(node: ReqNode): number {
  if (!('children' in node) || node.children.length === 0) return 1;
  return 1 + Math.max(...node.children.map(treeDepth));
}

/** All COURSE ids referenced anywhere in the tree, in tree order (duplicates kept). */
export function extractCourseIds(node: ReqNode): string[] {
  if (node.kind === 'COURSE') return [node.course];
  if ('children' in node) return node.children.flatMap(extractCourseIds);
  return [];
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Returns the first course id in `tree` that does not appear as a substring of `originalInput`,
 * or null if every course id is grounded in the source text — hallucination check #1.
 */
export function findHallucinatedCourseId(tree: ReqNode, originalInput: string): string | null {
  const haystack = normalize(originalInput);
  for (const id of extractCourseIds(tree)) {
    if (!haystack.includes(normalize(id))) return id;
  }
  return null;
}

export type ValidationResult = { ok: true; tree: ReqNode } | { ok: false; reason: string };

export interface ValidateOptions {
  maxDepth?: number;
}

/**
 * Runs all three deterministic checks from docs/04-parser-spec.md's validation gate, in the order
 * that gives the most useful failure message: schema first (a malformed tree can't be measured or
 * scanned for course ids), then depth, then hallucination.
 */
export function validateParsedTree(rawTree: unknown, originalInput: string, options: ValidateOptions = {}): ValidationResult {
  if (!isValidReqNodeShape(rawTree)) {
    return { ok: false, reason: 'schema: tree does not match the ReqNode shape' };
  }

  const maxDepth = options.maxDepth ?? MAX_TREE_DEPTH;
  const depth = treeDepth(rawTree);
  if (depth > maxDepth) {
    return { ok: false, reason: `depth: tree depth ${depth} exceeds max ${maxDepth}` };
  }

  const hallucinated = findHallucinatedCourseId(rawTree, originalInput);
  if (hallucinated) {
    return { ok: false, reason: `hallucination: course id "${hallucinated}" does not appear in the original input` };
  }

  return { ok: true, tree: rawTree };
}
