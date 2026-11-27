import { useEffect, useMemo, useState } from 'react';
import { fmt, fmtCoords } from '../lib/format';
import type { GeoFix } from '../lib/geo';
import { techLive, type TechLive } from '../lib/techLive';
import { Num } from '../components/ui';
import { useNow } from '../hooks/useNow';
import { isOnShift, SHIFTS } from '../lib/shift';
import { recordShiftPing } from '../services/nexus';
import type { Technician as TechnicianAccount } from '../types';
import { AppShell, type ShellTab } from '../components/AppShell';
import { LiveAssessment } from '../components/LiveAssessment';
import { NavMap } from '../components/NavMap';
import { GpsCard, ReadingForm, RecentReadings, SignalSimulator, SosCard, SosLog, SosModal, SyncBar, useSos } from '../components/technician';
import { ErrorState, Icon, Spinner } from '../components/ui';
import { useGps } from '../hooks/useGps';
import { retryBootstrap, useNexusData } from '../hooks/useNexusData';
import { useApp } from '../state/app';

type Tab = 'reading' | 'map' | 'safety';

/** Reports this technician's position every 5 minutes, during their shift only. */
function useShiftReporting(tech: TechnicianAccount | undefined): boolean {
  const now = useNow(60_000);
  const onShift = Boolean(tech?.active && isOnShift(SHIFTS[tech.shiftId], now));
  useEffect(() => {
    if (!tech || !onShift) return;
    void recordShiftPing(tech);
    const id = window.setInterval(() => void recordShiftPing(tech), 5 * 60_000);
    return () => window.clearInterval(id);
  }, [tech, onShift]);
  return onShift;
}

function ShiftBanner({ tech, onShift, live }: { tech: TechnicianAccount; onShift: boolean; live: TechLive | null }) {
  const { t } = useApp();
  const pos = live?.position;
  return (
    <div className={`card flex items-start gap-3 px-4 py-3 ${onShift ? 'border-ok/30' : ''}`} role="status">
      <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${onShift ? 'bg-ok/10 text-ok-fg' : 'bg-surface-2 text-muted'}`} aria-hidden="true"><Icon name="pin" size={16} /></span>
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{t('shiftBanner.hello', { name: tech.name })}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">
          {!onShift ? t('shiftBanner.off', { shift: t(`shift.${tech.shiftId}`) })
            : tech.demo ? t('shiftBanner.onDemo', { shift: t(`shift.${tech.shiftId}`) })
            : t('shiftBanner.on', { shift: t(`shift.${tech.shiftId}`) })}
        </p>
        {pos && (
          <div className="mt-2 rounded-xl bg-surface-2 px-3 py-2" aria-live="off">
            <p className="text-xs text-muted">{t('shiftBanner.livePos')}</p>
            <p className="text-base font-semibold"><Num>{fmtCoords(pos.lat, pos.lng)}</Num></p>
            {live?.nearest && (
              <p className="text-xs text-muted">{t('team.near', { id: `\u2066${live.nearest.id}\u2069`, km: `\u2066${fmt(live.nearest.km, 1)}\u2069` })}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Technician() {
  const { t, userId } = useApp();
  const data = useNexusData();
  const me = data.technicians.find((x) => x.id === userId);
  const onShift = useShiftReporting(me);
  const deviceGps = useGps();

  // Demo accounts on shift: a simulated position computed from the clock, so this
  // screen and the manager's screen show the same coordinates at the same moment.
  const now = useNow(5_000);
  const assets = useMemo(() => data.circuits.map((c) => c.asset), [data.circuits]);
  const live = useMemo(() => (me?.demo ? techLive(me, assets, [], now) : null), [me, assets, now]);
  const simFix = useMemo<GeoFix | null>(
    () => (live?.position ? { lat: live.position.lat, lng: live.position.lng, accuracy: null, timestamp: live.position.at, source: 'simulated' } : null),
    [live],
  );
  const gps = useMemo(
    () => (simFix ? { ...deviceGps, fix: simFix, error: null, locating: false, refresh: async () => simFix, setFix: () => undefined, simulated: true } : deviceGps),
    [simFix, deviceGps],
  );
  const sos = useSos(simFix);
  const [tab, setTab] = useState<Tab>('reading');
  const [selected, setSelected] = useState('');

  useEffect(() => {
    if (!selected && data.circuits.length > 0) setSelected(data.circuits[0]!.asset.id);
  }, [selected, data.circuits]);

  const queued = data.sos.filter((e) => e.status === 'queued').length;
  const tabs: ShellTab<Tab>[] = [
    { id: 'reading', label: t('nav.reading'), icon: 'clipboard', badge: data.pendingCount || undefined },
    { id: 'map', label: t('nav.map'), icon: 'pin' },
    { id: 'safety', label: t('nav.safety'), icon: 'shield', badge: queued || undefined },
  ];
  const circuit = data.circuits.find((c) => c.asset.id === selected);

  return (
    <AppShell
      tabs={tabs} active={tab} onTab={setTab}
      headerAction={
        <button type="button" onClick={sos.start} aria-label={t('sos.buttonLabel')} className="flex h-10 items-center gap-1.5 rounded-full bg-danger px-3 text-sm font-extrabold text-white shadow ring-2 ring-white/40 active:scale-95">
          <Icon name="alert" size={16} /><span dir="ltr">SOS</span>
        </button>
      }
    >
      {data.status === 'loading' && <Spinner label={t('common.loading')} />}
      {data.status === 'error' && <ErrorState message={data.error ?? ''} onRetry={retryBootstrap} />}
      {data.status === 'ready' && tab === 'reading' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            {me && <ShiftBanner tech={me} onShift={onShift} live={live} />}
            <SyncBar pending={data.pendingCount} />
            <ReadingForm circuits={data.circuits} selectedId={selected} onSelect={setSelected} gps={gps} />
          </div>
          <div className="space-y-4">
            {circuit && <LiveAssessment circuit={circuit} compact />}
            <RecentReadings readings={data.readings} circuits={data.circuits} />
          </div>
        </div>
      )}
      {data.status === 'ready' && tab === 'map' && <NavMap circuits={data.circuits} selectedId={selected} onSelect={setSelected} gps={gps} />}
      {data.status === 'ready' && tab === 'safety' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <SosCard onTrigger={sos.start} />
            <GpsCard gps={gps} target={circuit} />
          </div>
          <div className="space-y-4">
            <SignalSimulator />
            <SosLog events={data.sos} />
          </div>
        </div>
      )}
      <SosModal sos={sos} />
    </AppShell>
  );
}
