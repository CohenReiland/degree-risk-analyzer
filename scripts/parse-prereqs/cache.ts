/**
 * Local cache for parsed prereq strings, keyed by a hash of the input text (docs/04-parser-spec.md:
 * "Cache every result keyed by a hash of the input string. Same string, same tree, zero repeat
 * cost."). The catalog is static, so after the first successful run this makes re-runs free.
 *
 * Gitignored — this is a local speed optimization, not a build artifact. The committed artifact is
 * the merged Course[] JSON that scripts/parse-prereqs.ts writes to src/assets/data/.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { CourseFlag, ReqNode } from '../../src/app/engine/types';

export interface CachedParse {
  tree: ReqNode | null;
  ambiguous: boolean;
  alternates?: ReqNode[];
  notes?: string;
  flags: CourseFlag[]; // e.g. ['PREREQ_UNPARSED'] | ['PREREQ_AMBIGUOUS']
}

export function hashInput(input: string): string {
  return createHash('sha256').update(input.trim()).digest('hex');
}

export class ParseCache {
  private readonly entries = new Map<string, CachedParse>();

  constructor(private readonly path: string) {
    if (existsSync(path)) {
      const raw = JSON.parse(readFileSync(path, 'utf-8')) as Record<string, CachedParse>;
      for (const [hash, value] of Object.entries(raw)) this.entries.set(hash, value);
    }
  }

  get(input: string): CachedParse | undefined {
    return this.entries.get(hashInput(input));
  }

  set(input: string, value: CachedParse): void {
    this.entries.set(hashInput(input), value);
  }

  save(): void {
    const obj = Object.fromEntries(this.entries);
    writeFileSync(this.path, JSON.stringify(obj, null, 2));
  }

  get size(): number {
    return this.entries.size;
  }
}
