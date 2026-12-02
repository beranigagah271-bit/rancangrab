import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';

export const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes
export const IDLE_WARNING_MS = 60 * 1000; // Warn 60 seconds before auto-logout

interface IdleSessionMonitorProps {
  enabled: boolean;
  onIdleTimeout: () => void;
  onManualLogout: () => void;
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function IdleSessionMonitor({
  enabled,
  onIdleTimeout,
  onManualLogout,
}: IdleSessionMonitorProps) {
  const { t } = useLanguage();
  const [warningRemainingMs, setWarningRemainingMs] = useState<number | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const lastMouseMoveRef = useRef<number>(0);
  const timeoutTriggeredRef = useRef<boolean>(false);
  const onIdleTimeoutRef = useRef(onIdleTimeout);

  useEffect(() => {
    onIdleTimeoutRef.current = onIdleTimeout;
  }, [onIdleTimeout]);

  const recordActivity = useCallback(() => {
    if (!enabled || timeoutTriggeredRef.current) return;
    lastActivityRef.current = Date.now();
    setWarningRemainingMs((prev) => (prev !== null ? null : prev));
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      timeoutTriggeredRef.current = false;
      setWarningRemainingMs(null);
      return;
    }

    lastActivityRef.current = Date.now();
    lastMouseMoveRef.current = 0;
    timeoutTriggeredRef.current = false;
    setWarningRemainingMs(null);

    const handleActivity = () => {
      recordActivity();
    };

    const handleMouseMove = () => {
      const now = Date.now();
      if (now - lastMouseMoveRef.current >= 400) {
        lastMouseMoveRef.current = now;
        recordActivity();
      }
    };

    const evaluateIdleState = () => {
      if (timeoutTriggeredRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = IDLE_TIMEOUT_MS - elapsed;

      if (remaining <= 0) {
        timeoutTriggeredRef.current = true;
        setWarningRemainingMs(null);
        onIdleTimeoutRef.current();
        return;
      }

      if (remaining <= IDLE_WARNING_MS) {
        setWarningRemainingMs(remaining);
      } else {
        setWarningRemainingMs((prev) => (prev !== null ? null : prev));
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        evaluateIdleState();
      }
    };

    const windowEvents: Array<keyof WindowEventMap> = [
      'mousedown',
      'pointerdown',
      'click',
      'keydown',
      'touchstart',
      'wheel',
    ];

    for (const eventName of windowEvents) {
      window.addEventListener(eventName, handleActivity, { capture: true, passive: true });
    }
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    // Capture scroll events across nested overflow containers (e.g. tables and scrollable panels)
    document.addEventListener('scroll', handleActivity, { capture: true, passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(evaluateIdleState, 1000);

    return () => {
      for (const eventName of windowEvents) {
        window.removeEventListener(eventName, handleActivity, { capture: true });
      }
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('scroll', handleActivity, { capture: true });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [enabled, recordActivity]);

  if (!enabled || warningRemainingMs === null) {
    return null;
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="idle-timeout-title"
      aria-describedby="idle-timeout-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-amber-200 bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-amber-100 bg-amber-50 px-5 py-4">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
              {t.idleSession.eyebrow}
            </div>
            <h2
              id="idle-timeout-title"
              className="mt-0.5 text-base font-semibold text-slate-900"
            >
              {t.idleSession.title}
            </h2>
          </div>
        </div>

        <div className="space-y-4 px-5 py-4">
          <p id="idle-timeout-desc" className="text-sm leading-relaxed text-slate-600">
            {t.idleSession.description}
          </p>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <Clock className="h-4 w-4 text-amber-600" />
              <span>{t.idleSession.countdownLabel}</span>
            </div>
            <span className="font-mono text-lg font-bold tabular-nums text-amber-700">
              {formatCountdown(warningRemainingMs)}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-500">
            {t.idleSession.securityFootnote}
          </p>
        </div>

        <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onManualLogout}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>{t.idleSession.logoutNowButton}</span>
          </button>
          <button
            type="button"
            onClick={recordActivity}
            className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
          >
            {t.idleSession.continueButton}
          </button>
        </div>
      </div>
    </div>
  );
}
