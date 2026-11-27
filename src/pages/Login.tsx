import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { HeaderControls } from '../components/AppShell';
import { DoneBy, NexusLockup } from '../components/Brand';
import { HOSTED, Logo } from '../components/Logo';
import { Icon, Num } from '../components/ui';
import { useApp } from '../state/app';
import { signInWith } from '../services/nexus';
import { DEMO_ACCOUNTS, type DemoAccount } from '../state/demoAuth';

export default function Login() {
  const { t, signIn } = useApp();
  const navigate = useNavigate();
  const uid = useId();
  const [employeeId, setEmployeeId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<'invalid' | 'disabled' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await signInWith(employeeId, password);
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      signIn(result.role, result.id);
      navigate(`/${result.role}`, { replace: true });
    } catch {
      setError('failed');
    } finally {
      setBusy(false);
    }
  };
  const fill = (a: DemoAccount) => {
    setEmployeeId(a.employeeId);
    setPassword(a.password);
    setError(null);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-navy text-white" style={{ backgroundImage: 'radial-gradient(60rem 28rem at 50% -6rem, rgb(139 92 246 / 0.28), transparent 70%), radial-gradient(40rem 22rem at 100% 100%, rgb(34 211 238 / 0.12), transparent 70%)' }}>
      <div className="flex justify-end gap-1 p-3" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
        <HeaderControls />
      </div>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-10">
        <div className="mb-6 flex flex-col items-center text-center">
          {HOSTED ? <NexusLockup markSize={56} tagline stacked /> : <Logo size={120} onDark variant="full" />}
          <h1 className="mt-5 text-lg font-semibold leading-relaxed text-white">{t('login.subtitle')}</h1>
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 ring-1 ring-inset ring-white/20">
            <Icon name="wifiOff" size={14} />{t('login.works')}
          </span>
        </div>

        <form className="card space-y-4 p-5 text-fg" onSubmit={(e) => void submit(e)} noValidate>
          <div>
            <label className="label" htmlFor={`${uid}-id`}>{t('login.employeeId')}</label>
            <input
              id={`${uid}-id`} className="input num" style={{ display: 'block' }} inputMode="numeric" autoComplete="username" placeholder="000000"
              value={employeeId} onChange={(e) => { setEmployeeId(e.target.value); setError(null); }} aria-invalid={error === 'invalid' || undefined}
            />
          </div>
          <div>
            <label className="label" htmlFor={`${uid}-pw`}>{t('login.password')}</label>
            <input
              id={`${uid}-pw`} className="input" dir="ltr" type="password" autoComplete="current-password" placeholder="••••••••"
              value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} aria-invalid={error === 'invalid' || undefined}
            />
          </div>
          <p className="min-h-[1.25rem] text-sm font-medium text-danger-fg" role="alert">{error === 'invalid' ? t('login.invalid') : error === 'disabled' ? t('login.disabled') : error === 'failed' ? t('common.errorTitle') : ''}</p>
          <button type="submit" className="btn w-full bg-[#7C3AED] text-white hover:brightness-110" disabled={busy}>{busy ? t('login.checking') : t('login.signIn')}</button>

          <fieldset className="rounded-xl bg-surface-2 p-3">
            <legend className="sr-only">{t('login.demoAccounts')}</legend>
            <p className="mb-2 text-xs leading-relaxed text-muted">{t('login.demoNote')}</p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.role} type="button" onClick={() => fill(a)} data-role-fill={a.role}
                  className="flex flex-col items-start gap-0.5 rounded-xl border border-line bg-surface px-3 py-2 text-start transition hover:border-accent"
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                    <Icon name={a.role === 'technician' ? 'clipboard' : 'gauge'} size={15} />{t(`login.${a.role}`)}
                  </span>
                  <Num className="text-xs text-muted">{a.employeeId}</Num>
                  <Num className="text-xs text-muted">{a.password}</Num>
                </button>
              ))}
            </div>
          </fieldset>
        </form>
        <p className="mt-5 text-center text-[11px] leading-relaxed text-white/60">{t('common.synthetic')}</p>
        <div className="mt-2 flex justify-center"><DoneBy onDark /></div>
      </main>
    </div>
  );
}
