/**
 * A1 — Graph construction and validation. See docs/03-risk-model.md.
 *
 * Nodes are courses, edges point prereq -> dependent. This module never hangs on bad data:
 * cycles are detected and broken (dropping the lowest-confidence edge), courses referenced by a
 * prereq but absent from the catalog become stub courses instead of crashing.
 */
import type { Course, CourseId, ReqNode } from './types';

export interface CourseGraph {
  /** Full course catalog for this graph, including any generated stubs. */
  courses: Map<CourseId, Course>;
  /** Adjacency list: prereq course id -> set of direct dependent course ids. */
  edges: Map<CourseId, Set<CourseId>>;
  /** Human-readable notes: stub creation, cycle breaks. Surface these in the UI. */
  warnings: string[];
}

/** Every COURSE id referenced anywhere in a prereq tree (all branches, not just the ones needed). */
export function extractPrereqCourseIds(node: ReqNode | null): CourseId[] {
  if (node === null) return [];
  switch (node.kind) {
    case 'COURSE':
      return [node.course];
    case 'AND':
    case 'OR':
    case 'N_OF':
      return node.children.flatMap(extractPrereqCourseIds);
    default:
      return [];
  }
}

function makeStubCourse(id: CourseId): Course {
  const [subject, ...rest] = id.split(' ');
  return {
    id,
    subject: subject ?? id,
    number: rest.join(' '),
    title: id,
    credits: 0,
    prereq: null,
    coreq: null,
    prereqRaw: null,
    coreqRaw: null,
    offering: { terms: ['FALL', 'SPRING'], source: 'DEFAULT_ASSUMED', confidence: 'LOW' },
    flags: ['STUB'],
  };
}

function edgeConfidenceRank(course: Course): number {
  if (course.flags.includes('PREREQ_UNPARSED') || course.flags.includes('PREREQ_AMBIGUOUS')) return 0;
  if (course.flags.includes('STUB')) return 1;
  const rank: Record<Course['offering']['confidence'], number> = { LOW: 2, MEDIUM: 3, HIGH: 4 };
  return rank[course.offering.confidence];
}

/** DFS cycle search. Returns the cycle as a course-id path (first id repeats at the end), or null. */
function findCycle(edges: Map<CourseId, Set<CourseId>>): CourseId[] | null {
  const color = new Map<CourseId, 0 | 1 | 2>();
  const path: CourseId[] = [];

  function visit(u: CourseId): CourseId[] | null {
    color.set(u, 1);
    path.push(u);
    for (const v of edges.get(u) ?? []) {
      const state = color.get(v) ?? 0;
      if (state === 0) {
        const found = visit(v);
        if (found) return found;
      } else if (state === 1) {
        const idx = path.indexOf(v);
        return path.slice(idx).concat(v);
      }
    }
    path.pop();
    color.set(u, 2);
    return null;
  }

  for (const u of edges.keys()) {
    if ((color.get(u) ?? 0) === 0) {
      const found = visit(u);
      if (found) return found;
    }
  }
  return null;
}

/** Repeatedly break cycles by dropping the lowest-confidence edge until none remain. Never hangs. */
function breakCycles(
  edges: Map<CourseId, Set<CourseId>>,
  courses: Map<CourseId, Course>,
  warnings: string[],
): void {
  const maxIterations = courses.size + 10;
  let iterations = 0;
  let cycle = findCycle(edges);

  while (cycle && iterations < maxIterations) {
    iterations++;
    let worstEdge: [CourseId, CourseId] | null = null;
    let worstRank = Infinity;
    for (let i = 0; i < cycle.length - 1; i++) {
      const from = cycle[i];
      const to = cycle[i + 1];
      const toCourse = courses.get(to);
      const rank = toCourse ? edgeConfidenceRank(toCourse) : 0;
      if (rank < worstRank) {
        worstRank = rank;
        worstEdge = [from, to];
      }
    }
    if (!worstEdge) break;
    edges.get(worstEdge[0])?.delete(worstEdge[1]);
    warnings.push(
      `Cycle detected (${cycle.join(' -> ')}); dropped lowest-confidence edge ${worstEdge[0]} -> ${worstEdge[1]}`,
    );
    cycle = findCycle(edges);
  }
}

/** Build the full course DAG: stub missing prereq targets, wire edges, detect and break cycles. */
export function buildGraph(courseList: Course[]): CourseGraph {
  const courses = new Map<CourseId, Course>(courseList.map((c) => [c.id, c]));
  const warnings: string[] = [];

  for (const course of courseList) {
    const referenced = [...extractPrereqCourseIds(course.prereq), ...extractPrereqCourseIds(course.coreq)];
    for (const id of referenced) {
      if (!courses.has(id)) {
        courses.set(id, makeStubCourse(id));
        warnings.push(`Stub course created for "${id}", referenced by ${course.id} but not in the catalog`);
      }
    }
  }

  const edges = new Map<CourseId, Set<CourseId>>();
  for (const id of courses.keys()) edges.set(id, new Set());
  for (const course of courses.values()) {
    for (const prereqId of extractPrereqCourseIds(course.prereq)) {
      edges.get(prereqId)?.add(course.id);
    }
  }

  breakCycles(edges, courses, warnings);

  return { courses, edges, warnings };
}

/** Kahn's algorithm. Assumes cycles have already been broken (buildGraph guarantees this). */
export function topologicalOrder(graph: CourseGraph): CourseId[] {
  const inDegree = new Map<CourseId, number>();
  for (const id of graph.courses.keys()) inDegree.set(id, 0);
  for (const dependents of graph.edges.values()) {
    for (const d of dependents) inDegree.set(d, (inDegree.get(d) ?? 0) + 1);
  }

  const queue: CourseId[] = [...inDegree.entries()].filter(([, deg]) => deg === 0).map(([id]) => id);
  queue.sort();
  const order: CourseId[] = [];

  let cursor = 0;
  while (cursor < queue.length) {
    const u = queue[cursor++];
    order.push(u);
    const next: CourseId[] = [];
    for (const v of graph.edges.get(u) ?? []) {
      const deg = (inDegree.get(v) ?? 0) - 1;
      inDegree.set(v, deg);
      if (deg === 0) next.push(v);
    }
    next.sort();
    queue.push(...next);
  }

  return order;
}

/** Prune to courses reachable from `requiredIds` via transitive prerequisites, plus the required set itself. */
export function pruneToRequired(graph: CourseGraph, requiredIds: Iterable<CourseId>): CourseGraph {
  const keep = new Set<CourseId>();
  const stack: CourseId[] = [...requiredIds];

  while (stack.length > 0) {
    const id = stack.pop()!;
    if (keep.has(id)) continue;
    keep.add(id);
    const course = graph.courses.get(id);
    if (!course) continue;
    // Coreqs matter here too: a course referenced only via a corequisite (e.g. CSCI 227's "MATH
    // 103 or MATH 107") must stay in the pruned graph or it becomes uncheckable in the course
    // picker, which makes that coreq permanently unsatisfiable and everything downstream of it
    // falsely unschedulable.
    for (const reqId of [...extractPrereqCourseIds(course.prereq), ...extractPrereqCourseIds(course.coreq)]) {
      if (!keep.has(reqId)) stack.push(reqId);
    }
  }

  const courses = new Map([...graph.courses].filter(([id]) => keep.has(id)));
  const edges = new Map<CourseId, Set<CourseId>>();
  for (const id of keep) {
    edges.set(id, new Set([...(graph.edges.get(id) ?? [])].filter((d) => keep.has(d))));
  }

  return { courses, edges, warnings: graph.warnings };
}

export interface GraphMetrics {
  /** All transitively reachable dependents (downstream courses) per course id. */
  downstream: Map<CourseId, Set<CourseId>>;
  /** Longest downstream chain (in edges) rooted at each course id. 0 = no dependents. */
  chainDepth: Map<CourseId, number>;
}

/**
 * Structural, term-agnostic graph metrics, memoized once per graph via a single reverse
 * topological pass — O(V+E). Term-aware scheduling criticality builds on top of these in
 * scheduler.ts.
 */
export function computeGraphMetrics(graph: CourseGraph): GraphMetrics {
  const order = topologicalOrder(graph);
  const downstream = new Map<CourseId, Set<CourseId>>();
  const chainDepth = new Map<CourseId, number>();

  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const direct = graph.edges.get(id) ?? new Set();
    const reachable = new Set<CourseId>();
    let maxChildDepth = 0;
    for (const d of direct) {
      reachable.add(d);
      for (const further of downstream.get(d) ?? []) reachable.add(further);
      maxChildDepth = Math.max(maxChildDepth, 1 + (chainDepth.get(d) ?? 0));
    }
    downstream.set(id, reachable);
    chainDepth.set(id, direct.size === 0 ? 0 : maxChildDepth);
  }

  return { downstream, chainDepth };
}

export interface XrayEntry {
  course: CourseId;
  blocksCount: number;
  chainDepth: number;
  offeringScarcity: number;
  bothTerms: boolean;
  score: number;
}

/**
 * Catalog-wide bottleneck ranking — no student data. Reuses the same structural metrics
 * computeGraphMetrics already produces (fan-out, chain depth) plus term-offering scarcity, so it's
 * cheap and doesn't depend on what a particular student has completed.
 */
export function computeXrayRanking(courses: Course[], metrics: GraphMetrics): XrayEntry[] {
  // CUSTOM-flagged courses (student-added gen-ed cards) are not real catalog data — X-ray is a
  // student-independent bottleneck view of the major and must never surface one.
  const entries = courses.filter((course) => !course.flags.includes('CUSTOM')).map((course): XrayEntry => {
    const blocksCount = metrics.downstream.get(course.id)?.size ?? 0;
    const depth = metrics.chainDepth.get(course.id) ?? 0;
    const offeringScarcity = 1 / course.offering.terms.length;
    return {
      course: course.id,
      blocksCount,
      chainDepth: depth,
      offeringScarcity,
      bothTerms: course.offering.terms.length > 1,
      score: blocksCount * offeringScarcity * (depth + 1),
    };
  });
  return entries.sort((a, b) => b.score - a.score);
}
