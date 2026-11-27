/**
 * SOS channel fallback — pure orchestration, transports are injected.
 *
 *   GPS → Internet? → API            → confirm delivery
 *         else Cellular? → SMS       → check submission status
 *         else Satellite? → satellite → check transmission status
 *         else store locally         → retry when a channel returns
 *
 * A channel that is available but fails to send falls through to the next one.
 */
import type { LocationSource, SosChannel, SosStatus } from '../types';

export interface SosPayload {
  id: string;
  createdAt: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  locationSource: LocationSource;
  locationAt: string | null;
}

export interface SosSendResult {
  ok: boolean;
  reference?: string;
}

export interface SosTransport {
  available(): boolean | Promise<boolean>;
  send(payload: SosPayload): Promise<SosSendResult>;
}

export type SosTransports = Record<SosChannel, SosTransport>;

export interface SosAttempt {
  channel: SosChannel;
  available: boolean;
  ok: boolean;
}

export interface SosResult {
  /** Channel that carried the SOS, or null when it was queued locally. */
  channel: SosChannel | null;
  status: SosStatus;
  reference: string | null;
  attempts: SosAttempt[];
}

/** Priority order of the fallback chain. */
export const SOS_CHAIN: readonly SosChannel[] = ['api', 'sms', 'satellite'];

const STATUS_BY_CHANNEL: Record<SosChannel, SosStatus> = {
  api: 'delivered',
  sms: 'submitted',
  satellite: 'transmitted',
};

export async function sendSOS(payload: SosPayload, transports: SosTransports): Promise<SosResult> {
  const attempts: SosAttempt[] = [];
  for (const channel of SOS_CHAIN) {
    const transport = transports[channel];
    let available = false;
    try {
      available = await transport.available();
    } catch {
      available = false;
    }
    if (!available) {
      attempts.push({ channel, available: false, ok: false });
      continue;
    }
    try {
      const result = await transport.send(payload);
      attempts.push({ channel, available: true, ok: result.ok });
      if (result.ok) {
        return { channel, status: STATUS_BY_CHANNEL[channel], reference: result.reference ?? null, attempts };
      }
    } catch {
      attempts.push({ channel, available: true, ok: false });
    }
  }
  return { channel: null, status: 'queued', reference: null, attempts };
}
