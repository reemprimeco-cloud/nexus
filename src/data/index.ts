import { DexieRepository } from './dexieRepository';
import type { NexusRepository } from './repository';

/** The single storage instance. Swap this line for an API-backed repository in Phase 2. */
export const repo: NexusRepository = new DexieRepository();
export type { NexusRepository, NewReading } from './repository';
