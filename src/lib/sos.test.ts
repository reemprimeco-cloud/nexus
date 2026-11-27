import { describe, expect, it } from 'vitest';
import { sendSOS, type SosPayload, type SosTransport, type SosTransports } from './sos';

const payload: SosPayload = {
  id: 'sos-1', createdAt: '2026-11-27T08:00:00Z', lat: 28.5894, lng: 47.8886,
  accuracy: 12, locationSource: 'gps', locationAt: '2026-11-27T08:00:00Z',
};
const transport = (available: boolean, ok = true): SosTransport => ({
  available: () => available,
  send: async () => ({ ok, reference: 'REF' }),
});
const env = (api: SosTransport, sms: SosTransport, satellite: SosTransport): SosTransports => ({ api, sms, satellite });

describe('sendSOS fallback chain', () => {
  it('uses the internet API first', async () => {
    const r = await sendSOS(payload, env(transport(true), transport(true), transport(true)));
    expect(r).toMatchObject({ channel: 'api', status: 'delivered' });
    expect(r.attempts).toHaveLength(1);
  });
  it('falls back to SMS over cellular', async () => {
    const r = await sendSOS(payload, env(transport(false), transport(true), transport(true)));
    expect(r).toMatchObject({ channel: 'sms', status: 'submitted' });
  });
  it('falls back to satellite', async () => {
    const r = await sendSOS(payload, env(transport(false), transport(false), transport(true)));
    expect(r).toMatchObject({ channel: 'satellite', status: 'transmitted' });
  });
  it('queues locally when no channel is available', async () => {
    const r = await sendSOS(payload, env(transport(false), transport(false), transport(false)));
    expect(r).toMatchObject({ channel: null, status: 'queued' });
    expect(r.attempts.map((a) => a.channel)).toEqual(['api', 'sms', 'satellite']);
  });
  it('falls through when an available channel fails or throws', async () => {
    const throwing: SosTransport = { available: () => true, send: async () => { throw new Error('boom'); } };
    const r = await sendSOS(payload, env(throwing, transport(true, false), transport(true)));
    expect(r.channel).toBe('satellite');
    expect(r.attempts).toEqual([
      { channel: 'api', available: true, ok: false },
      { channel: 'sms', available: true, ok: false },
      { channel: 'satellite', available: true, ok: true },
    ]);
  });
});
