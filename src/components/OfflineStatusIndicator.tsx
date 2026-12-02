import {
  CheckCircle2,
  CloudOff,
  CloudUpload,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOfflineSync } from '../context/OfflineSyncContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';

export function OfflineStatusIndicator() {
  const { t, intlLocale } = useLanguage();
  const { fieldMode } = useUiDensity();
  const offline = useOfflineSync();
  const [open, setOpen] = useState(false);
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

  if (!offline) return null;

  const {
    isDeviceOnline,
    queueItems,
    pendingCount,
    isSyncingQueue,
    cacheUpdatedAt,
    lastSyncedAt,
    lastSyncError,
    isUsingCachedData,
    removeQueuedItem,
    syncQueueNow,
  } = offline;

  const o = t.offlineFirst;

  const formatShortTime = (iso: string | null) => {
    if (!iso) return o.notCachedYet;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return o.notCachedYet;
    return d.toLocaleTimeString(intlLocale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  let stateTone: 'online' | 'pending' | 'syncing' | 'offline' = 'online';
  let label = o.badgeOnline;

  if (isSyncingQueue) {
    stateTone = 'syncing';
    label = o.badgeSyncing(pendingCount);
  } else if (!isDeviceOnline) {
    stateTone = 'offline';
    label = pendingCount > 0 ? o.badgeOfflineQueued(pendingCount) : o.badgeOffline;
  } else if (pendingCount > 0) {
    stateTone = 'pending';
    label = o.badgePendingSync(pendingCount);
  }

  const buttonClasses =
    stateTone === 'offline'
      ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
      : stateTone === 'pending'
        ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
        : stateTone === 'syncing'
          ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'
          : 'border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100/80';

  const typeLabel = (type: string) => {
    if (type === 'daily_log') return o.typeDailyLog;
    if (type === 'project_material_volume') return o.typeMaterialVolume;
    return o.typeProgressUpdate;
  };

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={`${o.indicatorTitle}: ${label}`}
        title={
          isDeviceOnline
            ? o.tooltipOnline(pendingCount)
            : o.tooltipOffline(pendingCount)
        }
        className={`inline-flex items-center gap-1.5 rounded-lg border font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
          fieldMode ? 'min-h-[40px] px-3 py-2 text-xs' : 'px-2.5 py-2 text-xs'
        } ${buttonClasses}`}
      >
        {stateTone === 'syncing' ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
        ) : stateTone === 'offline' ? (
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
        ) : stateTone === 'pending' ? (
          <CloudUpload className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Wifi className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="hidden sm:inline">{label}</span>
        {pendingCount > 0 && (
          <span className="inline-flex sm:hidden font-mono font-bold tabular-nums">
            ({pendingCount})
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 rounded-lg border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              {isDeviceOnline ? (
                <Wifi className="h-4 w-4 shrink-0 text-emerald-700" />
              ) : (
                <CloudOff className="h-4 w-4 shrink-0 text-rose-700" />
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-900">
                  {o.popoverTitle}
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  {isDeviceOnline ? o.popoverSubOnline : o.popoverSubOffline}
                </div>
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
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  {o.cacheTimeLabel}
                </div>
                <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {formatShortTime(cacheUpdatedAt)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  {o.queueCountLabel}
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                  {o.queueItemsCount(pendingCount)}
                </div>
              </div>
            </div>

            {isUsingCachedData && !isDeviceOnline && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                {o.localCacheActiveHint}
              </div>
            )}

            {lastSyncError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
                {lastSyncError}
              </div>
            )}

            {queueItems.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-[11px] text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <div>
                  <div className="font-semibold">{o.queueEmptyTitle}</div>
                  {lastSyncedAt && (
                    <div className="font-mono text-[10px] text-emerald-800 tabular-nums">
                      {o.lastAutoSyncAt(formatShortTime(lastSyncedAt))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 scroll-thin">
                {queueItems.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-2 p-2.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                          {typeLabel(item.type)}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-blue-800">
                          {item.projectCode}
                        </span>
                      </div>
                      <div className="truncate text-xs font-medium text-slate-900">
                        {item.summary}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatShortTime(item.queuedAt)}
                        {item.status === 'failed' && item.lastError
                          ? ` · ${item.lastError}`
                          : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isSyncingQueue}
                      onClick={() => void removeQueuedItem(item.id)}
                      title={o.discardQueueItemTitle}
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {pendingCount > 0 && (
              <button
                type="button"
                disabled={!isDeviceOnline || isSyncingQueue}
                onClick={() => void syncQueueNow()}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
                {isSyncingQueue ? o.syncingNowBtn : o.syncNowBtn(pendingCount)}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
