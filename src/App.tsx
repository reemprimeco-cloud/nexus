import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Spinner } from './components/ui';
import { useBackgroundTasks } from './hooks/useNexusData';
import { AppProvider, useApp } from './state/app';
import type { Role } from './types';

const Login = lazy(() => import('./pages/Login'));
const Technician = lazy(() => import('./pages/Technician'));
const Manager = lazy(() => import('./pages/Manager'));

/** Route guard: each screen is only reachable with the matching role. */
function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { role: current } = useApp();
  if (!current) return <Navigate to="/login" replace />;
  if (current !== role) return <Navigate to={`/${current}`} replace />;
  return <>{children}</>;
}

function Routed() {
  const { role, t } = useApp();
  useBackgroundTasks();
  return (
    <Suspense fallback={<Spinner label={t('common.loading')} />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/technician" element={<RequireRole role="technician"><Technician /></RequireRole>} />
        <Route path="/manager" element={<RequireRole role="manager"><Manager /></RequireRole>} />
        <Route path="*" element={<Navigate to={role ? `/${role}` : '/login'} replace />} />
      </Routes>
    </Suspense>
  );
}

/**
 * Hash routing keeps deep links working from any static host and from the
 * offline cache. `router="memory"` is for embedded previews where the host
 * frame owns the URL.
 */
export default function App({ router = 'hash' }: { router?: 'hash' | 'memory' }) {
  const Router = router === 'memory' ? MemoryRouter : HashRouter;
  return (
    <AppProvider>
      <Router>
        <Routed />
      </Router>
    </AppProvider>
  );
}
