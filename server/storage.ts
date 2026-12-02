import fs from 'fs';
import os from 'os';
import path from 'path';

const PRIMARY_DATA_DIR = path.resolve(process.cwd(), 'data');
const FALLBACK_DATA_DIR = path.join(os.tmpdir(), 'rancangrab-data');

function isDirWritable(dir: string): boolean {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const probe = path.join(dir, `.probe-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

let resolvedDir: string | null = null;

export function getWritableDataDir(): string {
  if (resolvedDir) return resolvedDir;
  if (isDirWritable(PRIMARY_DATA_DIR)) {
    resolvedDir = PRIMARY_DATA_DIR;
    return resolvedDir;
  }
  if (isDirWritable(FALLBACK_DATA_DIR)) {
    resolvedDir = FALLBACK_DATA_DIR;
    return resolvedDir;
  }
  resolvedDir = PRIMARY_DATA_DIR;
  return resolvedDir;
}

export function getDataFilePath(filename: string): string {
  const dir = getWritableDataDir();
  const targetPath = path.join(dir, filename);
  if (dir !== PRIMARY_DATA_DIR && !fs.existsSync(targetPath)) {
    const primaryFile = path.join(PRIMARY_DATA_DIR, filename);
    try {
      if (fs.existsSync(primaryFile)) {
        fs.copyFileSync(primaryFile, targetPath);
      }
    } catch {
      // Ignore copy failure; caller will initialize cleanly
    }
  }
  return targetPath;
}

export type StoragePersistHook = (filename: string, data: unknown) => void;

let persistHook: StoragePersistHook | null = null;

export function setStoragePersistHook(hook: StoragePersistHook | null): void {
  persistHook = hook;
}

export function readLocalJsonSnapshot(filename: string): unknown | null {
  try {
    const filePath = getDataFilePath(filename);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function safeAtomicWrite(filePath: string, data: unknown): void {
  const filename = path.basename(filePath);
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${filePath}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, filePath);
    if (persistHook) {
      try {
        persistHook(filename, data);
      } catch (hookErr) {
        console.warn(`[storage] Warning: persist hook failed for ${filename}:`, hookErr);
      }
    }
  } catch (err) {
    console.warn(`[storage] Warning: failed to persist ${filename}:`, err);
  }
}

export function getAttachmentsDir(projectId: string): string {
  const safeProjId = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dir = path.join(getWritableDataDir(), 'attachments', safeProjId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

