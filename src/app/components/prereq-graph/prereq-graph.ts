import {
  AfterViewInit,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import cytoscape, { type Core, type ElementDefinition, type StylesheetJson } from 'cytoscape';
import dagre from 'cytoscape-dagre';

import { PlannerStore } from '../../planner-store';
import type { CourseId } from '../../engine/types';

cytoscape.use(dagre);

const STYLE: StylesheetJson = [
  {
    selector: 'node',
    style: {
      label: 'data(label)',
      'font-size': 10,
      'font-family': 'JetBrains Mono, ui-monospace, monospace',
      shape: 'round-rectangle',
      width: 'label',
      height: 22,
      padding: '6px',
      'background-color': '#1a1e23',
      color: '#e8eaed',
      'border-width': 1,
      'border-color': '#262b32',
      'text-valign': 'center',
      'text-halign': 'center',
    },
  },
  { selector: 'node.completed', style: { 'background-color': '#20262c', color: '#8a929c' } },
  { selector: 'node.critical', style: { 'border-color': '#d1372e', 'border-width': 2, color: '#d1372e' } },
  { selector: 'node.dimmed', style: { opacity: 0.2 } },
  { selector: 'node.highlighted', style: { 'border-color': '#4a9eff' } },
  {
    selector: 'edge',
    style: {
      width: 1,
      'line-color': '#262b32',
      'target-arrow-color': '#262b32',
      'target-arrow-shape': 'triangle',
      'curve-style': 'bezier',
    },
  },
  { selector: 'edge.dimmed', style: { opacity: 0.1 } },
];

@Component({
  selector: 'app-prereq-graph',
  imports: [],
  templateUrl: './prereq-graph.html',
  styleUrl: './prereq-graph.css',
})
export class PrereqGraph implements AfterViewInit, OnDestroy {
  private readonly store = inject(PlannerStore);
  private readonly zone = inject(NgZone);
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');

  protected readonly remainingOnly = signal(true);

  private cy: Core | null = null;
  private builtNodeIds = new Set<CourseId>();

  private readonly nodeIds = computed<Set<CourseId>>(() => {
    const ctx = this.store.ctx();
    if (!this.remainingOnly()) return new Set(ctx.graph.courses.keys());
    return new Set(this.store.report().courses.map((c) => c.course));
  });

  constructor() {
    effect(() => {
      const report = this.store.report();
      const ids = this.nodeIds();
      if (!this.cy) return;

      const sameNodeSet = ids.size === this.builtNodeIds.size && [...ids].every((id) => this.builtNodeIds.has(id));
      if (!sameNodeSet) {
        this.rebuild();
        return;
      }

      const criticalIds = new Set(report.courses.filter((c) => c.slackTerms === 0).map((c) => c.course));
      const completed = this.store.completed();
      this.zone.runOutsideAngular(() => {
        this.cy!.batch(() => {
          for (const node of this.cy!.nodes()) {
            const id = node.id();
            node.toggleClass('critical', criticalIds.has(id));
            node.toggleClass('completed', completed.has(id));
          }
        });
      });
    });
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.cy = cytoscape({
        container: this.container().nativeElement,
        style: STYLE,
        layout: { name: 'preset' },
      });

      this.cy.on('mouseover', 'node', (evt) => {
        const node = evt.target;
        const subtree = node.successors();
        this.cy!.elements().difference(subtree.union(node)).addClass('dimmed');
        subtree.addClass('highlighted');
      });
      this.cy.on('mouseout', 'node', () => {
        this.cy!.elements().removeClass('dimmed').removeClass('highlighted');
      });
      this.cy.on('tap', 'node', (evt) => {
        this.zone.run(() => this.store.selectCourse(evt.target.id()));
      });
    });

    this.rebuild();
  }

  ngOnDestroy(): void {
    this.cy?.destroy();
  }

  protected toggleRemainingOnly(): void {
    this.remainingOnly.update((v) => !v);
  }

  private rebuild(): void {
    if (!this.cy) return;
    const ids = this.nodeIds();
    const graph = this.store.ctx().graph;
    const criticalIds = new Set(this.store.report().courses.filter((c) => c.slackTerms === 0).map((c) => c.course));
    const completed = this.store.completed();

    const elements: ElementDefinition[] = [];
    for (const id of ids) {
      const course = graph.courses.get(id);
      if (!course) continue;
      const classes: string[] = [];
      if (completed.has(id)) classes.push('completed');
      if (criticalIds.has(id)) classes.push('critical');
      elements.push({ data: { id, label: id }, classes: classes.join(' ') });
    }
    for (const [from, dependents] of graph.edges) {
      if (!ids.has(from)) continue;
      for (const to of dependents) {
        if (!ids.has(to)) continue;
        elements.push({ data: { id: `${from}->${to}`, source: from, target: to } });
      }
    }

    this.zone.runOutsideAngular(() => {
      this.cy!.elements().remove();
      this.cy!.add(elements);
      const layout = this.cy!.layout({
        name: 'dagre',
        rankDir: 'LR',
        nodeSep: 12,
        rankSep: 60,
      } as cytoscape.LayoutOptions);
      layout.one('layoutstop', () => this.cy!.fit(undefined, 20));
      layout.run();
    });
    this.builtNodeIds = ids;
  }
}
