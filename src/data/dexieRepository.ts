import Dexie, { type Table } from 'dexie';
import type { Alert, Asset, Dosing, Reading, SosEvent } from '../types';
import type { NewReading, NexusRepository } from './repository';
import { generateSeed, SEED_VERSION } from './seed';

class NexusDB extends Dexie {
  assets!: Table<Asset, string>;
  readings!: Table<Reading, string>;
  dosing!: Table<Dosing, string>;
  alerts!: Table<Alert, string>;
  sos!: Table<SosEvent, string>;

  constructor() {
    super('nexus');
    this.version(1).stores({
      assets: 'id, field',
      readings: 'id, assetId, date, syncState',
      dosing: 'assetId',
      alerts: 'id, assetId, severity',
      sos: 'id, status, createdAt',
    });
  }
}

const VERSION_KEY = 'nexus.seedVersion';

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export class DexieRepository implements NexusRepository {
  private db = new NexusDB();
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('nexus-db') : null;

  constructor() {
    this.channel?.addEventListener('message', () => this.notify(false));
  }

  async init(): Promise<void> {
    await this.db.open();
    // Re-seed when the store is empty or was built from an older synthetic dataset.
    let stored: string | null = null;
    try { stored = localStorage.getItem(VERSION_KEY); } catch { /* storage blocked */ }
    const empty = (await this.db.assets.count()) === 0;
    if (empty || stored !== String(SEED_VERSION)) {
      if (!empty) {
        await this.db.transaction('rw', this.db.tables, async () => {
          await Promise.all(this.db.tables.map((t) => t.clear()));
        });
      }
      await this.seed();
      try { localStorage.setItem(VERSION_KEY, String(SEED_VERSION)); } catch { /* ignore */ }
    }
  }

  private async seed(): Promise<void> {
    const seed = generateSeed();
    await this.db.transaction('rw', [this.db.assets, this.db.readings, this.db.dosing], async () => {
      await this.db.assets.bulkPut(seed.assets);
      await this.db.readings.bulkPut(seed.readings);
      await this.db.dosing.bulkPut(seed.dosing);
    });
  }

  listAssets() { return this.db.assets.orderBy('id').toArray(); }
  listReadings() { return this.db.readings.orderBy('date').toArray(); }
  listDosing() { return this.db.dosing.toArray(); }
  listAlerts() { return this.db.alerts.toArray(); }
  listSos() { return this.db.sos.orderBy('createdAt').reverse().toArray(); }

  async addReading(input: NewReading): Promise<Reading> {
    const reading: Reading = { ...input, id: `fld-${uid()}`, syncState: 'pending', source: 'field' };
    await this.db.readings.add(reading);
    this.notify();
    return reading;
  }

  async markReadingsSynced(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db.readings.where('id').anyOf(ids).modify({ syncState: 'synced' });
    this.notify();
  }

  async saveDosing(dosing: Dosing): Promise<void> {
    await this.db.dosing.put(dosing);
    this.notify();
  }

  async saveSos(event: SosEvent): Promise<void> {
    await this.db.sos.put(event);
    this.notify();
  }

  async replaceAlerts(alerts: Alert[]): Promise<void> {
    await this.db.transaction('rw', this.db.alerts, async () => {
      await this.db.alerts.clear();
      await this.db.alerts.bulkPut(alerts);
    });
    this.notify();
  }

  async reset(): Promise<void> {
    await this.db.transaction('rw', this.db.tables, async () => {
      await Promise.all(this.db.tables.map((t) => t.clear()));
    });
    await this.seed();
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(broadcast = true): void {
    this.listeners.forEach((l) => l());
    if (broadcast) this.channel?.postMessage('changed');
  }
}
