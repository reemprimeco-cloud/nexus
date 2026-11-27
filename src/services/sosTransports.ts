/**
 * MVP transports — every channel is a STUB.
 *
 *  - api:       would POST to the safety-desk endpoint (Phase 2 backend).
 *  - sms:       would hand off to an SMS gateway / the device SMS composer.
 *  - satellite: web/PWA code cannot reach iOS Emergency SOS via satellite,
 *               Android satellite messaging, or a paired Garmin inReach /
 *               Iridium device. This is a clearly-labelled simulation; the
 *               real integration belongs to a future native build. No real
 *               satellite API is called.
 */
import type { SosSendResult, SosTransports } from '../lib/sos';
import { getSignal, internetUp } from '../state/signal';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ref = (prefix: string) => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

async function simulated(prefix: string, ms: number): Promise<SosSendResult> {
  await wait(ms);
  return { ok: true, reference: ref(prefix) };
}

export const stubTransports: SosTransports = {
  api: { available: () => internetUp(), send: () => simulated('API', 500) },
  sms: { available: () => getSignal().cellular, send: () => simulated('SMS', 800) },
  satellite: { available: () => getSignal().satellite, send: () => simulated('SAT-SIM', 1400) },
};
