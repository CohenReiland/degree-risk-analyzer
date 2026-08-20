import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { CdkDrag, CdkDragDrop } from '@angular/cdk/drag-drop';

import { TermPlan } from './term-plan';
import { PlannerStore } from '../../planner-store';
import type { CourseId, TermRef } from '../../engine/types';

function fakeDrop(courseId: CourseId, target: TermRef | 'unplaced'): CdkDragDrop<TermRef | 'unplaced', TermRef | 'unplaced', CourseId> {
  return {
    item: { data: courseId },
    container: { data: target },
  } as unknown as CdkDragDrop<TermRef | 'unplaced', TermRef | 'unplaced', CourseId>;
}

function fakeDrag(courseId: CourseId): CdkDrag<CourseId> {
  return { data: courseId } as unknown as CdkDrag<CourseId>;
}

describe('TermPlan', () => {
  let component: TermPlan;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let internal: any; // component's protected members, only accessible from outside via a cast
  let fixture: ComponentFixture<TermPlan>;
  let store: PlannerStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TermPlan],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(TermPlan);
    component = fixture.componentInstance;
    internal = component;
    store = TestBed.inject(PlannerStore);
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('past terms render before the "Now" divider, future terms after', () => {
    store.setEntryTerm({ year: 2025, term: 'FALL' }); // 2 past terms before the default Fall 2026 start
    fixture.detectChanges();

    const timeline = fixture.nativeElement.querySelector('.timeline') as HTMLElement;
    const children = [...timeline.children];
    const dividerIndex = children.findIndex((el) => el.classList.contains('divider'));
    const pastIndices = children.map((el, i) => (el.classList.contains('past') ? i : -1)).filter((i) => i >= 0);
    const futureIndices = children
      .map((el, i) => (el.classList.contains('term') && !el.classList.contains('past') ? i : -1))
      .filter((i) => i >= 0);

    expect(dividerIndex).toBeGreaterThan(-1);
    expect(pastIndices.every((i) => i < dividerIndex)).toBe(true);
    expect(futureIndices.every((i) => i > dividerIndex)).toBe(true);
  });

  it('the Unplaced tray lists exactly the completed courses without a completedTermAssignments entry', () => {
    // generateSchedule() (run internally by applyPreset on construction) now backward-fills most
    // or all completed courses into a past-term slot — the tray only holds genuine leftovers.
    const assigned = store.completedTermAssignments();
    const expectedUnplaced = [...store.completed()].filter((id) => !assigned.has(id)).sort();
    expect(internal.unplacedCompleted()).toEqual(expectedUnplaced);

    const [firstCompleted] = [...store.completed()];
    store.unassignCompleted(firstCompleted); // force it into the tray regardless of prior state
    expect(internal.unplacedCompleted()).toContain(firstCompleted);

    store.assignCompletedToTerm(firstCompleted, { year: 2025, term: 'FALL' });
    expect(internal.unplacedCompleted()).not.toContain(firstCompleted);
  });

  it('onToggleCompleted calls store.toggleCompleted', () => {
    const spy = vi.spyOn(store, 'toggleCompleted');
    internal.onToggleCompleted('CSCI 313');
    expect(spy).toHaveBeenCalledWith('CSCI 313');
  });

  it('onDrop dispatches to unassignCompleted when dropped on the unplaced tray', () => {
    const [completedId] = [...store.completed()];
    store.assignCompletedToTerm(completedId, { year: 2025, term: 'FALL' });
    const spy = vi.spyOn(store, 'unassignCompleted');

    internal.onDrop(fakeDrop(completedId, 'unplaced'));

    expect(spy).toHaveBeenCalledWith(completedId);
  });

  it('onDrop dispatches to assignCompletedToTerm for a completed course dropped on a past-term slot', () => {
    const [completedId] = [...store.completed()];
    const spy = vi.spyOn(store, 'assignCompletedToTerm');
    const target: TermRef = { year: 2025, term: 'FALL' };

    internal.onDrop(fakeDrop(completedId, target));

    expect(spy).toHaveBeenCalledWith(completedId, target);
  });

  it('onDrop dispatches to setPinnedTerm for a not-yet-completed course dropped on a future-term slot', () => {
    expect(store.completed().has('STAT 367')).toBe(false); // not completed in the default preset
    const spy = vi.spyOn(store, 'setPinnedTerm');
    const target: TermRef = { year: 2027, term: 'SPRING' };

    internal.onDrop(fakeDrop('STAT 367', target));

    expect(spy).toHaveBeenCalledWith('STAT 367', target);
  });

  it('pastOrUnplacedPredicate/futurePredicate correctly split by completion status', () => {
    const [completedId] = [...store.completed()];
    expect(internal.pastOrUnplacedPredicate(fakeDrag(completedId))).toBe(true);
    expect(internal.futurePredicate(fakeDrag(completedId))).toBe(false);

    expect(internal.pastOrUnplacedPredicate(fakeDrag('STAT 367'))).toBe(false);
    expect(internal.futurePredicate(fakeDrag('STAT 367'))).toBe(true);
  });

  it('renders the pin-warnings banner from store.generatedPlan().pinWarnings once Generate Schedule picks up the pin', () => {
    // A pin the course isn't offered in produces a real pinWarnings entry (see scheduler.spec.ts).
    store.setPinnedTerm('CSCI 445', { year: 2026, term: 'FALL' }); // CSCI 445 is spring-only
    fixture.detectChanges();

    // The warning comes from a full recompute, not the local single-course move a pin/drag performs —
    // it doesn't show until the user explicitly regenerates.
    expect(fixture.nativeElement.querySelector('.pin-warnings')).toBeNull();

    store.generateSchedule();
    fixture.detectChanges();

    const banner = fixture.nativeElement.querySelector('.pin-warnings');
    expect(banner).not.toBeNull();
    expect(internal.pinWarnings().length).toBeGreaterThan(0);
  });

  it('isCustom/displayLabel identify a CUSTOM-flagged course by its catalog flags', () => {
    store.addCustomGenEdCard(6);
    const id = store.customCourses().at(-1)!.id;

    expect(internal.isCustom(id)).toBe(true);
    expect(internal.displayLabel(id)).toBe('Gen-ed (6 cr)');
    expect(internal.isCustom('CSCI 313')).toBe(false);
    expect(internal.displayLabel('CSCI 313')).toBeNull();
  });

  it('the add-gen-ed-card control invokes store.addCustomGenEdCard', () => {
    const spy = vi.spyOn(store, 'addCustomGenEdCard');
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('app-add-gen-ed-card input[type="number"]') as HTMLInputElement;
    const button = fixture.nativeElement.querySelector('app-add-gen-ed-card button') as HTMLButtonElement;
    input.value = '9';
    input.dispatchEvent(new Event('change'));
    button.click();

    expect(spy).toHaveBeenCalledWith(9);
  });

  it('removeCustom calls store.removeCustomGenEdCard, and the delete control renders only for custom chips', () => {
    store.addCustomGenEdCard(6);
    const id = store.customCourses().at(-1)!.id;
    store.toggleCompleted(id); // completed, so it lands in the Unplaced tray
    fixture.detectChanges();

    const chips = [...fixture.nativeElement.querySelectorAll('.unplaced .chip')] as HTMLElement[];
    const customChip = chips.find((chip) => chip.textContent?.includes('Gen-ed (6 cr)'));
    expect(customChip).toBeDefined();
    expect(customChip!.querySelector('.remove-custom')).not.toBeNull();

    const realChip = chips.find((chip) => !chip.textContent?.includes('Gen-ed'));
    if (realChip) expect(realChip.querySelector('.remove-custom')).toBeNull();

    const spy = vi.spyOn(store, 'removeCustomGenEdCard');
    internal.removeCustom(id);
    expect(spy).toHaveBeenCalledWith(id);
  });

  it('a custom course id flows through onDrop and onToggleCompleted exactly like a real course id', () => {
    store.addCustomGenEdCard(6);
    const id = store.customCourses().at(-1)!.id;

    // Not yet completed: dropping it on a future-term slot pins it, same as a real course id.
    const pinSpy = vi.spyOn(store, 'setPinnedTerm');
    const target: TermRef = { year: 2027, term: 'SPRING' };
    internal.onDrop(fakeDrop(id, target));
    expect(pinSpy).toHaveBeenCalledWith(id, target);

    const toggleSpy = vi.spyOn(store, 'toggleCompleted');
    internal.onToggleCompleted(id);
    expect(toggleSpy).toHaveBeenCalledWith(id);
  });

  it('terms() reflects the frozen generatedPlan, not the live baseline, until generateSchedule is called', () => {
    fixture.detectChanges();
    const before = internal.terms();

    store.setMaxCreditsPerTerm(3); // changes the live report().baseline
    expect(store.planIsStale()).toBe(true);
    expect(internal.terms()).toBe(before); // grid stays frozen

    store.generateSchedule();
    expect(internal.terms()).toBe(store.generatedPlan()!.terms);
    expect(internal.terms()).not.toBe(before);
  });

  it('dragging a chip moves just that chip in the grid immediately, without regenerating the rest of the plan', () => {
    fixture.detectChanges();
    expect(store.completed().has('STAT 367')).toBe(false); // not completed in the default preset
    const target: TermRef = { year: 2027, term: 'SPRING' };

    internal.onDrop(fakeDrop('STAT 367', target));

    // The grid reflects the moved chip right away, without a separate generate() call...
    expect(internal.terms()).toBe(store.generatedPlan()!.terms);
    const newTerm = store.generatedPlan()!.terms.find((t: { courses: CourseId[] }) => t.courses.includes('STAT 367'))!.term;
    expect(newTerm).toEqual(target);
    // ...but a full recompute, which would reshuffle every other course too, waits for an explicit
    // Generate Schedule click — dragging one course shouldn't move anyone else's plan.
    expect(store.planIsStale()).toBe(true);
  });

  it('inspect opens the offering-editor panel for a real course, but is a no-op for a custom gen-ed card', () => {
    const spy = vi.spyOn(store, 'selectCourse');
    const fakeEvent = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as Event;

    internal.inspect(fakeEvent, 'CSCI 313');
    expect(spy).toHaveBeenCalledWith('CSCI 313');
    expect(fakeEvent.preventDefault).toHaveBeenCalled();
    expect(fakeEvent.stopPropagation).toHaveBeenCalled();

    store.addCustomGenEdCard(6);
    const id = store.customCourses().at(-1)!.id;
    spy.mockClear();
    const customEvent = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as Event;

    internal.inspect(customEvent, id);
    expect(spy).not.toHaveBeenCalled();
    // Must still suppress the browser's native label-click-toggles-checkbox behavior, even though
    // no panel opens — otherwise clicking a custom chip's badge silently un-completes it.
    expect(customEvent.preventDefault).toHaveBeenCalled();
    expect(customEvent.stopPropagation).toHaveBeenCalled();
  });

  it('the Generate Schedule button calls store.resetSchedule', () => {
    const spy = vi.spyOn(store, 'resetSchedule');
    internal.generate();
    expect(spy).toHaveBeenCalled();
  });

  it('pastTermViews sums each term\'s completed-course credits', () => {
    store.setEntryTerm({ year: 2025, term: 'FALL' });
    const target: TermRef = { year: 2025, term: 'FALL' };
    for (const id of store.completed()) store.assignCompletedToTerm(id, target);

    const view = internal.pastTermViews().find((v: { term: TermRef }) => v.term.year === 2025 && v.term.term === 'FALL');
    const expected = [...store.completed()].reduce((sum, id) => sum + (store.courses().find((c) => c.id === id)?.credits ?? 0), 0);
    expect(view.credits).toBe(expected);
  });

  it('overCap flags a future term over the max but never a past term', () => {
    store.setMaxCreditsPerTerm(3);
    expect(internal.overCap(6, false)).toBe(true); // future, over cap
    expect(internal.overCap(3, false)).toBe(false); // future, at cap
    expect(internal.overCap(6, true)).toBe(false); // past — historical record, never flagged
  });

  it('renders "planned / max" credits for both a future term and a past term', () => {
    store.setEntryTerm({ year: 2025, term: 'FALL' });
    store.generateSchedule();
    fixture.detectChanges();

    const heads = fixture.nativeElement.querySelectorAll('.term-credits');
    expect(heads.length).toBeGreaterThan(0);
    for (const head of heads) {
      expect(head.textContent).toMatch(/\d+ \/ \d+ cr/);
    }
  });
});
