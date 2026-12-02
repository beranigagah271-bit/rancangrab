import fs from 'fs';
import path from 'path';
import {
  getSupabaseConfigSummary,
  isSupabaseConfigured,
  supabase,
} from '../supabaseClient.ts';
import {
  getDataFilePath,
  readLocalJsonSnapshot,
  setStoragePersistHook,
} from './storage.ts';

const SUPABASE_TABLE = 'rancangrab_app_state';

export const STORE_FILE_TO_KEY: Record<string, string> = {
  'auth-users.json': 'auth_users',
  'auth-sessions.json': 'auth_sessions',
  'rab-database.json': 'rab_database',
  'company-accounting.json': 'company_accounting',
  'loan-ledger-sync.json': 'loan_ledger_sync',
  'dual-control-queue.json': 'dual_control_queue',
  'audit-logs.json': 'audit_logs',
  'pipeline-deals.json': 'pipeline_deals',
  'hr-personnel.json': 'hr_personnel',
};

const KEY_TO_STORE_FILE: Record<string, string> = Object.fromEntries(
  Object.entries(STORE_FILE_TO_KEY).map(([file, key]) => [key, file]),
);

const ALL_STORE_KEYS = Object.values(STORE_FILE_TO_KEY);

export interface SupabaseSyncStatus {
  configured: boolean;
  urlHost: string | null;
  tableReady: boolean;
  pendingWriteCount: number;
  lastHydratedAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  trackedStores: string[];
  syncedStoreKeys: string[];
}

const syncState = {
  tableReady: false,
  supportsOnConflict: true,
  lastHydratedAt: null as string | null,
  lastSyncedAt: null as string | null,
  lastError: null as string | null,
  syncedStoreKeys: new Set<string>(),
  warnedMissingTable: false,
};

const pendingWrites = new Map<string, Promise<void>>();

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  const msg = (error.message || '').toLowerCase();
  return msg.includes('could not find the table') || msg.includes('does not exist');
}

function isMissingOnConflictConstraintError(
  error: { code?: string; message?: string } | null,
): boolean {
  if (!error) return false;
  if (error.code === '42P10') return true;
  const msg = (error.message || '').toLowerCase();
  return (
    msg.includes('no unique or exclusion constraint') ||
    msg.includes('matching the on conflict specification')
  );
}

function writeSnapshotDirectlyToDisk(filename: string, payload: unknown): void {
  const targetPath = getDataFilePath(filename);
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpFile = `${targetPath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf-8');
  fs.renameSync(tmpFile, filePathSafe(targetPath));
}

function filePathSafe(p: string): string {
  return p;
}

async function persistWithoutOnConflict(
  storeKey: string,
  payload: unknown,
  nowIso: string,
): Promise<{ error: { code?: string; message: string } | null }> {
  if (!supabase) {
    return { error: { message: 'Supabase client is not initialized.' } };
  }

  const { data: existingRows, error: selectError } = await supabase
    .from(SUPABASE_TABLE)
    .select('store_key')
    .eq('store_key', storeKey)
    .limit(1);

  if (selectError) {
    return { error: selectError };
  }

  if (existingRows && existingRows.length > 0) {
    const { error: updateError } = await supabase
      .from(SUPABASE_TABLE)
      .update({
        payload,
        updated_at: nowIso,
      })
      .eq('store_key', storeKey);
    return { error: updateError };
  }

  const { error: insertError } = await supabase
    .from(SUPABASE_TABLE)
    .insert({
      store_key: storeKey,
      payload,
      updated_at: nowIso,
    });
  return { error: insertError };
}

async function upsertStoreToSupabase(storeKey: string, payload: unknown): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;

  try {
    const nowIso = new Date().toISOString();
    let error: { code?: string; message: string } | null = null;

    if (syncState.supportsOnConflict) {
      const res = await supabase
        .from(SUPABASE_TABLE)
        .upsert(
          {
            store_key: storeKey,
            payload,
            updated_at: nowIso,
          },
          { onConflict: 'store_key' },
        );
      error = res.error;

      if (error && isMissingOnConflictConstraintError(error)) {
        syncState.supportsOnConflict = false;
        const fallback = await persistWithoutOnConflict(storeKey, payload, nowIso);
        error = fallback.error;
      }
    } else {
      const fallback = await persistWithoutOnConflict(storeKey, payload, nowIso);
      error = fallback.error;
    }

    if (error) {
      if (isMissingTableError(error)) {
        syncState.tableReady = false;
        syncState.lastError =
          'Tabel public.rancangrab_app_state belum dibuat di Supabase. Jalankan supabase-schema.sql di SQL Editor Supabase.';
        if (!syncState.warnedMissingTable) {
          syncState.warnedMissingTable = true;
          console.warn(`[supabase] ${syncState.lastError}`);
        }
        return false;
      }
      syncState.lastError = error.message;
      console.warn(`[supabase] Failed to persist "${storeKey}":`, error.message);
      return false;
    }

    syncState.tableReady = true;
    syncState.lastError = null;
    syncState.lastSyncedAt = nowIso;
    syncState.syncedStoreKeys.add(storeKey);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    syncState.lastError = message;
    console.warn(`[supabase] Network/client error persisting "${storeKey}":`, message);
    return false;
  }
}

export function queueSupabasePersist(filename: string, data: unknown): void {
  const storeKey = STORE_FILE_TO_KEY[filename];
  if (!storeKey || !isSupabaseConfigured || !supabase) return;

  const previous = pendingWrites.get(storeKey) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await upsertStoreToSupabase(storeKey, data);
    })
    .finally(() => {
      if (pendingWrites.get(storeKey) === next) {
        pendingWrites.delete(storeKey);
      }
    });

  pendingWrites.set(storeKey, next);
}

export function enableSupabaseAutoPersist(): void {
  if (!isSupabaseConfigured || !supabase) {
    setStoragePersistHook(null);
    return;
  }
  setStoragePersistHook((filename, data) => {
    queueSupabasePersist(filename, data);
  });
}

export async function hydrateStoresFromSupabase(): Promise<{
  configured: boolean;
  hydratedKeys: string[];
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { configured: false, hydratedKeys: [] };
  }

  try {
    const { data, error } = await supabase
      .from(SUPABASE_TABLE)
      .select('store_key, payload, updated_at')
      .in('store_key', ALL_STORE_KEYS)
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        syncState.tableReady = false;
        syncState.lastError =
          'Tabel public.rancangrab_app_state belum dibuat di Supabase. Jalankan supabase-schema.sql di SQL Editor Supabase.';
        if (!syncState.warnedMissingTable) {
          syncState.warnedMissingTable = true;
          console.warn(`[supabase] ${syncState.lastError}`);
        }
        return { configured: true, hydratedKeys: [] };
      }
      syncState.lastError = error.message;
      console.warn('[supabase] Failed to hydrate stores from Supabase:', error.message);
      return { configured: true, hydratedKeys: [] };
    }

    syncState.tableReady = true;
    syncState.lastError = null;
    syncState.lastHydratedAt = new Date().toISOString();

    const hydratedKeys: string[] = [];
    const seenKeys = new Set<string>();
    for (const row of data || []) {
      const storeKey = typeof row.store_key === 'string' ? row.store_key : '';
      if (!storeKey || seenKeys.has(storeKey)) continue;
      const filename = KEY_TO_STORE_FILE[storeKey];
      if (!filename || row.payload === undefined || row.payload === null) continue;
      seenKeys.add(storeKey);
      writeSnapshotDirectlyToDisk(filename, row.payload);
      syncState.syncedStoreKeys.add(storeKey);
      hydratedKeys.push(storeKey);
    }

    if (hydratedKeys.length > 0) {
      console.log(
        `[supabase] Hydrated ${hydratedKeys.length} persistent stores (${hydratedKeys.join(', ')})`,
      );
    }

    return { configured: true, hydratedKeys };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    syncState.lastError = message;
    console.warn('[supabase] Hydration error:', message);
    return { configured: true, hydratedKeys: [] };
  }
}

export async function flushPendingSupabaseWrites(): Promise<void> {
  if (pendingWrites.size === 0) return;
  await Promise.allSettled(Array.from(pendingWrites.values()));
}

export async function pullStoresFromSupabase(): Promise<{
  configured: boolean;
  hydratedKeys: string[];
  pulledAt: string;
  status: SupabaseSyncStatus;
}> {
  await flushPendingSupabaseWrites();
  const result = await hydrateStoresFromSupabase();
  return {
    configured: result.configured,
    hydratedKeys: result.hydratedKeys,
    pulledAt: new Date().toISOString(),
    status: getSupabaseSyncStatus(),
  };
}

export async function pushAllStoresToSupabase(options?: {
  onlyMissing?: boolean;
}): Promise<{ pushedKeys: string[]; skippedKeys: string[] }> {
  if (!isSupabaseConfigured || !supabase) {
    return { pushedKeys: [], skippedKeys: ALL_STORE_KEYS };
  }

  let existingKeys = new Set<string>();
  if (options?.onlyMissing) {
    try {
      const { data, error } = await supabase
        .from(SUPABASE_TABLE)
        .select('store_key')
        .in('store_key', ALL_STORE_KEYS);

      if (error) {
        if (isMissingTableError(error)) {
          syncState.tableReady = false;
          syncState.lastError =
            'Tabel public.rancangrab_app_state belum dibuat di Supabase. Jalankan supabase-schema.sql di SQL Editor Supabase.';
          if (!syncState.warnedMissingTable) {
            syncState.warnedMissingTable = true;
            console.warn(`[supabase] ${syncState.lastError}`);
          }
        } else {
          syncState.lastError = error.message;
        }
        return { pushedKeys: [], skippedKeys: ALL_STORE_KEYS };
      }

      syncState.tableReady = true;
      existingKeys = new Set((data || []).map((row) => String(row.store_key)));
      for (const k of existingKeys) {
        syncState.syncedStoreKeys.add(k);
      }
    } catch (err) {
      syncState.lastError = err instanceof Error ? err.message : String(err);
      return { pushedKeys: [], skippedKeys: ALL_STORE_KEYS };
    }
  }

  const pushedKeys: string[] = [];
  const skippedKeys: string[] = [];

  for (const [filename, storeKey] of Object.entries(STORE_FILE_TO_KEY)) {
    if (options?.onlyMissing && existingKeys.has(storeKey)) {
      skippedKeys.push(storeKey);
      continue;
    }
    const snapshot = readLocalJsonSnapshot(filename);
    if (snapshot === null) {
      skippedKeys.push(storeKey);
      continue;
    }
    const ok = await upsertStoreToSupabase(storeKey, snapshot);
    if (ok) {
      pushedKeys.push(storeKey);
    } else {
      skippedKeys.push(storeKey);
    }
  }

  return { pushedKeys, skippedKeys };
}

export function getSupabaseSyncStatus(): SupabaseSyncStatus {
  const config = getSupabaseConfigSummary();
  return {
    configured: config.configured,
    urlHost: config.urlHost,
    tableReady: config.configured ? syncState.tableReady : false,
    pendingWriteCount: pendingWrites.size,
    lastHydratedAt: syncState.lastHydratedAt,
    lastSyncedAt: syncState.lastSyncedAt,
    lastError: syncState.lastError,
    trackedStores: ALL_STORE_KEYS,
    syncedStoreKeys: Array.from(syncState.syncedStoreKeys),
  };
}
