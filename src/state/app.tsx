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
  signIn: (role: Role) => void;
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
  const [role, setRole] = useState<Role | null>(() => read('nexus.role', ['technician', 'manager'] as const));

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
      signIn: (r) => { write('nexus.role', r); setRole(r); },
      signOut: () => { write('nexus.role', null); setRole(null); },
    }),
    [lang, t, theme, role],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
