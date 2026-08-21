/**
 * Holds every SchoolDataset the app can currently serve: the one built-in dataset (NDSU) plus
 * zero or more imported via the catalog-ingestion flow (src/app/ingestion/). Imported schools
 * persist to localStorage — a parsed catalog is too large for the URL query param PlannerStore
 * otherwise uses for all state, so this is a deliberate, disclosed exception to that rule (see
 * docs/11-catalog-ingestion-spec.md). Read/write is wrapped in try/catch throughout: private
 * browsing and quota errors must never crash the app, just silently behave as if nothing persisted.
 */
import { Service, computed, signal } from '@angular/core';

import { CSUS_EEE_DATASET } from './csus-eee.dataset';
import { NDSU_CS_BS_DATASET } from './ndsu-cs-bs.dataset';
import type { SchoolDataset } from './school-dataset';
import { UTAHTECH_NURSING_DATASET } from './utahtech-nursing.dataset';

export const DEFAULT_SCHOOL_ID = 'ndsu-cs-bs';

/** Every school baked into the build as a demo-safety net, in addition to whatever a session has
 *  imported live. NDSU is the one hand-authored dataset; scripts/ingest-catalog.ts can produce
 *  more (`<slug>.dataset.ts`, following the same pattern) — each one gets reviewed before its
 *  import + array entry are added here, since an ingested Program is only ever as trustworthy as
 *  the runtime "Try auto-detect" flow it shares code with. DEFAULT_SCHOOL_ID must stay the first
 *  entry's id. */
export const BUILT_IN_DATASETS: SchoolDataset[] = [NDSU_CS_BS_DATASET, CSUS_EEE_DATASET, UTAHTECH_NURSING_DATASET];

const STORAGE_KEY = 'criticalpath.schools.v1';
const MAX_STORED_BYTES = 2 * 1024 * 1024; // ~2MB — imported schools are evicted oldest-first past this

interface StorageEnvelope {
  version: 1;
  schools: SchoolDataset[];
}

function loadFromStorage(): SchoolDataset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StorageEnvelope;
    if (parsed.version !== 1 || !Array.isArray(parsed.schools)) return [];
    return parsed.schools;
  } catch {
    return [];
  }
}

function saveToStorage(schools: SchoolDataset[]): void {
  try {
    let toStore = schools;
    let envelope: StorageEnvelope = { version: 1, schools: toStore };
    let json = JSON.stringify(envelope);
    // Oldest-first eviction (by importedAt) if the payload is too large to persist.
    while (json.length > MAX_STORED_BYTES && toStore.length > 0) {
      toStore = [...toStore]
        .sort((a, b) => (a.importedAt ?? '').localeCompare(b.importedAt ?? ''))
        .slice(1);
      envelope = { version: 1, schools: toStore };
      json = JSON.stringify(envelope);
    }
    localStorage.setItem(STORAGE_KEY, json);
  } catch {
    // Quota exceeded or storage unavailable (private browsing) — imported schools just won't
    // survive a reload this session. Not fatal.
  }
}

@Service()
export class SchoolRegistry {
  private readonly imported = signal<SchoolDataset[]>(loadFromStorage());

  readonly all = computed<SchoolDataset[]>(() => [...BUILT_IN_DATASETS, ...this.imported()]);

  get(id: string): SchoolDataset | undefined {
    return this.all().find((s) => s.id === id);
  }

  has(id: string): boolean {
    return this.get(id) !== undefined;
  }

  add(dataset: SchoolDataset): void {
    this.imported.update((list) => {
      const next = [...list.filter((s) => s.id !== dataset.id), dataset];
      saveToStorage(next);
      return next;
    });
  }

  remove(id: string): void {
    this.imported.update((list) => {
      const next = list.filter((s) => s.id !== id);
      saveToStorage(next);
      return next;
    });
  }
}
