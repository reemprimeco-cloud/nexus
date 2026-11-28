/**
 * Font and logo for PDF reports. They ship with the app and are precached by
 * the service worker, so fetching them works offline.
 */
import fontRegularUrl from '../assets/fonts/plex-arabic-400.ttf?url';
import fontBoldUrl from '../assets/fonts/plex-arabic-700.ttf?url';
import logoUrl from '../assets/kgoc-logo.png?url';
import type { PdfAssets } from './reportPdf';

async function base64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

let cached: Promise<PdfAssets> | null = null;

export function loadPdfAssets(): Promise<PdfAssets> {
  cached ??= Promise.all([base64(fontRegularUrl), base64(fontBoldUrl), base64(logoUrl)])
    .then(([fontRegularB64, fontBoldB64, logo]) => ({ fontRegularB64, fontBoldB64, logoDataUrl: `data:image/png;base64,${logo}` }))
    .catch((e: unknown) => { cached = null; throw e; });
  return cached;
}
