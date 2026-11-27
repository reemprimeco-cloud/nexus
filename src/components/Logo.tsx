/**
 * KGOC logo. Two files in src/assets are picked up automatically:
 *   kgoc-logo.(svg|png|webp)       emblem only  → header tile
 *   kgoc-logo-full.(svg|png|webp)  emblem + name → login page
 * Replace them with the official vector artwork when available; if a file is
 * missing a neutral "KGOC" tile is shown instead.
 */
const marks = import.meta.glob<string>('../assets/kgoc-logo.{svg,png,webp}', { eager: true, query: '?url', import: 'default' });
const fulls = import.meta.glob<string>('../assets/kgoc-logo-full.{svg,png,webp}', { eager: true, query: '?url', import: 'default' });
/**
 * Hosted builds (public demo, shareable preview) never put the company logo on
 * the sign-in page: the full lockup is left out of those bundles and the login
 * shows the NEXUS mark instead. The emblem still appears in the header after
 * sign-in. See `HOSTED` and src/pages/Login.tsx.
 */
export const HOSTED = Boolean(import.meta.env.VITE_PREVIEW) || Boolean(import.meta.env.VITE_PUBLIC_DEMO);
const markUrl: string | undefined = Object.values(marks)[0] || undefined;
const fullUrl: string | undefined = HOSTED ? undefined : Object.values(fulls)[0] || markUrl;

const ALT = 'Kuwait Gulf Oil Company (KGOC)';

export function Logo({ size = 40, onDark = false, variant = 'mark' }: { size?: number; onDark?: boolean; variant?: 'mark' | 'full' }) {
  const url = variant === 'full' ? fullUrl : markUrl;
  if (url) {
    // The logo always sits on a white tile so it keeps its own colours on any theme.
    return variant === 'full' ? (
      <img src={url} alt={ALT} height={size} className="shrink-0 rounded-2xl bg-white object-contain p-2 shadow-card" style={{ height: size, width: 'auto' }} />
    ) : (
      <img src={url} alt={ALT} width={size} height={size} className="shrink-0 rounded-xl bg-white object-contain p-0.5" style={{ width: size, height: size }} />
    );
  }
  return (
    <span
      role="img" aria-label="KGOC" title="KGOC logo placeholder"
      className={`grid shrink-0 place-items-center rounded-xl font-bold tracking-tight ${onDark ? 'bg-white/15 text-white ring-1 ring-inset ring-white/30' : 'bg-surface-2 text-fg ring-1 ring-inset ring-line'}`}
      style={{ width: variant === 'full' ? size * 1.5 : size, height: size, fontSize: Math.max(9, size * 0.26) }}
    >
      KGOC
    </span>
  );
}
