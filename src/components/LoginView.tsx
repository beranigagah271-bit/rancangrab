import { useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, Eye, EyeOff, Lock, LogIn, ShieldCheck, User } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { AuthSessionResponse } from '../types/rab.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';

export interface LogoutSummaryInfo {
  loggedOutAt: string;
  reason?: 'manual' | 'idle_timeout';
}

interface LoginViewProps {
  onAuthenticated: (session: AuthSessionResponse) => void;
  logoutSummary?: LogoutSummaryInfo | null;
}

export function LoginView({ onAuthenticated, logoutSummary }: LoginViewProps) {
  const { t } = useLanguage();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedUser = username.trim().toLowerCase();
    if (!trimmedUser || !password) {
      setErrorMsg(t.login.errRequiredCredentials);
      return;
    }

    setSubmitting(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(tz ? { 'X-Client-Timezone': tz } : {}),
        },
        body: JSON.stringify({ username: trimmedUser, password }),
      });

      const data = (await res.json()) as AuthSessionResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || t.login.errAuthFailed);
      }
      onAuthenticated(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.login.errGenericLogin);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-slate-50 lg:grid-cols-12">
      {/* Left Structural Overview Column */}
      <section className="flex flex-col justify-between bg-slate-900 px-6 py-10 text-slate-100 sm:px-12 lg:col-span-7 lg:px-16 lg:py-14">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-6">
          <span className="text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            RancangRAB
          </span>
          <span className="text-xs leading-relaxed text-slate-400">
            {t.login.brandSubtitle}
          </span>
        </div>

        <div className="my-auto space-y-10 py-10 lg:py-12">
          <div className="max-w-xl space-y-4">
            <div className="space-y-2">
              <h1 className="text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl text-balance">
                {t.login.heroTitle}
              </h1>
              <p className="text-base font-medium tracking-tight text-blue-300 sm:text-lg">
                {t.login.heroTagline}
              </p>
            </div>
            <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
              {t.login.heroDescription}
            </p>
          </div>

          <div className="grid max-w-xl grid-cols-1 divide-y divide-slate-800 border-y border-slate-800 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="py-4 sm:pr-5">
              <div className="font-mono text-lg font-semibold tabular-nums text-white">
                {t.login.stat1Title}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{t.login.stat1Desc}</p>
            </div>
            <div className="py-4 sm:px-5">
              <div className="font-mono text-lg font-semibold tabular-nums text-white">
                {t.login.stat2Title}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{t.login.stat2Desc}</p>
            </div>
            <div className="py-4 sm:pl-5">
              <div className="font-mono text-lg font-semibold tabular-nums text-white">
                {t.login.stat3Title}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{t.login.stat3Desc}</p>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800 pt-6 text-xs leading-relaxed text-slate-400">
          {t.login.footerSecurityNote}
        </div>
      </section>

      {/* Right Authentication Form Column */}
      <section className="flex flex-col bg-white px-6 py-6 sm:px-12 lg:col-span-5 lg:px-14 lg:py-8">
        <div className="flex justify-end pb-4">
          <LanguageSwitcher />
        </div>

        <div className="my-auto mx-auto w-full max-w-md space-y-6 py-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-700">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{t.login.eyebrow}</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              {t.login.formTitle}
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">{t.login.formSubtitle}</p>
          </div>

          {logoutSummary && (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
                logoutSummary.reason === 'idle_timeout'
                  ? 'border-amber-200 bg-amber-50 text-amber-950'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {logoutSummary.reason === 'idle_timeout' ? (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              )}
              <div className="min-w-0 space-y-0.5 leading-relaxed">
                <div className="font-semibold">
                  {logoutSummary.reason === 'idle_timeout'
                    ? t.login.idleLogoutBannerTitle
                    : t.login.logoutBannerTitle}
                </div>
                <p
                  className={
                    logoutSummary.reason === 'idle_timeout' ? 'text-amber-900' : 'text-emerald-800'
                  }
                >
                  {logoutSummary.reason === 'idle_timeout'
                    ? t.login.idleLogoutBannerBody(logoutSummary.loggedOutAt)
                    : t.login.logoutBannerBody(logoutSummary.loggedOutAt)}
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="auth-username"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.login.usernameLabel}
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t.login.usernamePlaceholder}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.login.passwordLabel}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.login.passwordPlaceholder}
                  autoComplete="current-password"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? t.login.hidePasswordAria : t.login.showPasswordAria}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              <span>{submitting ? t.login.submittingButton : t.login.submitButton}</span>
            </button>
          </form>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
            {t.login.dualControlNoticePrefix}
            <span className="font-semibold text-slate-800">
              {t.login.dualControlNoticeHighlight}
            </span>
            {t.login.dualControlNoticeSuffix}
          </div>
        </div>
      </section>
    </div>
  );
}
