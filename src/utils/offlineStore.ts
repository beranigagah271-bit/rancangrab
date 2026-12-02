import type {
  CompanyAccountingState,
  HrEmployee,
  RabDatabaseState,
  RabProject,
} from '../types/rab.ts';

export type OfflineMutationType =
  | 'daily_log'
  | 'project_progress'
  | 'project_material_volume';

export interface DailyLogOfflinePayload {
  date: string;
  progressPercent: number;
  periodId?: string;
  presentEmployeeIds: string[];
  totalWorkerPool: number;
  note?: string;
  photoUpload?: {
    fileName: string;
    mimeType: string;
    base64Content: string;
  } | null;
}

export interface ProjectUpdateOfflinePayload {
  project: RabProject;
  changedSummary?: string;
}

export type OfflineSyncQueueItem = {
  id: string;
  userId: string;
  type: OfflineMutationType;
  projectId: string;
  projectCode: string;
  projectName: string;
  summary: string;
  queuedAt: string;
  status: 'pending' | 'syncing' | 'failed';
  retryCount: number;
  lastError?: string;
} & (
  | {
      type: 'daily_log';
      payload: DailyLogOfflinePayload;
    }
  | {
      type: 'project_progress' | 'project_material_volume';
      payload: ProjectUpdateOfflinePayload;
    }
);

export interface CachedWorkspaceSnapshot<T> {
  key: string;
  userId: string;
  updatedAt: string;
  data: T;
}

const DB_NAME = 'rancangrab_offline_v1';
const DB_VERSION = 1;
const STORE_CACHE = 'workspace_cache';
const STORE_QUEUE = 'sync_queue';
const FALLBACK_CACHE_PREFIX = 'rancangrab_offline_cache_v1:';
const FALLBACK_QUEUE_PREFIX = 'rancangrab_offline_queue_v1:';

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          const store = db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
          store.createIndex('by_user', 'userId', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function cacheStorageKey(userId: string, name: string): string {
  return `${userId}:${name}`;
}

async function readCacheRecord<T>(
  userId: string,
  name: string,
): Promise<CachedWorkspaceSnapshot<T> | null> {
  const key = cacheStorageKey(userId, name);
  const db = await openOfflineDb();
  if (db) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_CACHE, 'readonly');
        const store = tx.objectStore(STORE_CACHE);
        const req = store.get(key);
        req.onsuccess = () => {
          resolve((req.result as CachedWorkspaceSnapshot<T> | undefined) ?? null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  try {
    const raw = window.localStorage.getItem(`${FALLBACK_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedWorkspaceSnapshot<T>;
  } catch {
    return null;
  }
}

async function writeCacheRecord<T>(
  userId: string,
  name: string,
  data: T,
): Promise<string> {
  const updatedAt = new Date().toISOString();
  const key = cacheStorageKey(userId, name);
  const record: CachedWorkspaceSnapshot<T> = {
    key,
    userId,
    updatedAt,
    data,
  };

  const db = await openOfflineDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_CACHE, 'readwrite');
        tx.objectStore(STORE_CACHE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return updatedAt;
  }

  try {
    window.localStorage.setItem(`${FALLBACK_CACHE_PREFIX}${key}`, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors in fallback mode
  }
  return updatedAt;
}

export async function saveCachedRabState(
  userId: string,
  state: RabDatabaseState,
): Promise<string> {
  return writeCacheRecord(userId, 'rab_state', state);
}

export async function loadCachedRabState(
  userId: string,
): Promise<CachedWorkspaceSnapshot<RabDatabaseState> | null> {
  return readCacheRecord<RabDatabaseState>(userId, 'rab_state');
}

export async function saveCachedHrEmployees(
  userId: string,
  employees: HrEmployee[],
): Promise<string> {
  return writeCacheRecord(userId, 'hr_employees', employees);
}

export async function loadCachedHrEmployees(
  userId: string,
): Promise<CachedWorkspaceSnapshot<HrEmployee[]> | null> {
  return readCacheRecord<HrEmployee[]>(userId, 'hr_employees');
}

export async function saveCachedAccountingState(
  userId: string,
  accounting: CompanyAccountingState,
): Promise<string> {
  return writeCacheRecord(userId, 'accounting_state', accounting);
}

export async function loadCachedAccountingState(
  userId: string,
): Promise<CachedWorkspaceSnapshot<CompanyAccountingState> | null> {
  return readCacheRecord<CompanyAccountingState>(userId, 'accounting_state');
}

export async function listOfflineQueue(userId: string): Promise<OfflineSyncQueueItem[]> {
  const db = await openOfflineDb();
  if (db) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_QUEUE, 'readonly');
        const index = tx.objectStore(STORE_QUEUE).index('by_user');
        const req = index.getAll(userId);
        req.onsuccess = () => {
          const rows = Array.isArray(req.result)
            ? (req.result as OfflineSyncQueueItem[])
            : [];
          rows.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
          resolve(rows);
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  try {
    const raw = window.localStorage.getItem(`${FALLBACK_QUEUE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineSyncQueueItem[];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
      : [];
  } catch {
    return [];
  }
}

export async function putOfflineQueueItem(item: OfflineSyncQueueItem): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      } catch (err) {
        reject(err);
      }
    });
    return;
  }

  const current = await listOfflineQueue(item.userId);
  const next = current.some((x) => x.id === item.id)
    ? current.map((x) => (x.id === item.id ? item : x))
    : [...current, item];
  window.localStorage.setItem(`${FALLBACK_QUEUE_PREFIX}${item.userId}`, JSON.stringify(next));
}

export async function deleteOfflineQueueItem(userId: string, itemId: string): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).delete(itemId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return;
  }

  try {
    const current = await listOfflineQueue(userId);
    const next = current.filter((x) => x.id !== itemId);
    window.localStorage.setItem(`${FALLBACK_QUEUE_PREFIX}${userId}`, JSON.stringify(next));
  } catch {
    // Ignore cleanup errors
  }
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) return true;
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name || '');
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'NetworkError') {
      return true;
    }
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('fetch')
  );
}
