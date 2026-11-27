/**
 * Field map + navigation for the technician.
 *
 * Two layers, so there is always a map on screen:
 *  1. Offline basemap bundled with the app (land, coastline and borders from
 *     Natural Earth) — always available, no network.
 *  2. OpenStreetMap street tiles on top when online. Tiles that have been
 *     viewed, or saved with "Save area for offline", are served from the
 *     service-worker cache when the network is gone.
 *
 * Navigation is straight-line distance + compass bearing from the device GPS
 * to the selected circuit — not turn-by-turn road routing (planned for the
 * native build). A link hands the destination to the phone's maps app.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useId, useRef, useState } from 'react';
import basemap from '../data/basemap.json';
import type { CircuitView } from '../hooks/useNexusData';
import type { GpsState } from '../hooks/useGps';
import { fmtCoords } from '../lib/format';
import { bearingDeg, compassPoint, haversineKm, watchFix } from '../lib/geo';
import { useApp } from '../state/app';
import { useSignal } from '../state/signal';
import type { FieldName } from '../types';
import { CircuitSelect } from './CircuitSelect';
import { Card, Icon, Num, StatusPill } from './ui';

const COLOR = { critical: '#C62828', warning: '#B9770A', healthy: '#1D7A52' } as const;
const FIELDS: FieldName[] = ['Wafra', 'Khafji'];
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
/** Reference places drawn on the offline basemap (real, public locations). */
const PLACES: Array<{ ar: string; en: string; lat: number; lng: number }> = [
  { ar: 'مدينة الكويت', en: 'Kuwait City', lat: 29.3759, lng: 47.9774 },
  { ar: 'الأحمدي', en: 'Ahmadi', lat: 29.0769, lng: 48.0839 },
  { ar: 'الوفرة', en: 'Wafra', lat: 28.6392, lng: 47.9306 },
  { ar: 'الخفجي', en: 'Khafji', lat: 28.4392, lng: 48.4913 },
];
const SAVE_ZOOMS = [10, 11, 12, 13, 14];
const SAVE_LIMIT = 300;

function fieldBounds(circuits: CircuitView[], field: FieldName): L.LatLngBounds | null {
  const pts = circuits.filter((c) => c.asset.field === field).map((c) => L.latLng(c.asset.lat, c.asset.lng));
  return pts.length ? L.latLngBounds(pts).pad(0.15) : null;
}

/** Slippy-map tile URLs covering a bounding box at the given zoom levels. */
function tileUrls(bounds: L.LatLngBounds, zooms: number[]): string[] {
  const urls: string[] = [];
  const x = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
  const y = (lat: number, z: number) => {
    const rad = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z);
  };
  for (const z of zooms) {
    for (let tx = x(bounds.getWest(), z); tx <= x(bounds.getEast(), z); tx++) {
      for (let ty = y(bounds.getNorth(), z); ty <= y(bounds.getSouth(), z); ty++) {
        urls.push(TILE_URL.replace('{z}', String(z)).replace('{x}', String(tx)).replace('{y}', String(ty)));
      }
    }
  }
  return urls;
}

export function NavMap({ circuits, selectedId, onSelect, gps }: { circuits: CircuitView[]; selectedId: string; onSelect: (id: string) => void; gps: GpsState }) {
  const { t, lang } = useApp();
  const { online } = useSignal();
  const uid = useId();
  const target = circuits.find((c) => c.asset.id === selectedId);
  const [field, setField] = useState<FieldName>(target?.asset.field ?? 'Wafra');
  const targetField = target?.asset.field;
  useEffect(() => {
    if (targetField) setField(targetField);
  }, [targetField]);

  // Follow the technician while this screen is open.
  const { setFix } = gps;
  useEffect(() => watchFix(setFix), [setFix]);

  const fix = gps.fix;
  const distance = fix && target ? haversineKm(fix, target.asset) : null;
  const bearing = fix && target && distance !== null && distance > 0.005 ? bearingDeg(fix, target.asset) : null;

  /* ---------- Leaflet map ---------- */
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const circuitLayer = useRef<L.LayerGroup | null>(null);
  const navLayer = useRef<L.LayerGroup | null>(null);
  const placeLayer = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, {
      center: [28.75, 48.2], zoom: 9, minZoom: 7, maxZoom: 16, zoomControl: true,
      maxBounds: [[25.5, 44.5], [32, 52]], maxBoundsViscosity: 0.8,
    });
    m.attributionControl.setPrefix(false);
    // 1 — bundled offline basemap, under the street tiles
    m.createPane('base').style.zIndex = '150';
    L.geoJSON(basemap as GeoJSON.FeatureCollection, {
      pane: 'base', interactive: false,
      style: { color: '#8C96A8', weight: 1, dashArray: '4 3', fillColor: '#F1EDE2', fillOpacity: 1 },
      attribution: 'Natural Earth',
    }).addTo(m);
    // 2 — street tiles when online (cached by the service worker for offline use)
    const tiles = L.tileLayer(TILE_URL, { maxZoom: 16, crossOrigin: true, attribution: '© OpenStreetMap' }).addTo(m);
    tiles.on('tileload', () => el.current?.classList.add('has-tiles'));
    placeLayer.current = L.layerGroup().addTo(m);
    circuitLayer.current = L.layerGroup().addTo(m);
    navLayer.current = L.layerGroup().addTo(m);
    L.control.scale({ imperial: false }).addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // Place labels for the offline basemap (hidden by CSS once street tiles are showing).
  useEffect(() => {
    const layer = placeLayer.current;
    if (!layer) return;
    layer.clearLayers();
    for (const p of PLACES) {
      L.marker([p.lat, p.lng], {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'nexus-place', html: `<span>${lang === 'ar' ? p.ar : p.en}</span>`, iconSize: [0, 0] }),
      }).addTo(layer);
    }
  }, [lang]);

  // Circuits (both fields), coloured by status.
  useEffect(() => {
    const layer = circuitLayer.current;
    if (!layer) return;
    layer.clearLayers();
    const order = { healthy: 0, warning: 1, critical: 2 } as const;
    for (const c of [...circuits].sort((a, b) => order[a.status] - order[b.status])) {
      const selected = c.asset.id === selectedId;
      const marker = L.circleMarker([c.asset.lat, c.asset.lng], {
        radius: selected ? 9 : c.status === 'healthy' ? 5 : 7,
        color: selected ? '#0B1220' : '#FFFFFF', weight: selected ? 3 : 1.5,
        fillColor: COLOR[c.status], fillOpacity: 1,
      }).addTo(layer);
      marker.on('click', () => onSelectRef.current(c.asset.id));
      marker.bindTooltip(c.asset.id, { permanent: selected, direction: 'top', offset: [0, -8], className: 'nexus-tip' });
      if (selected) marker.bringToFront();
    }
  }, [circuits, selectedId]);

  // Technician position and the line to the destination.
  const tLat = target?.asset.lat, tLng = target?.asset.lng;
  useEffect(() => {
    const layer = navLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (!fix) return;
    if (tLat !== undefined && tLng !== undefined) {
      L.polyline([[fix.lat, fix.lng], [tLat, tLng]], { color: '#2563EB', weight: 3, dashArray: '8 7', interactive: false }).addTo(layer);
    }
    if (fix.accuracy && fix.accuracy > 15) L.circle([fix.lat, fix.lng], { radius: fix.accuracy, color: '#2563EB', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(layer);
    L.circleMarker([fix.lat, fix.lng], { radius: 7, color: '#FFFFFF', weight: 3, fillColor: '#2563EB', fillOpacity: 1, interactive: false }).addTo(layer);
  }, [fix, tLat, tLng]);

  // Frame the chosen field.
  useEffect(() => {
    const b = fieldBounds(circuits, field);
    if (b && map.current) map.current.fitBounds(b, { animate: false });
    // Only re-frame when the field changes or the data first arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, circuits.length]);

  const showRoute = () => {
    if (!map.current || !fix || !target) return;
    map.current.fitBounds(L.latLngBounds([[fix.lat, fix.lng], [target.asset.lat, target.asset.lng]]).pad(0.2));
  };

  /* ---------- save street tiles for offline ---------- */
  const [save, setSave] = useState<{ state: 'idle' | 'saving' | 'done' | 'failed'; done: number; total: number }>({ state: 'idle', done: 0, total: 0 });
  const canSave = online && typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !import.meta.env.VITE_PREVIEW;
  const saveArea = async () => {
    const b = fieldBounds(circuits, field);
    if (!b) return;
    const urls = tileUrls(b, SAVE_ZOOMS).slice(0, SAVE_LIMIT);
    setSave({ state: 'saving', done: 0, total: urls.length });
    let ok = 0;
    let next = 0;
    const worker = async () => {
      while (next < urls.length) {
        const url = urls[next++]!;
        try {
          const res = await fetch(url, { mode: 'cors' }); // cached by the service worker (CacheFirst)
          if (res.ok) ok++;
        } catch {
          /* skip this tile */
        }
        setSave((s) => ({ ...s, done: s.done + 1 }));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    setSave({ state: ok > 0 ? 'done' : 'failed', done: ok, total: urls.length });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card
        title={<span className="flex items-center gap-2"><Icon name="pin" />{t('navi.mapTitle')}</span>}
        subtitle={t('navi.offline')}
        action={
          <div className="flex rounded-xl border border-line p-0.5" role="group" aria-label={t('table.filterField')}>
            {FIELDS.map((f) => (
              <button key={f} type="button" onClick={() => setField(f)} aria-pressed={field === f}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${field === f ? 'bg-accent text-white' : 'text-muted hover:text-fg'}`}>
                {t(`field.${f}`)}
              </button>
            ))}
          </div>
        }
      >
        {/* isolate: keeps Leaflet's internal z-indexes below the app header and dialogs */}
        <div className="relative isolate z-0 overflow-hidden rounded-xl border border-line">
          <div ref={el} className="nexus-map h-[340px] w-full sm:h-[420px]" dir="ltr" role="application" aria-label={t('navi.mapTitle')} />
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" aria-hidden="true" />{t('navi.you')}</li>
          {(['critical', 'warning', 'healthy'] as const).map((s) => (
            <li key={s} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: COLOR[s] }} aria-hidden="true" />{t(`status.${s}`)}</li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary min-h-[40px]" onClick={showRoute} disabled={!fix || !target}>
            <Icon name="pin" size={16} />{t('navi.showBoth')}
          </button>
          {canSave && (
            <button type="button" className="btn-secondary min-h-[40px]" onClick={() => void saveArea()} disabled={save.state === 'saving'}>
              <Icon name="sync" size={16} className={save.state === 'saving' ? 'animate-spin' : ''} />
              {save.state === 'saving' ? <Num>{save.done}/{save.total}</Num> : t('navi.saveArea')}
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-muted" role="status" aria-live="polite">
          {save.state === 'done' ? t('navi.saved', { n: save.done }) : save.state === 'failed' ? t('navi.saveFail') : t('navi.baseNote')}
        </p>
      </Card>

      <Card title={t('navi.title')} action={target && <StatusPill status={target.status} />}>
        <label className="label" htmlFor={`${uid}-c`}>{t('form.circuit')}</label>
        <CircuitSelect id={`${uid}-c`} circuits={circuits} value={selectedId} onChange={onSelect} />
        {target && (
          <div className="mt-4" aria-live="polite">
            {fix && distance !== null ? (
              <div className="flex items-center gap-4 rounded-2xl bg-surface-2 p-4">
                <div className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-2 border-line bg-surface" aria-hidden="true">
                  <svg width="56" height="56" viewBox="-28 -28 56 56">
                    <text y={-17} fontSize={9} textAnchor="middle" fill="rgb(var(--muted))" fontWeight={700}>N</text>
                    {bearing !== null && <path d="M0 -14 8 10 0 5 -8 10Z" fill="#2563EB" transform={`rotate(${bearing})`} />}
                    {bearing === null && <circle r={6} fill="#1D7A52" />}
                  </svg>
                </div>
                <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-2">
                  <div>
                    <dt className="text-xs text-muted">{t('navi.distance')}</dt>
                    <dd className="text-2xl font-bold leading-tight"><Num>{distance < 1 ? Math.round(distance * 1000) : distance < 10 ? distance.toFixed(2) : distance.toFixed(1)}</Num> <span className="text-sm font-normal text-muted">{distance < 1 ? t('unit.m') : t('unit.km')}</span></dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('navi.bearing')}</dt>
                    <dd className="text-2xl font-bold leading-tight">
                      {bearing === null ? '—' : <><Num>{Math.round(bearing)}°</Num> <span className="text-sm font-normal text-muted">{t(`navi.dir.${compassPoint(bearing)}`)}</span></>}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="rounded-2xl bg-warning/10 p-4 text-sm text-warning-fg">
                <p>{t('navi.noFix')}</p>
                {gps.error && <p className="mt-1 text-xs">{t(`gps.err.${gps.error}`)}</p>}
              </div>
            )}
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted">{t('navi.target')}</dt>
                <dd className="font-semibold"><Num>{fmtCoords(target.asset.lat, target.asset.lng)}</Num></dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('navi.me')}</dt>
                <dd className="font-semibold"><Num>{fix ? fmtCoords(fix.lat, fix.lng) : '—'}</Num></dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              {t('navi.straight')}{target.asset.field === 'Khafji' ? ` ${t('navi.offshore')}` : ''}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={() => void gps.refresh()} disabled={gps.locating}>
                <Icon name="refresh" size={16} className={gps.locating ? 'animate-spin' : ''} />{gps.locating ? t('gps.locating') : t('gps.refresh')}
              </button>
              <a className="btn-primary" target="_blank" rel="noopener noreferrer"
                href={`https://www.google.com/maps/dir/?api=1&destination=${target.asset.lat},${target.asset.lng}&travelmode=driving`}>
                <Icon name="pin" size={16} />{t('navi.open')}
              </a>
            </div>
            <p className="mt-2 text-xs text-muted">{t('navi.openHint')}</p>
          </div>
        )}
      </Card>
    </div>
  );
}
