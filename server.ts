import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  AuditStore,
  diffAhspChanges,
  diffProjectChanges,
  diffUnitPriceChanges,
} from './server/audit.ts';
import { AccountingStore } from './server/accounting.ts';
import { AuthStore } from './server/auth.ts';
import { DualControlError, DualControlStore } from './server/dualControl.ts';
import { buildSampleExcelBuffer, parseDocumentToRab } from './server/importParser.ts';
import { LoanLedgerConnector } from './server/loanLedger.ts';
import {
  buildConsolidatedProjects,
  buildMigrationReconciliationReport,
  buildMigrationTemplate,
  parseMigrationPayload,
  previewDryRunMigration,
} from './server/migration.ts';
import { createSeedDatabase } from './server/seedData.ts';
import { getAttachmentsDir, getDataFilePath, safeAtomicWrite } from './server/storage.ts';
import { isApprovedRecord, syncProjectSCurveWithWbs } from './src/utils/calculations.ts';
import {
  sanitizeText,
  validateAhspInput,
  validateCompanyExpenseInput,
  validateCompanyIncomeInput,
  validateCompanyNameInput,
  validateInitialCapitalInput,
  validateLoanFacilityInput,
  validateProjectInput,
  validateRestoredAccountingState,
  validateRestoredDatabaseState,
  validateStrictNumber,
  validateUnitPriceInput,
} from './src/utils/validation.ts';
import type {
  AccountingPeriodType,
  AhspRecipe,
  AuditChangeDetail,
  AuthUser,
  BackupRestoreResult,
  CapitalSourceType,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  DocumentCategory,
  DocumentSecurityStatus,
  DualControlModule,
  DualControlRequest,
  EcosystemBackupPayload,
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpenseProofFile,
  IncomePaymentStatus,
  InitialCapitalEntry,
  LoanLedgerFacility,
  MigrationDatasetType,
  MigrationImportMode,
  ProjectDocument,
  ProjectStatus,
  RabDatabaseState,
  RabProject,
  ResourceCategory,
  UnitPriceItem,
  UserRole,
} from './src/types/rab.ts';

const DUAL_CONTROL_MODULE_LABELS: Record<DualControlModule, string> = {
  unit_price: 'Database Harga Satuan',
  ahsp: 'Analisa Harga Satuan (AHSP)',
  rab_project: 'Proyek & Nominal RAB',
  accounting_capital: 'Pembukuan · Modal Awal',
  accounting_income: 'Pembukuan · Pemasukan',
  accounting_expense: 'Pembukuan · Pengeluaran',
  loan_ledger: 'Pinjaman Bank (Loan Ledger)',
  user_account: 'Akun Pengguna',
};

function fmtRp(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}

function diffCapitalChanges(prev: InitialCapitalEntry, next: InitialCapitalEntry): AuditChangeDetail[] {
  const changes: AuditChangeDetail[] = [];
  if (prev.referenceNo !== next.referenceNo) changes.push({ field: 'No. Bukti', before: prev.referenceNo, after: next.referenceNo });
  if (prev.date !== next.date) changes.push({ field: 'Tanggal Setor', before: prev.date, after: next.date });
  if (prev.sourceType !== next.sourceType) changes.push({ field: 'Sumber Ekuitas', before: prev.sourceType, after: next.sourceType });
  if (prev.contributorName !== next.contributorName) changes.push({ field: 'Penyetor', before: prev.contributorName, after: next.contributorName });
  if (prev.amount !== next.amount) changes.push({ field: 'Nominal Modal', before: fmtRp(prev.amount), after: fmtRp(next.amount) });
  if (prev.description !== next.description) changes.push({ field: 'Keterangan', before: prev.description, after: next.description });
  if (changes.length === 0) changes.push({ field: 'Pembaruan Modal', after: `${next.referenceNo} (${fmtRp(next.amount)})` });
  return changes;
}

function diffIncomeChanges(prev: CompanyIncomeEntry, next: CompanyIncomeEntry): AuditChangeDetail[] {
  const changes: AuditChangeDetail[] = [];
  if (prev.transactionNo !== next.transactionNo) changes.push({ field: 'No. Transaksi', before: prev.transactionNo, after: next.transactionNo });
  if (prev.date !== next.date) changes.push({ field: 'Tanggal', before: prev.date, after: next.date });
  if (prev.source !== next.source) changes.push({ field: 'Sumber Pemasukan', before: prev.source, after: next.source });
  if (prev.budgetAmount !== next.budgetAmount) changes.push({ field: 'Target Rencana', before: fmtRp(prev.budgetAmount), after: fmtRp(next.budgetAmount) });
  if (prev.realizedAmount !== next.realizedAmount) changes.push({ field: 'Realisasi Pemasukan', before: fmtRp(prev.realizedAmount), after: fmtRp(next.realizedAmount) });
  if (prev.paymentStatus !== next.paymentStatus) changes.push({ field: 'Status Bayar', before: prev.paymentStatus, after: next.paymentStatus });
  if (prev.description !== next.description) changes.push({ field: 'Keterangan', before: prev.description, after: next.description });
  if (changes.length === 0) changes.push({ field: 'Pembaruan Pemasukan', after: `${next.transactionNo} (${fmtRp(next.realizedAmount)})` });
  return changes;
}

function diffExpenseChanges(prev: CompanyExpenseEntry, next: CompanyExpenseEntry): AuditChangeDetail[] {
  const changes: AuditChangeDetail[] = [];
  if (prev.receiptNo !== next.receiptNo) changes.push({ field: 'No. Kwitansi', before: prev.receiptNo, after: next.receiptNo });
  if (prev.date !== next.date) changes.push({ field: 'Tanggal', before: prev.date, after: next.date });
  if (prev.category !== next.category) changes.push({ field: 'Kategori Biaya', before: prev.category, after: next.category });
  if (prev.budgetAmount !== next.budgetAmount) changes.push({ field: 'Pagu Anggaran', before: fmtRp(prev.budgetAmount), after: fmtRp(next.budgetAmount) });
  if (prev.realizedAmount !== next.realizedAmount) changes.push({ field: 'Realisasi Pengeluaran', before: fmtRp(prev.realizedAmount), after: fmtRp(next.realizedAmount) });
  if (prev.paymentMethod !== next.paymentMethod) changes.push({ field: 'Metode Bayar', before: prev.paymentMethod, after: next.paymentMethod });
  if (prev.description !== next.description) changes.push({ field: 'Keterangan', before: prev.description, after: next.description });
  if (changes.length === 0) changes.push({ field: 'Pembaruan Pengeluaran', after: `${next.receiptNo} (${fmtRp(next.realizedAmount)})` });
  return changes;
}

function diffLoanChanges(prev: LoanLedgerFacility, next: LoanLedgerFacility): AuditChangeDetail[] {
  const changes: AuditChangeDetail[] = [];
  if (prev.bank_name !== next.bank_name) changes.push({ field: 'Nama Bank', before: prev.bank_name, after: next.bank_name });
  if (prev.agreement_no !== next.agreement_no) changes.push({ field: 'No. Akad', before: prev.agreement_no, after: next.agreement_no });
  if (prev.plafond !== next.plafond) changes.push({ field: 'Plafon Kredit', before: fmtRp(prev.plafond), after: fmtRp(next.plafond) });
  if (prev.outstanding !== next.outstanding) changes.push({ field: 'Saldo Outstanding', before: fmtRp(prev.outstanding), after: fmtRp(next.outstanding) });
  if (prev.interest_rate !== next.interest_rate) changes.push({ field: 'Suku Bunga', before: `${prev.interest_rate.toFixed(2)}%`, after: `${next.interest_rate.toFixed(2)}%` });
  if (prev.status !== next.status) changes.push({ field: 'Status Fasilitas', before: prev.status, after: next.status });
  if (prev.paid_installments !== next.paid_installments) changes.push({ field: 'Angsuran Terbayar', before: `${prev.paid_installments} bln`, after: `${next.paid_installments} bln` });
  if (changes.length === 0) changes.push({ field: 'Pembaruan Kredit', after: `${next.bank_name} (${fmtRp(next.outstanding)})` });
  return changes;
}

const PORT = 3000;

function ensureDb(): RabDatabaseState {
  const dbFile = getDataFilePath('rab-database.json');
  if (!fs.existsSync(dbFile)) {
    const seed = createSeedDatabase();
    safeAtomicWrite(dbFile, seed);
    return seed;
  }
  try {
    const raw = fs.readFileSync(dbFile, 'utf-8');
    const parsed = JSON.parse(raw) as RabDatabaseState;
    const seed = createSeedDatabase();
    if (!parsed.unitPrices || !parsed.ahspRecipes || !parsed.projects) {
      safeAtomicWrite(dbFile, seed);
      return seed;
    }
    const existingUpIds = new Set(parsed.unitPrices.map((u) => u.id));
    const missingUps = seed.unitPrices.filter((u) => !existingUpIds.has(u.id));
    const existingAhspIds = new Set(parsed.ahspRecipes.map((a) => a.id));
    const missingAhsps = seed.ahspRecipes.filter((a) => !existingAhspIds.has(a.id));
    const existingProjIds = new Set(parsed.projects.map((p) => p.id));
    const ensuredSampleIds = new Set([
      'proj-infra-selesai-01',
      'proj-pertanian-01',
      'proj-exim-01',
      'proj-peternakan-01',
    ]);
    const missingSamples = seed.projects.filter(
      (p) => ensuredSampleIds.has(p.id) && !existingProjIds.has(p.id),
    );

    const baseState: RabDatabaseState =
      missingUps.length > 0 || missingAhsps.length > 0 || missingSamples.length > 0
        ? {
            ...parsed,
            unitPrices: [...parsed.unitPrices, ...missingUps],
            ahspRecipes: [...parsed.ahspRecipes, ...missingAhsps],
            projects: [...parsed.projects, ...missingSamples],
          }
        : parsed;

    let scChanged = false;
    const syncedProjects = baseState.projects.map((p) => {
      const next = syncProjectSCurveWithWbs(p, baseState.unitPrices, baseState.ahspRecipes);
      if (JSON.stringify(next.sCurve) !== JSON.stringify(p.sCurve)) {
        scChanged = true;
      }
      return next;
    });

    const finalState: RabDatabaseState = scChanged
      ? { ...baseState, projects: syncedProjects }
      : baseState;

    if (
      missingUps.length > 0 ||
      missingAhsps.length > 0 ||
      missingSamples.length > 0 ||
      scChanged
    ) {
      safeAtomicWrite(dbFile, finalState);
    }
    return finalState;
  } catch {
    const seed = createSeedDatabase();
    safeAtomicWrite(dbFile, seed);
    return seed;
  }
}

function saveDb(state: RabDatabaseState): void {
  const dbFile = getDataFilePath('rab-database.json');
  safeAtomicWrite(dbFile, state);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '18mb' }));

  // Load initial database, auth store, dual control queue, and audit store into memory backed by atomic disk writes
  let dbState = ensureDb();
  const authStore = new AuthStore();
  const auditStore = new AuditStore();
  const dualControlStore = new DualControlStore();
  const loanLedger = new LoanLedgerConnector();
  const accountingStore = new AccountingStore();
  loanLedger.recalculateWithAccounting(accountingStore.getState());

  function nextDualControlId(): string {
    return `dcr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  }

  function extractBearerToken(req: express.Request): string | undefined {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return undefined;
    return header.slice(7).trim();
  }

  function requireAuth(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ): void {
    const token = extractBearerToken(req);
    const user = authStore.getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
      return;
    }
    (req as express.Request & { authUser?: AuthUser }).authUser = user;
    next();
  }

  function getReqUser(req: express.Request): AuthUser {
    return (req as express.Request & { authUser: AuthUser }).authUser;
  }

  function requireRole(
    roles: UserRole[],
    errorMessage = 'Akses ditolak: peran akun Anda tidak memiliki izin untuk aksi ini.',
  ): express.RequestHandler {
    return (req, res, next) => {
      const user = getReqUser(req);
      if (!user || !roles.includes(user.role)) {
        res.status(403).json({ error: errorMessage });
        return;
      }
      next();
    };
  }

  function resolveConfinedPath(baseDir: string, rawFileName: string): string {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(resolvedBase, path.basename(rawFileName));
    if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
      throw new Error('Jalur berkas tidak valid.');
    }
    return resolvedTarget;
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // AUTHENTICATION ROUTES
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }
    const result = authStore.authenticate(username, password);
    if (!result.ok) {
      if (result.reason === 'pending_approval') {
        res.status(403).json({
          code: 'PENDING_APPROVAL',
          error:
            'Akun Anda masih berstatus Pending Approval (Menunggu Persetujuan Estimator) dan belum dapat digunakan untuk masuk ke sistem.',
        });
        return;
      }
      if (result.reason === 'rejected') {
        res.status(403).json({
          code: 'ACCOUNT_REJECTED',
          error: `Pengajuan akun Anda ditolak oleh Estimator${result.reviewNote ? ` (Catatan: ${result.reviewNote})` : ''}. Hubungi Administrator untuk informasi lebih lanjut.`,
        });
        return;
      }
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }
    auditStore.record({
      user: result.user,
      req,
      category: 'auth',
      action: `Membuka sistem (${result.user.role})`,
      targetName: `Sesi @${result.user.username}`,
      changes: [
        {
          field: 'Akses Login',
          after: `Masuk sebagai ${result.user.fullName} (@${result.user.username} · ${result.user.role})`,
        },
      ],
    });
    res.json({ token: result.token, user: result.user });
  });

  // Public self-registration is disabled under Enterprise Dual Control (Maker-Checker) policy
  app.post('/api/auth/register', (_req, res) => {
    res.status(403).json({
      error:
        'Registrasi publik dinonaktifkan demi keamanan sistem enterprise. Pembuatan akun baru hanya dapat diajukan oleh Administrator dan harus disetujui oleh Estimator.',
    });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const user = getReqUser(req);
    res.json({ user });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    const user = authStore.getUserByToken(token);
    if (user) {
      auditStore.record({
        user,
        req,
        category: 'auth',
        action: 'Keluar dari sistem',
        targetName: `Sesi @${user.username}`,
        changes: [{ field: 'Status Sesi', before: 'Aktif', after: 'Logout' }],
      });
    }
    authStore.revokeToken(token);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, (req, res) => {
    const user = getReqUser(req);
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };
    try {
      authStore.changePassword(user.id, currentPassword || '', newPassword || '');
      auditStore.record({
        user,
        req,
        category: 'account',
        action: 'Mengubah password akun',
        targetName: `@${user.username}`,
        changes: [{ field: 'Password Akun', before: 'Sandi lama', after: 'Diperbarui' }],
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengubah password.',
      });
    }
  });

  // DUAL CONTROL USER MANAGEMENT (MAKER: ADMIN, CHECKER: ESTIMATOR)
  app.get(
    '/api/auth/users',
    requireAuth,
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Administrator atau Estimator yang berwenang melihat daftar dan antrean persetujuan pengguna.',
    ),
    (_req, res) => {
      const users = authStore.listUsers();
      const pendingCount = users.filter((u) => u.status === 'pending_approval').length;
      res.json({ users, pendingCount });
    },
  );

  app.post(
    '/api/auth/users',
    requireAuth,
    requireRole(
      ['Administrator'],
      'Hanya Administrator (Maker) yang berwenang mengajukan pembuatan akun pengguna baru.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { username, password, fullName, role } = req.body as {
        username?: string;
        password?: string;
        fullName?: string;
        role?: UserRole;
      };
      const allowedTargetRoles: UserRole[] = ['Estimator', 'Project Manager'];
      if (!role || !allowedTargetRoles.includes(role)) {
        res.status(400).json({
          error: 'Role target akun baru hanya diperbolehkan Estimator atau Project Manager.',
        });
        return;
      }
      try {
        const created = authStore.createUser({
          username: sanitizeText(username, 50),
          password: password || '',
          fullName: sanitizeText(fullName, 120),
          role,
          status: 'pending_approval',
          createdBy: {
            id: user.id,
            fullName: user.fullName,
            username: user.username,
          },
        });
        const dcReq = dualControlStore.enqueue({
          module: 'user_account',
          actionType: 'create',
          targetId: created.id,
          targetLabel: `@${created.username} — ${created.fullName} (${created.role})`,
          maker: user,
          afterPayload: created,
          changesSummary: [
            {
              field: 'Pengajuan Akun Maker',
              after: `${created.fullName} · @${created.username} · Role: ${created.role} · Status: Pending Approval`,
            },
          ],
        });
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action: 'Mengajukan akun baru (Maker · Pending Approval)',
          targetName: `@${created.username} (${created.role})`,
          dualControlRequestId: dcReq.id,
          makerUsername: user.username,
          makerFullName: user.fullName,
          makerSubmittedAt: dcReq.createdAt,
          changes: dcReq.changesSummary,
        });
        res.status(201).json({ user: created, request: dcReq });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal mengajukan pengguna baru.',
        });
      }
    },
  );

  app.post(
    '/api/auth/users/:id/review',
    requireAuth,
    requireRole(
      ['Estimator'],
      'Sesuai prinsip Dual Control (Maker-Checker), hanya Estimator yang berwenang menyetujui atau menolak pengajuan akun baru.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { decision, note } = req.body as {
        decision?: 'approve' | 'reject';
        note?: string;
      };
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({
          error: 'Keputusan persetujuan harus berupa "approve" atau "reject".',
        });
        return;
      }
      try {
        const cleanNote = note
          ? sanitizeText(note, 300, { fieldLabel: 'Catatan Persetujuan Akun', rejectAngleBrackets: true })
          : undefined;
        const reviewed = authStore.reviewUser({
          targetUserId: req.params.id,
          reviewer: user,
          decision,
          note: cleanNote,
        });
        const pendingDc = dualControlStore.findPendingByTarget('user_account', reviewed.id);
        let reviewedReq: DualControlRequest | undefined;
        if (pendingDc) {
          reviewedReq = dualControlStore.markReviewed({
            id: pendingDc.id,
            reviewer: user,
            decision,
            note: cleanNote || (decision === 'reject' ? 'Ditolak pada modul Persetujuan Akun Estimator' : undefined),
          });
        }
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action:
            decision === 'approve'
              ? 'Menyetujui aktivasi akun baru (Checker)'
              : 'Menolak pengajuan akun baru (Checker)',
          targetName: `@${reviewed.username} (${reviewed.role})`,
          dualControlRequestId: reviewedReq?.id,
          makerUsername: reviewed.createdByUsername,
          makerFullName: reviewed.createdByName,
          makerSubmittedAt: reviewedReq?.createdAt || reviewed.createdAt,
          checkerUsername: user.username,
          checkerFullName: user.fullName,
          checkerReviewedAt: reviewed.reviewedAt,
          changes: [
            {
              field: 'Status Akun Dual Control',
              before: 'Pending Approval',
              after: decision === 'approve' ? 'Aktif (Approved)' : 'Ditolak (Rejected)',
            },
            ...(reviewed.reviewNote
              ? [{ field: 'Catatan Estimator', after: reviewed.reviewNote }]
              : []),
          ],
        });
        res.json({ user: reviewed, request: reviewedReq });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal memproses persetujuan akun.',
        });
      }
    },
  );

  app.delete(
    '/api/auth/users/:id',
    requireAuth,
    requireRole(['Administrator'], 'Hanya Administrator yang dapat menghapus pengguna.'),
    (req, res) => {
      const user = getReqUser(req);
      const targetUser = authStore.listUsers().find((u) => u.id === req.params.id);
      try {
        authStore.deleteUser(req.params.id, user.id);
        dualControlStore.cancelPendingByTarget('user_account', req.params.id);
        auditStore.record({
          user,
          req,
          category: 'account',
          action: 'Menghapus akun pengguna',
          targetName: targetUser ? `@${targetUser.username}` : req.params.id,
          changes: targetUser
            ? [
                {
                  field: 'Akun Dihapus',
                  before: `${targetUser.fullName} (@${targetUser.username} · ${targetUser.role})`,
                },
              ]
            : [],
        });
        res.json({ deleted: req.params.id });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menghapus pengguna.',
        });
      }
    },
  );

  app.use('/api/state', requireAuth);
  app.use('/api/reset-demo', requireAuth);
  app.use('/api/unit-prices', requireAuth);
  app.use('/api/ahsp', requireAuth);
  app.use('/api/projects', requireAuth);
  app.use('/api/audit-logs', requireAuth);
  app.use('/api/import', requireAuth);
  app.use('/api/accounting', requireAuth);
  app.use('/api/backup', requireAuth);
  app.use('/api/migration', requireAuth);
  app.use('/api/dual-control', requireAuth);

  // GLOBAL DUAL CONTROL QUEUE (MAKER-CHECKER APPROVAL WORKFLOW)
  app.get(
    '/api/dual-control/requests',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Estimator atau Administrator yang dapat mengakses antrean persetujuan Dual Control.',
    ),
    (_req, res) => {
      const requests = dualControlStore.list();
      const pendingCount = requests.filter((r) => r.status === 'pending_approval').length;
      res.json({ requests, pendingCount });
    },
  );

  app.post(
    '/api/dual-control/requests/:id/review',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Estimator atau Administrator pengawas yang berwenang melakukan persetujuan Dual Control.',
    ),
    (req, res) => {
      const checker = getReqUser(req);
      const { decision, note } = (req.body || {}) as {
        decision?: 'approve' | 'reject';
        note?: string;
      };
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ error: 'Keputusan persetujuan harus berupa "approve" atau "reject".' });
        return;
      }

      let pendingReq: DualControlRequest;
      let cleanNote: string | undefined;
      try {
        cleanNote = note
          ? sanitizeText(note, 300, { fieldLabel: 'Catatan Persetujuan', rejectAngleBrackets: true })
          : undefined;
        pendingReq = dualControlStore.validateReviewEligibility({
          id: req.params.id,
          reviewer: checker,
          decision,
          note: cleanNote,
        });
      } catch (err) {
        const status = err instanceof DualControlError ? err.statusCode : 400;
        res.status(status).json({
          error: err instanceof Error ? err.message : 'Validasi persetujuan Dual Control gagal.',
        });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      try {
        switch (pendingReq.module) {
          case 'unit_price': {
            if (decision === 'approve') {
              if (pendingReq.actionType === 'create') {
                const exists = dbState.unitPrices.some((u) => u.id === pendingReq.targetId);
                if (exists) {
                  dbState.unitPrices = dbState.unitPrices.map((u) =>
                    u.id === pendingReq.targetId
                      ? { ...u, approvalStatus: 'approved', updatedAt: today }
                      : u,
                  );
                } else {
                  const candidate = pendingReq.afterPayload as UnitPriceItem;
                  dbState.unitPrices = [{ ...candidate, approvalStatus: 'approved', updatedAt: today }, ...dbState.unitPrices];
                }
              } else if (pendingReq.actionType === 'update') {
                const nextItem = { ...(pendingReq.afterPayload as UnitPriceItem), approvalStatus: 'approved' as const, updatedAt: today };
                const idx = dbState.unitPrices.findIndex((u) => u.id === pendingReq.targetId);
                if (idx >= 0) {
                  dbState.unitPrices[idx] = nextItem;
                } else {
                  dbState.unitPrices = [nextItem, ...dbState.unitPrices];
                }
              } else if (pendingReq.actionType === 'escalate') {
                const payload = pendingReq.afterPayload as {
                  category: ResourceCategory | 'all';
                  percent: number;
                  note?: string;
                };
                const factor = 1 + payload.percent / 100;
                dbState.unitPrices = dbState.unitPrices.map((u) => {
                  if (!isApprovedRecord(u)) return u;
                  if (payload.category !== 'all' && u.category !== payload.category) return u;
                  const newPrice = Math.max(1, Math.round(u.basePrice * factor));
                  return {
                    ...u,
                    basePrice: newPrice,
                    updatedAt: today,
                    priceHistory: [
                      ...u.priceHistory,
                      {
                        date: today,
                        price: newPrice,
                        note: payload.note || `Eskalasi massal ${payload.percent > 0 ? '+' : ''}${payload.percent}% (Approved Dual Control)`,
                      },
                    ],
                  };
                });
              } else if (pendingReq.actionType === 'delete') {
                dbState.unitPrices = dbState.unitPrices.filter((u) => u.id !== pendingReq.targetId);
              }
              dbState.projects = dbState.projects.map((p) =>
                isApprovedRecord(p) ? syncProjectSCurveWithWbs(p, dbState.unitPrices, dbState.ahspRecipes) : p,
              );
              saveDb(dbState);
            } else if (pendingReq.actionType === 'create' && pendingReq.targetId) {
              dbState.unitPrices = dbState.unitPrices.map((u) =>
                u.id === pendingReq.targetId ? { ...u, approvalStatus: 'rejected' } : u,
              );
              saveDb(dbState);
            }
            break;
          }

          case 'ahsp': {
            if (decision === 'approve') {
              if (pendingReq.actionType === 'create') {
                const exists = dbState.ahspRecipes.some((a) => a.id === pendingReq.targetId);
                if (exists) {
                  dbState.ahspRecipes = dbState.ahspRecipes.map((a) =>
                    a.id === pendingReq.targetId ? { ...a, approvalStatus: 'approved' } : a,
                  );
                } else {
                  const candidate = pendingReq.afterPayload as AhspRecipe;
                  dbState.ahspRecipes = [{ ...candidate, approvalStatus: 'approved' }, ...dbState.ahspRecipes];
                }
              } else if (pendingReq.actionType === 'update') {
                const nextRecipe = { ...(pendingReq.afterPayload as AhspRecipe), approvalStatus: 'approved' as const };
                const idx = dbState.ahspRecipes.findIndex((a) => a.id === pendingReq.targetId);
                if (idx >= 0) {
                  dbState.ahspRecipes[idx] = nextRecipe;
                } else {
                  dbState.ahspRecipes = [nextRecipe, ...dbState.ahspRecipes];
                }
              } else if (pendingReq.actionType === 'delete') {
                dbState.ahspRecipes = dbState.ahspRecipes.filter((a) => a.id !== pendingReq.targetId);
              }
              dbState.projects = dbState.projects.map((p) =>
                isApprovedRecord(p) ? syncProjectSCurveWithWbs(p, dbState.unitPrices, dbState.ahspRecipes) : p,
              );
              saveDb(dbState);
            } else if (pendingReq.actionType === 'create' && pendingReq.targetId) {
              dbState.ahspRecipes = dbState.ahspRecipes.map((a) =>
                a.id === pendingReq.targetId ? { ...a, approvalStatus: 'rejected' } : a,
              );
              saveDb(dbState);
            }
            break;
          }

          case 'rab_project': {
            if (decision === 'approve') {
              if (pendingReq.actionType === 'create') {
                dbState.projects = dbState.projects.map((p) =>
                  p.id === pendingReq.targetId
                    ? syncProjectSCurveWithWbs({ ...p, approvalStatus: 'approved', updatedAt: today }, dbState.unitPrices, dbState.ahspRecipes)
                    : p,
                );
              } else if (pendingReq.actionType === 'update') {
                const candidate = pendingReq.afterPayload as RabProject;
                const current = dbState.projects.find((p) => p.id === pendingReq.targetId);
                const merged = syncProjectSCurveWithWbs(
                  {
                    ...candidate,
                    documents: current?.documents ?? candidate.documents,
                    estimatorApproval: current?.estimatorApproval ?? candidate.estimatorApproval,
                    approvalStatus: 'approved',
                    updatedAt: today,
                  },
                  dbState.unitPrices,
                  dbState.ahspRecipes,
                );
                dbState.projects = current
                  ? dbState.projects.map((p) => (p.id === pendingReq.targetId ? merged : p))
                  : [merged, ...dbState.projects];
              } else if (pendingReq.actionType === 'delete') {
                const remainingApproved = dbState.projects.filter(
                  (p) => p.id !== pendingReq.targetId && isApprovedRecord(p),
                );
                if (remainingApproved.length < 1) {
                  res.status(400).json({ error: 'Minimal satu proyek aktif tervalidasi harus dipertahankan.' });
                  return;
                }
                dbState.projects = dbState.projects.filter((p) => p.id !== pendingReq.targetId);
              }
              saveDb(dbState);
              const reconciled = accountingStore.reconcileWithEcosystem({
                projects: dbState.projects,
                unitPrices: dbState.unitPrices,
                ahspRecipes: dbState.ahspRecipes,
                loanLedgerState: loanLedger.getPublicState(),
              });
              loanLedger.recalculateWithAccounting(reconciled.state);
            } else if (pendingReq.actionType === 'create' && pendingReq.targetId) {
              dbState.projects = dbState.projects.map((p) =>
                p.id === pendingReq.targetId ? { ...p, approvalStatus: 'rejected' } : p,
              );
              saveDb(dbState);
            }
            break;
          }

          case 'accounting_capital': {
            if (decision === 'approve') {
              if (pendingReq.actionType === 'create' && pendingReq.targetId) {
                accountingStore.updateCapital(pendingReq.targetId, { approvalStatus: 'approved' });
              } else if (pendingReq.actionType === 'update' && pendingReq.targetId) {
                const candidate = pendingReq.afterPayload as InitialCapitalEntry;
                accountingStore.updateCapital(pendingReq.targetId, { ...candidate, approvalStatus: 'approved' });
              } else if (pendingReq.actionType === 'delete' && pendingReq.targetId) {
                accountingStore.deleteCapital(pendingReq.targetId);
              }
            } else if (pendingReq.actionType === 'create' && pendingReq.targetId) {
              accountingStore.updateCapital(pendingReq.targetId, { approvalStatus: 'rejected' });
            }
            loanLedger.recalculateWithAccounting(accountingStore.getState());
            break;
          }

          case 'accounting_income': {
            if (decision === 'approve') {
              if (pendingReq.actionType === 'create' && pendingReq.targetId) {
                accountingStore.updateIncome(pendingReq.targetId, { approvalStatus: 'approved' });
              } else if (pendingReq.actionType === 'update' && pendingReq.targetId) {
                const candidate = pendingReq.afterPayload as CompanyIncomeEntry;
                accountingStore.updateIncome(pendingReq.targetId, { ...candidate, approvalStatus: 'approved' });
              } else if (pendingReq.actionType === 'delete' && pendingReq.targetId) {
                accountingStore.deleteIncome(pendingReq.targetId);
              }
            } else if (pendingReq.actionType === 'create' && pendingReq.targetId) {
              accountingStore.updateIncome(pendingReq.targetId, { approvalStatus: 'rejected' });
            }
            loanLedger.recalculateWithAccounting(accountingStore.getState());
            break;
          }

          case 'accounting_expense': {
            if (decision === 'approve') {
              if (pendingReq.actionType === 'create' && pendingReq.targetId) {
                accountingStore.updateExpense(pendingReq.targetId, { approvalStatus: 'approved' });
              } else if (pendingReq.actionType === 'update' && pendingReq.targetId) {
                const candidate = pendingReq.afterPayload as CompanyExpenseEntry;
                accountingStore.updateExpense(pendingReq.targetId, { ...candidate, approvalStatus: 'approved' });
              } else if (pendingReq.actionType === 'delete' && pendingReq.targetId) {
                accountingStore.deleteExpense(pendingReq.targetId);
              }
            } else if (pendingReq.actionType === 'create' && pendingReq.targetId) {
              accountingStore.updateExpense(pendingReq.targetId, { approvalStatus: 'rejected' });
            } else if (pendingReq.actionType === 'update') {
              const candidate = pendingReq.afterPayload as CompanyExpenseEntry;
              const prev = pendingReq.beforeSnapshot as CompanyExpenseEntry | undefined;
              if (
                candidate?.proofFile?.storedFileName &&
                candidate.proofFile.storedFileName !== prev?.proofFile?.storedFileName
              ) {
                accountingStore.deleteProofFile(candidate.proofFile.storedFileName);
              }
            }
            loanLedger.recalculateWithAccounting(accountingStore.getState());
            break;
          }

          case 'loan_ledger': {
            if (decision === 'approve') {
              if (pendingReq.actionType === 'create' && pendingReq.targetId) {
                loanLedger.setLoanApprovalStatus(
                  pendingReq.targetId,
                  'approved',
                  accountingStore.getState(),
                  checker.username,
                );
              } else if (pendingReq.actionType === 'update' && pendingReq.targetId) {
                loanLedger.updateLoan(
                  pendingReq.targetId,
                  { ...(pendingReq.afterPayload as object), approvalStatus: 'approved' },
                  accountingStore.getState(),
                  checker.username,
                );
              } else if (pendingReq.actionType === 'delete' && pendingReq.targetId) {
                loanLedger.deleteLoan(
                  pendingReq.targetId,
                  accountingStore.getState(),
                  checker.username,
                );
              }
            } else if (pendingReq.actionType === 'create' && pendingReq.targetId) {
              loanLedger.setLoanApprovalStatus(
                pendingReq.targetId,
                'rejected',
                accountingStore.getState(),
              );
            }
            break;
          }

          case 'user_account': {
            if (pendingReq.targetId) {
              authStore.reviewUser({
                targetUserId: pendingReq.targetId,
                reviewer: checker,
                decision,
                note: cleanNote,
              });
            }
            break;
          }
        }
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menerapkan keputusan Dual Control.',
        });
        return;
      }

      const reviewedReq = dualControlStore.markReviewed({
        id: req.params.id,
        reviewer: checker,
        decision,
        note: cleanNote,
      });

      const modLabel = DUAL_CONTROL_MODULE_LABELS[reviewedReq.module] || reviewedReq.module;
      auditStore.record({
        user: checker,
        req,
        category: 'dual_control',
        action:
          decision === 'approve'
            ? `Approve & Terapkan Dual Control (${modLabel})`
            : `Reject Dual Control (${modLabel})`,
        targetName: reviewedReq.targetLabel,
        dualControlRequestId: reviewedReq.id,
        makerUsername: reviewedReq.makerUsername,
        makerFullName: reviewedReq.makerFullName,
        makerSubmittedAt: reviewedReq.createdAt,
        checkerUsername: checker.username,
        checkerFullName: checker.fullName,
        checkerReviewedAt: reviewedReq.reviewedAt,
        changes: [
          ...reviewedReq.changesSummary,
          {
            field: 'Keputusan Checker',
            before: 'Pending Approval',
            after: decision === 'approve' ? 'Disetujui & Diterapkan (Approved)' : 'Ditolak (Rejected)',
          },
          ...(reviewedReq.reviewNote
            ? [{ field: 'Catatan Alasan Checker', after: reviewedReq.reviewNote }]
            : []),
        ],
      });

      res.json({
        request: reviewedReq,
        dbState,
        accountingState: accountingStore.getState(),
        loanLedgerState: loanLedger.getPublicState(),
      });
    },
  );

  app.get(
    '/api/audit-logs',
    requireRole(['Administrator', 'Estimator'], 'Hanya Administrator atau Estimator yang dapat melihat riwayat aktivitas sistem.'),
    (_req, res) => {
      res.json({ logs: auditStore.list() });
    },
  );

  app.get('/api/state', (_req, res) => {
    res.json(dbState);
  });

  app.post(
    '/api/reset-demo',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang melakukan Reset Data Standar.'),
    (req, res) => {
      const user = getReqUser(req);
      const seed = createSeedDatabase();
      dbState = {
        ...seed,
        projects: seed.projects.map((p) =>
          syncProjectSCurveWithWbs(p, seed.unitPrices, seed.ahspRecipes),
        ),
      };
      saveDb(dbState);
      const reconciled = accountingStore.reconcileWithEcosystem({
        projects: dbState.projects,
        unitPrices: dbState.unitPrices,
        ahspRecipes: dbState.ahspRecipes,
        loanLedgerState: loanLedger.getPublicState(),
      });
      auditStore.record({
        user,
        req,
        category: 'account',
        action: 'Reset data standar',
        targetName: 'Seluruh Portofolio & Database',
        changes: [
          {
            field: 'Reset Sistem',
            after: 'Mengembalikan data proyek, AHSP, harga satuan & menyinkronkan Pembukuan',
          },
        ],
      });
      res.json({
        ...dbState,
        accountingState: reconciled.state,
      });
    },
  );

  // UNIT PRICES (DATABASE HARGA SATUAN DINAMIS — DUAL CONTROL MAKER-CHECKER)
  app.post(
    '/api/unit-prices',
    requireRole(['Administrator'], 'Hanya Administrator yang dapat menambah master harga satuan. Akun Estimator hanya memiliki akses Inquiry & Approval.'),
    (req, res) => {
      const user = getReqUser(req);
      let validated: Omit<UnitPriceItem, 'id' | 'updatedAt' | 'priceHistory'>;
      try {
        validated = validateUnitPriceInput((req.body || {}) as Partial<UnitPriceItem>);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data harga satuan tidak valid.' });
        return;
      }
      const today = new Date().toISOString().slice(0, 10);
      const reqId = nextDualControlId();
      const created: UnitPriceItem = {
        ...validated,
        id: `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: today,
        approvalStatus: 'pending_approval',
        dualControlRequestId: reqId,
        priceHistory: [
          {
            date: today,
            price: validated.basePrice,
            note: 'Entri harga satuan baru (Menunggu Persetujuan Dual Control)',
          },
        ],
      };
      dbState.unitPrices = [created, ...dbState.unitPrices];
      saveDb(dbState);
      const dcReq = dualControlStore.enqueue({
        id: reqId,
        module: 'unit_price',
        actionType: 'create',
        targetId: created.id,
        targetLabel: `${created.code} — ${created.name}`,
        maker: user,
        afterPayload: created,
        changesSummary: [
          {
            field: 'Pengajuan Harga Satuan Baru',
            after: `${fmtRp(created.basePrice)} / ${created.unit} (${created.category})`,
          },
        ],
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan harga satuan baru (Maker · Pending Approval)',
        targetName: `${created.code} — ${created.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes: dcReq.changesSummary,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Harga satuan baru disimpan sebagai draft (Pending Approval) dan masuk ke antrean Persetujuan Dual Control.',
        item: created,
        request: dcReq,
      });
    },
  );

  app.put(
    '/api/unit-prices/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang dapat mengedit master harga satuan. Akun Estimator hanya memiliki akses Inquiry & Approval.'),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const idx = dbState.unitPrices.findIndex((u) => u.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Item harga satuan tidak ditemukan' });
        return;
      }
      const existing = dbState.unitPrices[idx];
      const body = (req.body || {}) as Partial<UnitPriceItem> & { priceNote?: string };
      let validated: Omit<UnitPriceItem, 'id' | 'updatedAt' | 'priceHistory'>;
      try {
        validated = validateUnitPriceInput({ ...existing, ...body });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Pembaruan harga satuan tidak valid.' });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const history = [...existing.priceHistory];
      if (validated.basePrice !== existing.basePrice) {
        let safePriceNote = 'Pembaruan harga satuan dinamis';
        try {
          safePriceNote =
            sanitizeText(body.priceNote, 200, {
              fieldLabel: 'Catatan Perubahan Harga',
              rejectAngleBrackets: true,
            }) || safePriceNote;
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Catatan harga tidak valid.',
          });
          return;
        }
        history.push({
          date: today,
          price: validated.basePrice,
          note: safePriceNote,
        });
      }

      if (existing.approvalStatus === 'pending_approval') {
        const updatedDraft: UnitPriceItem = {
          ...existing,
          ...validated,
          id: existing.id,
          updatedAt: today,
          priceHistory: history,
          approvalStatus: 'pending_approval',
        };
        dbState.unitPrices[idx] = updatedDraft;
        saveDb(dbState);
        const pendingReq = dualControlStore.findPendingByTarget('unit_price', existing.id);
        const updatedReq = pendingReq
          ? dualControlStore.updatePendingPayload({
              id: pendingReq.id,
              targetLabel: `${updatedDraft.code} — ${updatedDraft.name}`,
              afterPayload: updatedDraft,
              changesSummary: [
                {
                  field: 'Draft Harga Satuan Diperbarui',
                  after: `${fmtRp(updatedDraft.basePrice)} / ${updatedDraft.unit}`,
                },
              ],
            })
          : undefined;
        res.status(202).json({
          pendingApproval: true,
          message: 'Perubahan draft harga satuan disimpan dan tetap menunggu persetujuan Checker.',
          item: updatedDraft,
          request: updatedReq,
        });
        return;
      }

      const stagedCandidate: UnitPriceItem = {
        ...existing,
        ...validated,
        id: existing.id,
        updatedAt: today,
        priceHistory: history,
        approvalStatus: 'approved',
      };
      const changes = diffUnitPriceChanges(existing, stagedCandidate);
      const dcReq = dualControlStore.enqueue({
        module: 'unit_price',
        actionType: 'update',
        targetId: existing.id,
        targetLabel: `${stagedCandidate.code} — ${stagedCandidate.name}`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: stagedCandidate,
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan perubahan harga satuan (Maker · Pending Approval)',
        targetName: `${existing.code} — ${existing.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Perubahan harga satuan diajukan ke antrean Dual Control (Pending Approval). Data aktif belum berubah hingga disetujui Checker.',
        item: existing,
        request: dcReq,
      });
    },
  );

  app.post(
    '/api/unit-prices/escalate',
    requireRole(['Administrator'], 'Hanya Administrator yang dapat menerapkan eskalasi master harga.'),
    (req, res) => {
      const user = getReqUser(req);
      const { category, percent, note } = (req.body || {}) as {
        category?: ResourceCategory | 'all';
        percent?: number;
        note?: string;
      };
      const validCategories = new Set(['all', 'material', 'upah', 'alat', 'jasa']);
      if (!category || !validCategories.has(category)) {
        res.status(400).json({ error: 'Kategori eskalasi harga tidak valid.' });
        return;
      }
      let safePercent: number;
      let cleanNote = '';
      try {
        safePercent = validateStrictNumber(percent, {
          label: 'Persentase Eskalasi (%)',
          min: -50,
          max: 200,
          allowZero: true,
        });
        if (safePercent === 0) {
          throw new Error('Persentase eskalasi tidak boleh 0%.');
        }
        cleanNote = sanitizeText(note, 200, {
          fieldLabel: 'Catatan Eskalasi Harga',
          rejectAngleBrackets: true,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Input eskalasi tidak valid.' });
        return;
      }
      const affectedCount = dbState.unitPrices.filter(
        (u) => isApprovedRecord(u) && (category === 'all' || u.category === category),
      ).length;
      const changes: AuditChangeDetail[] = [
        {
          field: 'Persentase Eskalasi',
          after: `${safePercent > 0 ? '+' : ''}${safePercent}% (${affectedCount} item aktif terdampak${cleanNote ? ` · ${cleanNote}` : ''})`,
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'unit_price',
        actionType: 'escalate',
        targetLabel: category === 'all' ? 'Eskalasi Semua Kategori Harga' : `Eskalasi Kategori ${category}`,
        maker: user,
        afterPayload: { category, percent: safePercent, note: cleanNote, affectedCount },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan eskalasi harga satuan massal (Maker · Pending Approval)',
        targetName: category === 'all' ? 'Semua Kategori Sumber Daya' : `Kategori ${category}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Pengajuan eskalasi harga massal masuk ke antrean Dual Control (Pending Approval) dan belum diterapkan sebelum disetujui Checker.',
        unitPrices: dbState.unitPrices,
        request: dcReq,
      });
    },
  );

  app.delete(
    '/api/unit-prices/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus item Database Harga Satuan.'),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const target = dbState.unitPrices.find((u) => u.id === id);
      if (!target) {
        res.status(404).json({ error: 'Item harga satuan tidak ditemukan.' });
        return;
      }
      if (target.approvalStatus === 'pending_approval') {
        dbState.unitPrices = dbState.unitPrices.filter((u) => u.id !== id);
        saveDb(dbState);
        dualControlStore.cancelPendingByTarget('unit_price', id);
        res.json({ deleted: id });
        return;
      }
      const changes: AuditChangeDetail[] = [
        {
          field: 'Ajukan Hapus Item Harga',
          before: `${target.code} — ${target.name} (${fmtRp(target.basePrice)})`,
          after: 'Menunggu Persetujuan Penghapusan',
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'unit_price',
        actionType: 'delete',
        targetId: target.id,
        targetLabel: `${target.code} — ${target.name}`,
        maker: user,
        beforeSnapshot: target,
        afterPayload: { id: target.id },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan penghapusan harga satuan (Maker · Pending Approval)',
        targetName: `${target.code} — ${target.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Permintaan penghapusan harga satuan diajukan ke antrean Dual Control (Pending Approval).',
        deleted: null,
        request: dcReq,
      });
    },
  );

  // AHSP RECIPES (DUAL CONTROL MAKER-CHECKER)
  app.post(
    '/api/ahsp',
    requireRole(['Administrator'], 'Hanya Administrator yang dapat membuat analisa AHSP baru. Akun Estimator hanya memiliki akses Inquiry & Approval.'),
    (req, res) => {
      const user = getReqUser(req);
      let validated: Omit<AhspRecipe, 'id'>;
      try {
        validated = validateAhspInput((req.body || {}) as Partial<AhspRecipe>);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data analisa AHSP tidak valid.' });
        return;
      }
      const reqId = nextDualControlId();
      const created: AhspRecipe = {
        ...validated,
        id: `ahsp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        approvalStatus: 'pending_approval',
        dualControlRequestId: reqId,
      };
      dbState.ahspRecipes = [created, ...dbState.ahspRecipes];
      saveDb(dbState);
      const changes: AuditChangeDetail[] = [
        {
          field: 'Resep AHSP Baru (Draft)',
          after: `Satuan ${created.outputUnit} · ${created.components.length} komponen · Overhead ${created.overheadPercent}%`,
        },
      ];
      const dcReq = dualControlStore.enqueue({
        id: reqId,
        module: 'ahsp',
        actionType: 'create',
        targetId: created.id,
        targetLabel: `${created.code} — ${created.name}`,
        maker: user,
        afterPayload: created,
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan analisa AHSP baru (Maker · Pending Approval)',
        targetName: `${created.code} — ${created.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Analisa AHSP baru disimpan sebagai draft (Pending Approval) dan masuk ke antrean Persetujuan Dual Control.',
        recipe: created,
        request: dcReq,
      });
    },
  );

  app.put(
    '/api/ahsp/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang dapat mengedit master analisa AHSP. Akun Estimator hanya memiliki akses Inquiry & Approval.'),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const idx = dbState.ahspRecipes.findIndex((a) => a.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Resep AHSP tidak ditemukan' });
        return;
      }
      const existing = dbState.ahspRecipes[idx];
      let validated: Omit<AhspRecipe, 'id'>;
      try {
        validated = validateAhspInput({ ...existing, ...(req.body as Partial<AhspRecipe>) });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Pembaruan analisa AHSP tidak valid.' });
        return;
      }

      if (existing.approvalStatus === 'pending_approval') {
        const updatedDraft: AhspRecipe = {
          ...validated,
          id,
          approvalStatus: 'pending_approval',
          dualControlRequestId: existing.dualControlRequestId,
        };
        dbState.ahspRecipes[idx] = updatedDraft;
        saveDb(dbState);
        const pendingReq = dualControlStore.findPendingByTarget('ahsp', id);
        const updatedReq = pendingReq
          ? dualControlStore.updatePendingPayload({
              id: pendingReq.id,
              targetLabel: `${updatedDraft.code} — ${updatedDraft.name}`,
              afterPayload: updatedDraft,
              changesSummary: diffAhspChanges(existing, updatedDraft),
            })
          : undefined;
        res.status(202).json({
          pendingApproval: true,
          message: 'Perubahan draft AHSP disimpan dan tetap menunggu persetujuan Checker.',
          recipe: updatedDraft,
          request: updatedReq,
        });
        return;
      }

      const stagedCandidate: AhspRecipe = {
        ...validated,
        id,
        approvalStatus: 'approved',
      };
      const changes = diffAhspChanges(existing, stagedCandidate);
      const dcReq = dualControlStore.enqueue({
        module: 'ahsp',
        actionType: 'update',
        targetId: id,
        targetLabel: `${stagedCandidate.code} — ${stagedCandidate.name}`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: stagedCandidate,
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan perubahan analisa AHSP (Maker · Pending Approval)',
        targetName: `${existing.code} — ${existing.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Perubahan analisa AHSP diajukan ke antrean Dual Control (Pending Approval). Master aktif tetap terlindungi sampai disetujui Checker.',
        recipe: existing,
        request: dcReq,
      });
    },
  );

  app.delete(
    '/api/ahsp/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus analisa AHSP.'),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const target = dbState.ahspRecipes.find((a) => a.id === id);
      if (!target) {
        res.status(404).json({ error: 'Resep AHSP tidak ditemukan.' });
        return;
      }
      if (target.approvalStatus === 'pending_approval') {
        dbState.ahspRecipes = dbState.ahspRecipes.filter((a) => a.id !== id);
        saveDb(dbState);
        dualControlStore.cancelPendingByTarget('ahsp', id);
        res.json({ deleted: id });
        return;
      }
      const changes: AuditChangeDetail[] = [
        {
          field: 'Ajukan Hapus Resep AHSP',
          before: `${target.code} — ${target.name}`,
          after: 'Menunggu Persetujuan Penghapusan',
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'ahsp',
        actionType: 'delete',
        targetId: id,
        targetLabel: `${target.code} — ${target.name}`,
        maker: user,
        beforeSnapshot: target,
        afterPayload: { id },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan penghapusan analisa AHSP (Maker · Pending Approval)',
        targetName: `${target.code} — ${target.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Permintaan penghapusan AHSP diajukan ke antrean Dual Control (Pending Approval).',
        deleted: null,
        request: dcReq,
      });
    },
  );

  // PROJECTS & RAB (DUAL CONTROL MAKER-CHECKER FOR RAB CREATION/NOMINAL CHANGES)
  app.post(
    '/api/projects',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang membuat proyek RAB baru.'),
    (req, res) => {
      const user = getReqUser(req);
      let validated: Omit<RabProject, 'id' | 'updatedAt'>;
      try {
        validated = validateProjectInput((req.body || {}) as Partial<RabProject>);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data proyek baru tidak valid.' });
        return;
      }
      const today = new Date().toISOString().slice(0, 10);
      const reqId = nextDualControlId();
      const created: RabProject = {
        ...validated,
        estimatorApproval: undefined,
        documents: [],
        id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: today,
        approvalStatus: 'pending_approval',
        dualControlRequestId: reqId,
      };
      dbState.projects = [created, ...dbState.projects];
      saveDb(dbState);
      const changes: AuditChangeDetail[] = [
        {
          field: 'Proyek RAB Baru (Draft)',
          after: `Sektor ${created.sector} · Klien ${created.client || '-'} · ${created.divisions.length} divisi (Menunggu Approval)`,
        },
      ];
      const dcReq = dualControlStore.enqueue({
        id: reqId,
        module: 'rab_project',
        actionType: 'create',
        targetId: created.id,
        targetLabel: `${created.code} — ${created.name}`,
        maker: user,
        afterPayload: created,
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan proyek RAB baru (Maker · Pending Approval)',
        targetName: `${created.code} — ${created.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Proyek RAB baru disimpan sebagai draft (Pending Approval) dan diisolasi dari portofolio berjalan hingga disetujui Checker.',
        project: created,
        request: dcReq,
      });
    },
  );

  app.put(
    '/api/projects/:id',
    requireRole(
      ['Administrator', 'Project Manager'],
      'Akun Estimator hanya memiliki hak akses Inquiry dan Approval, tidak dapat mengubah struktur atau item proyek.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const idx = dbState.projects.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Proyek tidak ditemukan' });
        return;
      }
      const existing = dbState.projects[idx];
      const patch = (req.body || {}) as Partial<RabProject>;

      if (user.role === 'Project Manager') {
        if (!isApprovedRecord(existing)) {
          res.status(403).json({
            error: 'Proyek draft belum disetujui pada Dual Control (Approval Queue) sehingga progres lapangan belum dapat dicatat.',
          });
          return;
        }
        // Project Manager can only update PM execution fields (status, S-curve, PIC contacts, division schedule, actualCost, physicalProgress)
        // Reject attempts to alter RAB contract structure, WBS pricing, or master charter
        const forbiddenStructuralChange =
          (patch.code !== undefined && patch.code !== existing.code) ||
          (patch.name !== undefined && patch.name !== existing.name) ||
          (patch.sector !== undefined && patch.sector !== existing.sector) ||
          (patch.client !== undefined && patch.client !== existing.client) ||
          (patch.location !== undefined && patch.location !== existing.location) ||
          (patch.regionalIndex !== undefined && Number(patch.regionalIndex) !== existing.regionalIndex) ||
          (patch.taxPercent !== undefined && Number(patch.taxPercent) !== existing.taxPercent) ||
          (patch.defaultOverheadPercent !== undefined &&
            Number(patch.defaultOverheadPercent) !== existing.defaultOverheadPercent);

        if (forbiddenStructuralChange) {
          res.status(403).json({
            error:
              'Akses ditolak: Project Manager tidak berwenang mengubah struktur kontrak, indeks regional (IKW), atau tarif pajak RAB.',
          });
          return;
        }

        let nextDivisions = existing.divisions;
        if (Array.isArray(patch.divisions)) {
          if (patch.divisions.length !== existing.divisions.length) {
            res.status(403).json({
              error:
                'Akses ditolak: Project Manager tidak berwenang menambah atau menghapus divisi WBS RAB.',
            });
            return;
          }
          const mappedDivisions = [];
          for (const curDiv of existing.divisions) {
            const pDiv = patch.divisions.find((d) => d.id === curDiv.id);
            if (!pDiv) {
              res.status(403).json({
                error:
                  'Akses ditolak: Project Manager tidak berwenang mengubah struktur ID divisi WBS.',
              });
              return;
            }
            if (pDiv.code !== curDiv.code || pDiv.name !== curDiv.name) {
              res.status(403).json({
                error:
                  'Akses ditolak: Project Manager tidak berwenang mengubah kode atau nama divisi WBS RAB.',
              });
              return;
            }
            if (!Array.isArray(pDiv.items) || pDiv.items.length !== curDiv.items.length) {
              res.status(403).json({
                error:
                  'Akses ditolak: Project Manager tidak berwenang menambah atau menghapus item pekerjaan RAB.',
              });
              return;
            }
            const mergedItems = [];
            for (const curItem of curDiv.items) {
              const pItem = pDiv.items.find((it) => it.id === curItem.id);
              if (!pItem) {
                res.status(403).json({
                  error:
                    'Akses ditolak: Project Manager tidak berwenang mengubah struktur item pekerjaan RAB.',
                });
                return;
              }
              const pricingChanged =
                pItem.code !== curItem.code ||
                pItem.description !== curItem.description ||
                pItem.unit !== curItem.unit ||
                Number(pItem.volume) !== curItem.volume ||
                pItem.sourceType !== curItem.sourceType ||
                (pItem.sourceId || '') !== (curItem.sourceId || '') ||
                (pItem.customUnitPrice ?? undefined) !== (curItem.customUnitPrice ?? undefined) ||
                Number(pItem.overheadPercent) !== curItem.overheadPercent;
              if (pricingChanged) {
                res.status(403).json({
                  error:
                    'Akses ditolak: Project Manager hanya dapat memperbarui progres fisik dan realisasi biaya aktual, bukan harga/volume master RAB.',
                });
                return;
              }
              mergedItems.push({
                ...curItem,
                physicalProgress: pItem.physicalProgress,
                actualCost: pItem.actualCost,
                notes: pItem.notes ?? curItem.notes,
              });
            }
            mappedDivisions.push({
              ...curDiv,
              terminLabel: pDiv.terminLabel ?? curDiv.terminLabel,
              estimatedDays: pDiv.estimatedDays ?? curDiv.estimatedDays,
              plannedStartDate: pDiv.plannedStartDate ?? curDiv.plannedStartDate,
              plannedEndDate: pDiv.plannedEndDate ?? curDiv.plannedEndDate,
              projectPicName: pDiv.projectPicName ?? curDiv.projectPicName,
              fieldPicName: pDiv.fieldPicName ?? curDiv.fieldPicName,
              officePhone: pDiv.officePhone ?? curDiv.officePhone,
              mobilePhone: pDiv.mobilePhone ?? curDiv.mobilePhone,
              officeAddress: pDiv.officeAddress ?? curDiv.officeAddress,
              items: mergedItems,
            });
          }
          nextDivisions = mappedDivisions;
        }

        const effectivePmPayload: Partial<RabProject> = {
          ...existing,
          status: patch.status ?? existing.status,
          projectPicName: patch.projectPicName ?? existing.projectPicName,
          fieldPicName: patch.fieldPicName ?? existing.fieldPicName,
          officePhone: patch.officePhone ?? existing.officePhone,
          mobilePhone: patch.mobilePhone ?? existing.mobilePhone,
          officeAddress: patch.officeAddress ?? existing.officeAddress,
          sCurve: Array.isArray(patch.sCurve) ? patch.sCurve : existing.sCurve,
          divisions: nextDivisions,
          estimatorApproval: existing.estimatorApproval,
          documents: existing.documents,
        };

        let validatedPm: Omit<RabProject, 'id' | 'updatedAt'>;
        try {
          validatedPm = validateProjectInput(effectivePmPayload);
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Data proyek tidak valid.' });
          return;
        }

        const today = new Date().toISOString().slice(0, 10);
        const updatedPm: RabProject = {
          ...validatedPm,
          id,
          updatedAt: today,
          approvalStatus: existing.approvalStatus,
          dualControlRequestId: existing.dualControlRequestId,
        };
        dbState.projects[idx] = updatedPm;
        saveDb(dbState);
        auditStore.record({
          user,
          req,
          category: 'project_rab',
          action: 'Pembaruan progres & kontrol eksekusi Project Management',
          targetName: `${updatedPm.code} — ${updatedPm.name}`,
          changes: diffProjectChanges(existing, updatedPm),
        });
        res.json(updatedPm);
        return;
      }

      // Administrator: validate and apply Dual Control (Maker-Checker)
      const effectiveAdminPayload: Partial<RabProject> = {
        ...existing,
        ...patch,
        estimatorApproval: existing.estimatorApproval,
        documents: existing.documents,
      };
      let validatedAdmin: Omit<RabProject, 'id' | 'updatedAt'>;
      try {
        validatedAdmin = validateProjectInput(effectiveAdminPayload);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data proyek tidak valid.' });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      if (existing.approvalStatus === 'pending_approval') {
        const updatedDraft: RabProject = {
          ...validatedAdmin,
          id,
          updatedAt: today,
          approvalStatus: 'pending_approval',
          dualControlRequestId: existing.dualControlRequestId,
        };
        dbState.projects[idx] = updatedDraft;
        saveDb(dbState);
        const pendingReq = dualControlStore.findPendingByTarget('rab_project', id);
        const updatedReq = pendingReq
          ? dualControlStore.updatePendingPayload({
              id: pendingReq.id,
              targetLabel: `${updatedDraft.code} — ${updatedDraft.name}`,
              afterPayload: updatedDraft,
              changesSummary: diffProjectChanges(existing, updatedDraft),
            })
          : undefined;
        res.status(202).json({
          pendingApproval: true,
          message: 'Perubahan draft proyek RAB disimpan dan tetap menunggu persetujuan Checker.',
          project: updatedDraft,
          request: updatedReq,
        });
        return;
      }

      const stagedCandidate: RabProject = {
        ...validatedAdmin,
        id,
        updatedAt: today,
        approvalStatus: 'approved',
      };
      const changes = diffProjectChanges(existing, stagedCandidate);
      const dcReq = dualControlStore.enqueue({
        module: 'rab_project',
        actionType: 'update',
        targetId: id,
        targetLabel: `${stagedCandidate.code} — ${stagedCandidate.name}`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: stagedCandidate,
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan perubahan nominal/struktur RAB & Proyek (Maker · Pending Approval)',
        targetName: `${existing.code} — ${existing.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Perubahan RAB & proyek diajukan ke antrean Dual Control (Pending Approval). Anggaran & Kurva-S aktif tidak berubah sebelum disetujui Checker.',
        project: existing,
        request: dcReq,
      });
    },
  );

  app.post('/api/projects/:id/approve', (req, res) => {
    const user = getReqUser(req);
    if (user.role !== 'Estimator' && user.role !== 'Administrator') {
      res.status(403).json({
        error: 'Hanya akun Estimator atau Administrator yang berwenang melakukan Approve Final RAB.',
      });
      return;
    }

    const { id } = req.params;
    const idx = dbState.projects.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }

    const existing = dbState.projects[idx];
    const {
      decision,
      note,
      compiledTotal,
      itemCount,
      divisionCount,
      finalizeStatus,
    } = req.body as {
      decision?: 'approved' | 'revision_requested';
      note?: string;
      compiledTotal?: number;
      itemCount?: number;
      divisionCount?: number;
      finalizeStatus?: ProjectStatus;
    };

    const resolvedDecision = decision === 'revision_requested' ? 'revision_requested' : 'approved';
    const actualItemCount = existing.divisions.reduce((acc, d) => acc + d.items.length, 0);

    if (
      resolvedDecision === 'approved' &&
      (existing.divisions.length === 0 || actualItemCount === 0)
    ) {
      res.status(400).json({
        error: 'Proyek belum dapat di-approve karena belum memiliki divisi WBS atau item pekerjaan RAB.',
      });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const allowedFinalizeStatuses: ProjectStatus[] = ['Review', 'Berjalan', 'Selesai'];
    const nextStatus: ProjectStatus =
      resolvedDecision === 'approved' &&
      finalizeStatus &&
      allowedFinalizeStatuses.includes(finalizeStatus)
        ? finalizeStatus
        : resolvedDecision === 'revision_requested' && existing.status === 'Selesai'
          ? 'Review'
          : existing.status;

    const updated: RabProject = {
      ...existing,
      status: nextStatus,
      updatedAt: today,
      estimatorApproval: {
        status: resolvedDecision,
        approvedByUserId: user.id,
        approvedByUsername: user.username,
        approvedByName: user.fullName,
        approvedByRole: user.role,
        approvedAt: nowIso,
        compiledTotal: typeof compiledTotal === 'number' ? compiledTotal : undefined,
        itemCount: typeof itemCount === 'number' ? itemCount : actualItemCount,
        divisionCount: typeof divisionCount === 'number' ? divisionCount : existing.divisions.length,
        note: note?.trim() || undefined,
      },
    };

    dbState.projects[idx] = updated;
    saveDb(dbState);

    const prevApprovalLabel =
      existing.estimatorApproval?.status === 'approved'
        ? 'Disetujui Estimator'
        : existing.estimatorApproval?.status === 'revision_requested'
          ? 'Perlu Revisi'
          : 'Menunggu Approve';
    const nextApprovalLabel =
      resolvedDecision === 'approved' ? 'Disetujui Final (Approved)' : 'Dikembalikan untuk Revisi';

    const changes = [
      {
        field: 'Status Persetujuan Estimator',
        before: prevApprovalLabel,
        after: nextApprovalLabel,
      },
      {
        field: 'Disahkan Oleh',
        after: `${user.fullName} (@${user.username} · ${user.role})`,
      },
    ];
    if (typeof compiledTotal === 'number' && compiledTotal > 0) {
      changes.push({
        field: 'Nilai Kontrak Terkompilasi',
        after: `Rp ${Math.round(compiledTotal).toLocaleString('id-ID')} (${actualItemCount} item)`,
      });
    }
    if (existing.status !== nextStatus) {
      changes.push({
        field: 'Status Tahapan Proyek',
        before: existing.status,
        after: nextStatus,
      });
    }
    if (note?.trim()) {
      changes.push({
        field: 'Catatan Finalisasi',
        after: note.trim(),
      });
    }

    auditStore.record({
      user,
      req,
      category: 'project_rab',
      action:
        resolvedDecision === 'approved'
          ? `Approve Final RAB (${user.role})`
          : `Minta Revisi RAB (${user.role})`,
      targetName: `${updated.code} — ${updated.name}`,
      changes,
    });

    res.json(updated);
  });

  app.delete(
    '/api/projects/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus proyek RAB.'),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const target = dbState.projects.find((p) => p.id === id);
      if (!target) {
        res.status(404).json({ error: 'Proyek tidak ditemukan.' });
        return;
      }
      if (target.approvalStatus === 'pending_approval') {
        dbState.projects = dbState.projects.filter((p) => p.id !== id);
        saveDb(dbState);
        dualControlStore.cancelPendingByTarget('rab_project', id);
        res.json({ deleted: id });
        return;
      }
      const approvedCount = dbState.projects.filter(isApprovedRecord).length;
      if (approvedCount <= 1 && isApprovedRecord(target)) {
        res.status(400).json({ error: 'Minimal satu proyek aktif tervalidasi harus dipertahankan.' });
        return;
      }
      const changes: AuditChangeDetail[] = [
        {
          field: 'Ajukan Hapus Proyek RAB',
          before: `${target.code} — ${target.name}`,
          after: 'Menunggu Persetujuan Penghapusan',
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'rab_project',
        actionType: 'delete',
        targetId: id,
        targetLabel: `${target.code} — ${target.name}`,
        maker: user,
        beforeSnapshot: target,
        afterPayload: { id },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan penghapusan proyek RAB (Maker · Pending Approval)',
        targetName: `${target.code} — ${target.name}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Permintaan penghapusan proyek RAB diajukan ke antrean Dual Control (Pending Approval).',
        deleted: null,
        request: dcReq,
      });
    },
  );

  const ALLOWED_DOC_EXTENSIONS = new Set([
    '.pdf',
    '.xlsx',
    '.xls',
    '.csv',
    '.doc',
    '.docx',
    '.dwg',
    '.dxf',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.zip',
    '.txt',
  ]);
  const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

  // PROJECT SOFTCOPY DOCUMENTS (ATTACHMENT, INTEGRITY CHECKSUM & SECURE COMPILE CONTROL)
  app.post(
    '/api/projects/:id/documents',
    requireRole(
      ['Administrator', 'Project Manager'],
      'Akun Estimator hanya memiliki hak akses Inquiry dan Verifikasi/Approval dokumen, tidak dapat mengunggah input dokumen baru.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const idx = dbState.projects.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Proyek tidak ditemukan.' });
        return;
      }

    const {
      title,
      category,
      version,
      notes,
      fileName,
      mimeType,
      base64Content,
      autoVerify,
      divisionId,
      creditTime,
      creditLocation,
      creditAmount,
      identityHolderName,
      identityHolderRole,
    } = req.body as {
      title?: string;
      category?: DocumentCategory;
      version?: string;
      notes?: string;
      fileName?: string;
      mimeType?: string;
      base64Content?: string;
      autoVerify?: boolean;
      divisionId?: string;
      creditTime?: string;
      creditLocation?: string;
      creditAmount?: number;
      identityHolderName?: string;
      identityHolderRole?: string;
    };

    if (!fileName || !base64Content) {
      res.status(400).json({ error: 'Berkas softcopy wajib dipilih untuk diunggah.' });
      return;
    }

    const ext = path.extname(fileName).toLowerCase();
    if (!ALLOWED_DOC_EXTENSIONS.has(ext)) {
      res.status(400).json({
        error: `Format file ${ext || '(tanpa ekstensi)'} tidak diizinkan. Gunakan PDF, Excel, Word, CSV, CAD, Gambar, atau ZIP.`,
      });
      return;
    }

    const cleanBase64 = base64Content.includes(',')
      ? base64Content.split(',').slice(1).join(',')
      : base64Content;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_DOC_BYTES) {
      res.status(400).json({
        error: 'Ukuran berkas tidak valid atau melebihi batas maksimum 10 MB.',
      });
      return;
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const safeOrigName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const docId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const storedFileName = `${docId}_${safeOrigName}`;
    const attachDir = getAttachmentsDir(id);
    let destPath: string;
    try {
      destPath = resolveConfinedPath(attachDir, storedFileName);
    } catch {
      res.status(400).json({ error: 'Nama file lampiran tidak valid.' });
      return;
    }
    fs.writeFileSync(destPath, buffer);

    const allowedCategories: DocumentCategory[] = [
      'rab_softcopy',
      'kontrak_spk',
      'persetujuan_anggaran',
      'bukti_pengkreditan',
      'gambar_teknis',
      'kurva_s_jadwal',
      'bast_berita_acara',
      'dokumen_identitas',
      'dokumen_pendukung',
    ];
    const resolvedCategory: DocumentCategory =
      category && allowedCategories.includes(category) ? category : 'dokumen_pendukung';

    const canAutoVerify =
      Boolean(autoVerify) && (user.role === 'Estimator' || user.role === 'Administrator');
    const nowIso = new Date().toISOString();

    const existing = dbState.projects[idx];
    const matchedDivision = divisionId
      ? existing.divisions.find((d) => d.id === divisionId)
      : undefined;

    const cleanCreditTime = creditTime?.trim() || undefined;
    const cleanCreditLocation = creditLocation?.trim() || undefined;
    const cleanCreditAmount =
      typeof creditAmount === 'number' && Number.isFinite(creditAmount) && creditAmount > 0
        ? creditAmount
        : undefined;
    const cleanIdentityHolderName = identityHolderName?.trim() || undefined;
    const cleanIdentityHolderRole = identityHolderRole?.trim() || undefined;

    const newDoc: ProjectDocument = {
      id: docId,
      title: (title || '').trim() || safeOrigName,
      category: resolvedCategory,
      fileName: path.basename(fileName),
      mimeType: mimeType || 'application/octet-stream',
      sizeBytes: buffer.length,
      version: (version || '').trim() || 'v1.0',
      sha256,
      securityStatus: canAutoVerify ? 'verified_compiled' : 'draft',
      uploadedByUserId: user.id,
      uploadedByUsername: user.username,
      uploadedByName: user.fullName,
      uploadedByRole: user.role,
      uploadedAt: nowIso,
      ...(canAutoVerify
        ? {
            verifiedByUsername: user.username,
            verifiedByName: user.fullName,
            verifiedAt: nowIso,
          }
        : {}),
      ...(matchedDivision
        ? {
            divisionId: matchedDivision.id,
            divisionCode: matchedDivision.code,
            divisionName: matchedDivision.name,
          }
        : {}),
      ...(cleanCreditTime ? { creditTime: cleanCreditTime } : {}),
      ...(cleanCreditLocation ? { creditLocation: cleanCreditLocation } : {}),
      ...(cleanCreditAmount !== undefined ? { creditAmount: cleanCreditAmount } : {}),
      ...(cleanIdentityHolderName ? { identityHolderName: cleanIdentityHolderName } : {}),
      ...(cleanIdentityHolderRole ? { identityHolderRole: cleanIdentityHolderRole } : {}),
      notes: notes?.trim() || undefined,
      storedFileName,
    };

    const updated: RabProject = {
      ...existing,
      updatedAt: nowIso.slice(0, 10),
      documents: [newDoc, ...(existing.documents || [])],
    };
    dbState.projects[idx] = updated;
    saveDb(dbState);

    const auditChanges = [
      {
        field: 'Lampiran Softcopy',
        after: `${newDoc.fileName} (${newDoc.version}) · ${Math.max(1, Math.round(newDoc.sizeBytes / 1024))} KB`,
      },
      {
        field: 'SHA-256 Checksum',
        after: sha256.slice(0, 20) + '...',
      },
      {
        field: 'Status Kontrol',
        after: canAutoVerify ? 'Terverifikasi & Compile' : 'Draft',
      },
    ];
    if (matchedDivision) {
      auditChanges.push({
        field: 'Divisi WBS Terkait',
        after: `${matchedDivision.code} — ${matchedDivision.name}`,
      });
    }
    if (cleanIdentityHolderName || cleanIdentityHolderRole) {
      auditChanges.push({
        field: 'Pemilik Dokumen Identitas',
        after: [cleanIdentityHolderName, cleanIdentityHolderRole].filter(Boolean).join(' · '),
      });
    }
    if (cleanCreditTime) {
      auditChanges.push({
        field: 'Waktu Pengkreditan',
        after: cleanCreditTime,
      });
    }
    if (cleanCreditLocation) {
      auditChanges.push({
        field: 'Lokasi Pengkreditan',
        after: cleanCreditLocation,
      });
    }
    if (cleanCreditAmount !== undefined) {
      auditChanges.push({
        field: 'Nominal Pengkreditan',
        after: `Rp ${Math.round(cleanCreditAmount).toLocaleString('id-ID')}`,
      });
    }

    auditStore.record({
      user,
      req,
      category: 'project_rab',
      action: matchedDivision
        ? resolvedCategory === 'dokumen_identitas'
          ? `Mengunggah dokumen identitas divisi (${matchedDivision.code})`
          : `Mengunggah softcopy divisi (${matchedDivision.code})`
        : resolvedCategory === 'dokumen_identitas'
          ? 'Mengunggah dokumen identitas proyek'
          : resolvedCategory === 'bukti_pengkreditan' || resolvedCategory === 'persetujuan_anggaran'
            ? `Mengunggah dokumen kontrol keuangan (${resolvedCategory})`
            : 'Mengunggah softcopy dokumen proyek',
      targetName: `${updated.code} — ${newDoc.title}`,
      changes: auditChanges,
    });

    res.status(201).json({ document: newDoc, project: updated });
    },
  );

  app.patch('/api/projects/:id/documents/:docId/control', (req, res) => {
    const user = getReqUser(req);
    const { id, docId } = req.params;
    const idx = dbState.projects.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }

    const existing = dbState.projects[idx];
    const docs = existing.documents || [];
    const docIdx = docs.findIndex((d) => d.id === docId);
    if (docIdx === -1) {
      res.status(404).json({ error: 'Dokumen softcopy tidak ditemukan.' });
      return;
    }

    const currentDoc = docs[docIdx];
    const { securityStatus, notes } = req.body as {
      securityStatus?: DocumentSecurityStatus;
      notes?: string;
    };

    if (
      securityStatus !== 'draft' &&
      securityStatus !== 'verified_compiled' &&
      securityStatus !== 'locked'
    ) {
      res.status(400).json({ error: 'Status kontrol dokumen tidak valid.' });
      return;
    }

    if (user.role !== 'Estimator' && user.role !== 'Administrator') {
      res.status(403).json({
        error:
          'Hanya Estimator atau Administrator yang berwenang memverifikasi, mengcompile, atau mengunci dokumen softcopy.',
      });
      return;
    }

    // Verify file presence & SHA-256 integrity on disk before allowing verified/locked state
    let filePath: string;
    try {
      filePath = resolveConfinedPath(getAttachmentsDir(id), currentDoc.storedFileName);
    } catch {
      res.status(400).json({ error: 'Jalur berkas softcopy tidak valid.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Berkas fisik softcopy tidak ditemukan di penyimpanan server.' });
      return;
    }
    const diskHash = crypto
      .createHash('sha256')
      .update(fs.readFileSync(filePath))
      .digest('hex');
    if (diskHash !== currentDoc.sha256) {
      res.status(409).json({
        error:
          'Peringatan Keamanan: Checksum SHA-256 berkas di penyimpanan tidak cocok! Dokumen ditolak untuk verifikasi.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const updatedDoc: ProjectDocument = {
      ...currentDoc,
      securityStatus,
      notes: notes !== undefined ? notes.trim() || undefined : currentDoc.notes,
      verifiedByUsername:
        securityStatus === 'draft' ? undefined : user.username,
      verifiedByName: securityStatus === 'draft' ? undefined : user.fullName,
      verifiedAt: securityStatus === 'draft' ? undefined : nowIso,
    };

    const nextDocs = docs.map((d) => (d.id === docId ? updatedDoc : d));
    const updatedProject: RabProject = {
      ...existing,
      updatedAt: nowIso.slice(0, 10),
      documents: nextDocs,
    };
    dbState.projects[idx] = updatedProject;
    saveDb(dbState);

    const statusLabel = (st: DocumentSecurityStatus) =>
      st === 'locked'
        ? 'Dikunci (Secure Locked)'
        : st === 'verified_compiled'
          ? 'Terverifikasi & Compile'
          : 'Draft';

    auditStore.record({
      user,
      req,
      category: 'project_rab',
      action: `Kontrol keamanan softcopy (${statusLabel(securityStatus)})`,
      targetName: `${updatedProject.code} — ${updatedDoc.title}`,
      changes: [
        {
          field: 'Status Keamanan Dokumen',
          before: statusLabel(currentDoc.securityStatus),
          after: statusLabel(securityStatus),
        },
        {
          field: 'Integritas SHA-256',
          after: `Terverifikasi Cocok (${diskHash.slice(0, 16)}...)`,
        },
      ],
    });

    res.json({ document: updatedDoc, project: updatedProject });
  });

  app.get('/api/projects/:id/documents/:docId/download', (req, res) => {
    const { id, docId } = req.params;
    const project = dbState.projects.find((p) => p.id === id);
    if (!project) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }
    const doc = (project.documents || []).find((d) => d.id === docId);
    if (!doc) {
      res.status(404).json({ error: 'Dokumen softcopy tidak ditemukan.' });
      return;
    }
    let filePath: string;
    try {
      filePath = resolveConfinedPath(getAttachmentsDir(id), doc.storedFileName);
    } catch {
      res.status(400).json({ error: 'Jalur berkas softcopy tidak valid.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Berkas fisik softcopy tidak ditemukan.' });
      return;
    }
    const buffer = fs.readFileSync(filePath);
    const diskHash = crypto.createHash('sha256').update(buffer).digest('hex');
    if (diskHash !== doc.sha256) {
      res.status(409).json({ error: 'Integritas checksum SHA-256 berkas tidak valid.' });
      return;
    }

    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${doc.fileName.replace(/"/g, '')}"`,
    );
    res.setHeader('X-Document-SHA256', doc.sha256);
    res.send(buffer);
  });

  app.delete(
    '/api/projects/:id/documents/:docId',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus lampiran dokumen proyek.'),
    (req, res) => {
      const user = getReqUser(req);
      const { id, docId } = req.params;
      const idx = dbState.projects.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Proyek tidak ditemukan.' });
        return;
      }
      const existing = dbState.projects[idx];
      const docs = existing.documents || [];
      const targetDoc = docs.find((d) => d.id === docId);
      if (!targetDoc) {
        res.status(404).json({ error: 'Dokumen softcopy tidak ditemukan.' });
        return;
      }
      if (targetDoc.securityStatus === 'locked') {
        res.status(403).json({
          error:
            'Dokumen berstatus Secure Locked tidak dapat dihapus. Buka kunci terlebih dahulu oleh Estimator atau Administrator.',
        });
        return;
      }

      try {
        const filePath = resolveConfinedPath(getAttachmentsDir(id), targetDoc.storedFileName);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch {
        // Ignore file unlink issues
      }

    const updatedProject: RabProject = {
      ...existing,
      updatedAt: new Date().toISOString().slice(0, 10),
      documents: docs.filter((d) => d.id !== docId),
    };
    dbState.projects[idx] = updatedProject;
    saveDb(dbState);

    auditStore.record({
      user,
      req,
      category: 'project_rab',
      action: 'Menghapus softcopy dokumen proyek',
      targetName: `${updatedProject.code} — ${targetDoc.title}`,
      changes: [
        {
          field: 'Dokumen Dihapus',
          before: `${targetDoc.fileName} (${targetDoc.version})`,
        },
      ],
    });

    res.json({ deleted: docId, project: updatedProject });
    },
  );

  // CONVERTER / IMPORT DOKUMEN EXCEL & WORD KE TEMPLATE RAB
  app.get(
    '/api/import/sample-excel',
    requireRole(['Administrator', 'Estimator'], 'Modul import & template RAB tidak tersedia untuk akun Project Manager.'),
    (_req, res) => {
      try {
        const buffer = buildSampleExcelBuffer();
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="TEMPLATE_IMPORT_RAB.xlsx"',
        );
        res.send(buffer);
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal membuat template Excel contoh.',
        });
      }
    },
  );

  app.post(
    '/api/import/parse-document',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengimpor dokumen ke template RAB.'),
    async (req, res) => {
    const user = getReqUser(req);
    const { fileName, base64Content, sheetName } = (req.body || {}) as {
      fileName?: string;
      base64Content?: string;
      sheetName?: string;
    };

    const cleanName = (fileName || '').trim();
    if (!cleanName || !base64Content) {
      res.status(400).json({ error: 'Nama file dan isi berkas wajib dikirim.' });
      return;
    }

    const ext = path.extname(cleanName).toLowerCase();
    if (ext === '.doc') {
      res.status(400).json({
        error:
          'Format Word lama (.doc) belum didukung secara langsung. Silakan buka di Microsoft Word lalu Save As ke format .docx atau .xlsx terlebih dahulu.',
      });
      return;
    }

    const supportedExts = new Set(['.xlsx', '.xls', '.csv', '.ods', '.docx']);
    if (!supportedExts.has(ext)) {
      res.status(400).json({
        error:
          'Format berkas tidak didukung. Gunakan Excel (.xlsx, .xls, .csv, .ods) atau Word (.docx).',
      });
      return;
    }

    const cleanBase64 = base64Content.includes(',')
      ? base64Content.split(',')[1] || ''
      : base64Content;

    const buffer = Buffer.from(cleanBase64, 'base64');
    if (!buffer.length) {
      res.status(400).json({ error: 'Berkas kosong atau gagal didekodekan.' });
      return;
    }
    if (buffer.length > 12 * 1024 * 1024) {
      res.status(400).json({ error: 'Ukuran berkas maksimal 12 MB.' });
      return;
    }

    try {
      const parsed = await parseDocumentToRab({
        buffer,
        fileName: cleanName,
        sheetName: sheetName?.trim() || undefined,
      });

      const totalItems = parsed.divisions.reduce((acc, d) => acc + d.items.length, 0);
      auditStore.record({
        user,
        req,
        category: 'project_rab',
        action: `Konversi dokumen ${parsed.fileType === 'excel' ? 'Excel' : 'Word'} ke template RAB`,
        targetName: cleanName,
        changes: [
          {
            field: 'Hasil Ekstraksi',
            after: `${parsed.divisions.length} divisi WBS · ${totalItems} item pekerjaan`,
          },
        ],
      });

      res.json(parsed);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal membaca dan mengonversi dokumen. Pastikan format tabel valid.',
      });
    }
    },
  );

  // PEMBUKUAN & KEUANGAN PERUSAHAAN (MODAL AWAL, PEMASUKAN, PENGELUARAN, BUKTI)
  app.get(
    '/api/accounting',
    requireRole(['Administrator', 'Estimator'], 'Modul Pembukuan & Keuangan tidak tersedia untuk akun Project Manager.'),
    (_req, res) => {
      res.json(accountingStore.getState());
    },
  );

  app.put(
    '/api/accounting/company',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengubah nama entitas perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const { companyName } = (req.body || {}) as { companyName?: string };
      try {
        const cleanName = validateCompanyNameInput(companyName);
        const updated = accountingStore.updateCompanyName(cleanName);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Mengubah nama entitas perusahaan pembukuan',
          targetName: updated.companyName,
          changes: [{ field: 'Nama Perusahaan', after: updated.companyName }],
        });
        res.json(updated);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui.' });
      }
    },
  );

  // Modal Awal Perusahaan (Khusus Administrator — Dual Control Maker-Checker)
  app.post(
    '/api/accounting/capitals',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menambah atau mengubah Modal Awal perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const validated = validateInitialCapitalInput((req.body || {}) as Record<string, unknown>);
        const reqId = nextDualControlId();
        const { entry, state } = accountingStore.addCapital({
          ...validated,
          approvalStatus: 'pending_approval',
          dualControlRequestId: reqId,
        });
        const loanLedgerState = loanLedger.recalculateWithAccounting(state);
        const changes: AuditChangeDetail[] = [
          { field: 'Nominal Modal (Draft)', after: `${fmtRp(entry.amount)} (${entry.sourceType})` },
        ];
        const dcReq = dualControlStore.enqueue({
          id: reqId,
          module: 'accounting_capital',
          actionType: 'create',
          targetId: entry.id,
          targetLabel: `${entry.referenceNo} — ${entry.contributorName}`,
          maker: user,
          afterPayload: entry,
          changesSummary: changes,
        });
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action: 'Mengajukan pencatatan modal awal (Maker · Pending Approval)',
          targetName: `${entry.referenceNo} — ${entry.contributorName}`,
          dualControlRequestId: dcReq.id,
          makerUsername: user.username,
          makerFullName: user.fullName,
          makerSubmittedAt: dcReq.createdAt,
          changes,
        });
        res.status(202).json({
          pendingApproval: true,
          message: 'Setoran modal awal disimpan sebagai draft (Pending Approval) dan belum memengaruhi neraca sebelum disetujui Checker.',
          entry,
          state,
          loanLedgerState,
          request: dcReq,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah modal awal.' });
      }
    },
  );

  app.put(
    '/api/accounting/capitals/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengubah Modal Awal perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = accountingStore.getState().initialCapitals.find((c) => c.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data modal awal tidak ditemukan.' });
        return;
      }
      try {
        const validated = validateInitialCapitalInput({
          ...existing,
          ...((req.body || {}) as Record<string, unknown>),
        });
        if (existing.approvalStatus === 'pending_approval') {
          const { entry, state } = accountingStore.updateCapital(req.params.id, {
            ...validated,
            approvalStatus: 'pending_approval',
          });
          const loanLedgerState = loanLedger.recalculateWithAccounting(state);
          const pendingReq = dualControlStore.findPendingByTarget('accounting_capital', existing.id);
          const updatedReq = pendingReq
            ? dualControlStore.updatePendingPayload({
                id: pendingReq.id,
                targetLabel: `${entry.referenceNo} — ${entry.contributorName}`,
                afterPayload: entry,
                changesSummary: diffCapitalChanges(existing, entry),
              })
            : undefined;
          res.status(202).json({
            pendingApproval: true,
            message: 'Perubahan draft modal awal disimpan dan tetap menunggu persetujuan Checker.',
            entry,
            state,
            loanLedgerState,
            request: updatedReq,
          });
          return;
        }
        const stagedCandidate: InitialCapitalEntry = {
          ...existing,
          ...validated,
          approvalStatus: 'approved',
        };
        const changes = diffCapitalChanges(existing, stagedCandidate);
        const dcReq = dualControlStore.enqueue({
          module: 'accounting_capital',
          actionType: 'update',
          targetId: existing.id,
          targetLabel: `${stagedCandidate.referenceNo} — ${stagedCandidate.contributorName}`,
          maker: user,
          beforeSnapshot: existing,
          afterPayload: stagedCandidate,
          changesSummary: changes,
        });
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action: 'Mengajukan pembaruan modal awal (Maker · Pending Approval)',
          targetName: `${existing.referenceNo} — ${existing.contributorName}`,
          dualControlRequestId: dcReq.id,
          makerUsername: user.username,
          makerFullName: user.fullName,
          makerSubmittedAt: dcReq.createdAt,
          changes,
        });
        res.status(202).json({
          pendingApproval: true,
          message: 'Perubahan modal awal diajukan ke antrean Dual Control (Pending Approval).',
          entry: existing,
          state: accountingStore.getState(),
          loanLedgerState: loanLedger.getPublicState(),
          request: dcReq,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui modal awal.' });
      }
    },
  );

  app.delete(
    '/api/accounting/capitals/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus Modal Awal perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = accountingStore.getState().initialCapitals.find((c) => c.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data modal awal tidak ditemukan.' });
        return;
      }
      if (existing.approvalStatus === 'pending_approval') {
        const { deleted, state } = accountingStore.deleteCapital(req.params.id);
        const loanLedgerState = loanLedger.recalculateWithAccounting(state);
        dualControlStore.cancelPendingByTarget('accounting_capital', req.params.id);
        res.json({ deleted: deleted.id, state, loanLedgerState });
        return;
      }
      const changes: AuditChangeDetail[] = [
        {
          field: 'Ajukan Hapus Modal Awal',
          before: `${existing.referenceNo} — ${existing.contributorName} (${fmtRp(existing.amount)})`,
          after: 'Menunggu Persetujuan Penghapusan',
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'accounting_capital',
        actionType: 'delete',
        targetId: existing.id,
        targetLabel: `${existing.referenceNo} — ${existing.contributorName}`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: { id: existing.id },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan penghapusan modal awal (Maker · Pending Approval)',
        targetName: `${existing.referenceNo} — ${existing.contributorName}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Permintaan penghapusan modal awal diajukan ke antrean Dual Control (Pending Approval).',
        deleted: null,
        state: accountingStore.getState(),
        loanLedgerState: loanLedger.getPublicState(),
        request: dcReq,
      });
    },
  );

  // Pemasukan Perusahaan (Khusus Administrator — Dual Control Maker-Checker)
  app.post(
    '/api/accounting/incomes',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mencatat pemasukan perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const validated = validateCompanyIncomeInput((req.body || {}) as Record<string, unknown>);
        const reqId = nextDualControlId();
        const { entry, state } = accountingStore.addIncome({
          ...validated,
          approvalStatus: 'pending_approval',
          dualControlRequestId: reqId,
        });
        const loanLedgerState = loanLedger.recalculateWithAccounting(state);
        const changes: AuditChangeDetail[] = [
          {
            field: 'Realisasi Pemasukan (Draft)',
            after: `${fmtRp(entry.realizedAmount)} (${entry.paymentStatus})`,
          },
        ];
        const dcReq = dualControlStore.enqueue({
          id: reqId,
          module: 'accounting_income',
          actionType: 'create',
          targetId: entry.id,
          targetLabel: `${entry.transactionNo} — ${entry.source}`,
          maker: user,
          afterPayload: entry,
          changesSummary: changes,
        });
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action: 'Mengajukan transaksi pemasukan perusahaan (Maker · Pending Approval)',
          targetName: `${entry.transactionNo} — ${entry.source}`,
          dualControlRequestId: dcReq.id,
          makerUsername: user.username,
          makerFullName: user.fullName,
          makerSubmittedAt: dcReq.createdAt,
          changes,
        });
        res.status(202).json({
          pendingApproval: true,
          message: 'Transaksi pemasukan disimpan sebagai draft (Pending Approval) dan diisolasi dari kas berjalan hingga disetujui Checker.',
          entry,
          state,
          loanLedgerState,
          request: dcReq,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data pemasukan tidak valid.' });
      }
    },
  );

  app.put(
    '/api/accounting/incomes/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengubah pemasukan perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = accountingStore.getState().incomes.find((i) => i.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data pemasukan tidak ditemukan.' });
        return;
      }
      try {
        const validated = validateCompanyIncomeInput({
          ...existing,
          ...((req.body || {}) as Record<string, unknown>),
        });
        if (existing.approvalStatus === 'pending_approval') {
          const { entry, state } = accountingStore.updateIncome(req.params.id, {
            ...validated,
            approvalStatus: 'pending_approval',
          });
          const loanLedgerState = loanLedger.recalculateWithAccounting(state);
          const pendingReq = dualControlStore.findPendingByTarget('accounting_income', existing.id);
          const updatedReq = pendingReq
            ? dualControlStore.updatePendingPayload({
                id: pendingReq.id,
                targetLabel: `${entry.transactionNo} — ${entry.source}`,
                afterPayload: entry,
                changesSummary: diffIncomeChanges(existing, entry),
              })
            : undefined;
          res.status(202).json({
            pendingApproval: true,
            message: 'Perubahan draft pemasukan disimpan dan tetap menunggu persetujuan Checker.',
            entry,
            state,
            loanLedgerState,
            request: updatedReq,
          });
          return;
        }
        const stagedCandidate: CompanyIncomeEntry = {
          ...existing,
          ...validated,
          approvalStatus: 'approved',
        };
        const changes = diffIncomeChanges(existing, stagedCandidate);
        const dcReq = dualControlStore.enqueue({
          module: 'accounting_income',
          actionType: 'update',
          targetId: existing.id,
          targetLabel: `${stagedCandidate.transactionNo} — ${stagedCandidate.source}`,
          maker: user,
          beforeSnapshot: existing,
          afterPayload: stagedCandidate,
          changesSummary: changes,
        });
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action: 'Mengajukan pembaruan transaksi pemasukan (Maker · Pending Approval)',
          targetName: `${existing.transactionNo} — ${existing.source}`,
          dualControlRequestId: dcReq.id,
          makerUsername: user.username,
          makerFullName: user.fullName,
          makerSubmittedAt: dcReq.createdAt,
          changes,
        });
        res.status(202).json({
          pendingApproval: true,
          message: 'Perubahan pemasukan diajukan ke antrean Dual Control (Pending Approval).',
          entry: existing,
          state: accountingStore.getState(),
          loanLedgerState: loanLedger.getPublicState(),
          request: dcReq,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui pemasukan.' });
      }
    },
  );

  app.delete(
    '/api/accounting/incomes/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus pemasukan perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = accountingStore.getState().incomes.find((i) => i.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data pemasukan tidak ditemukan.' });
        return;
      }
      if (existing.approvalStatus === 'pending_approval') {
        const { deleted, state } = accountingStore.deleteIncome(req.params.id);
        const loanLedgerState = loanLedger.recalculateWithAccounting(state);
        dualControlStore.cancelPendingByTarget('accounting_income', req.params.id);
        res.json({ deleted: deleted.id, state, loanLedgerState });
        return;
      }
      const changes: AuditChangeDetail[] = [
        {
          field: 'Ajukan Hapus Pemasukan',
          before: `${existing.transactionNo} — ${existing.source} (${fmtRp(existing.realizedAmount)})`,
          after: 'Menunggu Persetujuan Penghapusan',
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'accounting_income',
        actionType: 'delete',
        targetId: existing.id,
        targetLabel: `${existing.transactionNo} — ${existing.source}`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: { id: existing.id },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan penghapusan pemasukan perusahaan (Maker · Pending Approval)',
        targetName: `${existing.transactionNo} — ${existing.source}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Permintaan penghapusan pemasukan diajukan ke antrean Dual Control (Pending Approval).',
        deleted: null,
        state: accountingStore.getState(),
        loanLedgerState: loanLedger.getPublicState(),
        request: dcReq,
      });
    },
  );

  // Pengeluaran Perusahaan (Khusus Administrator — Dual Control Maker-Checker)
  app.post(
    '/api/accounting/expenses',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mencatat pengeluaran perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const body = (req.body || {}) as Record<string, unknown> & {
        proofUpload?: { fileName: string; mimeType: string; base64Content: string };
      };

      let validated;
      try {
        validated = validateCompanyExpenseInput(body as Parameters<typeof validateCompanyExpenseInput>[0]);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data pengeluaran tidak valid.' });
        return;
      }

      let proofFile: ExpenseProofFile | undefined;
      if (body.proofUpload?.fileName && body.proofUpload.base64Content) {
        try {
          proofFile = accountingStore.saveProofFile(body.proofUpload);
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Gagal mengunggah file bukti transaksi.',
          });
          return;
        }
      }

      const reqId = nextDualControlId();
      const { entry, state } = accountingStore.addExpense({
        ...validated,
        proofNote: validated.proofNote || (proofFile ? proofFile.fileName : 'Bukti terlampir'),
        proofFile,
        approvalStatus: 'pending_approval',
        dualControlRequestId: reqId,
      });
      const loanLedgerState = loanLedger.recalculateWithAccounting(state);
      const changes: AuditChangeDetail[] = [
        {
          field: 'Realisasi Pengeluaran (Draft)',
          after: `${fmtRp(entry.realizedAmount)} (${entry.paymentMethod})`,
        },
      ];
      const dcReq = dualControlStore.enqueue({
        id: reqId,
        module: 'accounting_expense',
        actionType: 'create',
        targetId: entry.id,
        targetLabel: `${entry.receiptNo} — ${entry.description}`,
        maker: user,
        afterPayload: entry,
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan transaksi pengeluaran perusahaan (Maker · Pending Approval)',
        targetName: `${entry.receiptNo} — ${entry.description}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Transaksi pengeluaran disimpan sebagai draft (Pending Approval) dan belum memotong saldo kas hingga disetujui Checker.',
        entry,
        state,
        loanLedgerState,
        request: dcReq,
      });
    },
  );

  app.put(
    '/api/accounting/expenses/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengubah pengeluaran perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = accountingStore.getState().expenses.find((e) => e.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown> & {
        proofUpload?: { fileName: string; mimeType: string; base64Content: string };
      };

      let validated;
      try {
        validated = validateCompanyExpenseInput({ ...existing, ...body });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Pembaruan pengeluaran tidak valid.' });
        return;
      }

      let proofFile: ExpenseProofFile | undefined;
      if (body.proofUpload?.fileName && body.proofUpload.base64Content) {
        try {
          proofFile = accountingStore.saveProofFile(body.proofUpload);
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Gagal mengunggah file bukti transaksi.',
          });
          return;
        }
      }

      if (existing.approvalStatus === 'pending_approval') {
        const { entry, state } = accountingStore.updateExpense(req.params.id, {
          ...validated,
          ...(proofFile ? { proofFile } : {}),
          approvalStatus: 'pending_approval',
        });
        const loanLedgerState = loanLedger.recalculateWithAccounting(state);
        const pendingReq = dualControlStore.findPendingByTarget('accounting_expense', existing.id);
        const updatedReq = pendingReq
          ? dualControlStore.updatePendingPayload({
              id: pendingReq.id,
              targetLabel: `${entry.receiptNo} — ${entry.description}`,
              afterPayload: entry,
              changesSummary: diffExpenseChanges(existing, entry),
            })
          : undefined;
        res.status(202).json({
          pendingApproval: true,
          message: 'Perubahan draft pengeluaran disimpan dan tetap menunggu persetujuan Checker.',
          entry,
          state,
          loanLedgerState,
          request: updatedReq,
        });
        return;
      }

      const stagedCandidate: CompanyExpenseEntry = {
        ...existing,
        ...validated,
        ...(proofFile ? { proofFile } : {}),
        approvalStatus: 'approved',
      };
      const changes = diffExpenseChanges(existing, stagedCandidate);
      const dcReq = dualControlStore.enqueue({
        module: 'accounting_expense',
        actionType: 'update',
        targetId: existing.id,
        targetLabel: `${stagedCandidate.receiptNo} — ${stagedCandidate.description}`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: stagedCandidate,
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan pembaruan transaksi pengeluaran (Maker · Pending Approval)',
        targetName: `${existing.receiptNo} — ${existing.description}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Perubahan pengeluaran diajukan ke antrean Dual Control (Pending Approval).',
        entry: existing,
        state: accountingStore.getState(),
        loanLedgerState: loanLedger.getPublicState(),
        request: dcReq,
      });
    },
  );

  app.delete(
    '/api/accounting/expenses/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus pengeluaran perusahaan.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = accountingStore.getState().expenses.find((e) => e.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
        return;
      }
      if (existing.approvalStatus === 'pending_approval') {
        const { deleted, state } = accountingStore.deleteExpense(req.params.id);
        const loanLedgerState = loanLedger.recalculateWithAccounting(state);
        dualControlStore.cancelPendingByTarget('accounting_expense', req.params.id);
        res.json({ deleted: deleted.id, state, loanLedgerState });
        return;
      }
      const changes: AuditChangeDetail[] = [
        {
          field: 'Ajukan Hapus Pengeluaran',
          before: `${existing.receiptNo} — ${existing.description} (${fmtRp(existing.realizedAmount)})`,
          after: 'Menunggu Persetujuan Penghapusan',
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'accounting_expense',
        actionType: 'delete',
        targetId: existing.id,
        targetLabel: `${existing.receiptNo} — ${existing.description}`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: { id: existing.id },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan penghapusan pengeluaran perusahaan (Maker · Pending Approval)',
        targetName: `${existing.receiptNo} — ${existing.description}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Permintaan penghapusan pengeluaran diajukan ke antrean Dual Control (Pending Approval).',
        deleted: null,
        state: accountingStore.getState(),
        loanLedgerState: loanLedger.getPublicState(),
        request: dcReq,
      });
    },
  );

  app.get(
    '/api/accounting/proofs/:storedFileName',
    requireRole(['Administrator', 'Estimator'], 'Akses bukti pembukuan keuangan dibatasi hanya untuk Administrator & Estimator.'),
    (req, res) => {
      const safeName = path.basename(req.params.storedFileName);
    let filePath: string;
    try {
      filePath = resolveConfinedPath(accountingStore.getProofsDir(), safeName);
    } catch {
      res.status(400).json({ error: 'Nama file bukti tidak valid.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Berkas bukti transaksi tidak ditemukan.' });
      return;
    }
    const matched = accountingStore
      .getState()
      .expenses.find((e) => e.proofFile?.storedFileName === safeName);
    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', matched?.proofFile?.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${(matched?.proofFile?.fileName || safeName).replace(/"/g, '')}"`,
    );
    res.sendFile(filePath);
  });

  // MANAJEMEN PINJAMAN INTERNAL (LOAN LEDGER MANDIRI — DUAL CONTROL MAKER-CHECKER)
  app.use('/api/loans', requireAuth);
  app.use('/api/integrations', requireAuth);

  app.post(
    '/api/loans',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menambah fasilitas kredit baru.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const reqId = nextDualControlId();
        const { loan, state } = loanLedger.addLoan(
          req.body,
          accountingStore.getState(),
          user.username,
          {
            approvalStatus: 'pending_approval',
            dualControlRequestId: reqId,
            skipSyncLog: true,
          },
        );
        const changes: AuditChangeDetail[] = [
          { field: 'Plafon Kredit (Draft)', after: fmtRp(loan.plafond) },
          { field: 'Outstanding (Draft)', after: fmtRp(loan.outstanding) },
          { field: 'Suku Bunga', after: `${loan.interest_rate.toFixed(2)}% p.a.` },
        ];
        const dcReq = dualControlStore.enqueue({
          id: reqId,
          module: 'loan_ledger',
          actionType: 'create',
          targetId: loan.id,
          targetLabel: `${loan.bank_name} (${loan.agreement_no})`,
          maker: user,
          afterPayload: loan,
          changesSummary: changes,
        });
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action: 'Mengajukan fasilitas kredit bank baru (Maker · Pending Approval)',
          targetName: `${loan.bank_name} (${loan.agreement_no})`,
          dualControlRequestId: dcReq.id,
          makerUsername: user.username,
          makerFullName: user.fullName,
          makerSubmittedAt: dcReq.createdAt,
          changes,
        });
        res.status(202).json({
          pendingApproval: true,
          message: 'Fasilitas kredit baru disimpan sebagai draft (Pending Approval) dan belum menambah plafon/outstanding hingga disetujui Checker.',
          loan,
          state,
          request: dcReq,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data fasilitas kredit tidak valid.' });
      }
    },
  );

  app.put(
    '/api/loans/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengubah data fasilitas kredit.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = loanLedger.getPublicState().loans.find((l) => l.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data fasilitas kredit tidak ditemukan.' });
        return;
      }
      try {
        if (existing.approvalStatus === 'pending_approval') {
          const { before, loan, state } = loanLedger.updateLoan(
            req.params.id,
            { ...(req.body as object), approvalStatus: 'pending_approval' },
            accountingStore.getState(),
            user.username,
          );
          const pendingReq = dualControlStore.findPendingByTarget('loan_ledger', existing.id);
          const updatedReq = pendingReq
            ? dualControlStore.updatePendingPayload({
                id: pendingReq.id,
                targetLabel: `${loan.bank_name} (${loan.agreement_no})`,
                afterPayload: loan,
                changesSummary: diffLoanChanges(before, loan),
              })
            : undefined;
          res.status(202).json({
            pendingApproval: true,
            message: 'Perubahan draft fasilitas kredit disimpan dan tetap menunggu persetujuan Checker.',
            loan,
            state,
            request: updatedReq,
          });
          return;
        }
        const validated = validateLoanFacilityInput({ ...existing, ...(req.body as object) });
        const stagedCandidate: LoanLedgerFacility = {
          ...validated,
          id: existing.id,
          approvalStatus: 'approved',
        };
        const changes = diffLoanChanges(existing, stagedCandidate);
        const dcReq = dualControlStore.enqueue({
          module: 'loan_ledger',
          actionType: 'update',
          targetId: existing.id,
          targetLabel: `${stagedCandidate.bank_name} (${stagedCandidate.agreement_no})`,
          maker: user,
          beforeSnapshot: existing,
          afterPayload: stagedCandidate,
          changesSummary: changes,
        });
        auditStore.record({
          user,
          req,
          category: 'dual_control',
          action: 'Mengajukan pembaruan fasilitas kredit bank (Maker · Pending Approval)',
          targetName: `${existing.bank_name} (${existing.agreement_no})`,
          dualControlRequestId: dcReq.id,
          makerUsername: user.username,
          makerFullName: user.fullName,
          makerSubmittedAt: dcReq.createdAt,
          changes,
        });
        res.status(202).json({
          pendingApproval: true,
          message: 'Perubahan fasilitas kredit diajukan ke antrean Dual Control (Pending Approval).',
          loan: existing,
          state: loanLedger.getPublicState(),
          request: dcReq,
        });
      } catch (err) {
        const status = err instanceof Error && err.message.includes('tidak ditemukan') ? 404 : 400;
        res.status(status).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui fasilitas kredit.' });
      }
    },
  );

  app.delete(
    '/api/loans/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus fasilitas kredit bank.'),
    (req, res) => {
      const user = getReqUser(req);
      const existing = loanLedger.getPublicState().loans.find((l) => l.id === req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Data fasilitas kredit tidak ditemukan.' });
        return;
      }
      if (existing.approvalStatus === 'pending_approval') {
        const { deleted, state } = loanLedger.deleteLoan(
          req.params.id,
          accountingStore.getState(),
          user.username,
        );
        dualControlStore.cancelPendingByTarget('loan_ledger', req.params.id);
        res.json({ deleted: deleted.id, state });
        return;
      }
      const changes: AuditChangeDetail[] = [
        {
          field: 'Ajukan Hapus Fasilitas Kredit',
          before: `${existing.bank_name} (${existing.agreement_no}) · Outstanding ${fmtRp(existing.outstanding)}`,
          after: 'Menunggu Persetujuan Penghapusan',
        },
      ];
      const dcReq = dualControlStore.enqueue({
        module: 'loan_ledger',
        actionType: 'delete',
        targetId: existing.id,
        targetLabel: `${existing.bank_name} (${existing.agreement_no})`,
        maker: user,
        beforeSnapshot: existing,
        afterPayload: { id: existing.id },
        changesSummary: changes,
      });
      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: 'Mengajukan penghapusan fasilitas kredit (Maker · Pending Approval)',
        targetName: `${existing.bank_name} (${existing.agreement_no})`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes,
      });
      res.status(202).json({
        pendingApproval: true,
        message: 'Permintaan penghapusan fasilitas kredit diajukan ke antrean Dual Control (Pending Approval).',
        deleted: null,
        state: loanLedger.getPublicState(),
        request: dcReq,
      });
    },
  );

  app.get(
    '/api/integrations/loan-ledger',
    requireRole(['Administrator', 'Estimator'], 'Modul Loan Ledger tidak tersedia untuk akun Project Manager.'),
    (_req, res) => {
      const synced = loanLedger.recalculateWithAccounting(accountingStore.getState());
      res.json(synced);
    },
  );

  app.post(
    '/api/integrations/loan-ledger/sync',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menjalankan rekonsiliasi Loan Ledger internal.'),
    (req, res) => {
      const user = getReqUser(req);
      const state = loanLedger.recalculateWithAccounting(accountingStore.getState(), user.username);
      auditStore.record({
        user,
        req,
        category: 'project_rab',
        action: 'Rekonsiliasi internal Loan Ledger & Neraca Kas',
        targetName: 'Modul Internal Loan Ledger',
        changes: state.dashboard
          ? [
              {
                field: 'Total Plafon Kredit',
                after: `Rp ${Math.round(state.dashboard.total_plafond).toLocaleString('id-ID')}`,
              },
              {
                field: 'Outstanding Hutang Bank',
                after: `Rp ${Math.round(state.dashboard.total_outstanding).toLocaleString('id-ID')}`,
              },
              {
                field: 'Saldo Kas Sinkron',
                after: `Rp ${Math.round(state.dashboard.saldo_kas).toLocaleString('id-ID')}`,
              },
            ]
          : [],
      });
      res.json(state);
    },
  );

  app.post(
    '/api/integrations/loan-ledger/push-journal',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mencatat jurnal internal Loan Ledger.'),
    async (req, res) => {
      const user = getReqUser(req);
      const {
        projectId,
        date,
        description,
        amount,
        debitAccountCode,
        creditAccountCode,
        asDraft,
      } = (req.body || {}) as {
        projectId?: string;
        date?: string;
        description?: string;
        amount?: number;
        debitAccountCode?: string;
        creditAccountCode?: string;
        asDraft?: boolean;
      };

      const project = projectId ? dbState.projects.find((p) => p.id === projectId) : undefined;
      try {
        const cleanDesc =
          sanitizeText(description, 250, {
            fieldLabel: 'Keterangan Jurnal Internal',
            rejectAngleBrackets: true,
          }) ||
          (project
            ? `Sinkronisasi RAB ${project.code} — ${project.name}`
            : 'Pencatatan Jurnal Internal Loan Ledger');

        const result = await loanLedger.pushJournalToLoanLedger({
          triggeredBy: user.username,
          projectCode: project?.code,
          projectName: project?.name,
          date: date || new Date().toISOString().slice(0, 10),
          description: cleanDesc,
          amount: Number(amount),
          debitAccountCode: debitAccountCode || '1-1003',
          creditAccountCode: creditAccountCode || '4-1001',
          asDraft: user.role !== 'Administrator' ? true : Boolean(asDraft),
          accountingState: accountingStore.getState(),
        });

        auditStore.record({
          user,
          req,
          category: 'project_rab',
          action: `Catat jurnal internal Loan Ledger (${result.voucherNo})`,
          targetName: project ? `${project.code} — ${project.name}` : 'Buku Besar Pinjaman Internal',
          changes: [
            {
              field: 'Nomor Voucher Internal',
              after: `${result.voucherNo} (${result.status})`,
            },
            {
              field: 'Nominal Jurnal',
              after: `Rp ${Math.round(Number(amount)).toLocaleString('id-ID')}`,
            },
            {
              field: 'Akun Debit → Kredit',
              after: `${debitAccountCode || '1-1003'} → ${creditAccountCode || '4-1001'}`,
            },
          ],
        });

        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal mencatat jurnal internal Loan Ledger.',
        });
      }
    },
  );

  app.post(
    '/api/integrations/loan-ledger/disconnect',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengatur status Loan Ledger.'),
    (_req, res) => {
      const state = loanLedger.recalculateWithAccounting(accountingStore.getState());
      res.json(state);
    },
  );

  app.post(
    '/api/integrations/sync-all',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menjalankan sinkronisasi lintas modul.'),
    (req, res) => {
      const user = getReqUser(req);

      const nextProjects = dbState.projects.map((p) =>
        syncProjectSCurveWithWbs(p, dbState.unitPrices, dbState.ahspRecipes),
      );
      dbState = {
        ...dbState,
        projects: nextProjects,
      };
      saveDb(dbState);

      let llState = loanLedger.recalculateWithAccounting(accountingStore.getState());

      const reconciled = accountingStore.reconcileWithEcosystem({
        projects: dbState.projects,
        unitPrices: dbState.unitPrices,
        ahspRecipes: dbState.ahspRecipes,
        loanLedgerState: llState,
      });

      llState = loanLedger.recalculateWithAccounting(reconciled.state, user.username);

      auditStore.record({
        user,
        req,
        category: 'project_rab',
        action: 'Sinkronisasi Terpadu 4 Modul (Loan Ledger, Keuangan, RAB & PM)',
        targetName: 'Seluruh Ekosistem Data Perusahaan',
        changes: [
          {
            field: 'Liabilitas Pinjaman Bank (Loan Ledger Internal)',
            after: `${reconciled.syncedLoansCount} fasilitas pinjaman aktif disinkronkan eksklusif sebagai kewajiban (terpisah dari ekuitas Modal Awal)`,
          },
          {
            field: 'Proyek RAB ↔ Pembukuan',
            after: `${dbState.projects.length} proyek diselaraskan Kurva-S & ${reconciled.reconciledProjectsCount} penyesuaian biaya proyek`,
          },
        ],
      });

      res.json({
        dbState,
        accountingState: reconciled.state,
        loanLedgerState: llState,
        syncedLoansCount: reconciled.syncedLoansCount,
        reconciledProjectsCount: reconciled.reconciledProjectsCount,
        loanLedgerOnline: true,
      });
    },
  );

  // DATA SECURITY & JSON BACKUP / RESTORE (KHUSUS ADMINISTRATOR)
  app.get(
    '/api/backup/export',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengunduh Backup JSON seluruh database.'),
    (req, res) => {
      const user = getReqUser(req);
      const modules: EcosystemBackupPayload['modules'] = {
        rabDatabase: dbState,
        accounting: accountingStore.getState(),
        loanLedger: loanLedger.getPublicState(),
        auditLogs: auditStore.list(),
        dualControlRequests: dualControlStore.list(),
      };
      const integrityChecksum = crypto
        .createHash('sha256')
        .update(JSON.stringify(modules))
        .digest('hex');

      const backup: EcosystemBackupPayload = {
        format: 'rancangrab-ecosystem-backup',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        exportedBy: {
          username: user.username,
          fullName: user.fullName,
          role: user.role,
        },
        integrityChecksum,
        modules,
      };

      auditStore.record({
        user,
        req,
        category: 'account',
        action: 'Ekspor Backup JSON Lintas Modul',
        targetName: `Backup Ekosistem (${dbState.projects.length} proyek)`,
        changes: [
          {
            field: 'Cakupan Backup',
            after: `${dbState.projects.length} proyek · ${dbState.unitPrices.length} harga satuan · ${dbState.ahspRecipes.length} AHSP · ${modules.accounting.initialCapitals.length + modules.accounting.incomes.length + modules.accounting.expenses.length} transaksi keuangan`,
          },
          {
            field: 'SHA-256 Checksum',
            after: integrityChecksum.slice(0, 24) + '...',
          },
        ],
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="BACKUP_ECOSYSTEM_${dateTag}.json"`,
      );
      res.send(JSON.stringify(backup, null, 2));
    },
  );

  app.post(
    '/api/backup/restore',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang memulihkan database dari file Backup JSON.'),
    (req, res) => {
      const user = getReqUser(req);
      const payload = (req.body || {}) as Partial<EcosystemBackupPayload>;

      if (payload.format !== 'rancangrab-ecosystem-backup' || payload.schemaVersion !== 1 || !payload.modules) {
        res.status(400).json({
          error: 'Format file backup JSON tidak dikenali. Gunakan file hasil Export Backup resmi sistem ini.',
        });
        return;
      }

      if (typeof payload.integrityChecksum !== 'string' || !/^[a-f0-9]{64}$/i.test(payload.integrityChecksum)) {
        res.status(400).json({
          error: 'Checksum integritas SHA-256 tidak ditemukan atau tidak valid pada file backup.',
        });
        return;
      }

      const expectedDigest = crypto
        .createHash('sha256')
        .update(JSON.stringify(payload.modules))
        .digest();
      const providedDigest = Buffer.from(payload.integrityChecksum, 'hex');
      if (
        expectedDigest.length !== providedDigest.length ||
        !crypto.timingSafeEqual(expectedDigest, providedDigest)
      ) {
        res.status(400).json({
          error:
            'Peringatan Keamanan: Checksum integritas file backup tidak cocok. File mungkin rusak atau telah diubah secara manual.',
        });
        return;
      }

      let restoredDb: RabDatabaseState;
      let restoredAccounting;
      try {
        restoredDb = validateRestoredDatabaseState(payload.modules.rabDatabase);
        restoredAccounting = validateRestoredAccountingState(payload.modules.accounting);
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? `Validasi isi backup gagal: ${err.message}`
              : 'Isi file backup mengandung data yang tidak valid.',
        });
        return;
      }

      // Sync Kurva-S every restored approved project so WBS & S-Curve remain mathematically aligned
      const syncedProjects = restoredDb.projects.map((p) =>
        isApprovedRecord(p) ? syncProjectSCurveWithWbs(p, restoredDb.unitPrices, restoredDb.ahspRecipes) : p,
      );
      dbState = {
        unitPrices: restoredDb.unitPrices,
        ahspRecipes: restoredDb.ahspRecipes,
        projects: syncedProjects,
      };
      saveDb(dbState);

      if (Array.isArray(payload.modules.dualControlRequests)) {
        dualControlStore.restoreRequests(payload.modules.dualControlRequests);
      }

      let restoredLoanLedger = loanLedger.restorePublicState(
        payload.modules.loanLedger,
        restoredAccounting,
      );
      accountingStore.restoreState(restoredAccounting);

      // Run full cross-module reconciliation so Selisih RAB <-> Pembukuan <-> Loan Ledger remains Rp 0
      const reconciled = accountingStore.reconcileWithEcosystem({
        projects: dbState.projects,
        unitPrices: dbState.unitPrices,
        ahspRecipes: dbState.ahspRecipes,
        loanLedgerState: restoredLoanLedger,
      });
      restoredLoanLedger = loanLedger.recalculateWithAccounting(reconciled.state);

      const result: BackupRestoreResult = {
        restoredAt: new Date().toISOString(),
        projectsCount: dbState.projects.length,
        unitPricesCount: dbState.unitPrices.length,
        ahspRecipesCount: dbState.ahspRecipes.length,
        capitalsCount: reconciled.state.initialCapitals.length,
        incomesCount: reconciled.state.incomes.length,
        expensesCount: reconciled.state.expenses.length,
        loanFacilitiesCount: restoredLoanLedger.loans.length,
        reconciledProjectsCount: reconciled.reconciledProjectsCount,
        dbState,
        accountingState: reconciled.state,
        loanLedgerState: restoredLoanLedger,
      };

      auditStore.record({
        user,
        req,
        category: 'account',
        action: 'Restore Database Lintas Modul dari Backup JSON',
        targetName: `Pemulihan Backup (${payload.exportedAt?.slice(0, 10) || 'Snapshot'})`,
        changes: [
          {
            field: 'Data Dipulihkan',
            after: `${result.projectsCount} proyek · ${result.unitPricesCount} harga satuan · ${result.ahspRecipesCount} AHSP · ${result.capitalsCount} modal · ${result.incomesCount} pemasukan · ${result.expensesCount} pengeluaran · ${result.loanFacilitiesCount} fasilitas kredit`,
          },
          {
            field: 'Rekonsiliasi Lintas Modul',
            after: `Tersinkron Rp 0 selisih (${result.reconciledProjectsCount} penyesuaian otomatis)`,
          },
        ],
      });

      res.json(result);
    },
  );

  // KONSOLIDASI MIGRASI MULTI-FORMAT (JSON / CSV / EXCEL) + REKONSILIASI OTOMATIS RP 0 (KHUSUS ADMINISTRATOR)
  app.get(
    '/api/migration/template',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengunduh template migrasi konsolidasi.'),
    (req, res) => {
      const rawFmt = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'xlsx';
      const format: 'xlsx' | 'csv' | 'json' =
        rawFmt === 'csv' || rawFmt === 'json' ? rawFmt : 'xlsx';
      try {
        const tpl = buildMigrationTemplate(format);
        res.setHeader('Content-Type', tpl.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${tpl.fileName}"`);
        res.send(tpl.data);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Gagal membuat template migrasi.',
        });
      }
    },
  );

  app.post(
    '/api/migration/import',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menjalankan migrasi & konsolidasi data ke RancangRAB Enterprise.'),
    (req, res) => {
      const user = getReqUser(req);
      const body = (req.body || {}) as {
        fileName?: string;
        base64Content?: string;
        jsonText?: string;
        datasetType?: MigrationDatasetType;
        importMode?: MigrationImportMode;
        dryRun?: boolean;
      };

      const cleanFileName = (body.fileName || (body.jsonText ? 'migration-bundle.json' : '')).trim();
      if (!cleanFileName) {
        res.status(400).json({ error: 'Nama file atau konten migrasi wajib dikirim.' });
        return;
      }

      const ext = path.extname(cleanFileName).toLowerCase();
      const supportedExts = new Set(['.json', '.csv', '.xlsx', '.xls']);
      if (!supportedExts.has(ext)) {
        res.status(400).json({
          error: 'Format berkas migrasi harus berupa JSON (.json), CSV (.csv), atau Excel (.xlsx / .xls).',
        });
        return;
      }

      const datasetType: MigrationDatasetType =
        body.datasetType === 'coa' ||
        body.datasetType === 'loans' ||
        body.datasetType === 'journals' ||
        body.datasetType === 'rab_projects'
          ? body.datasetType
          : 'auto';
      const importMode: MigrationImportMode = body.importMode === 'replace' ? 'replace' : 'merge';
      const dryRun = Boolean(body.dryRun);

      let buffer: Buffer | undefined;
      if (typeof body.base64Content === 'string' && body.base64Content.trim()) {
        const cleanB64 = body.base64Content.includes(',')
          ? body.base64Content.split(',')[1] || ''
          : body.base64Content;
        buffer = Buffer.from(cleanB64, 'base64');
        if (!buffer.length) {
          res.status(400).json({ error: 'Berkas migrasi kosong atau gagal didekodekan.' });
          return;
        }
        if (buffer.length > 12 * 1024 * 1024) {
          res.status(400).json({ error: 'Ukuran berkas migrasi maksimal 12 MB.' });
          return;
        }
      } else if (typeof body.jsonText === 'string' && body.jsonText.trim()) {
        if (Buffer.byteLength(body.jsonText, 'utf-8') > 12 * 1024 * 1024) {
          res.status(400).json({ error: 'Ukuran payload JSON migrasi maksimal 12 MB.' });
          return;
        }
      } else {
        res.status(400).json({ error: 'Isi berkas atau JSON migrasi wajib dikirim.' });
        return;
      }

      try {
        const bundle = parseMigrationPayload({
          fileName: cleanFileName,
          buffer,
          rawText: body.jsonText,
          datasetType,
        });

        const totalImportedRows =
          bundle.accounts.length +
          bundle.loans.length +
          bundle.journals.length +
          bundle.projects.length +
          bundle.initialCapitals.length +
          bundle.incomes.length +
          bundle.expenses.length;

        if (totalImportedRows === 0) {
          throw new Error(
            'Tidak ada baris data valid (CoA, Loan Ledger, Jurnal Umum, atau Portofolio RAB) yang ditemukan di berkas ini.',
          );
        }

        if (dryRun) {
          const preview = previewDryRunMigration({
            existingDb: dbState,
            existingAccounting: accountingStore.getState(),
            existingLoanLedger: loanLedger.getPublicState(),
            bundle,
            mode: importMode,
            triggeredBy: user.username,
          });
          res.json(preview);
          return;
        }

        // Atomic commit: 1) Portofolio RAB, 2) Pembukuan, 3) CoA/Loan/Jurnal, 4) Rekonsiliasi Rp 0
        if (bundle.projects.length > 0) {
          dbState = buildConsolidatedProjects({
            existingDb: dbState,
            importedProjects: bundle.projects,
            mode: importMode,
          });
          saveDb(dbState);
        }

        const nextAccounting = accountingStore.applyConsolidatedMigration({
          companyName: bundle.companyName,
          initialCapitals: bundle.initialCapitals,
          incomes: bundle.incomes,
          expenses: bundle.expenses,
          mode: importMode,
        });

        let nextLoanLedger = loanLedger.applyConsolidatedMigration({
          accounts: bundle.accounts,
          loans: bundle.loans,
          journals: bundle.journals,
          mode: importMode,
          accountingState: nextAccounting,
          triggeredBy: user.username,
        });

        // Two-way cross-module reconciliation for guaranteed Rp 0 discrepancy
        const reconciled = accountingStore.reconcileWithEcosystem({
          projects: dbState.projects,
          unitPrices: dbState.unitPrices,
          ahspRecipes: dbState.ahspRecipes,
          loanLedgerState: nextLoanLedger,
        });
        nextLoanLedger = loanLedger.recalculateWithAccounting(reconciled.state);

        const reconciliation = buildMigrationReconciliationReport({
          dbState,
          accountingState: reconciled.state,
          loanLedgerState: nextLoanLedger,
        });

        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: `Migrasi & Konsolidasi Multi-Format (${bundle.detectedFormat.toUpperCase()} · ${importMode.toUpperCase()})`,
          targetName: cleanFileName,
          changes: [
            {
              field: 'Data Terkonsolidasi',
              after: `${bundle.accounts.length} CoA · ${bundle.loans.length} Loan · ${bundle.journals.length} Jurnal · ${bundle.projects.length} Proyek RAB`,
            },
            {
              field: 'Validasi Rekonsiliasi Otomatis',
              after: `Selisih Kas Rp ${reconciliation.cashGap} · Selisih Liabilitas CoA Rp ${reconciliation.loanLiabilityGap} · Selisih RAB Rp ${reconciliation.rabExpenseGap}`,
            },
          ],
        });

        res.json({
          importedAt: new Date().toISOString(),
          dryRun: false,
          detectedFormat: bundle.detectedFormat,
          importMode,
          counts: {
            coaImported: bundle.accounts.length,
            loansImported: bundle.loans.length,
            journalsImported: bundle.journals.length,
            projectsImported: bundle.projects.length,
            capitalsImported: bundle.initialCapitals.length,
            incomesImported: bundle.incomes.length,
            expensesImported: bundle.expenses.length,
          },
          warnings: bundle.warnings,
          reconciliation,
          dbState,
          accountingState: reconciled.state,
          loanLedgerState: nextLoanLedger,
        });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal memproses migrasi multi-format.',
        });
      }
    },
  );

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Project Management server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
