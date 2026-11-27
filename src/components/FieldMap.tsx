import type { CircuitView } from '../hooks/useNexusData';
import { useApp } from '../state/app';
import type { FieldName } from '../types';
import { Num } from './ui';

const COLOR = { critical: '#C62828', warning: '#B9770A', healthy: '#1D7A52' } as const;
const W = 320;
const H = 200;
const PAD = 16;

/**
 * Offline asset map: circuits plotted from their stored GPS coordinates on a
 * local grid. No tile server is involved, so it always renders in the field.
 */
function FieldPanel({ field, circuits, selected, onSelect }: { field: FieldName; circuits: CircuitView[]; selected: string | null; onSelect: (id: string) => void }) {
  const { t } = useApp();
  const items = circuits.filter((c) => c.asset.field === field);
  if (items.length === 0) return null;
  const lats = items.map((c) => c.asset.lat);
  const lngs = items.map((c) => c.asset.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const x = (lng: number) => PAD + ((lng - minLng) / (maxLng - minLng || 1)) * (W - 2 * PAD);
  const y = (lat: number) => H - PAD - ((lat - minLat) / (maxLat - minLat || 1)) * (H - 2 * PAD);
  // Draw healthy first so warnings/criticals sit on top.
  const order = { healthy: 0, warning: 1, critical: 2 } as const;
  const sorted = [...items].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold">{t(`field.${field}`)} <span className="font-normal text-muted">· {t(`fieldKind.${field}`)}</span></span>
        <Num className="text-muted">{items.length}</Num>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl border border-line bg-surface-2" role="group" aria-label={t('map.aria', { field: t(`field.${field}`) })} style={{ direction: 'ltr' }}>
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f} stroke="rgb(var(--line))" strokeWidth={0.6}>
            <line x1={W * f} y1={0} x2={W * f} y2={H} />
            <line x1={0} y1={H * f} x2={W} y2={H * f} />
          </g>
        ))}
        <text x={6} y={H - 5} fontSize={8} fill="rgb(var(--muted))">{minLat.toFixed(3)}°N {minLng.toFixed(3)}°E</text>
        <text x={W - 6} y={11} fontSize={8} fill="rgb(var(--muted))" textAnchor="end">{maxLat.toFixed(3)}°N {maxLng.toFixed(3)}°E</text>
        {sorted.map((c) => {
          const isSel = c.asset.id === selected;
          const r = c.status === 'healthy' ? 3.2 : 4.6;
          return (
            <g
              key={c.asset.id} tabIndex={c.status === 'healthy' ? -1 : 0} role="button" className="cursor-pointer outline-none"
              aria-label={`${c.asset.id} — ${t(`status.${c.status}`)}`}
              onClick={() => onSelect(c.asset.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(c.asset.id); } }}
            >
              <title>{`${c.asset.id} · ${c.asset.lat.toFixed(5)}, ${c.asset.lng.toFixed(5)}`}</title>
              <circle cx={x(c.asset.lng)} cy={y(c.asset.lat)} r={9} fill="transparent" />
              {isSel && <circle cx={x(c.asset.lng)} cy={y(c.asset.lat)} r={r + 4} fill="none" stroke="rgb(var(--fg))" strokeWidth={1.5} />}
              <circle cx={x(c.asset.lng)} cy={y(c.asset.lat)} r={r} fill={COLOR[c.status]} stroke="rgb(var(--surface))" strokeWidth={1} opacity={c.status === 'healthy' ? 0.75 : 1} />
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function FieldMap({ circuits, selected, onSelect }: { circuits: CircuitView[]; selected: string | null; onSelect: (id: string) => void }) {
  const { t } = useApp();
  const statuses = ['critical', 'warning', 'healthy'] as const;
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldPanel field="Wafra" circuits={circuits} selected={selected} onSelect={onSelect} />
        <FieldPanel field="Khafji" circuits={circuits} selected={selected} onSelect={onSelect} />
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {statuses.map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: COLOR[s] }} aria-hidden="true" />
            {t(`status.${s}`)} <Num>{circuits.filter((c) => c.status === s).length}</Num>
          </li>
        ))}
      </ul>
    </div>
  );
}
