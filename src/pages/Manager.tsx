import { useEffect, useMemo, useState } from 'react';
import { AlertList } from '../components/AlertList';
import { AppShell, type ShellTab } from '../components/AppShell';
import { DosingChart, TrendChart } from '../components/charts';
import { CircuitSelect } from '../components/CircuitSelect';
import { FieldMap } from '../components/FieldMap';
import { TeamPage } from '../components/team';
import { CircuitDetail, DosingCalculator, DosingDeficitList, KpiTiles, ReadingsTable } from '../components/manager';
import { Card, ErrorState, Spinner, Stat, StatusPill } from '../components/ui';
import { fmt, fmtLife } from '../lib/format';
import { retryBootstrap, useNexusData } from '../hooks/useNexusData';
import { useApp } from '../state/app';

type Tab = 'overview' | 'circuits' | 'alerts' | 'dosing' | 'team';

export default function Manager() {
  const { t } = useApp();
  const data = useNexusData();
  const [tab, setTab] = useState<Tab>('overview');
  const [focus, setFocus] = useState(''); // circuit shown in the trend chart / calculator
  const [detail, setDetail] = useState<string | null>(null);

  // Default focus: the most urgent circuit.
  useEffect(() => {
    if (focus || data.circuits.length === 0) return;
    setFocus(data.alerts[0]?.assetId ?? data.circuits[0]!.asset.id);
  }, [focus, data.alerts, data.circuits]);

  const focusCircuit = useMemo(() => data.circuits.find((c) => c.asset.id === focus), [data.circuits, focus]);
  const detailCircuit = useMemo(() => data.circuits.find((c) => c.asset.id === detail) ?? null, [data.circuits, detail]);
  const critical = data.alerts.filter((a) => a.severity === 'critical').length;

  const tabs: ShellTab<Tab>[] = [
    { id: 'overview', label: t('nav.overview'), icon: 'gauge' },
    { id: 'circuits', label: t('nav.circuits'), icon: 'list' },
    { id: 'alerts', label: t('nav.alerts'), icon: 'alert', badge: critical || undefined },
    { id: 'dosing', label: t('nav.dosing'), icon: 'drop' },
    { id: 'team', label: t('nav.team'), icon: 'users' },
  ];
  const openDosing = (id: string) => { setFocus(id); setTab('dosing'); window.scrollTo({ top: 0 }); };

  return (
    <AppShell tabs={tabs} active={tab} onTab={setTab}>
      {data.status === 'loading' && <Spinner label={t('common.loading')} />}
      {data.status === 'error' && <ErrorState message={data.error ?? ''} onRetry={retryBootstrap} />}

      {data.status === 'ready' && tab === 'overview' && (
        <div className="space-y-4">
          <KpiTiles circuits={data.circuits} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card
              title={t('alerts.title')} subtitle={t('alerts.subtitle')} padded={false}
              action={data.alerts.length > 6 ? <button type="button" className="btn-ghost min-h-[36px]" onClick={() => setTab('alerts')}>{t('alerts.viewAll', { n: data.alerts.length })}</button> : undefined}
            >
              <div className="mt-3 border-t border-line"><AlertList alerts={data.alerts} onOpen={setDetail} limit={6} /></div>
            </Card>
            <Card
              title={t('trend.title')}
              action={focusCircuit && (
                <div className="flex items-center gap-2">
                  <StatusPill status={focusCircuit.status} />
                  <button type="button" className="btn-ghost min-h-[36px]" onClick={() => setDetail(focusCircuit.asset.id)}>{t('trend.details')}</button>
                </div>
              )}
            >
              <label className="sr-only" htmlFor="trend-circuit">{t('form.circuit')}</label>
              <CircuitSelect id="trend-circuit" circuits={data.circuits} value={focus} onChange={setFocus} />
              {focusCircuit && (
                <>
                  <div className="mt-3"><TrendChart circuit={focusCircuit} height={300} /></div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <Stat label={t('live.thickness')} value={fmt(focusCircuit.analysis.currentThickness)} unit={t('unit.mm')} />
                    <Stat label={t('live.total')} value={fmt(focusCircuit.analysis.governingRate)} unit={t('unit.mmyr')} />
                    <Stat label={t('live.remainingLife')} value={fmtLife(focusCircuit.analysis.remainingLife)} unit={t('unit.yr')} />
                  </div>
                </>
              )}
            </Card>
            <Card title={t('dose.chartTitle')}><DosingChart circuits={data.circuits} onSelect={openDosing} /></Card>
            <Card title={t('map.title')} subtitle={t('map.subtitle')}>
              <FieldMap circuits={data.circuits} selected={focus} onSelect={(id) => { setFocus(id); setDetail(id); }} />
            </Card>
          </div>
        </div>
      )}

      {data.status === 'ready' && tab === 'circuits' && <ReadingsTable circuits={data.circuits} onOpen={setDetail} />}

      {data.status === 'ready' && tab === 'alerts' && (
        <Card title={t('alerts.title')} subtitle={`${t('alerts.subtitle')} · ${t('alerts.count', { n: data.alerts.length })}`} padded={false}>
          <div className="mt-3 border-t border-line"><AlertList alerts={data.alerts} onOpen={setDetail} /></div>
        </Card>
      )}

      {data.status === 'ready' && tab === 'dosing' && (
        <div className="space-y-4">
          <DosingCalculator circuits={data.circuits} selectedId={focus} onSelect={setFocus} />
          <div className="grid gap-4 lg:grid-cols-2">
            <DosingDeficitList circuits={data.circuits} onSelect={(id) => { setFocus(id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
            <Card title={t('dose.chartTitle')}><DosingChart circuits={data.circuits} onSelect={setFocus} /></Card>
          </div>
        </div>
      )}

      {data.status === 'ready' && tab === 'team' && (
        <TeamPage circuits={data.circuits} technicians={data.technicians} readings={data.readings} pings={data.pings} />
      )}

      <CircuitDetail circuit={detailCircuit} onClose={() => setDetail(null)} />
    </AppShell>
  );
}
