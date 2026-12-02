import crypto from 'crypto';
import fs from 'fs';
import type { AuthUser, UserAccountStatus, UserRole } from '../src/types/rab.ts';
import { assertNoDangerousPayload, sanitizeText } from '../src/utils/validation.ts';
import { getDataFilePath, safeAtomicWrite } from './storage.ts';

interface StoredAuthUser extends AuthUser {
  salt: string;
  passwordHash: string;
}

interface StoredSession {
  token: string;
  userId: string;
  expiresAt: number;
  lastActivityAt?: number;
}

export type AuthAttemptResult =
  | { ok: true; token: string; user: AuthUser }
  | {
      ok: false;
      reason: 'invalid_credentials' | 'pending_approval' | 'rejected';
      reviewNote?: string;
    };

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const SESSION_IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes inactivity timeout
const ACTIVITY_PERSIST_INTERVAL_MS = 60 * 1000; // Throttle disk/DB activity timestamp writes

function hashPassword(password: string, salt?: string): { salt: string; passwordHash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, passwordHash: hash };
}

function verifyPasswordHash(password: string, salt: string, expectedHash: string): boolean {
  const computed = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function createDefaultUsers(): StoredAuthUser[] {
  const today = new Date().toISOString().slice(0, 10);
  const adminCreds = hashPassword('rancangrab2026');
  const estimatorCreds = hashPassword('estimator123');
  const hrCreds = hashPassword('hr123456');
  return [
    {
      id: 'usr-admin-01',
      username: 'admin',
      fullName: 'Administrator Proyek',
      role: 'Administrator',
      status: 'active',
      createdAt: today,
      ...adminCreds,
    },
    {
      id: 'usr-est-01',
      username: 'estimator',
      fullName: 'Senior Cost Estimator',
      role: 'Estimator',
      status: 'active',
      createdAt: today,
      ...estimatorCreds,
    },
    {
      id: 'usr-hr-01',
      username: 'hr',
      fullName: 'HR & Payroll Manager',
      role: 'HR',
      status: 'active',
      createdAt: today,
      ...hrCreds,
    },
  ];
}

function normalizeStatus(raw?: UserAccountStatus): UserAccountStatus {
  if (raw === 'pending_approval' || raw === 'active' || raw === 'rejected') {
    return raw;
  }
  return 'active';
}

function loadUsers(): StoredAuthUser[] {
  const usersFile = getDataFilePath('auth-users.json');
  if (!fs.existsSync(usersFile)) {
    const defaults = createDefaultUsers();
    safeAtomicWrite(usersFile, defaults);
    return defaults;
  }
  try {
    const raw = fs.readFileSync(usersFile, 'utf-8');
    const parsed = JSON.parse(raw) as StoredAuthUser[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const defaults = createDefaultUsers();
      safeAtomicWrite(usersFile, defaults);
      return defaults;
    }
    return parsed.map((u) => ({
      ...u,
      status: normalizeStatus(u.status),
    }));
  } catch {
    const defaults = createDefaultUsers();
    safeAtomicWrite(usersFile, defaults);
    return defaults;
  }
}

function isSessionActive(session: StoredSession, now: number): boolean {
  if (session.expiresAt <= now) return false;
  if (
    typeof session.lastActivityAt === 'number' &&
    now - session.lastActivityAt > SESSION_IDLE_TIMEOUT_MS
  ) {
    return false;
  }
  return true;
}

function loadSessions(): StoredSession[] {
  const sessionsFile = getDataFilePath('auth-sessions.json');
  if (!fs.existsSync(sessionsFile)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(sessionsFile, 'utf-8');
    const parsed = JSON.parse(raw) as StoredSession[];
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter((s) => isSessionActive(s, now));
  } catch {
    return [];
  }
}

function sanitizeUser(u: StoredAuthUser): AuthUser {
  return {
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: u.role,
    status: normalizeStatus(u.status),
    createdAt: u.createdAt,
    createdByUserId: u.createdByUserId,
    createdByName: u.createdByName,
    createdByUsername: u.createdByUsername,
    reviewedByUserId: u.reviewedByUserId,
    reviewedByName: u.reviewedByName,
    reviewedByUsername: u.reviewedByUsername,
    reviewedByRole: u.reviewedByRole,
    reviewedAt: u.reviewedAt,
    reviewNote: u.reviewNote,
  };
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsernameFormat(username: string): string | null {
  if (!username || username.length < 3) {
    return 'Username minimal 3 karakter.';
  }
  if (username.length > 50) {
    return 'Username maksimal 50 karakter.';
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return 'Username hanya boleh berisi huruf kecil, angka, titik, garis bawah, atau tanda hubung.';
  }
  return null;
}

export class AuthStore {
  users: StoredAuthUser[];
  sessions: StoredSession[];

  constructor() {
    this.users = loadUsers();
    this.sessions = loadSessions();
  }

  authenticate(usernameRaw: string, password: string): AuthAttemptResult {
    const username = normalizeUsername(usernameRaw);
    const found = this.users.find((u) => u.username === username);
    if (!found) {
      return { ok: false, reason: 'invalid_credentials' };
    }
    if (!verifyPasswordHash(password, found.salt, found.passwordHash)) {
      return { ok: false, reason: 'invalid_credentials' };
    }

    const status = normalizeStatus(found.status);
    if (status === 'pending_approval') {
      return { ok: false, reason: 'pending_approval' };
    }
    if (status === 'rejected') {
      return { ok: false, reason: 'rejected', reviewNote: found.reviewNote };
    }

    const now = Date.now();
    const token = crypto.randomBytes(32).toString('hex');
    const session: StoredSession = {
      token,
      userId: found.id,
      expiresAt: now + SESSION_TTL_MS,
      lastActivityAt: now,
    };
    this.sessions = [...this.sessions.filter((s) => isSessionActive(s, now)), session];
    safeAtomicWrite(getDataFilePath('auth-sessions.json'), this.sessions);
    return { ok: true, token, user: sanitizeUser(found) };
  }

  getUserByToken(token: string | undefined): AuthUser | null {
    if (!token) return null;
    const now = Date.now();
    const session = this.sessions.find((s) => s.token === token);
    if (!session) return null;

    if (!isSessionActive(session, now)) {
      this.sessions = this.sessions.filter((s) => isSessionActive(s, now));
      safeAtomicWrite(getDataFilePath('auth-sessions.json'), this.sessions);
      return null;
    }

    const user = this.users.find((u) => u.id === session.userId);
    if (!user || normalizeStatus(user.status) !== 'active') return null;

    const prevActivity = session.lastActivityAt ?? 0;
    session.lastActivityAt = now;
    if (now - prevActivity >= ACTIVITY_PERSIST_INTERVAL_MS) {
      safeAtomicWrite(getDataFilePath('auth-sessions.json'), this.sessions);
    }

    return sanitizeUser(user);
  }

  getUserForLogout(token: string | undefined): AuthUser | null {
    if (!token) return null;
    const now = Date.now();
    const session = this.sessions.find((s) => s.token === token && s.expiresAt > now);
    if (!session) return null;
    const user = this.users.find((u) => u.id === session.userId);
    if (!user || normalizeStatus(user.status) !== 'active') return null;
    return sanitizeUser(user);
  }

  revokeToken(token: string | undefined): void {
    if (!token) return;
    this.sessions = this.sessions.filter((s) => s.token !== token);
    safeAtomicWrite(getDataFilePath('auth-sessions.json'), this.sessions);
  }

  createUser(params: {
    username: string;
    password: string;
    fullName: string;
    role: UserRole;
    status?: UserAccountStatus;
    createdBy?: { id: string; fullName: string; username: string };
  }): AuthUser {
    assertNoDangerousPayload(params.username, 'Username', { rejectAngleBrackets: true });
    assertNoDangerousPayload(params.fullName, 'Nama Lengkap', { rejectAngleBrackets: true });
    const username = normalizeUsername(params.username);
    const usernameError = validateUsernameFormat(username);
    if (usernameError) {
      throw new Error(usernameError);
    }
    if (!params.password || params.password.length < 6) {
      throw new Error('Password minimal 6 karakter.');
    }
    const cleanFullName = sanitizeText(params.fullName, 120, {
      fieldLabel: 'Nama Lengkap',
      rejectAngleBrackets: true,
    });
    if (cleanFullName.length < 2) {
      throw new Error('Nama lengkap wajib diisi (minimal 2 karakter).');
    }
    if (this.users.some((u) => u.username === username)) {
      throw new Error(`Username "${username}" sudah digunakan.`);
    }
    const creds = hashPassword(params.password);
    const created: StoredAuthUser = {
      id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      username,
      fullName: cleanFullName,
      role: params.role,
      status: params.status || 'pending_approval',
      createdAt: new Date().toISOString().slice(0, 10),
      createdByUserId: params.createdBy?.id,
      createdByName: params.createdBy?.fullName,
      createdByUsername: params.createdBy?.username,
      ...creds,
    };
    this.users = [...this.users, created];
    safeAtomicWrite(getDataFilePath('auth-users.json'), this.users);
    return sanitizeUser(created);
  }

  reviewUser(params: {
    targetUserId: string;
    reviewer: AuthUser;
    decision: 'approve' | 'reject';
    note?: string;
  }): AuthUser {
    const idx = this.users.findIndex((u) => u.id === params.targetUserId);
    if (idx === -1) {
      throw new Error('Akun pengguna tidak ditemukan.');
    }
    const target = this.users[idx];
    const currentStatus = normalizeStatus(target.status);
    if (currentStatus !== 'pending_approval') {
      throw new Error(
        `Akun @${target.username} sudah berstatus "${currentStatus === 'active' ? 'Aktif' : 'Ditolak'}" dan tidak lagi berada di antrean persetujuan.`,
      );
    }
    if (target.createdByUserId && target.createdByUserId === params.reviewer.id) {
      throw new Error(
        'Sesuai prinsip Dual Control (Maker-Checker), pengaju akun tidak dapat menyetujui pengajuannya sendiri.',
      );
    }

    const nextStatus: UserAccountStatus = params.decision === 'approve' ? 'active' : 'rejected';
    const updated: StoredAuthUser = {
      ...target,
      status: nextStatus,
      reviewedByUserId: params.reviewer.id,
      reviewedByName: params.reviewer.fullName,
      reviewedByUsername: params.reviewer.username,
      reviewedByRole: params.reviewer.role,
      reviewedAt: new Date().toISOString(),
      reviewNote: params.note?.trim() || undefined,
    };

    this.users[idx] = updated;
    if (nextStatus === 'rejected') {
      this.sessions = this.sessions.filter((s) => s.userId !== target.id);
      safeAtomicWrite(getDataFilePath('auth-sessions.json'), this.sessions);
    }
    safeAtomicWrite(getDataFilePath('auth-users.json'), this.users);
    return sanitizeUser(updated);
  }

  changePassword(userId: string, currentPassword: string, newPassword: string): void {
    const idx = this.users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      throw new Error('Akun pengguna tidak ditemukan.');
    }
    const user = this.users[idx];
    if (!verifyPasswordHash(currentPassword, user.salt, user.passwordHash)) {
      throw new Error('Password lama tidak sesuai.');
    }
    if (!newPassword || newPassword.length < 6) {
      throw new Error('Password baru minimal 6 karakter.');
    }
    const nextCreds = hashPassword(newPassword);
    this.users[idx] = {
      ...user,
      ...nextCreds,
    };
    safeAtomicWrite(getDataFilePath('auth-users.json'), this.users);
  }

  listUsers(): AuthUser[] {
    return this.users.map(sanitizeUser);
  }

  deleteUser(targetUserId: string, requestingUserId: string): void {
    if (targetUserId === requestingUserId) {
      throw new Error('Tidak dapat menghapus akun yang sedang aktif digunakan.');
    }
    const target = this.users.find((u) => u.id === targetUserId);
    if (!target) {
      throw new Error('Akun pengguna tidak ditemukan.');
    }
    const activeAdmins = this.users.filter(
      (u) => u.role === 'Administrator' && normalizeStatus(u.status) === 'active',
    );
    if (
      target.role === 'Administrator' &&
      normalizeStatus(target.status) === 'active' &&
      activeAdmins.length <= 1
    ) {
      throw new Error('Minimal satu akun Administrator aktif harus dipertahankan di sistem.');
    }
    this.users = this.users.filter((u) => u.id !== targetUserId);
    this.sessions = this.sessions.filter((s) => s.userId !== targetUserId);
    safeAtomicWrite(getDataFilePath('auth-users.json'), this.users);
    safeAtomicWrite(getDataFilePath('auth-sessions.json'), this.sessions);
  }
}

