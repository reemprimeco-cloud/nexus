/**
 * Official reports UI — weekly (pulled by a manager) and emergency (automatic
 * on an immediate-action condition, or escalated from a critical alert).
 */
import { useId, useState } from 'react';
import type { CircuitView } from '../hooks/useNexusData';
import { useNow } from '../hooks/useNow';
import { fmtDate, fmtDateTime } from '../lib/format';
import { nextWeeklyReportDay } from '../lib/reports';
import { downloadReport, generateEmergencyReport, generateWeeklyReport, mailtoHref } from '../services/reports';
import { useApp } from '../state/app';
import type { ReportRecord } from '../types';
import { Card, EmptyState, Icon, Modal, Num } from './ui';

const RECIPIENT_KEY = 'nexus.reportRecipient';

export function useRecipient(): [string, (v: string) => void] {
  const [value, setValue] = useState(() => {
    try { return localStorage.getItem(RECIPIENT_KEY) ?? ''; } catch { return ''; }
  });
  const set = (v: string) => {
    setValue(v);
    try { localStorage.setItem(RECIPIENT_KEY, v); } catch { /* per-device convenience only */ }
  };
  return [value, set];
}

export const userLabel = (role: string | null, id: string | null) => `${role === 'manager' ? 'Manager' : 'Technician'} (${id ?? '—'})`;

function ReportActions({ record, recipient }: { record: ReportRecord; recipient: string }) {
  const { t } = useApp();
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-secondary min-h-[36px] px-3 text-xs" onClick={() => downloadReport(record)}>
        <Icon name="clipboard" size={14} />{t('report.download')}
      </button>
      <a className="btn-secondary min-h-[36px] px-3 text-xs" href={mailtoHref(record, recipient)}>
        <Icon name="logout" size={14} className="rtl:-scale-x-100" />{t('report.send')}
      </a>
    </div>
  );
}

function TypePill({ record }: { record: ReportRecord }) {
  const { t } = useApp();
  return record.type === 'emergency'
    ? <span className="pill-danger">{t('report.type.emergency')}</span>
    : <span className="pill-info">{t('report.type.weekly')}</span>;
}

export function ReportReadyModal({ record, onClose }: { record: ReportRecord; onClose: () => void }) {
  const { t, lang } = useApp();
  const [recipient, setRecipient] = useRecipient();
  const uid = useId();
  return (
    <Modal open onClose={onClose} title={t('report.readyTitle')}>
      <div className="space-y-4">
        <div className="rounded-xl border border-line px-3 py-3">
          <div className="flex flex-wrap items-center gap-2"><TypePill record={record} /><Num className="font-bold">{record.docNumber}</Num></div>
          <p className="mt-1 text-xs text-muted">
            <Num>{fmtDateTime(record.generatedAt, lang)}</Num> · {t('report.pages', { n: record.pages })} · SHA-256 <Num>{record.sha256.slice(0, 16)}…</Num>
          </p>
        </div>
        <div>
          <label className="label" htmlFor={`${uid}-r`}>{t('report.recipient')}</label>
          <input id={`${uid}-r`} className="input" type="email" dir="ltr" inputMode="email" autoComplete="email" placeholder="integrity@company.example" value={recipient} onChange={(e) => setRecipient(e.target.value)} />
        </div>
        <ReportActions record={record} recipient={recipient} />
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs leading-relaxed text-muted">{t('report.mailtoNote')}</p>
      </div>
    </Modal>
  );
}

/** Red banner on the manager overview while any circuit is in an immediate-action condition. */
export function EmergencyBanner({ circuits, reports, onOpen }: { circuits: CircuitView[]; reports: ReportRecord[]; onOpen: (r: ReportRecord) => void }) {
  const { t, role, userId } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const hits = circuits.filter((c) => c.alerts.some((a) => a.reason === 'immediate_condition'));
  if (!hits.length) return null;
  const generate = async (c: CircuitView) => {
    setBusy(c.asset.id);
    try { onOpen(await generateEmergencyReport(c, { id: userId ?? 'manager', label: userLabel(role, userId) }, 'escalation')); } finally { setBusy(null); }
  };
  return (
    <section className="card border-danger/40 bg-danger/5 px-4 py-3" role="alert">
      <p className="flex items-center gap-2 text-sm font-bold text-danger-fg"><Icon name="alert" size={18} />{t('report.emergencyBanner')}</p>
      <ul className="mt-2 space-y-2">
        {hits.map((c) => {
          const rec = reports.find((r) => r.type === 'emergency' && r.circuitIds.includes(c.asset.id));
          return (
            <li key={c.asset.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span><Num className="font-bold">{c.asset.id}</Num>{rec && <> · <Num>{rec.docNumber}</Num></>}</span>
              {rec ? (
                <button type="button" className="btn-secondary min-h-[36px] px-3 text-xs" onClick={() => onOpen(rec)}>{t('report.open')}</button>
              ) : (
                <button type="button" className="btn min-h-[36px] bg-danger px-3 text-xs text-white" onClick={() => void generate(c)} disabled={busy === c.asset.id}>
                  {busy === c.asset.id ? t('report.generating') : t('report.generateEmergency')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ReportsCard({ reports, onOpen }: { reports: ReportRecord[]; onOpen: (r: ReportRecord) => void }) {
  const { t, lang, role, userId } = useApp();
  const now = useNow(60_000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [recipient] = useRecipient();
  const next = nextWeeklyReportDay(now);

  const weekly = async () => {
    setBusy(true);
    setError(false);
    try { onOpen(await generateWeeklyReport({ id: userId ?? 'manager', label: userLabel(role, userId) })); }
    catch { setError(true); }
    finally { setBusy(false); }
  };

  return (
    <Card
      title={t('report.title')} subtitle={t('report.subtitle')} padded={false}
      action={
        <button type="button" className="btn-primary min-h-[40px]" onClick={() => void weekly()} disabled={busy}>
          <Icon name={busy ? 'sync' : 'clipboard'} size={16} className={busy ? 'animate-spin' : ''} />{busy ? t('report.generating') : t('report.generateWeekly')}
        </button>
      }
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 text-xs">
        <span className="pill-info">{t('report.nextWeekly')}: {t('report.thursday')} <Num>{fmtDate(`${next}T09:00:00Z`, lang)}</Num></span>
        <span className="text-muted">{t('report.scheduledPhase2')}</span>
      </div>
      {error && <p className="px-4 pt-2 text-sm text-danger-fg" role="alert">{t('report.failed')}</p>}
      {reports.length === 0 ? (
        <EmptyState icon="clipboard" title={t('report.empty')} hint={t('report.emptyHint')} />
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {reports.slice(0, 8).map((r) => (
            <li key={r.docNumber} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0 text-sm">
                <p className="flex flex-wrap items-center gap-2"><TypePill record={r} /><Num className="font-semibold">{r.docNumber}</Num></p>
                <p className="mt-0.5 text-xs text-muted">
                  <Num>{fmtDateTime(r.generatedAt, lang)}</Num> · {t(`report.trigger.${r.trigger}`)} · {r.generatedBy === 'system' ? t('report.bySystem') : <Num>{r.generatedBy}</Num>}
                </p>
              </div>
              <ReportActions record={r} recipient={recipient} />
            </li>
          ))}
        </ul>
      )}
      <p className="px-4 py-2 text-[11px] text-muted">{t('report.registerNote')}</p>
    </Card>
  );
}
