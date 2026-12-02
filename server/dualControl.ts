import crypto from 'crypto';
import fs from 'fs';
import type {
  AuditChangeDetail,
  AuthUser,
  DualControlActionType,
  DualControlModule,
  DualControlRequest,
  DualControlStatus,
} from '../src/types/rab.ts';
import { getDataFilePath, safeAtomicWrite } from './storage.ts';

const MAX_DUAL_CONTROL_REQUESTS = 500;

export class DualControlError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'DualControlError';
    this.statusCode = statusCode;
  }
}

function loadQueue(): DualControlRequest[] {
  const filePath = getDataFilePath('dual-control-queue.json');
  if (!fs.existsSync(filePath)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as DualControlRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export class DualControlStore {
  private filePath: string;
  private requests: DualControlRequest[];

  constructor() {
    this.filePath = getDataFilePath('dual-control-queue.json');
    this.requests = loadQueue();
  }

  private save(): void {
    safeAtomicWrite(this.filePath, this.requests);
  }

  reloadFromDisk(): void {
    this.requests = loadQueue();
  }

  list(): DualControlRequest[] {
    return this.requests;
  }

  listPending(): DualControlRequest[] {
    return this.requests.filter((r) => r.status === 'pending_approval');
  }

  getById(id: string): DualControlRequest | undefined {
    return this.requests.find((r) => r.id === id);
  }

  findPendingByTarget(
    module: DualControlModule,
    targetId: string,
  ): DualControlRequest | undefined {
    return this.requests.find(
      (r) =>
        r.status === 'pending_approval' &&
        r.module === module &&
        r.targetId === targetId,
    );
  }

  enqueue(params: {
    id?: string;
    module: DualControlModule;
    actionType: DualControlActionType;
    targetId?: string;
    targetLabel: string;
    maker: AuthUser;
    beforeSnapshot?: unknown;
    afterPayload: unknown;
    changesSummary: AuditChangeDetail[];
  }): DualControlRequest {
    const reqItem: DualControlRequest = {
      id: params.id || `dcr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      module: params.module,
      actionType: params.actionType,
      targetId: params.targetId,
      targetLabel: params.targetLabel,
      status: 'pending_approval',
      makerUserId: params.maker.id,
      makerUsername: params.maker.username,
      makerFullName: params.maker.fullName,
      makerRole: params.maker.role,
      createdAt: new Date().toISOString(),
      beforeSnapshot: params.beforeSnapshot,
      afterPayload: params.afterPayload,
      changesSummary: params.changesSummary,
    };
    this.requests = [reqItem, ...this.requests].slice(0, MAX_DUAL_CONTROL_REQUESTS);
    this.save();
    return reqItem;
  }

  updatePendingPayload(params: {
    id: string;
    targetLabel?: string;
    afterPayload: unknown;
    changesSummary: AuditChangeDetail[];
  }): DualControlRequest | undefined {
    const idx = this.requests.findIndex(
      (r) => r.id === params.id && r.status === 'pending_approval',
    );
    if (idx === -1) return undefined;
    const current = this.requests[idx];
    const next: DualControlRequest = {
      ...current,
      targetLabel: params.targetLabel ?? current.targetLabel,
      afterPayload: params.afterPayload,
      changesSummary: params.changesSummary,
    };
    this.requests[idx] = next;
    this.save();
    return next;
  }

  cancelPendingByTarget(module: DualControlModule, targetId: string): boolean {
    const prevLen = this.requests.length;
    this.requests = this.requests.filter(
      (r) =>
        !(
          r.status === 'pending_approval' &&
          r.module === module &&
          r.targetId === targetId
        ),
    );
    if (this.requests.length !== prevLen) {
      this.save();
      return true;
    }
    return false;
  }

  validateReviewEligibility(params: {
    id: string;
    reviewer: AuthUser;
    decision: 'approve' | 'reject';
    note?: string;
  }): DualControlRequest {
    const existing = this.getById(params.id);
    if (!existing) {
      throw new DualControlError('Permintaan persetujuan Dual Control tidak ditemukan.', 404);
    }
    if (existing.status !== 'pending_approval') {
      throw new DualControlError(
        `Pengajuan "${existing.targetLabel}" sudah diproses (${existing.status === 'approved' ? 'Disetujui' : 'Ditolak'}) dan tidak lagi dalam antrean pending.`,
        409,
      );
    }
    if (existing.makerUserId === params.reviewer.id) {
      throw new DualControlError(
        'Pelanggaran Dual Control (Maker-Checker): Pengguna yang mengajukan perubahan (Maker) tidak diizinkan menyetujui atau menolak pengajuannya sendiri.',
        403,
      );
    }
    if (existing.module === 'user_account' && params.reviewer.role !== 'Estimator') {
      throw new DualControlError(
        'Sesuai prinsip Dual Control akun pengguna, hanya Estimator yang berwenang menyetujui atau menolak pengajuan akun baru.',
        403,
      );
    }
    if (!params.note || params.note.trim().length < 3) {
      throw new DualControlError(
        params.decision === 'approve'
          ? 'Persetujuan (Approve) wajib disertai catatan audit minimal 3 karakter untuk jejak audit.'
          : 'Penolakan (Reject) wajib disertai catatan alasan minimal 3 karakter untuk jejak audit.',
        400,
      );
    }
    return existing;
  }

  markReviewed(params: {
    id: string;
    reviewer: AuthUser;
    decision: 'approve' | 'reject';
    note?: string;
  }): DualControlRequest {
    const existing = this.validateReviewEligibility(params);
    const nextStatus: DualControlStatus =
      params.decision === 'approve' ? 'approved' : 'rejected';
    const updated: DualControlRequest = {
      ...existing,
      status: nextStatus,
      checkerUserId: params.reviewer.id,
      checkerUsername: params.reviewer.username,
      checkerFullName: params.reviewer.fullName,
      checkerRole: params.reviewer.role,
      reviewedAt: new Date().toISOString(),
      reviewNote: params.note?.trim() || undefined,
    };
    this.requests = this.requests.map((r) => (r.id === params.id ? updated : r));
    this.save();
    return updated;
  }

  restoreRequests(nextRequests: DualControlRequest[] | undefined): DualControlRequest[] {
    if (!Array.isArray(nextRequests)) return this.requests;
    this.requests = nextRequests.slice(0, MAX_DUAL_CONTROL_REQUESTS);
    this.save();
    return this.requests;
  }
}
