/**
 * Shared Leaflet setup: a base map bundled with the app (land, coast and
 * borders from Natural Earth) that always works offline, with OpenStreetMap
 * street tiles on top when online. Viewed tiles are cached by the service worker.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import basemap from '../data/basemap.json';
import type { Lang } from '../i18n/strings';

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

/** Reference places drawn on the offline base map (real, public locations). */
const PLACES: Array<{ ar: string; en: string; lat: number; lng: number }> = [
  { ar: 'مدينة الكويت', en: 'Kuwait City', lat: 29.3759, lng: 47.9774 },
  { ar: 'الأحمدي', en: 'Ahmadi', lat: 29.0769, lng: 48.0839 },
  { ar: 'الوفرة', en: 'Wafra', lat: 28.6392, lng: 47.9306 },
  { ar: 'الخفجي', en: 'Khafji', lat: 28.4392, lng: 48.4913 },
];

export function createBaseMap(el: HTMLElement, opts: { zoom?: number; center?: L.LatLngExpression } = {}): L.Map {
  const m = L.map(el, {
    center: opts.center ?? [28.75, 48.2], zoom: opts.zoom ?? 9, minZoom: 7, maxZoom: 16, zoomControl: true,
    maxBounds: [[25.5, 44.5], [32, 52]], maxBoundsViscosity: 0.8,
  });
  m.attributionControl.setPrefix(false);
  m.createPane('base').style.zIndex = '150';
  L.geoJSON(basemap as GeoJSON.FeatureCollection, {
    pane: 'base', interactive: false,
    style: { color: '#8C96A8', weight: 1, dashArray: '4 3', fillColor: '#F1EDE2', fillOpacity: 1 },
    attribution: 'Natural Earth',
  }).addTo(m);
  const tiles = L.tileLayer(TILE_URL, { maxZoom: 16, crossOrigin: true, attribution: '© OpenStreetMap' }).addTo(m);
  tiles.on('tileload', () => el.classList.add('has-tiles'));
  L.control.scale({ imperial: false }).addTo(m);
  return m;
}

/** Place names for the offline base map (hidden by CSS once street tiles load). */
export function drawPlaceLabels(layer: L.LayerGroup, lang: Lang): void {
  layer.clearLayers();
  for (const p of PLACES) {
    L.marker([p.lat, p.lng], {
      interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'nexus-place', html: `<span>${lang === 'ar' ? p.ar : p.en}</span>`, iconSize: [0, 0] }),
    }).addTo(layer);
  }
}
