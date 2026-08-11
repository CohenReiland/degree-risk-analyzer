import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('renders the risk header with a real graduation term on load', async () => {
    const fixture = TestBed.createComponent(App);
    // Default tab is 'graph', but cytoscape needs a real 2D canvas context that jsdom doesn't
    // provide (see prereq-graph.spec.ts) — switch away from it before rendering since this test
    // only cares about risk-header, not the graph.
    fixture.componentInstance['activeTab'].set('courses');
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.risk-header')?.textContent).toContain('ON TRACK FOR');
  });
});
