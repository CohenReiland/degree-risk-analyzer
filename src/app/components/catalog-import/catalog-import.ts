/**
 * The "Add a school" dialog — a modal driven entirely by CatalogImportStore's phase machine (see
 * that file's own doc comment for the full requirements-first/catalog-first state diagram).
 * Mounted once in app.html behind
 * @defer (when ...) so its chunk (plus requirement-picker) never loads until a judge actually
 * opens it, keeping the always-loaded bundle under budget. Once loaded the component instance
 * persists for the rest of the session — reopening the dialog just flips the phase signal again,
 * it doesn't reload the chunk or lose in-progress requirement-picker edits between Back clicks.
 */
import { Component, HostListener, computed, inject } from '@angular/core';

import { CatalogImportStore } from '../../ingestion/catalog-import-store';
import type { CourseFlag, Program } from '../../engine/types';
import { RequirementPicker } from './requirement-picker/requirement-picker';

const FLAG_LABELS: Partial<Record<CourseFlag, string>> = {
  PREREQ_UNPARSED: "prereqs we couldn't parse",
  PREREQ_AMBIGUOUS: 'ambiguous prereqs',
  STUB: 'referenced but not listed here',
};

@Component({
  selector: 'app-catalog-import',
  imports: [RequirementPicker],
  templateUrl: './catalog-import.html',
  styleUrl: './catalog-import.css',
})
export class CatalogImport {
  protected readonly store = inject(CatalogImportStore);

  protected readonly isLoading = computed(() => {
    const phase = this.store.phase();
    return (
      phase === 'FETCHING' ||
      phase === 'EXTRACTING' ||
      phase === 'PARSING' ||
      phase === 'FETCHING_REQUIREMENTS' ||
      phase === 'EXTRACTING_REQUIREMENTS' ||
      phase === 'DISCOVERING_SUBJECTS' ||
      phase === 'PARSING_PROGRAM'
    );
  });

  protected readonly loadingLabel = computed(() => {
    // During discoverAndImportSubjects(), phase transiently visits FETCHING/EXTRACTING/PARSING once
    // per discovered subject (it reuses the same runImportPipeline() the legacy add-a-subject flow
    // does) — discoveryProgress() being non-null is what distinguishes that from the legacy path,
    // so those sub-steps stay labeled with which subject is in flight instead of losing that context.
    const discovery = this.store.discoveryProgress();
    if (discovery) {
      const step =
        this.store.phase() === 'EXTRACTING'
          ? 'reading listings'
          : this.store.phase() === 'PARSING'
            ? 'parsing prerequisites'
            : 'fetching';
      return `Importing ${discovery.subject} (${discovery.done + 1} of ${discovery.total}) — ${step}…`;
    }

    switch (this.store.phase()) {
      case 'FETCHING':
        return 'Fetching the catalog page…';
      case 'EXTRACTING':
        return 'Reading course listings…';
      case 'PARSING': {
        const p = this.store.progress();
        return p && p.total > 0 ? `Parsing prerequisites — ${p.done} of ${p.total}…` : 'Parsing prerequisites…';
      }
      case 'FETCHING_REQUIREMENTS':
        return 'Fetching the requirements page…';
      case 'EXTRACTING_REQUIREMENTS':
        return 'Reading degree requirements…';
      case 'DISCOVERING_SUBJECTS':
        return 'Finding which subjects this degree needs…';
      case 'PARSING_PROGRAM':
        return 'Structuring the degree requirements…';
      default:
        return '';
    }
  });

  protected readonly progressPercent = computed(() => {
    const p = this.store.progress();
    if (!p || p.total === 0) return 0;
    return Math.round((p.done / p.total) * 100);
  });

  protected readonly flaggedEntries = computed(() =>
    Object.entries(this.store.flaggedCounts()).map(([flag, count]) => ({
      flag,
      count,
      label: FLAG_LABELS[flag as CourseFlag] ?? flag,
    })),
  );

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.store.phase() !== 'IDLE') this.store.close();
  }

  protected onRequirementsUrlInput(event: Event): void {
    this.store.setRequirementsUrlInput((event.target as HTMLInputElement).value);
  }

  protected submitRequirementsUrl(event: Event): void {
    event.preventDefault();
    void this.store.submitRequirementsUrl();
  }

  protected switchToManualEntry(): void {
    this.store.switchToManualEntry();
  }

  protected onUrlInput(event: Event): void {
    this.store.setUrlInput((event.target as HTMLInputElement).value);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    void this.store.submitUrl();
  }

  protected onAutoDetectUrlInput(event: Event): void {
    this.store.setAutoDetectUrl((event.target as HTMLInputElement).value);
  }

  protected submitAutoDetect(event: Event): void {
    event.preventDefault();
    void this.store.tryAutoDetectProgram();
  }

  protected onAddSubjectInput(event: Event): void {
    this.store.setAddSubjectInput((event.target as HTMLInputElement).value);
  }

  protected submitAddSubject(event: Event): void {
    event.preventDefault();
    void this.store.addAnotherSubject();
  }

  protected onProgramBuilt(program: Program): void {
    this.store.setProgramDraft(program);
  }
}
