/**
 * NEXUS identity, per the brand kit (docs/brand/NEXUS-Brand-Kit.pdf):
 * gradient "X" mark (Electric Violet #8B5CF6 → Cyan Pulse #22D3EE) with a
 * central node, Orbitron wordmark, Arabic lockup «نكسس».
 */
import { useId } from 'react';
import { useApp } from '../state/app';

/** Shown in the footer so a stale deployment or cached copy is easy to spot. */
export const APP_VERSION = '0.5.1';

export const BRAND = { violet: '#8B5CF6', cyan: '#22D3EE', navy: '#0B1220' } as const;

type MarkVariant = 'gradient' | 'white' | 'black' | 'violet';

export function NexusMark({ size = 32, variant = 'gradient', className = '' }: { size?: number; variant?: MarkVariant; className?: string }) {
  const id = useId();
  const solid = variant === 'white' ? '#FFFFFF' : variant === 'black' ? BRAND.navy : variant === 'violet' ? '#6D28D9' : null;
  const stroke = solid ?? `url(#${id})`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false" className={`shrink-0 ${className}`}>
      {!solid && (
        <defs>
          <linearGradient id={id} x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor={BRAND.violet} />
            <stop offset="1" stopColor={BRAND.cyan} />
          </linearGradient>
        </defs>
      )}
      <path d="M13 13 51 51M51 13 13 51" stroke={stroke} strokeWidth="7.5" strokeLinecap="round" />
      {!solid && <circle cx="32" cy="32" r="4.6" fill="#38BDF8" />}
    </svg>
  );
}

/** Horizontal lockup: mark + wordmark (+ optional tagline). Follows the UI language. */
export function NexusLockup({
  markSize = 30, tagline = false, onDark = true, stacked = false,
}: { markSize?: number; tagline?: boolean; onDark?: boolean; stacked?: boolean }) {
  const { lang } = useApp();
  const ink = onDark ? 'text-white' : 'text-[#0B1220]';
  const sub = onDark ? 'text-[#A9B4FF]' : 'text-[#5B4BC4]';
  const scale = markSize / 30;
  return (
    <span className={`inline-flex ${stacked ? 'flex-col items-center gap-3 text-center' : 'items-center gap-2.5'}`} role="img" aria-label={lang === 'ar' ? 'نكسس NEXUS' : 'NEXUS'}>
      <NexusMark size={markSize} />
      <span className="flex flex-col leading-none" aria-hidden="true">
        {lang === 'ar' ? (
          <>
            <span className={`font-bold ${ink}`} style={{ fontSize: 22 * scale }}>نكسس</span>
            {tagline && <span className={`mt-1.5 font-medium ${sub}`} style={{ fontSize: Math.max(10, 9 * scale) }}>للحلول التقنية والأتمتة</span>}
          </>
        ) : (
          <>
            <span className={`font-display font-bold tracking-[0.08em] ${ink}`} dir="ltr" style={{ fontSize: 19 * scale }}>NEXUS</span>
            {tagline && <span className={`mt-1.5 font-display tracking-[0.32em] ${sub}`} dir="ltr" style={{ fontSize: Math.max(8, 6.5 * scale) }}>SMART AUTOMATION</span>}
          </>
        )}
      </span>
    </span>
  );
}

/** Small footer credit: "Done by ✕ NEXUS". `onDark` for navy backgrounds, otherwise theme-aware. */
export function DoneBy({ onDark = false }: { onDark?: boolean }) {
  const { lang, t } = useApp();
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] ${onDark ? 'text-white/65' : 'text-muted'}`}>
      <span>{t('common.doneBy')}</span>
      <NexusMark size={13} />
      {lang === 'ar' ? (
        <span className={`font-bold ${onDark ? 'text-white/90' : 'text-fg'}`}>نكسس</span>
      ) : (
        <span className={`font-display text-[10px] font-bold tracking-[0.12em] ${onDark ? 'text-white/90' : 'text-fg'}`} dir="ltr">NEXUS</span>
      )}
      <span className="num opacity-70">v{APP_VERSION}</span>
    </span>
  );
}
