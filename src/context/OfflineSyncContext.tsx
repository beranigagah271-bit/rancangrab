import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AuthUser,
  DailyFieldLogEntry,
  PipelineDeal,
  RabDatabaseState,
  RabProject,
} from '../types/rab.ts';
import { applyTargetProgressToProjectWbs } from '../utils/calculations.ts';
import {
  type DailyLogOfflinePayload,
  type OfflineMutationType,
  type OfflineSyncQueueItem,
  deleteOfflineQueueItem,
  isLikelyNetworkError,
  listOfflineQueue,
  putOfflineQueueItem,
  saveCachedRabState,
} from '../utils/offlineStore.ts';
import { useFinancialEcosystem } from './FinancialEcosystemContext.tsx';
import { useLanguage } from './LanguageContext.tsx';

export interface EnqueueDailyLogParams {
  project: RabProject;
  payload: DailyLogOfflinePayload;
}

export interface EnqueueProjectUpdateParams {
  project: RabProject;
  type: Exclude<OfflineMutationType, 'daily_log'>;
  changedSummary: string;
}

export interface OfflineSyncContextValue {
  isDeviceOnline: boolean;
  browserOnline: boolean;
  serverReachable: boolean;
  queueItems: OfflineSyncQueueItem[];
  pendingCount: number;
  isSyncingQueue: boolean;
  cacheUpdatedAt: string | null;
  lastSyncedAt: string | null;
  lastAutoSyncedCount: number;
  lastSyncError: string | null;
  isUsingCachedData: boolean;
  markUsingCachedData: (cachedAt: string | null) => void;
  clearAutoSyncBanner: () => void;
  enqueueOfflineDailyLog: (
    params: EnqueueDailyLogParams,
  ) => Promise<{ queueItem: OfflineSyncQueueItem; optimisticProject: RabProject }>;
  enqueueOfflineProjectUpdate: (
    params: EnqueueProjectUpdateParams,
  ) => Promise<{ queueItem: OfflineSyncQueueItem; optimisticProject: RabProject }>;
  removeQueuedItem: (id: string) => Promise<void>;
  syncQueueNow: () => Promise<{ synced: number; failed: number }>;
}

const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

interface OfflineSyncProviderProps {
  children: ReactNode;
  currentUser: AuthUser;
  dbState: RabDatabaseState | null;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onProjectSynced: (updated: RabProject) => void;
  onUpdateDbState: React.Dispatch<React.SetStateAction<RabDatabaseState | null>>;
  onUpsertPipelineDeal?: (deal: PipelineDeal) => void;
  onDualControlPending?: (message?: string) => void;
  onReloadWorkspace?: () => Promise<void>;
}

export function OfflineSyncProvider({
  children,
  currentUser,
  dbState,
  apiFetch,
  onProjectSynced,
  onUpdateDbState,
  onUpsertPipelineDeal,
  onDualControlPending,
  onReloadWorkspace,
}: OfflineSyncProviderProps) {
  const { t } = useLanguage();
  const ecosystem = useFinancialEcosystem();
  const browserOnline = ecosystem?.browserOnline ?? true;
  const serverReachable = ecosystem?.serverReachable ?? true;
  const isDeviceOnline = browserOnline && serverReachable;

  const [queueItems, setQueueItems] = useState<OfflineSyncQueueItem[]>([]);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [cacheUpdatedAt, setCacheUpdatedAt] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastAutoSyncedCount, setLastAutoSyncedCount] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [isUsingCachedData, setIsUsingCachedData] = useState(false);

  const syncingLockRef = useRef(false);
  const autoSyncTimerRef = useRef<number | null>(null);
  const previousOnlineRef = useRef<boolean>(isDeviceOnline);

  // Hydrate persisted offline queue for current user
  useEffect(() => {
    let active = true;
    void listOfflineQueue(currentUser.id).then((items) => {
      if (active) {
        setQueueItems(items);
      }
    });
    return () => {
      active = false;
    };
  }, [currentUser.id]);

  // Keep local IndexedDB snapshot up to date whenever live dbState loads/updates online
  useEffect(() => {
    if (!dbState || !isDeviceOnline || isUsingCachedData) return;
    let active = true;
    void saveCachedRabState(currentUser.id, dbState).then((ts) => {
      if (active) {
        setCacheUpdatedAt(ts);
      }
    });
    return () => {
      active = false;
    };
  }, [currentUser.id, dbState, isDeviceOnline, isUsingCachedData]);

  // Clear cached-mode notice once device returns online cleanly
  useEffect(() => {
    if (isDeviceOnline && isUsingCachedData && queueItems.length === 0) {
      setIsUsingCachedData(false);
    }
  }, [isDeviceOnline, isUsingCachedData, queueItems.length]);

  const markUsingCachedData = useCallback((cachedAt: string | null) => {
    setIsUsingCachedData(true);
    if (cachedAt) {
      setCacheUpdatedAt(cachedAt);
    }
  }, []);

  const clearAutoSyncBanner = useCallback(() => {
    setLastAutoSyncedCount(0);
    setLastSyncError(null);
  }, []);

  const enqueueOfflineDailyLog = useCallback(
    async ({
      project,
      payload,
    }: EnqueueDailyLogParams): Promise<{
      queueItem: OfflineSyncQueueItem;
      optimisticProject: RabProject;
    }> => {
      const nowIso = new Date().toISOString();
      const queueId = `oq-dlog-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const hrEmployees = ecosystem?.hrEmployees || [];
      const hrMap = new Map(hrEmployees.map((emp) => [emp.id, emp]));
      const presentNames = payload.presentEmployeeIds
        .map((id) => hrMap.get(id)?.fullName || '')
        .filter(Boolean);

      const unitPrices = dbState?.unitPrices || [];
      const ahspRecipes = dbState?.ahspRecipes || [];
      const progressRes = applyTargetProgressToProjectWbs(
        project,
        payload.progressPercent,
        unitPrices,
        ahspRecipes,
        payload.periodId,
      );

      const optimisticEntry: DailyFieldLogEntry = {
        id: `dlog-local-${Date.now()}`,
        date: payload.date,
        timestamp: nowIso,
        periodId: progressRes.targetPeriodId,
        periodLabel: progressRes.targetPeriodLabel,
        previousProgressPercent: progressRes.previousProgressPercent,
        reportedProgressPercent: progressRes.appliedProgressPercent,
        presentEmployeeIds: payload.presentEmployeeIds,
        presentEmployeeNames: presentNames,
        attendanceCount: payload.presentEmployeeIds.length,
        totalWorkerPool: payload.totalWorkerPool,
        ...(payload.photoUpload?.fileName
          ? { photoFileName: payload.photoUpload.fileName }
          : {}),
        ...(payload.note ? { note: payload.note } : {}),
        submittedByUserId: currentUser.id,
        submittedByUsername: currentUser.username,
        submittedByName: currentUser.fullName,
        submittedByRole: currentUser.role,
        clientQueueId: queueId,
        offlineCapturedAt: nowIso,
        syncedFromOffline: true,
      };

      const optimisticProject: RabProject = {
        ...progressRes.updatedProject,
        updatedAt: nowIso.slice(0, 10),
        dailyLogs: [optimisticEntry, ...(progressRes.updatedProject.dailyLogs || [])].slice(
          0,
          120,
        ),
      };

      const summary = `${progressRes.appliedProgressPercent.toFixed(1)}% · ${payload.presentEmployeeIds.length} ${t.offlineFirst.workersShort}`;
      const queueItem: OfflineSyncQueueItem = {
        id: queueId,
        userId: currentUser.id,
        type: 'daily_log',
        projectId: project.id,
        projectCode: project.code,
        projectName: project.name,
        summary,
        queuedAt: nowIso,
        status: 'pending',
        retryCount: 0,
        payload,
      };

      await putOfflineQueueItem(queueItem);
      setQueueItems((prev) => [...prev, queueItem]);
      onProjectSynced(optimisticProject);

      if (dbState) {
        const nextDb: RabDatabaseState = {
          ...dbState,
          projects: dbState.projects.map((p) =>
            p.id === optimisticProject.id ? optimisticProject : p,
          ),
        };
        const ts = await saveCachedRabState(currentUser.id, nextDb);
        setCacheUpdatedAt(ts);
      }

      return { queueItem, optimisticProject };
    },
    [currentUser, dbState, ecosystem?.hrEmployees, onProjectSynced, t.offlineFirst.workersShort],
  );

  const enqueueOfflineProjectUpdate = useCallback(
    async ({
      project,
      type,
      changedSummary,
    }: EnqueueProjectUpdateParams): Promise<{
      queueItem: OfflineSyncQueueItem;
      optimisticProject: RabProject;
    }> => {
      const nowIso = new Date().toISOString();
      const optimisticProject: RabProject = {
        ...project,
        updatedAt: nowIso.slice(0, 10),
      };

      // Coalesce pending project update of same project & type so we replay latest clean state
      const existingSame = queueItems.find(
        (item) =>
          item.projectId === project.id &&
          item.type === type &&
          item.status !== 'syncing',
      );
      const queueId =
        existingSame?.id ||
        `oq-proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const queueItem: OfflineSyncQueueItem = {
        id: queueId,
        userId: currentUser.id,
        type,
        projectId: project.id,
        projectCode: project.code,
        projectName: project.name,
        summary: changedSummary,
        queuedAt: nowIso,
        status: 'pending',
        retryCount: 0,
        payload: {
          project: optimisticProject,
          changedSummary,
        },
      };

      await putOfflineQueueItem(queueItem);
      setQueueItems((prev) =>
        existingSame
          ? prev.map((x) => (x.id === queueId ? queueItem : x))
          : [...prev, queueItem],
      );
      onProjectSynced(optimisticProject);

      if (dbState) {
        const nextDb: RabDatabaseState = {
          ...dbState,
          projects: dbState.projects.map((p) =>
            p.id === optimisticProject.id ? optimisticProject : p,
          ),
        };
        const ts = await saveCachedRabState(currentUser.id, nextDb);
        setCacheUpdatedAt(ts);
      }

      return { queueItem, optimisticProject };
    },
    [currentUser.id, dbState, onProjectSynced, queueItems],
  );

  const removeQueuedItem = useCallback(
    async (id: string) => {
      await deleteOfflineQueueItem(currentUser.id, id);
      setQueueItems((prev) => prev.filter((item) => item.id !== id));
    },
    [currentUser.id],
  );

  const syncQueueNow = useCallback(async (): Promise<{
    synced: number;
    failed: number;
  }> => {
    if (syncingLockRef.current) {
      return { synced: 0, failed: 0 };
    }
    const items = await listOfflineQueue(currentUser.id);
    if (items.length === 0) {
      return { synced: 0, failed: 0 };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { synced: 0, failed: items.length };
    }

    syncingLockRef.current = true;
    setIsSyncingQueue(true);
    setLastSyncError(null);

    let synced = 0;
    let failed = 0;

    try {
      for (const item of items) {
        const syncingItem: OfflineSyncQueueItem = {
          ...item,
          status: 'syncing',
        };
        setQueueItems((prev) =>
          prev.map((x) => (x.id === item.id ? syncingItem : x)),
        );

        try {
          if (item.type === 'daily_log') {
            const res = await apiFetch(
              `/api/projects/${item.projectId}/daily-logs`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...item.payload,
                  offlineMeta: {
                    clientQueueId: item.id,
                    queuedAt: item.queuedAt,
                  },
                }),
              },
            );
            const body = (await res.json().catch(() => null)) as {
              project?: RabProject;
              error?: string;
            } | null;
            if (!res.ok || !body?.project) {
              throw new Error(body?.error || t.offlineFirst.syncItemFailed);
            }
            onProjectSynced(body.project);
          } else {
            const res = await apiFetch(`/api/projects/${item.projectId}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'X-Offline-Queued-At': item.queuedAt,
              },
              body: JSON.stringify(item.payload.project),
            });
            const body = (await res.json().catch(() => null)) as
              | RabProject
              | {
                  pendingApproval?: boolean;
                  message?: string;
                  project?: RabProject;
                  pipelineDeal?: PipelineDeal;
                  error?: string;
                }
              | null;
            if (!res.ok || !body) {
              const errMsg =
                body && typeof body === 'object' && 'error' in body
                  ? body.error
                  : undefined;
              throw new Error(errMsg || t.offlineFirst.syncItemFailed);
            }
            const saved =
              typeof body === 'object' && 'project' in body && body.project
                ? body.project
                : (body as RabProject);
            onProjectSynced(saved);
            if (typeof body === 'object' && 'pipelineDeal' in body && body.pipelineDeal) {
              onUpsertPipelineDeal?.(body.pipelineDeal);
            }
            if (typeof body === 'object' && 'pendingApproval' in body && body.pendingApproval) {
              onDualControlPending?.(body.message);
            }
          }

          await deleteOfflineQueueItem(currentUser.id, item.id);
          setQueueItems((prev) => prev.filter((x) => x.id !== item.id));
          synced += 1;
        } catch (err) {
          failed += 1;
          const errMessage =
            err instanceof Error ? err.message : t.offlineFirst.syncItemFailed;
          const failedItem: OfflineSyncQueueItem = {
            ...item,
            status: 'failed',
            retryCount: item.retryCount + 1,
            lastError: errMessage,
          };
          await putOfflineQueueItem(failedItem);
          setQueueItems((prev) =>
            prev.map((x) => (x.id === item.id ? failedItem : x)),
          );
          setLastSyncError(errMessage);
          if (isLikelyNetworkError(err)) {
            break;
          }
        }
      }

      if (synced > 0) {
        setLastSyncedAt(new Date().toISOString());
        setLastAutoSyncedCount((prev) => prev + synced);
        setIsUsingCachedData(false);
        window.dispatchEvent(new CustomEvent('rancangrab:supabase-sync-ping'));
        if (onReloadWorkspace) {
          void onReloadWorkspace().catch(() => undefined);
        } else {
          // Ensure local cache stays updated
          onUpdateDbState((prev) => prev);
        }
      }
    } finally {
      syncingLockRef.current = false;
      setIsSyncingQueue(false);
    }

    return { synced, failed };
  }, [
    apiFetch,
    currentUser.id,
    onDualControlPending,
    onProjectSynced,
    onReloadWorkspace,
    onUpdateDbState,
    onUpsertPipelineDeal,
    t.offlineFirst.syncItemFailed,
  ]);

  // Auto-sync when connectivity recovers (offline -> online) or on mount with pending queue while online
  useEffect(() => {
    const wasOnline = previousOnlineRef.current;
    previousOnlineRef.current = isDeviceOnline;

    if (!isDeviceOnline) {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
      return;
    }

    const pendingItems = queueItems.filter((item) => item.status !== 'syncing');
    if (pendingItems.length === 0) return;

    // Trigger auto-sync cleanly if recovering from offline OR if pending items exist with retryCount === 0
    const hasFreshPending = pendingItems.some((item) => item.retryCount === 0);
    if (!wasOnline || hasFreshPending) {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
      }
      autoSyncTimerRef.current = window.setTimeout(() => {
        autoSyncTimerRef.current = null;
        void syncQueueNow();
      }, 1200);
    }

    return () => {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, [isDeviceOnline, queueItems, syncQueueNow]);

  const value = useMemo<OfflineSyncContextValue>(
    () => ({
      isDeviceOnline,
      browserOnline,
      serverReachable,
      queueItems,
      pendingCount: queueItems.length,
      isSyncingQueue,
      cacheUpdatedAt,
      lastSyncedAt,
      lastAutoSyncedCount,
      lastSyncError,
      isUsingCachedData,
      markUsingCachedData,
      clearAutoSyncBanner,
      enqueueOfflineDailyLog,
      enqueueOfflineProjectUpdate,
      removeQueuedItem,
      syncQueueNow,
    }),
    [
      isDeviceOnline,
      browserOnline,
      serverReachable,
      queueItems,
      isSyncingQueue,
      cacheUpdatedAt,
      lastSyncedAt,
      lastAutoSyncedCount,
      lastSyncError,
      isUsingCachedData,
      markUsingCachedData,
      clearAutoSyncBanner,
      enqueueOfflineDailyLog,
      enqueueOfflineProjectUpdate,
      removeQueuedItem,
      syncQueueNow,
    ],
  );

  return (
    <OfflineSyncContext.Provider value={value}>
      {children}
    </OfflineSyncContext.Provider>
  );
}

export function useOfflineSync(): OfflineSyncContextValue | null {
  return useContext(OfflineSyncContext);
}
