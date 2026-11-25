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

export function safeAtomicWrite(filePath: string, data: unknown): void {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${filePath}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, filePath);
  } catch (err) {
    console.warn(`[storage] Warning: failed to persist ${path.basename(filePath)}:`, err);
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

