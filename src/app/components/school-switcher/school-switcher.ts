import { Component, ElementRef, HostListener, inject, signal } from '@angular/core';

import { PlannerStore } from '../../planner-store';
import { SchoolRegistry, DEFAULT_SCHOOL_ID } from '../../data/school-registry';
import { CatalogImportTrigger } from '../../ingestion/catalog-import-trigger';

@Component({
  selector: 'app-school-switcher',
  imports: [],
  templateUrl: './school-switcher.html',
  styleUrl: './school-switcher.css',
})
export class SchoolSwitcher {
  protected readonly store = inject(PlannerStore);
  protected readonly registry = inject(SchoolRegistry);
  private readonly catalogImportTrigger = inject(CatalogImportTrigger);
  private readonly host = inject(ElementRef<HTMLElement>);

  protected readonly isOpen = signal(false);

  protected toggle(): void {
    this.isOpen.update((v) => !v);
  }

  protected select(id: string): void {
    this.store.setProgramId(id);
    this.isOpen.set(false);
  }

  protected remove(event: Event, id: string): void {
    event.stopPropagation();
    this.registry.remove(id);
    if (this.store.programId() === id) {
      this.store.setProgramId(DEFAULT_SCHOOL_ID);
    }
  }

  protected startImport(): void {
    this.isOpen.set(false);
    this.catalogImportTrigger.open();
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.isOpen.set(false);
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.isOpen()) return;
    if (!this.host.nativeElement.contains(event.target as Node)) {
      this.isOpen.set(false);
    }
  }
}
