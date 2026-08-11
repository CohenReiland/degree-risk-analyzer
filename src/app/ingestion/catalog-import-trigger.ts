/**
 * A deliberately tiny, dependency-free service: the only thing school-switcher.ts and app.ts are
 * allowed to statically import from the ingestion feature. CatalogImportStore (and everything it
 * pulls in — parse-runner, prereq-prompt's few-shot text, extract-courses, catalog-client, …) is
 * heavy, and app.ts's `@defer (when ...)` block around <app-catalog-import /> only keeps that
 * weight out of the initial bundle if nothing eager imports it. This signal is the bridge: eager
 * code flips it on to ask for the dialog; CatalogImportStore (instantiated only once the deferred
 * chunk loads) watches it and drives its own phase machine from there — see the effect in
 * catalog-import-store.ts's constructor.
 */
import { Service, signal } from '@angular/core';

@Service()
export class CatalogImportTrigger {
  readonly isOpen = signal(false);

  open(): void {
    this.isOpen.set(true);
  }

  close(): void {
    this.isOpen.set(false);
  }
}
