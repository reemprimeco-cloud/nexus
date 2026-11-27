/**
 * Storage contract for NEXUS. The UI and services only ever talk to this
 * interface — the MVP implements it with Dexie/IndexedDB on device; Phase 2
 * can implement it against a REST API + PostgreSQL without touching the UI.
 */
import type { Alert, Asset, Dosing, Reading, SosEvent } from '../types';

export type NewReading = Omit<Reading, 'id' | 'syncState' | 'source'>;

export interface NexusRepository {
  /** Open storage and seed it on first run. */
  init(): Promise<void>;

  listAssets(): Promise<Asset[]>;
  listReadings(): Promise<Reading[]>;
  listDosing(): Promise<Dosing[]>;
  listAlerts(): Promise<Alert[]>;
  listSos(): Promise<SosEvent[]>;

  /** Persist a field reading; it starts life as `pending` sync. */
  addReading(input: NewReading): Promise<Reading>;
  markReadingsSynced(ids: string[]): Promise<void>;
  saveDosing(dosing: Dosing): Promise<void>;
  saveSos(event: SosEvent): Promise<void>;
  /** Replace the derived alerts table in one go. */
  replaceAlerts(alerts: Alert[]): Promise<void>;
  /** Wipe everything and restore the synthetic seed. */
  reset(): Promise<void>;

  /** Notified after any write (including writes from other tabs). */
  subscribe(listener: () => void): () => void;
}
