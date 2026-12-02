import { Database, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  SupabaseRealtimeState,
  SupabaseSyncStatus,
} from '../context/FinancialEcosystemContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';

interface SupabaseStatusIndicatorProps {
  supabaseStatus: SupabaseSyncStatus | null;
  realtimeStatus: SupabaseRealtimeState;
  browserOnline: boolean;
  serverReachable: boolean;
  isSyncing: boolean;
  canManualSync: boolean;
  onRefreshStatus: () => Promise<void>;
  onSyncNow: () => Promise<SupabaseSyncStatus | null>;
}

type VisualConnectionState = 'connected' | 'syncing' | 'warning' | 'offline';

export function SupabaseStatusIndicator({
  supabaseStatus,
  realtimeStatus,
  browserOnline,
  serverReachable,
  isSyncing,
  canManualSync,
  onRefreshStatus,
  onSyncNow,
}: SupabaseStatusIndicatorProps) {
  const { t, intlLocale } = useLanguage();
  const [open, setOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const ind = t.nav.supabaseIndicator;
  const configured = Boolean(supabaseStatus?.configured);
  const tableReady = Boolean(supabaseStatus?.tableReady);
  const pendingWrites = supabaseStatus?.pendingWriteCount ?? 0;
  const hasSyncError = Boolean(supabaseStatus?.lastError) || realtimeStatus === 'error';
  const activeSync = isSyncing || actionLoading || pendingWrites > 0;

  let visualState: VisualConnectionState = 'connected';
  let statusTitle = ind.statusConnected;
  let shortLabel = ind.shortConnected;

  if (!browserOnline || !serverReachable) {
    visualState = 'offline';
    statusTitle = ind.statusOffline;
    shortLabel = ind.shortOffline;
  } else if (activeSync && configured) {
    visualState = 'syncing';
    statusTitle = ind.statusSyncing;
    shortLabel = ind.shortSyncing;
  } else if (!configured) {
    visualState = 'warning';
    statusTitle = ind.statusUnconfigured;
    shortLabel = ind.shortWarning;
  } else if (!tableReady) {
    visualState = hasSyncError ? 'offline' : 'warning';
    statusTitle = hasSyncError ? ind.statusError : ind.statusTablePending;
    shortLabel = ind.shortWarning;
  } else if (hasSyncError) {
    visualState = 'offline';
    statusTitle = ind.statusError;
    shortLabel = ind.shortOffline;
  }

  const buttonTheme =
    visualState === 'connected'
      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100/80'
      : visualState === 'syncing'
        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/80'
        : visualState === 'warning'
          ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/80'
          : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100/80';

  const dotColorClass =
    visualState === 'connected'
      ? 'bg-emerald-500'
      : visualState === 'syncing' || visualState === 'warning'
        ? 'bg-amber-500'
        : 'bg-red-500';

  const pingColorClass =
    visualState === 'connected'
      ? 'bg-emerald-400'
      : visualState === 'syncing' || visualState === 'warning'
        ? 'bg-amber-400'
        : 'bg-red-400';

  const formattedLastSaved = (() => {
    if (!supabaseStatus?.lastSyncedAt) return ind.neverSaved;
    const d = new Date(supabaseStatus.lastSyncedAt);
    if (Number.isNaN(d.getTime())) return ind.neverSaved;
    return d.toLocaleTimeString(intlLocale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  })();

  const handleAction = async () => {
    setActionLoading(true);
    setActionError(null);
    try {
      if (canManualSync && configured) {
        await onSyncNow();
      } else {
        await onRefreshStatus();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : ind.statusError);
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          if (!open) {
            void onRefreshStatus();
          }
        }}
        aria-expanded={open}
        aria-label={`${ind.badgeTitle}: ${statusTitle}`}
        title={`${ind.badgeTitle} — ${statusTitle}`}
        className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${buttonTheme}`}
      >
        <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
          {(visualState === 'syncing' ||
            (visualState === 'connected' && realtimeStatus === 'subscribed')) && (
            <span
              className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${pingColorClass}`}
            />
          )}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${dotColorClass}`} />
        </span>
        <span className="hidden sm:inline">{shortLabel}</span>
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 rounded-lg border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <Database className="h-4 w-4 shrink-0 text-slate-600" />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-900">
                  {ind.popoverHeading}
                </div>
                {supabaseStatus?.urlHost && (
                  <div className="truncate font-mono text-[10px] text-slate-500">
                    {supabaseStatus.urlHost}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t.common.close}
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3 p-4 text-xs">
            <div
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 font-medium ${buttonTheme}`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${dotColorClass}`} />
              <span className="truncate">{statusTitle}</span>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">{ind.networkLabel}</span>
                <span
                  className={`font-medium ${
                    browserOnline && serverReachable ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {browserOnline && serverReachable ? ind.networkOnline : ind.networkOffline}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">{ind.realtimeLabel}</span>
                <span
                  className={`font-medium ${
                    realtimeStatus === 'subscribed'
                      ? 'text-emerald-700'
                      : realtimeStatus === 'error'
                        ? 'text-red-700'
                        : 'text-slate-700'
                  }`}
                >
                  {realtimeStatus === 'subscribed'
                    ? ind.realtimeSubscribed
                    : realtimeStatus === 'connecting'
                      ? ind.realtimeConnecting
                      : ind.realtimeInactive}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">{ind.schemaLabel}</span>
                <span
                  className={`font-medium ${
                    tableReady ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {tableReady ? ind.schemaReady : ind.schemaPending}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">{ind.storesSyncedLabel}</span>
                <span className="font-mono font-medium tabular-nums text-slate-800">
                  {ind.storesSyncedValue(
                    supabaseStatus?.syncedStoreKeys.length ?? 0,
                    supabaseStatus?.trackedStores.length ?? 7,
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2">
                <span className="text-slate-500">{ind.lastSavedLabel}</span>
                <span className="font-mono font-medium tabular-nums text-slate-800">
                  {formattedLastSaved}
                </span>
              </div>
            </div>

            {(!browserOnline || !serverReachable) && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] leading-relaxed text-red-800">
                {ind.offlineHint}
              </div>
            )}

            {browserOnline && serverReachable && !configured && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                {ind.unconfiguredHint}
              </div>
            )}

            {browserOnline &&
              serverReachable &&
              configured &&
              !tableReady &&
              !supabaseStatus?.lastError && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                  {ind.tablePendingHint}
                </div>
              )}

            {(supabaseStatus?.lastError || actionError) && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] leading-relaxed text-red-800 break-words">
                {actionError || supabaseStatus?.lastError}
              </div>
            )}

            <button
              type="button"
              onClick={handleAction}
              disabled={actionLoading || !browserOnline}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${actionLoading ? 'animate-spin' : ''}`} />
              <span>
                {actionLoading
                  ? ind.syncingBtn
                  : canManualSync && configured
                    ? ind.syncNowBtn
                    : ind.refreshStatusBtn}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
