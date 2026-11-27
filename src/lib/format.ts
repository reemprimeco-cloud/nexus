import type { Lang } from '../i18n/strings';

export function fmt(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toFixed(digits);
}

/** Remaining life in years; anything beyond 50 is shown as ">50". */
export function fmtLife(years: number): string {
  if (Number.isNaN(years)) return '—';
  return years > 50 ? '>50' : years.toFixed(1);
}

// Latin digits + Gregorian calendar in both languages so figures stay comparable.
const locale = (lang: Lang) => (lang === 'ar' ? 'ar-KW-u-nu-latn-ca-gregory' : 'en-GB');

export function fmtDate(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(locale(lang), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(iso));
}

export function fmtDateTime(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(locale(lang), {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(iso));
}

export function fmtCoords(lat: number | null, lng: number | null): string {
  if (lat === null || lng === null) return '—';
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
