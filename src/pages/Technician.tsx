import { useEffect, useState } from 'react';
import { AppShell, type ShellTab } from '../components/AppShell';
import { LiveAssessment } from '../components/LiveAssessment';
import { NavMap } from '../components/NavMap';
import { GpsCard, ReadingForm, RecentReadings, SignalSimulator, SosCard, SosLog, SosModal, SyncBar, useSos } from '../components/technician';
import { ErrorState, Icon, Spinner } from '../components/ui';
import { useGps } from '../hooks/useGps';
import { retryBootstrap, useNexusData } from '../hooks/useNexusData';
import { useApp } from '../state/app';

type Tab = 'reading' | 'map' | 'safety';

export default function Technician() {
  const { t } = useApp();
  const data = useNexusData();
  const gps = useGps();
  const sos = useSos();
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
