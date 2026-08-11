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
import { riskTier } from '../../risk-tier';
import type { CourseId } from '../../engine/types';

cytoscape.use(dagre);

const STYLE: StylesheetJson = [
  {
    selector: 'node',
    style: {
      label: 'data(label)',
      'font-size': 11,
      'font-family': 'IBM Plex Mono, ui-monospace, monospace',
      'font-weight': 500,
      shape: 'round-rectangle',
      width: 'label',
      height: 24,
      padding: '8px',
      'background-color': '#18212b',
      color: '#e4edf4',
      'border-width': 2,
      'border-color': '#36444f',
      'text-valign': 'center',
      'text-halign': 'center',
    },
  },
  { selector: 'node.completed', style: { 'background-color': '#141b23', color: '#91a3b2' } },
  { selector: 'node.warning', style: { 'border-color': '#e0a324', color: '#e0a324' } },
  { selector: 'node.critical', style: { 'border-color': '#ff5a5a', 'border-width': 2, color: '#ff5a5a' } },
  { selector: 'node.dimmed', style: { opacity: 0.2 } },
  { selector: 'node.highlighted', style: { 'border-color': '#5fe3d0' } },
  { selector: 'node.selected', style: { 'border-color': '#5fe3d0', 'border-width': 3 } },
  {
    selector: 'edge',
    style: {
      width: 1.5,
      'line-color': '#24303c',
      'target-arrow-color': '#24303c',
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
      const completed = this.store.completed();
      const selected = this.store.selectedCourseId();
      if (!this.cy) return;

      const sameNodeSet = ids.size === this.builtNodeIds.size && [...ids].every((id) => this.builtNodeIds.has(id));
      if (!sameNodeSet) {
        this.rebuild();
        return;
      }

      const critical = new Set(
        report.courses.filter((c) => riskTier(c.slackTerms) === 'critical').map((c) => c.course),
      );
      const warning = new Set(
        report.courses.filter((c) => riskTier(c.slackTerms) === 'warning').map((c) => c.course),
      );
      this.zone.runOutsideAngular(() => {
        this.cy!.batch(() => {
          for (const node of this.cy!.nodes()) {
            const id = node.id();
            node.toggleClass('critical', critical.has(id));
            node.toggleClass('warning', warning.has(id));
            node.toggleClass('completed', completed.has(id));
            node.toggleClass('selected', id === selected);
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
    const report = this.store.report();
    const criticalIds = new Set(report.courses.filter((c) => riskTier(c.slackTerms) === 'critical').map((c) => c.course));
    const warningIds = new Set(report.courses.filter((c) => riskTier(c.slackTerms) === 'warning').map((c) => c.course));
    const completed = this.store.completed();
    const selected = this.store.selectedCourseId();

    const elements: ElementDefinition[] = [];
    for (const id of ids) {
      const course = graph.courses.get(id);
      if (!course) continue;
      const classes: string[] = [];
      if (completed.has(id)) classes.push('completed');
      if (criticalIds.has(id)) classes.push('critical');
      if (warningIds.has(id)) classes.push('warning');
      if (id === selected) classes.push('selected');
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
