// Dev-time script: extracts a small offline basemap (land + borders around
// Kuwait and the northern Gulf) from Natural Earth data (public domain, via
// the `world-atlas` package) into src/data/basemap.json.
//   node scripts/build-basemap.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';

const topo = JSON.parse(readFileSync(new URL('../node_modules/world-atlas/countries-10m.json', import.meta.url)));
const KEEP = new Set(['Kuwait', 'Saudi Arabia', 'Iraq', 'Iran']);
const BOX = [43.5, 25, 53, 33]; // west, south, east, north
const r = (n) => Math.round(n * 1000) / 1000;

const touches = (ring) => {
  let w = 180, s = 90, e = -180, n = -90;
  for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return !(e < BOX[0] || w > BOX[2] || n < BOX[1] || s > BOX[3]);
};
const tidy = (ring) => {
  const out = [];
  for (const [x, y] of ring) {
    const p = [r(x), r(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
};

const features = [];
for (const f of feature(topo, topo.objects.countries).features) {
  if (!KEEP.has(f.properties.name)) continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const kept = polys.filter((p) => touches(p[0])).map((p) => p.map(tidy).filter((ring) => ring.length >= 4));
  features.push({ type: 'Feature', properties: { name: f.properties.name }, geometry: { type: 'MultiPolygon', coordinates: kept } });
}
const out = new URL('../src/data/basemap.json', import.meta.url);
writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }));
console.log(features.map((f) => `${f.properties.name}: ${f.geometry.coordinates.length} polygons`).join(', '));
