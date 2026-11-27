/** App-wide UI state: language, theme and the (demo) signed-in role. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { STRINGS, type Lang, type StringKey } from '../i18n/strings';
import type { Role } from '../types';

export type Theme = 'light' | 'dark';
export type Translate = (key: StringKey, params?: Record<string, string | number>) => string;

interface AppState {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Translate;
  theme: Theme;
  toggleTheme: () => void;
  /**
   * Demo session. Real auth (Phase 2) replaces `signIn` with a credential
   * exchange that returns the role from the identity provider; the route
   * guard in App.tsx already enforces role → screen.
   */
  role: Role | null;
  /** Employee ID of the signed-in user. */
  userId: string | null;
  signIn: (role: Role, userId: string) => void;
  signOut: () => void;
}

const Ctx = createContext<AppState | null>(null);

function read<T extends string>(key: string, allowed: readonly T[]): T | null {
  try {
    const v = localStorage.getItem(key);
    return v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode — state still lives in memory */
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => read('nexus.lang', ['ar', 'en'] as const) ?? 'ar');
  const [theme, setTheme] = useState<Theme>(
    () =>
      read('nexus.theme', ['light', 'dark'] as const) ??
      (document.documentElement.dataset.theme === 'dark' ? 'dark' : document.documentElement.dataset.theme === 'light' ? 'light' : null) ??
      (typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  );
  const [session, setSession] = useState<{ role: Role; id: string } | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('nexus.session') ?? 'null') as { role?: unknown; id?: unknown } | null;
      return v && (v.role === 'technician' || v.role === 'manager') && typeof v.id === 'string' ? { role: v.role, id: v.id } : null;
    } catch {
      return null;
    }
  });
  const role = session?.role ?? null;

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);
  useEffect(() => {
    if (role) document.documentElement.dataset.role = role;
    else delete document.documentElement.dataset.role;
  }, [role]);

  const t = useCallback<Translate>(
    (key, params) => {
      let s: string = STRINGS[lang][key];
      if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
      return s;
    },
    [lang],
  );

  const value = useMemo<AppState>(
    () => ({
      lang,
      setLang: (l) => { write('nexus.lang', l); setLangState(l); },
      t,
      theme,
      toggleTheme: () => setTheme((prev) => { const next = prev === 'dark' ? 'light' : 'dark'; write('nexus.theme', next); return next; }),
      role,
      userId: session?.id ?? null,
      signIn: (r, id) => { write('nexus.session', JSON.stringify({ role: r, id })); setSession({ role: r, id }); },
      signOut: () => { write('nexus.session', null); setSession(null); },
    }),
    [lang, t, theme, role, session],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
