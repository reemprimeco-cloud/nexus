import { useEffect, useMemo, useState } from 'react';
import { AlertActions, ExplainPanel, type ExplainMode } from '../components/analyst';
import { EmergencyBanner, ReportReadyModal, ReportsCard, userLabel } from '../components/reports';
import { generateEmergencyReport } from '../services/reports';
import type { Alert, ReportRecord } from '../types';
import { AppShell, type ShellTab } from '../components/AppShell';
import { DosingChart } from '../components/charts';
import { AlertsPanel, SelectedCircuit, StatusBand, TriageList } from '../components/triage';
import { FieldMap } from '../components/FieldMap';
import { TeamPage } from '../components/team';
import { CircuitDetail, DosingCalculator, DosingDeficitList, ReadingsTable } from '../components/manager';
import { Card, ErrorState, Modal, Spinner } from '../components/ui';
import { retryBootstrap, useNexusData } from '../hooks/useNexusData';
import { useApp } from '../state/app';

type Tab = 'overview' | 'circuits' | 'alerts' | 'dosing' | 'team';

export default function Manager() {
  const { t } = useApp();
  const data = useNexusData();
  const [tab, setTab] = useState<Tab>('overview');
  const [focus, setFocus] = useState(''); // circuit shown in the trend chart / calculator
  const [detail, setDetail] = useState<string | null>(null);
  const [explain, setExplain] = useState<{ alert: Alert; mode: ExplainMode } | null>(null);
  const [escalate, setEscalate] = useState<Alert | null>(null);
  const [escalating, setEscalating] = useState(false);
  const [report, setReport] = useState<ReportRecord | null>(null);
  const { role, userId } = useApp();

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
  const alertActions = (a: Alert) => <AlertActions alert={a} onExplain={(al, mode) => setExplain({ alert: al, mode })} onEscalate={setEscalate} />;
  const explainCircuit = explain ? data.circuits.find((c) => c.asset.id === explain.alert.assetId) : undefined;
  const escalateCircuit = escalate ? data.circuits.find((c) => c.asset.id === escalate.assetId) : undefined;
  const runEscalation = async () => {
    if (!escalateCircuit) return;
    setEscalating(true);
    try {
      setReport(await generateEmergencyReport(escalateCircuit, { id: userId ?? 'manager', label: userLabel(role, userId) }, 'escalation'));
      setEscalate(null);
    } finally {
      setEscalating(false);
    }
  };
  const openDosing = (id: string) => { setFocus(id); setTab('dosing'); window.scrollTo({ top: 0 }); };

  return (
    <AppShell tabs={tabs} active={tab} onTab={setTab}>
      {data.status === 'loading' && <Spinner label={t('common.loading')} />}
      {data.status === 'error' && <ErrorState message={data.error ?? ''} onRetry={retryBootstrap} />}

      {data.status === 'ready' && tab === 'overview' && (
        <div className="space-y-4">
          <EmergencyBanner circuits={data.circuits} reports={data.reports} onOpen={setReport} />
          <StatusBand circuits={data.circuits} />
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <TriageList circuits={data.circuits} selected={focus} onSelect={setFocus} onShowAll={() => setTab('alerts')} />
            <SelectedCircuit circuits={data.circuits} circuit={focusCircuit} onSelect={setFocus} onDetails={setDetail} actions={alertActions} />
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card title={t('dose.chartTitle')}><DosingChart circuits={data.circuits} onSelect={openDosing} /></Card>
            <Card title={t('map.title')} subtitle={t('map.subtitle')}>
              <FieldMap circuits={data.circuits} selected={focus} onSelect={setFocus} />
            </Card>
          </div>
          <ReportsCard reports={data.reports} onOpen={setReport} />
        </div>
      )}

      {data.status === 'ready' && tab === 'circuits' && <ReadingsTable circuits={data.circuits} onOpen={setDetail} />}

      {data.status === 'ready' && tab === 'alerts' && <AlertsPanel alerts={data.alerts} actions={alertActions} onOpen={setDetail} />}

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

      {explain && explainCircuit && <ExplainPanel circuit={explainCircuit} alert={explain.alert} mode={explain.mode} onClose={() => setExplain(null)} />}
      {escalate && escalateCircuit && (
        <Modal open onClose={() => setEscalate(null)} title={t('report.escalateTitle', { id: escalate.assetId })}>
          <p className="text-sm leading-relaxed">{t('report.escalateBody')}</p>
          <p className="mt-2 text-xs text-muted">{t('report.tierNote')}</p>
          <div className="mt-4 flex gap-2">
            <button type="button" className="btn bg-danger text-white" onClick={() => void runEscalation()} disabled={escalating}>{escalating ? t('report.generating') : t('report.generateEmergency')}</button>
            <button type="button" className="btn-secondary" onClick={() => setEscalate(null)}>{t('common.cancel')}</button>
          </div>
        </Modal>
      )}
      {report && <ReportReadyModal record={report} onClose={() => setReport(null)} />}

      <CircuitDetail circuit={detailCircuit} onClose={() => setDetail(null)} />
    </AppShell>
  );
}
