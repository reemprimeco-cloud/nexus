import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { resetDemo } from '../services/nexus';
import { useApp } from '../state/app';
import { useSignal } from '../state/signal';
import { DoneBy } from './Brand';
import { Logo } from './Logo';
import { Icon, type IconName } from './ui';

export interface ShellTab<T extends string> {
  id: T;
  label: string;
  icon: IconName;
  badge?: number;
}

export function HeaderControls({ onDark = true }: { onDark?: boolean }) {
  const { t, lang, setLang, theme, toggleTheme } = useApp();
  const cls = onDark
    ? 'grid h-11 min-w-[44px] place-items-center rounded-lg px-1 text-sm font-semibold text-white/90 hover:bg-white/15'
    : 'grid h-11 min-w-[44px] place-items-center rounded-lg px-1 text-sm font-semibold text-muted hover:bg-surface-2 hover:text-fg';
  return (
    <>
      <button type="button" className={cls} onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label={t('common.switchLang')} title={t('common.switchLang')}>
        <span aria-hidden="true">{lang === 'ar' ? 'EN' : 'ع'}</span>
      </button>
      <button type="button" className={cls} onClick={toggleTheme} aria-label={theme === 'dark' ? t('common.themeLight') : t('common.themeDark')} title={theme === 'dark' ? t('common.themeLight') : t('common.themeDark')}>
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
    </>
  );
}

export function AppShell<T extends string>({
  tabs, active, onTab, children, headerAction,
}: { tabs: ShellTab<T>[]; active: T; onTab: (id: T) => void; children: ReactNode; headerAction?: ReactNode }) {
  const { t, role, signOut } = useApp();
  const signal = useSignal();
  const navigate = useNavigate();

  const logout = () => {
    signOut();
    navigate('/login', { replace: true });
  };
  const reset = () => {
    // Embedded previews cannot show native dialogs.
    if (import.meta.env.VITE_PREVIEW || window.confirm(t('common.resetConfirm'))) void resetDemo();
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
        {tabs.find((x) => x.id === active)?.label}
      </a>
      <header className="sticky top-0 z-30 bg-header text-white shadow-md" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-3 py-2 sm:gap-2 sm:px-4">
          <Logo size={38} onDark />
          <div className="min-w-0 flex-1">
            {role && <span className="inline-block rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ring-white/15">{t(`role.${role}`)}</span>}
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-white/75">
              <span className={`h-1.5 w-1.5 rounded-full ${signal.online ? 'bg-emerald-300' : 'bg-amber-300'}`} aria-hidden="true" />
              <span>{signal.online ? t('common.online') : t('common.offlineShort')}</span>
            </div>
          </div>
          {headerAction}
          <HeaderControls />
          <button type="button" className="grid h-11 w-11 place-items-center rounded-lg text-white/90 hover:bg-white/15" onClick={logout} aria-label={t('common.signOut')} title={t('common.signOut')}>
            <Icon name="logout" className="rtl:-scale-x-100" />
          </button>
        </div>
        {/* desktop tabs */}
        <nav className="mx-auto hidden max-w-6xl gap-1 px-3 sm:flex sm:px-4" aria-label={t('common.mainNav')}>
          {tabs.map((tab) => (
            <button
              key={tab.id} type="button" onClick={() => onTab(tab.id)} aria-current={tab.id === active ? 'page' : undefined}
              className={`flex items-center gap-2 rounded-t-xl px-4 py-2.5 text-sm font-semibold transition ${tab.id === active ? 'bg-bg text-fg' : 'text-white/85 hover:bg-white/10'}`}
            >
              <Icon name={tab.icon} size={16} />
              {tab.label}
              {tab.badge ? <span className="num rounded-full bg-danger px-1.5 text-xs text-white">{tab.badge}</span> : null}
            </button>
          ))}
        </nav>
        <div className="brand-gradient h-[2px] w-full" aria-hidden="true" />
      </header>

      {!signal.online && (
        <div className="flex items-center justify-center gap-2 bg-warning/15 px-3 py-1.5 text-center text-xs font-medium text-warning-fg" role="status">
          <Icon name="wifiOff" size={14} />
          {t('common.offline')}
        </div>
      )}

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-3 pb-28 pt-4 sm:px-4 sm:pb-10">
        {children}
        <footer className="mt-8 flex flex-col items-center gap-2 text-center text-xs text-muted">
          <DoneBy />
          <p>{t('common.synthetic')}</p>
          <button type="button" className="inline-flex min-h-[44px] items-center px-3 underline underline-offset-2 hover:text-fg" onClick={reset}>{t('common.resetDemo')}</button>
        </footer>
      </main>

      {/* mobile bottom nav */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface/95 backdrop-blur sm:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label={t('common.mainNav')}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id} type="button" onClick={() => onTab(tab.id)} aria-current={tab.id === active ? 'page' : undefined}
            className={`relative flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${tab.id === active ? 'text-accent-fg' : 'text-muted'}`}
          >
            <span className="relative">
              <Icon name={tab.icon} size={20} />
              {tab.badge ? <span className="num absolute -end-3 -top-1.5 rounded-full bg-danger px-1 text-xs leading-4 text-white">{tab.badge}</span> : null}
            </span>
            {tab.label}
            {tab.id === active && <span className="absolute inset-x-6 top-0 h-0.5 rounded-full brand-gradient" aria-hidden="true" />}
          </button>
        ))}
      </nav>
    </div>
  );
}
