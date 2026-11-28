import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { CircuitView } from '../hooks/useNexusData';
import { useApp } from '../state/app';

const axis = { fill: 'rgb(var(--muted))', fontSize: 12 };
const tooltipStyle = {
  background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 12,
  color: 'rgb(var(--fg))', fontSize: 12, direction: 'ltr' as const,
};
const num = (v: unknown, d: number) => (typeof v === 'number' ? v.toFixed(d) : String(v));

/** Thickness history against t-min and the original wall. Charts are always drawn LTR. */
export function TrendChart({ circuit, height = 240 }: { circuit: CircuitView; height?: number }) {
  const { t } = useApp();
  const data = circuit.readings.map((r) => ({ time: new Date(r.date).getTime(), thickness: r.thickness }));
  const { tMin, originalThickness } = circuit.asset;
  const values = data.map((d) => d.thickness);
  const lo = Math.floor((Math.min(tMin, ...values) - 0.4) * 2) / 2;
  const hi = Math.ceil((Math.max(...values, tMin) + 0.4) * 2) / 2;
  const showOriginal = originalThickness <= hi + 1.5;
  const summary = circuit.readings.map((r) => `${r.date.slice(0, 10)}: ${r.thickness.toFixed(2)} mm`).join('; ');
  return (
    <div dir="ltr" role="img" aria-label={`${t('trend.title')} ${circuit.asset.id}. ${summary}. t-min ${tMin} mm.`} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 12, right: 16, bottom: 0, left: -14 }}>
          <CartesianGrid stroke="rgb(var(--line))" strokeDasharray="3 4" vertical={false} />
          <XAxis
            dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} tick={axis} tickLine={false}
            axisLine={{ stroke: 'rgb(var(--line))' }} tickFormatter={(v: number) => new Date(v).toISOString().slice(0, 7)} minTickGap={28}
          />
          <YAxis domain={[lo, showOriginal ? Math.ceil(originalThickness + 0.3) : hi]} tick={axis} tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toFixed(1)} width={46} />
          <Tooltip
            contentStyle={tooltipStyle} formatter={(v) => [`${num(v, 2)} mm`, t('trend.thickness')]}
            labelFormatter={(v) => (typeof v === 'number' ? new Date(v).toISOString().slice(0, 10) : '')}
          />
          {showOriginal && (
            <ReferenceLine y={originalThickness} stroke="rgb(var(--muted))" strokeDasharray="2 4" label={{ value: `${t('trend.original')} ${originalThickness}`, fill: 'rgb(var(--muted))', fontSize: 12, position: 'insideTopRight' }} />
          )}
          <ReferenceLine y={tMin} stroke="#C62828" strokeWidth={1.5} strokeDasharray="6 4" label={{ value: `t-min ${tMin}`, fill: 'rgb(var(--danger-fg))', fontSize: 12, position: 'insideBottomRight' }} />
          <Line type="monotone" dataKey="thickness" stroke="rgb(var(--accent-fg))" strokeWidth={2.5} dot={{ r: 3.5, strokeWidth: 2, fill: 'rgb(var(--surface))' }} activeDot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Required vs injected dose for the lines with the largest deficit. */
export function DosingChart({ circuits, onSelect, height = 260 }: { circuits: CircuitView[]; onSelect?: (assetId: string) => void; height?: number }) {
  const { t } = useApp();
  const data = circuits
    .filter((c) => c.dose !== null)
    .sort((a, b) => (b.dose?.deficitLpd ?? 0) - (a.dose?.deficitLpd ?? 0))
    .slice(0, 8)
    .map((c) => ({ id: c.asset.id, required: Number((c.dose?.requiredLpd ?? 0).toFixed(1)), injected: Number((c.dose?.injectedLpd ?? 0).toFixed(1)) }));
  const summary = data.map((d) => `${d.id}: ${d.injected}/${d.required} L/day`).join('; ');
  return (
    <div dir="ltr" role="img" aria-label={`${t('dose.chartTitle')}. ${summary}`} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} barGap={2}
          onClick={(state) => { const id = state?.activeLabel; if (onSelect && typeof id === 'string') onSelect(id); }}
        >
          <CartesianGrid stroke="rgb(var(--line))" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="id" tick={axis} tickLine={false} axisLine={{ stroke: 'rgb(var(--line))' }} interval={0} angle={-35} textAnchor="end" height={48} />
          <YAxis tick={axis} tickLine={false} axisLine={false} width={46} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgb(var(--surface-2))' }} formatter={(v, name) => [`${num(v, 1)} L/day`, name]} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="required" name={t('dose.chartRequired')} fill="rgb(var(--muted))" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="injected" name={t('dose.chartInjected')} fill="rgb(var(--accent))" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
