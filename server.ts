import 'dotenv/config';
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
import { HrStore } from './server/hr.ts';
import { LoanLedgerConnector } from './server/loanLedger.ts';
import { PipelineStore } from './server/pipeline.ts';
import {
  buildConsolidatedProjects,
  buildMigrationReconciliationReport,
  buildMigrationTemplate,
  parseMigrationPayload,
  previewDryRunMigration,
} from './server/migration.ts';
import { createSeedDatabase } from './server/seedData.ts';
import { getAttachmentsDir, getDataFilePath, safeAtomicWrite } from './server/storage.ts';
import {
  enableSupabaseAutoPersist,
  getSupabaseSyncStatus,
  hydrateStoresFromSupabase,
  pullStoresFromSupabase,
  pushAllStoresToSupabase,
} from './server/supabaseSync.ts';
import {
  applyTargetProgressToProjectWbs,
  computeProjectSummary,
  isApprovedRecord,
  syncProjectSCurveWithWbs,
} from './src/utils/calculations.ts';
import { buildRabRevisionSnapshot } from './src/utils/rabVersioning.ts';
import {
  sanitizeText,
  validateAhspInput,
  validateCompanyExpenseInput,
  validateCompanyIncomeInput,
  validateCompanyNameInput,
  validateHrEmployeeInput,
  validateHrPayrollRunInput,
  validateInitialCapitalInput,
  validateLoanFacilityInput,
  validatePipelineDealInput,
  validateProjectInput,
  validateRestoredAccountingState,
  validateRestoredDatabaseState,
  validateStrictNumber,
  validateUnitPriceInput,
} from './src/utils/validation.ts';
import type {
  AccountingPeriodType,
  ActivityNotificationItem,
  ActivityOutcome,
  AhspRecipe,
  AuditChangeDetail,
  AuditLogEntry,
  AuthUser,
  BackupRestoreResult,
  CapitalSourceType,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  DailyFieldLogEntry,
  DocumentCategory,
  DocumentSecurityStatus,
  DualControlModule,
  DualControlRequest,
  DualControlSupportingDocument,
  EcosystemBackupPayload,
  ExpenseCategory,
  ExpensePaymentMethod,
  ExpenseProofFile,
  GeneralJournalLine,
  HrEmployee,
  HrPayrollRun,
  IncomePaymentStatus,
  InitialCapitalEntry,
  LoanLedgerFacility,
  MigrationDatasetType,
  MigrationImportMode,
  PipelineAttachment,
  PipelineDeal,
  PipelineStage,
  ProjectDocument,
  ProjectStatus,
  RabDatabaseState,
  RabProject,
  RabRevisionSource,
  ResourceCategory,
  UnitPriceItem,
  UserRole,
} from './src/types/rab.ts';

const DUAL_CONTROL_MODULE_LABELS: Record<DualControlModule, string> = {
  pipeline_won: 'Pipeline Bisnis · Konversi Won (SPK)',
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
  if ((prev.vendorName || '') !== (next.vendorName || '')) changes.push({ field: 'Vendor / Rekanan', before: prev.vendorName || '-', after: next.vendorName || '-' });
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
  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  // Hydrate persistent stores (users, sessions, RAB/projects, accounting, loans, dual-control, audit logs) from Supabase if configured
  await hydrateStoresFromSupabase();

  // Load initial database, auth store, dual control queue, and audit store into memory backed by atomic disk writes + Supabase sync
  let dbState = ensureDb();
  const authStore = new AuthStore();
  const auditStore = new AuditStore();
  const dualControlStore = new DualControlStore();
  const loanLedger = new LoanLedgerConnector();
  const accountingStore = new AccountingStore();
  const pipelineStore = new PipelineStore();
  const hrStore = new HrStore();
  loanLedger.recalculateWithAccounting(accountingStore.getState());

  // Enable write-through persistence to Supabase and push any unseeded local snapshots
  enableSupabaseAutoPersist();
  if (accountingStore.consumeMigratedOnLoad()) {
    accountingStore.touchSave();
  }
  await pushAllStoresToSupabase({ onlyMissing: true });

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
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      reason?: string;
    };
    const isIdleTimeout = body.reason === 'idle_timeout';
    const user = authStore.getUserForLogout(token);
    if (user) {
      auditStore.record({
        user,
        req,
        category: 'auth',
        action: isIdleTimeout
          ? 'Logout otomatis (Idle Timeout 15 menit)'
          : 'Keluar dari sistem',
        targetName: `Sesi @${user.username}`,
        changes: [
          {
            field: 'Status Sesi',
            before: 'Aktif',
            after: isIdleTimeout
              ? 'Berakhir Otomatis (Tidak Aktif 15 Menit)'
              : 'Logout',
          },
        ],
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
      const allowedTargetRoles: UserRole[] = ['HR', 'Estimator', 'Project Manager'];
      if (!role || !allowedTargetRoles.includes(role)) {
        res.status(400).json({
          error: 'Role target akun baru hanya diperbolehkan HR, Estimator, atau Project Manager.',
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
            note:
              cleanNote && cleanNote.trim().length >= 3
                ? cleanNote.trim()
                : decision === 'approve'
                  ? 'Disetujui pada modul Persetujuan Akun Estimator'
                  : 'Ditolak pada modul Persetujuan Akun Estimator',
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
  app.use('/api/notifications', requireAuth);
  app.use('/api/pipeline', requireAuth);
  app.use('/api/hr', requireAuth);

  // REAL-TIME ACTIVITY NOTIFICATION FEED & SSE STREAM
  const toActivityNotification = (entry: AuditLogEntry): ActivityNotificationItem => {
    const actionLower = entry.action.toLowerCase();
    let outcome: ActivityOutcome = 'info';
    if (
      actionLower.includes('approve') ||
      actionLower.includes('menyetujui') ||
      actionLower.includes('verifikasi') ||
      actionLower.includes('disetujui')
    ) {
      outcome = 'approved';
    } else if (actionLower.includes('reject') || actionLower.includes('menolak') || actionLower.includes('ditolak')) {
      outcome = 'rejected';
    } else if (actionLower.includes('revisi') || actionLower.includes('addendum')) {
      outcome = 'revision';
    } else if (actionLower.includes('pending approval') || actionLower.includes('mengajukan')) {
      outcome = 'submitted';
    }

    const noteChange = entry.changes.find(
      (c) =>
        /catatan|alasan|note|keterangan/i.test(c.field) && (c.after || c.before),
    );
    const firstSummary = entry.changes[0]
      ? `${entry.changes[0].field}${entry.changes[0].after ? `: ${entry.changes[0].after}` : ''}`
      : undefined;

    return {
      id: entry.id,
      timestamp: entry.timestamp,
      category: entry.category,
      action: entry.action,
      targetName: entry.targetName,
      actorUsername: entry.username,
      actorFullName: entry.fullName,
      actorRole: entry.role,
      ...(entry.makerUsername ? { makerUsername: entry.makerUsername } : {}),
      ...(entry.makerFullName ? { makerFullName: entry.makerFullName } : {}),
      ...(entry.checkerUsername ? { checkerUsername: entry.checkerUsername } : {}),
      ...(entry.checkerFullName ? { checkerFullName: entry.checkerFullName } : {}),
      ...(entry.dualControlRequestId ? { dualControlRequestId: entry.dualControlRequestId } : {}),
      outcome,
      ...(noteChange?.after ? { note: noteChange.after } : {}),
      ...(firstSummary ? { summaryDetail: firstSummary } : {}),
    };
  };

  const canUserViewActivity = (user: AuthUser, entry: AuditLogEntry): boolean => {
    if (user.role === 'Administrator') {
      return true;
    }
    if (user.role === 'HR') {
      return entry.category === 'hr';
    }
    if (user.role === 'Estimator') {
      if (entry.category === 'hr' && /Payroll|Gaji|COA/i.test(entry.action)) {
        return false;
      }
      return true;
    }
    if (user.role === 'Project Manager') {
      if (entry.category === 'project_rab') return true;
      if (entry.category === 'pipeline' && /Won|Kontrak|SPK/i.test(entry.action)) return true;
      if (entry.category === 'dual_control' && /Proyek|RAB|Won|SPK/i.test(entry.action)) return true;
      return false;
    }
    return false;
  };

  const activitySseClients = new Set<{ user: AuthUser; res: express.Response }>();
  auditStore.onRecord((entry) => {
    if (activitySseClients.size === 0) return;
    const payload = JSON.stringify(toActivityNotification(entry));
    for (const client of activitySseClients) {
      if (!canUserViewActivity(client.user, entry)) continue;
      try {
        client.res.write(`event: activity\ndata: ${payload}\n\n`);
      } catch {
        // Ignore broken pipe; close handler cleans up
      }
    }
  });

  const appendProjectRevisionSnapshot = (
    project: RabProject,
    params: {
      user: AuthUser;
      reason: string;
      source: RabRevisionSource;
      dualControlRequestId?: string;
    },
  ): { updated: RabProject; snapshot: NonNullable<RabProject['revisions']>[number] } => {
    const existingRevisions = Array.isArray(project.revisions) ? project.revisions : [];
    const nextNumber =
      existingRevisions.reduce((max, r) => Math.max(max, r.revisionNumber), 0) + 1;
    const snapshot = buildRabRevisionSnapshot({
      project,
      unitPrices: dbState.unitPrices,
      ahspRecipes: dbState.ahspRecipes,
      revisionNumber: nextNumber,
      user: params.user,
      reason: params.reason,
      source: params.source,
      dualControlRequestId: params.dualControlRequestId,
    });
    return {
      updated: {
        ...project,
        revisions: [...existingRevisions, snapshot],
      },
      snapshot,
    };
  };

  // GLOBAL DUAL CONTROL QUEUE (MAKER-CHECKER APPROVAL WORKFLOW)
  const enrichDualControlRequest = (reqItem: DualControlRequest): DualControlRequest => {
    const docs: DualControlSupportingDocument[] = [];
    const seenIds = new Set<string>();

    const appendProjectDocs = (projectId: string | undefined, projectDocs: ProjectDocument[] | undefined) => {
      if (!projectId || !Array.isArray(projectDocs)) return;
      for (const d of projectDocs) {
        if (!d?.id || seenIds.has(d.id)) continue;
        seenIds.add(d.id);
        docs.push({
          id: d.id,
          title: d.title || d.fileName,
          fileName: d.fileName,
          mimeType: d.mimeType || 'application/octet-stream',
          sizeBytes: d.sizeBytes,
          category: d.category,
          uploadedAt: d.uploadedAt,
          uploadedBy: d.uploadedByName || d.uploadedByUsername,
          notes: d.notes,
          previewUrl: `/api/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(d.id)}/download?inline=1`,
        });
      }
    };

    if (reqItem.module === 'rab_project') {
      const afterProj = reqItem.afterPayload as Partial<RabProject> | undefined;
      const beforeProj = reqItem.beforeSnapshot as Partial<RabProject> | undefined;
      const projectId = reqItem.targetId || afterProj?.id || beforeProj?.id;
      const liveProj = projectId ? dbState.projects.find((p) => p.id === projectId) : undefined;
      appendProjectDocs(projectId, liveProj?.documents);
      appendProjectDocs(projectId, afterProj?.documents);
      appendProjectDocs(projectId, beforeProj?.documents);
    } else if (reqItem.module === 'accounting_expense') {
      const afterExp = reqItem.afterPayload as Partial<CompanyExpenseEntry> | undefined;
      const beforeExp = reqItem.beforeSnapshot as Partial<CompanyExpenseEntry> | undefined;
      const liveExp = reqItem.targetId
        ? accountingStore.getState().expenses.find((e) => e.id === reqItem.targetId)
        : undefined;
      for (const candidate of [afterExp, liveExp, beforeExp]) {
        const pf = candidate?.proofFile;
        if (!pf?.storedFileName) continue;
        const docKey = `proof-${pf.storedFileName}`;
        if (seenIds.has(docKey)) continue;
        seenIds.add(docKey);
        docs.push({
          id: docKey,
          title: candidate?.proofNote || pf.fileName,
          fileName: pf.fileName,
          mimeType: pf.mimeType || 'application/octet-stream',
          sizeBytes: pf.sizeBytes,
          category: 'bukti_pengeluaran',
          uploadedAt: pf.uploadedAt,
          uploadedBy: reqItem.makerFullName || reqItem.makerUsername,
          notes: candidate?.proofNote,
          previewUrl: `/api/accounting/proofs/${encodeURIComponent(pf.storedFileName)}?inline=1`,
        });
      }
      const linkedProjectId = afterExp?.projectId || liveExp?.projectId || beforeExp?.projectId;
      if (linkedProjectId) {
        const linkedProj = dbState.projects.find((p) => p.id === linkedProjectId);
        appendProjectDocs(linkedProjectId, linkedProj?.documents);
      }
    } else if (reqItem.module === 'accounting_income') {
      const afterInc = reqItem.afterPayload as Partial<CompanyIncomeEntry> | undefined;
      const beforeInc = reqItem.beforeSnapshot as Partial<CompanyIncomeEntry> | undefined;
      const linkedProjectId = afterInc?.projectId || beforeInc?.projectId;
      if (linkedProjectId) {
        const linkedProj = dbState.projects.find((p) => p.id === linkedProjectId);
        appendProjectDocs(linkedProjectId, linkedProj?.documents);
      }
    } else if (reqItem.module === 'pipeline_won') {
      const payload = reqItem.afterPayload as
        | {
            dealId?: string;
            spkAttachment?: PipelineAttachment;
            linkedRabProjectId?: string;
          }
        | undefined;
      const dealId = payload?.dealId || reqItem.targetId;
      const liveDeal = dealId ? pipelineStore.getById(dealId) : undefined;
      const spk = payload?.spkAttachment || liveDeal?.spkAttachment;
      if (dealId && spk?.storedFileName) {
        const docKey = `pip-spk-${spk.id}`;
        if (!seenIds.has(docKey)) {
          seenIds.add(docKey);
          docs.push({
            id: docKey,
            title: `SPK / Kontrak — ${spk.fileName}`,
            fileName: spk.fileName,
            mimeType: spk.mimeType || 'application/octet-stream',
            sizeBytes: spk.sizeBytes,
            category: 'kontrak_spk',
            uploadedAt: spk.uploadedAt,
            uploadedBy: spk.uploadedByName || reqItem.makerFullName || reqItem.makerUsername,
            notes: spk.notes,
            previewUrl: `/api/pipeline/${encodeURIComponent(dealId)}/attachments/${encodeURIComponent(spk.storedFileName)}?inline=1`,
          });
        }
      }
      if (dealId && liveDeal?.torAttachments?.length) {
        for (const tor of liveDeal.torAttachments) {
          const torKey = `pip-tor-${tor.id}`;
          if (seenIds.has(torKey)) continue;
          seenIds.add(torKey);
          docs.push({
            id: torKey,
            title: `TOR / Tender — ${tor.fileName}`,
            fileName: tor.fileName,
            mimeType: tor.mimeType || 'application/octet-stream',
            sizeBytes: tor.sizeBytes,
            category: 'dokumen_pendukung',
            uploadedAt: tor.uploadedAt,
            uploadedBy: tor.uploadedByName,
            notes: tor.notes,
            previewUrl: `/api/pipeline/${encodeURIComponent(dealId)}/attachments/${encodeURIComponent(tor.storedFileName)}?inline=1`,
          });
        }
      }
      const linkedProjId = payload?.linkedRabProjectId || liveDeal?.linkedRabProjectId;
      if (linkedProjId) {
        const linkedProj = dbState.projects.find((p) => p.id === linkedProjId);
        appendProjectDocs(linkedProjId, linkedProj?.documents);
      }
    }

    return {
      ...reqItem,
      supportingDocuments: docs,
    };
  };

  app.get(
    '/api/dual-control/requests',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Estimator atau Administrator yang dapat mengakses antrean persetujuan Dual Control.',
    ),
    (_req, res) => {
      const rawRequests = dualControlStore.list();
      const requests = rawRequests.map(enrichDualControlRequest);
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
                dbState.projects = dbState.projects.map((p) => {
                  if (p.id !== pendingReq.targetId) return p;
                  const synced = syncProjectSCurveWithWbs(
                    { ...p, approvalStatus: 'approved', updatedAt: today },
                    dbState.unitPrices,
                    dbState.ahspRecipes,
                  );
                  return appendProjectRevisionSnapshot(synced, {
                    user: checker,
                    reason: cleanNote || 'Baseline RAB disetujui via Dual Control',
                    source: 'baseline',
                    dualControlRequestId: pendingReq.id,
                  }).updated;
                });
              } else if (pendingReq.actionType === 'update') {
                const candidate = pendingReq.afterPayload as RabProject;
                const current = dbState.projects.find((p) => p.id === pendingReq.targetId);
                const synced = syncProjectSCurveWithWbs(
                  {
                    ...candidate,
                    documents: current?.documents ?? candidate.documents,
                    estimatorApproval: current?.estimatorApproval ?? candidate.estimatorApproval,
                    revisions: current?.revisions ?? candidate.revisions,
                    approvalStatus: 'approved',
                    updatedAt: today,
                  },
                  dbState.unitPrices,
                  dbState.ahspRecipes,
                );
                const merged = appendProjectRevisionSnapshot(synced, {
                  user: checker,
                  reason: cleanNote || 'Addendum / Revisi RAB disetujui via Dual Control',
                  source: 'dual_control_approval',
                  dualControlRequestId: pendingReq.id,
                }).updated;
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

          case 'pipeline_won': {
            const wonPayload = pendingReq.afterPayload as {
              dealId: string;
              spkAttachment: PipelineAttachment;
              contractStartDate?: string;
              contractEndDate?: string;
              conversionNote?: string;
            };
            const deal = pipelineStore.getById(wonPayload.dealId);
            if (!deal) {
              res.status(404).json({ error: 'Prospek pipeline yang akan dikonversi tidak ditemukan.' });
              return;
            }

            if (decision === 'approve') {
              const spk = wonPayload.spkAttachment;
              const linkedIdx = deal.linkedRabProjectId
                ? dbState.projects.findIndex((p) => p.id === deal.linkedRabProjectId)
                : -1;

              let targetProjectId =
                linkedIdx >= 0
                  ? dbState.projects[linkedIdx].id
                  : `proj-pip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

              const copySpkToProjectDoc = (projectId: string): ProjectDocument[] => {
                if (!spk?.storedFileName) return [];
                const srcPath = pipelineStore.resolveAttachmentPath(spk.storedFileName);
                if (!fs.existsSync(srcPath)) return [];
                const docId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                const cleanOrig = path.basename(spk.fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
                const destFileName = `${docId}_${cleanOrig}`;
                const destPath = resolveConfinedPath(getAttachmentsDir(projectId), destFileName);
                fs.copyFileSync(srcPath, destPath);
                const nowIso = new Date().toISOString();
                return [
                  {
                    id: docId,
                    title: `SPK / Kontrak ${deal.prospectCode}`,
                    category: 'kontrak_spk',
                    fileName: spk.fileName,
                    mimeType: spk.mimeType || 'application/octet-stream',
                    sizeBytes: spk.sizeBytes,
                    version: 'v1.0',
                    sha256: spk.sha256,
                    securityStatus: 'verified_compiled',
                    uploadedByUserId: pendingReq.makerUserId,
                    uploadedByUsername: pendingReq.makerUsername,
                    uploadedByName: pendingReq.makerFullName,
                    uploadedByRole: pendingReq.makerRole,
                    uploadedAt: spk.uploadedAt || nowIso,
                    verifiedByUsername: checker.username,
                    verifiedByName: checker.fullName,
                    verifiedAt: nowIso,
                    notes: wonPayload.conversionNote || cleanNote,
                    storedFileName: destFileName,
                  },
                ];
              };

              const spkDocs = copySpkToProjectDoc(targetProjectId);
              const defaultEndDt = (() => {
                const base = new Date();
                base.setDate(base.getDate() + 120);
                return base.toISOString().slice(0, 10);
              })();

              let finalProject: RabProject;
              if (linkedIdx >= 0) {
                const prevProj = dbState.projects[linkedIdx];
                const activated = syncProjectSCurveWithWbs(
                  {
                    ...prevProj,
                    client: deal.clientName,
                    sector: deal.sector,
                    location: deal.location || prevProj.location,
                    startDate: wonPayload.contractStartDate || prevProj.startDate || today,
                    endDate:
                      wonPayload.contractEndDate ||
                      (prevProj.endDate >= (wonPayload.contractStartDate || prevProj.startDate || today)
                        ? prevProj.endDate
                        : defaultEndDt),
                    status: 'Berjalan',
                    approvalStatus: 'approved',
                    dualControlRequestId: pendingReq.id,
                    isPipelineDraft: false,
                    pipelineDealId: deal.id,
                    updatedAt: today,
                    documents: [...spkDocs, ...(prevProj.documents || [])],
                    revisions: prevProj.revisions || [],
                  },
                  dbState.unitPrices,
                  dbState.ahspRecipes,
                );
                finalProject = appendProjectRevisionSnapshot(activated, {
                  user: checker,
                  reason:
                    cleanNote ||
                    `Konversi Pipeline Won (${deal.prospectCode}) & Pengesahan Dokumen SPK`,
                  source:
                    (activated.revisions?.length || 0) === 0
                      ? 'baseline'
                      : 'dual_control_approval',
                  dualControlRequestId: pendingReq.id,
                }).updated;
                dbState.projects[linkedIdx] = finalProject;
              } else {
                const startDt = wonPayload.contractStartDate || today;
                const endDt =
                  wonPayload.contractEndDate && wonPayload.contractEndDate >= startDt
                    ? wonPayload.contractEndDate
                    : defaultEndDt;
                const seedDivisions =
                  deal.estimatedValue > 0
                    ? [
                        {
                          id: `div-${Date.now()}-1`,
                          code: 'DIV-01',
                          name: 'Lingkup Kontrak Utama (Hasil Tender)',
                          items: [
                            {
                              id: `item-${Date.now()}-1`,
                              code: 'PIP-BOQ-001',
                              description: deal.projectName,
                              unit: 'ls',
                              volume: 1,
                              sourceType: 'custom' as const,
                              customUnitPrice: Math.round(deal.estimatedValue / 1.11),
                              categoryOverride: 'jasa' as const,
                              overheadPercent: 0,
                              actualCost: 0,
                              physicalProgress: 0,
                              notes: `Konversi langsung dari Prospek ${deal.prospectCode}`,
                            },
                          ],
                        },
                      ]
                    : [];

                const createdProj = syncProjectSCurveWithWbs(
                  {
                    id: targetProjectId,
                    code: `PRJ-${deal.prospectCode.replace(/^PIP-/, '')}`,
                    name: deal.projectName,
                    sector: deal.sector,
                    client: deal.clientName,
                    location: deal.location || 'Indonesia',
                    projectPicName: deal.picName,
                    regionalIndex: 1,
                    taxPercent: 11,
                    defaultOverheadPercent: 10,
                    status: 'Berjalan',
                    startDate: startDt,
                    endDate: endDt,
                    divisions: seedDivisions,
                    sCurve: [
                      { id: `p-${Date.now()}-1`, periodLabel: 'Bulan 1', plannedPercent: 20, earnedPercent: 0, actualCost: 0 },
                      { id: `p-${Date.now()}-2`, periodLabel: 'Bulan 2', plannedPercent: 55, earnedPercent: 0, actualCost: 0 },
                      { id: `p-${Date.now()}-3`, periodLabel: 'Bulan 3', plannedPercent: 85, earnedPercent: 0, actualCost: 0 },
                      { id: `p-${Date.now()}-4`, periodLabel: 'Bulan 4', plannedPercent: 100, earnedPercent: 0, actualCost: 0 },
                    ],
                    updatedAt: today,
                    documents: spkDocs,
                    revisions: [],
                    approvalStatus: 'approved',
                    dualControlRequestId: pendingReq.id,
                    isPipelineDraft: false,
                    pipelineDealId: deal.id,
                  },
                  dbState.unitPrices,
                  dbState.ahspRecipes,
                );
                finalProject = appendProjectRevisionSnapshot(createdProj, {
                  user: checker,
                  reason:
                    cleanNote ||
                    `Baseline Proyek Aktif dari Pipeline Won (${deal.prospectCode}) + SPK`,
                  source: 'baseline',
                  dualControlRequestId: pendingReq.id,
                }).updated;
                dbState.projects = [finalProject, ...dbState.projects];
              }

              saveDb(dbState);
              const reconciled = accountingStore.reconcileWithEcosystem({
                projects: dbState.projects,
                unitPrices: dbState.unitPrices,
                ahspRecipes: dbState.ahspRecipes,
                loanLedgerState: loanLedger.getPublicState(),
              });
              loanLedger.recalculateWithAccounting(reconciled.state);

              pipelineStore.applyWonApprovalDecision(deal.id, {
                decision: 'approve',
                spkAttachment: spk,
                wonConvertedProjectId: finalProject.id,
                linkedRabProjectId: finalProject.id,
                reviewer: checker,
                note: cleanNote,
              });

              auditStore.record({
                user: checker,
                req,
                category: 'pipeline',
                action: `Konversi Pipeline Won & Aktivasi Proyek (${deal.prospectCode})`,
                targetName: `${deal.prospectCode} — ${deal.projectName}`,
                dualControlRequestId: pendingReq.id,
                makerUsername: pendingReq.makerUsername,
                makerFullName: pendingReq.makerFullName,
                makerSubmittedAt: pendingReq.createdAt,
                checkerUsername: checker.username,
                checkerFullName: checker.fullName,
                checkerReviewedAt: new Date().toISOString(),
                changes: [
                  {
                    field: 'Status Pipeline & Kontrak',
                    before: deal.stage,
                    after: `Won · Proyek Aktif ${finalProject.code}`,
                  },
                  {
                    field: 'Dokumen SPK Kontrak',
                    after: spk?.fileName || 'Terlampir',
                  },
                  ...(cleanNote ? [{ field: 'Catatan Checker', after: cleanNote }] : []),
                ],
              });
            } else {
              pipelineStore.deleteAttachmentFile(wonPayload.spkAttachment?.storedFileName);
              pipelineStore.applyWonApprovalDecision(deal.id, {
                decision: 'reject',
                reviewer: checker,
                note: cleanNote,
              });
              auditStore.record({
                user: checker,
                req,
                category: 'pipeline',
                action: `Menolak Konversi Won Pipeline (${deal.prospectCode})`,
                targetName: `${deal.prospectCode} — ${deal.projectName}`,
                dualControlRequestId: pendingReq.id,
                makerUsername: pendingReq.makerUsername,
                makerFullName: pendingReq.makerFullName,
                makerSubmittedAt: pendingReq.createdAt,
                checkerUsername: checker.username,
                checkerFullName: checker.fullName,
                checkerReviewedAt: new Date().toISOString(),
                changes: [
                  {
                    field: 'Status Pengajuan Won',
                    before: 'Pending Approval',
                    after: 'Ditolak (Kembali ke tahap sebelumnya)',
                  },
                  ...(cleanNote ? [{ field: 'Alasan Penolakan', after: cleanNote }] : []),
                ],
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
        request: enrichDualControlRequest(reviewedReq),
        dbState,
        accountingState: accountingStore.getState(),
        loanLedgerState: loanLedger.getPublicState(),
        pipelineDeals: pipelineStore.list(),
      });
    },
  );

  app.get('/api/notifications/activity', (req, res) => {
    const user = getReqUser(req);
    const limitParam = Number(req.query.limit);
    const limit = Number.isFinite(limitParam) ? Math.min(80, Math.max(5, Math.round(limitParam))) : 40;
    const items = auditStore
      .list()
      .filter((entry) => canUserViewActivity(user, entry))
      .slice(0, limit)
      .map(toActivityNotification);
    res.json({ items });
  });

  app.get('/api/notifications/stream', (req, res) => {
    const user = getReqUser(req);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const client = { user, res };
    activitySseClients.add(client);
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, role: user.role })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // Ignore write errors
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      activitySseClients.delete(client);
    });
  });

  app.get(
    '/api/audit-logs',
    requireRole(['Administrator', 'Estimator'], 'Hanya Administrator atau Estimator yang dapat melihat riwayat aktivitas sistem.'),
    (_req, res) => {
      res.json({ logs: auditStore.list() });
    },
  );

  app.get('/api/state', (req, res) => {
    const user = getReqUser(req);
    if (user.role === 'Project Manager') {
      res.json({
        ...dbState,
        projects: dbState.projects.filter((p) => !p.isPipelineDraft && isApprovedRecord(p)),
      });
      return;
    }
    if (user.role === 'HR') {
      res.json({
        unitPrices: [],
        ahspRecipes: [],
        projects: dbState.projects.filter((p) => !p.isPipelineDraft && isApprovedRecord(p)),
      });
      return;
    }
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
      ['Administrator', 'Estimator', 'Project Manager'],
      'Peran akun Anda tidak berwenang mengubah struktur atau item proyek.',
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
      if (user.role === 'Estimator' && !existing.isPipelineDraft) {
        res.status(403).json({
          error:
            'Akun Estimator hanya dapat mengubah Draf RAB Penawaran Pipeline, bukan proyek aktif yang sudah berjalan.',
        });
        return;
      }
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
          revisions: existing.revisions,
          dailyLogs: existing.dailyLogs,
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
        const rawOfflineQueuedAt = req.headers['x-offline-queued-at'];
        const offlineQueuedAt =
          typeof rawOfflineQueuedAt === 'string' && rawOfflineQueuedAt.trim()
            ? sanitizeText(rawOfflineQueuedAt, 40, { rejectAngleBrackets: true })
            : '';
        const pmChanges = diffProjectChanges(existing, updatedPm);
        if (offlineQueuedAt) {
          pmChanges.push({
            field: 'Sinkronisasi Offline-First',
            before: `Direkam offline (${offlineQueuedAt})`,
            after: `Disinkronkan otomatis ke server & Supabase (${new Date().toISOString()})`,
          });
        }
        auditStore.record({
          user,
          req,
          category: 'project_rab',
          action: offlineQueuedAt
            ? 'Pembaruan progres & kontrol eksekusi (Sinkronisasi Offline)'
            : 'Pembaruan progres & kontrol eksekusi Project Management',
          targetName: `${updatedPm.code} — ${updatedPm.name}`,
          changes: pmChanges,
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
        revisions: existing.revisions,
        dailyLogs: existing.dailyLogs,
      };
      let validatedAdmin: Omit<RabProject, 'id' | 'updatedAt'>;
      try {
        validatedAdmin = validateProjectInput(effectiveAdminPayload);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data proyek tidak valid.' });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      if (existing.isPipelineDraft && existing.pipelineDealId) {
        const updatedQuoteDraft: RabProject = syncProjectSCurveWithWbs(
          {
            ...validatedAdmin,
            id,
            updatedAt: today,
            approvalStatus: 'pending_approval',
            dualControlRequestId: existing.dualControlRequestId,
            isPipelineDraft: true,
            pipelineDealId: existing.pipelineDealId,
          },
          dbState.unitPrices,
          dbState.ahspRecipes,
        );
        dbState.projects[idx] = updatedQuoteDraft;
        saveDb(dbState);

        const computed = computeProjectSummary(
          updatedQuoteDraft,
          dbState.unitPrices,
          dbState.ahspRecipes,
          'id',
        );
        const syncedDeal = pipelineStore.syncValueFromRab(
          existing.pipelineDealId,
          computed.grandTotalBudget,
          user,
          updatedQuoteDraft.code,
        );
        auditStore.record({
          user,
          req,
          category: 'pipeline',
          action: 'Memperbarui Draf RAB Penawaran & Sinkronisasi Nilai Pipeline',
          targetName: `${updatedQuoteDraft.code} — ${updatedQuoteDraft.name}`,
          changes: [
            {
              field: 'Estimasi Nilai Penawaran (RAB + PPN)',
              after: fmtRp(computed.grandTotalBudget),
            },
          ],
        });
        res.json({
          project: updatedQuoteDraft,
          pipelineDeal: syncedDeal,
        });
        return;
      }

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
      const rawAdminOfflineQueuedAt = req.headers['x-offline-queued-at'];
      const adminOfflineQueuedAt =
        typeof rawAdminOfflineQueuedAt === 'string' && rawAdminOfflineQueuedAt.trim()
          ? sanitizeText(rawAdminOfflineQueuedAt, 40, { rejectAngleBrackets: true })
          : '';
      const changes = diffProjectChanges(existing, stagedCandidate);
      if (adminOfflineQueuedAt) {
        changes.push({
          field: 'Sinkronisasi Offline-First',
          before: `Direkam offline (${adminOfflineQueuedAt})`,
          after: `Disinkronkan ke server (${new Date().toISOString()})`,
        });
      }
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
        action: adminOfflineQueuedAt
          ? 'Mengajukan perubahan nominal/struktur RAB & Proyek (Sinkronisasi Offline · Maker)'
          : 'Mengajukan perubahan nominal/struktur RAB & Proyek (Maker · Pending Approval)',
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

    const baseUpdated: RabProject = {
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

    const updated =
      resolvedDecision === 'approved'
        ? appendProjectRevisionSnapshot(baseUpdated, {
            user,
            reason: note?.trim() || 'Pengesahan Final Estimator',
            source: 'estimator_approval',
          }).updated
        : baseUpdated;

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

  app.post(
    '/api/projects/:id/revisions',
    requireRole(['Administrator', 'Estimator'], 'Hanya Administrator atau Estimator yang berwenang merekam versi / addendum RAB.'),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const idx = dbState.projects.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Proyek tidak ditemukan.' });
        return;
      }

      const existing = dbState.projects[idx];
      let cleanReason = '';
      try {
        cleanReason = sanitizeText((req.body as { reason?: unknown })?.reason, 300, {
          fieldLabel: 'Alasan Revisi / Addendum RAB',
          rejectAngleBrackets: true,
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Alasan revisi tidak valid.' });
        return;
      }
      if (cleanReason.length < 3) {
        res.status(400).json({ error: 'Tuliskan alasan/keterangan addendum minimal 3 karakter.' });
        return;
      }

      const { updated, snapshot } = appendProjectRevisionSnapshot(existing, {
        user,
        reason: cleanReason,
        source: (existing.revisions?.length || 0) === 0 ? 'baseline' : 'manual_addendum',
      });
      dbState.projects[idx] = updated;
      saveDb(dbState);

      auditStore.record({
        user,
        req,
        category: 'project_rab',
        action: `Merekam Versi Anggaran RAB (${snapshot.revisionCode})`,
        targetName: `${updated.code} — ${updated.name}`,
        changes: [
          {
            field: 'Versi / Addendum RAB',
            after: `${snapshot.revisionCode} · ${fmtRp(snapshot.grandTotalBudget)} (${snapshot.itemCount} item)`,
          },
          {
            field: 'Catatan Addendum',
            after: cleanReason,
          },
        ],
      });

      res.status(201).json({ project: updated, revision: snapshot });
    },
  );

  const ALLOWED_DAILY_PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']);
  const ALLOWED_DAILY_PHOTO_MIMES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
  ]);
  const MAX_DAILY_PHOTO_BYTES = 8 * 1024 * 1024; // 8 MB

  app.post(
    '/api/projects/:id/daily-logs',
    requireRole(
      ['Administrator', 'Project Manager'],
      'Hanya Administrator atau Project Manager / Pengawas Lapangan yang berwenang mengirim laporan harian lapangan.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const idx = dbState.projects.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Proyek tidak ditemukan.' });
        return;
      }

      const existing = dbState.projects[idx];
      if (user.role === 'Project Manager' && (existing.isPipelineDraft || !isApprovedRecord(existing))) {
        res.status(403).json({
          error:
            'Proyek draft belum disetujui pada Dual Control sehingga laporan harian lapangan belum dapat dicatat.',
        });
        return;
      }

      const body = (req.body || {}) as {
        date?: string;
        progressPercent?: number;
        periodId?: string;
        presentEmployeeIds?: unknown;
        totalWorkerPool?: number;
        note?: string;
        photoUpload?: {
          fileName?: string;
          mimeType?: string;
          base64Content?: string;
        } | null;
        offlineMeta?: {
          clientQueueId?: string;
          queuedAt?: string;
        } | null;
      };

      let cleanClientQueueId: string | undefined;
      let cleanOfflineQueuedAt: string | undefined;
      if (body.offlineMeta && typeof body.offlineMeta === 'object') {
        if (typeof body.offlineMeta.clientQueueId === 'string' && body.offlineMeta.clientQueueId.trim()) {
          cleanClientQueueId = sanitizeText(body.offlineMeta.clientQueueId, 100, {
            fieldLabel: 'Offline Queue ID',
            rejectAngleBrackets: true,
          });
        }
        if (typeof body.offlineMeta.queuedAt === 'string' && body.offlineMeta.queuedAt.trim()) {
          cleanOfflineQueuedAt = sanitizeText(body.offlineMeta.queuedAt, 40, {
            fieldLabel: 'Offline Queued Timestamp',
            rejectAngleBrackets: true,
          });
        }
      }

      if (cleanClientQueueId && Array.isArray(existing.dailyLogs)) {
        const duplicate = existing.dailyLogs.find((entry) => entry.clientQueueId === cleanClientQueueId);
        if (duplicate) {
          res.status(200).json({
            project: existing,
            dailyLog: duplicate,
            deduplicated: true,
          });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const rawDate = typeof body.date === 'string' && body.date.trim() ? body.date.trim() : nowIso.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        res.status(400).json({ error: 'Format tanggal laporan harian harus YYYY-MM-DD.' });
        return;
      }

      let validatedProgress: number;
      try {
        validatedProgress = validateStrictNumber(body.progressPercent, {
          label: 'Progres Fisik Kurva-S (%)',
          min: 0,
          max: 100,
          allowZero: true,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Persentase progres fisik harus antara 0% sampai 100%.',
        });
        return;
      }
      const roundedProgress = Math.round(validatedProgress * 10) / 10;

      let cleanNote: string | undefined;
      if (typeof body.note === 'string' && body.note.trim()) {
        try {
          cleanNote = sanitizeText(body.note, 300, {
            fieldLabel: 'Catatan Lapangan',
            rejectAngleBrackets: true,
          });
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Catatan lapangan tidak valid.',
          });
          return;
        }
      }

      // Match present employee IDs strictly against active HR directory records
      const activeEmployees = hrStore
        .listEmployees(user.role)
        .filter((emp) => emp.isActive !== false);
      const activeEmpMap = new Map(activeEmployees.map((emp) => [emp.id, emp]));
      const rawIds = Array.isArray(body.presentEmployeeIds) ? body.presentEmployeeIds : [];
      const seenEmpIds = new Set<string>();
      const presentEmployeeIds: string[] = [];
      const presentEmployeeNames: string[] = [];
      for (const rawEmpId of rawIds.slice(0, 200)) {
        if (typeof rawEmpId !== 'string') continue;
        const cleanEmpId = rawEmpId.trim();
        if (!cleanEmpId || seenEmpIds.has(cleanEmpId)) continue;
        const matchedEmp = activeEmpMap.get(cleanEmpId);
        if (!matchedEmp) continue;
        seenEmpIds.add(cleanEmpId);
        presentEmployeeIds.push(matchedEmp.id);
        presentEmployeeNames.push(matchedEmp.fullName);
      }

      const assignedWorkersCount = activeEmployees.filter((e) =>
        e.assignedProjectIds.includes(existing.id),
      ).length;
      const fallbackPool = assignedWorkersCount > 0 ? assignedWorkersCount : activeEmployees.length;
      const totalWorkerPool =
        typeof body.totalWorkerPool === 'number' &&
        Number.isFinite(body.totalWorkerPool) &&
        body.totalWorkerPool >= presentEmployeeIds.length
          ? Math.round(body.totalWorkerPool)
          : Math.max(presentEmployeeIds.length, fallbackPool);

      // Optional field photo upload (saved safely in confined attachments directory + linked in project.documents)
      let attachedDoc: ProjectDocument | undefined;
      if (body.photoUpload && typeof body.photoUpload === 'object') {
        const { fileName, mimeType, base64Content } = body.photoUpload;
        if (!fileName || !base64Content) {
          res.status(400).json({ error: 'Berkas foto dokumentasi lapangan tidak lengkap.' });
          return;
        }
        const ext = path.extname(fileName).toLowerCase();
        if (!ALLOWED_DAILY_PHOTO_EXTENSIONS.has(ext)) {
          res.status(400).json({
            error: `Format foto ${ext || '(tanpa ekstensi)'} tidak diizinkan. Gunakan JPG, PNG, WEBP, atau HEIC.`,
          });
          return;
        }
        const normalizedMime = (mimeType || '').toLowerCase().trim();
        if (normalizedMime && !ALLOWED_DAILY_PHOTO_MIMES.has(normalizedMime)) {
          res.status(400).json({ error: 'Tipe MIME foto dokumentasi tidak diizinkan.' });
          return;
        }
        const cleanBase64 = base64Content.includes(',')
          ? base64Content.split(',').slice(1).join(',')
          : base64Content;
        const buffer = Buffer.from(cleanBase64, 'base64');
        if (buffer.length === 0 || buffer.length > MAX_DAILY_PHOTO_BYTES) {
          res.status(400).json({
            error: 'Ukuran foto dokumentasi tidak valid atau melebihi batas 8 MB.',
          });
          return;
        }
        const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
        const safeOrigName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
        const docId = `doc-daily-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const storedFileName = `${docId}_${safeOrigName}`;
        let destPath: string;
        try {
          destPath = resolveConfinedPath(getAttachmentsDir(id), storedFileName);
        } catch {
          res.status(400).json({ error: 'Nama file foto dokumentasi tidak valid.' });
          return;
        }
        fs.writeFileSync(destPath, buffer);

        const resolvedMime =
          normalizedMime ||
          (ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg');

        attachedDoc = {
          id: docId,
          title: `Dokumentasi Lapangan (${rawDate})`,
          category: 'kurva_s_jadwal',
          fileName: path.basename(fileName),
          mimeType: resolvedMime,
          sizeBytes: buffer.length,
          version: 'Harian',
          sha256,
          securityStatus: 'draft',
          uploadedByUserId: user.id,
          uploadedByUsername: user.username,
          uploadedByName: user.fullName,
          uploadedByRole: user.role,
          uploadedAt: nowIso,
          notes:
            cleanNote ||
            `Laporan harian ${rawDate} · Progres ${roundedProgress.toFixed(1)}% · Hadir ${presentEmployeeIds.length}/${totalWorkerPool}`,
          storedFileName,
        };
      }

      const progressRes = applyTargetProgressToProjectWbs(
        existing,
        roundedProgress,
        dbState.unitPrices,
        dbState.ahspRecipes,
        typeof body.periodId === 'string' && body.periodId.trim() ? body.periodId.trim() : undefined,
      );

      const dailyLog: DailyFieldLogEntry = {
        id: `dlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: rawDate,
        timestamp: nowIso,
        periodId: progressRes.targetPeriodId,
        periodLabel: progressRes.targetPeriodLabel,
        previousProgressPercent: progressRes.previousProgressPercent,
        reportedProgressPercent: progressRes.appliedProgressPercent,
        presentEmployeeIds,
        presentEmployeeNames,
        attendanceCount: presentEmployeeIds.length,
        totalWorkerPool,
        ...(attachedDoc
          ? {
              photoDocumentId: attachedDoc.id,
              photoFileName: attachedDoc.fileName,
            }
          : {}),
        ...(cleanNote ? { note: cleanNote } : {}),
        submittedByUserId: user.id,
        submittedByUsername: user.username,
        submittedByName: user.fullName,
        submittedByRole: user.role,
        ...(cleanClientQueueId ? { clientQueueId: cleanClientQueueId } : {}),
        ...(cleanOfflineQueuedAt ? { offlineCapturedAt: cleanOfflineQueuedAt } : {}),
        ...(cleanClientQueueId || cleanOfflineQueuedAt ? { syncedFromOffline: true } : {}),
      };

      const nextDocuments = attachedDoc
        ? [attachedDoc, ...(progressRes.updatedProject.documents || [])]
        : progressRes.updatedProject.documents;
      const nextDailyLogs = [dailyLog, ...(progressRes.updatedProject.dailyLogs || [])].slice(0, 120);

      const finalProject: RabProject = {
        ...progressRes.updatedProject,
        updatedAt: nowIso.slice(0, 10),
        ...(nextDocuments ? { documents: nextDocuments } : {}),
        dailyLogs: nextDailyLogs,
      };

      dbState.projects[idx] = finalProject;
      saveDb(dbState);

      const workerSummary =
        presentEmployeeNames.length > 0
          ? `${presentEmployeeIds.length}/${totalWorkerPool} hadir (${presentEmployeeNames.slice(0, 3).join(', ')}${presentEmployeeNames.length > 3 ? `, +${presentEmployeeNames.length - 3}` : ''})`
          : `${presentEmployeeIds.length}/${totalWorkerPool} pekerja hadir`;

      const auditChanges: AuditChangeDetail[] = [
        {
          field: 'Progres Fisik Kurva-S',
          before: `${progressRes.previousProgressPercent.toFixed(1)}%`,
          after: `${progressRes.appliedProgressPercent.toFixed(1)}% (Periode ${progressRes.targetPeriodLabel})`,
        },
        {
          field: 'Kehadiran Pekerja Lapangan',
          after: workerSummary,
        },
        {
          field: 'Tanggal Laporan Harian',
          after: rawDate,
        },
      ];
      if (attachedDoc) {
        auditChanges.push({
          field: 'Dokumentasi Foto Lapangan',
          after: `${attachedDoc.fileName} (SHA-256 ${attachedDoc.sha256.slice(0, 12)}...)`,
        });
      }
      if (cleanNote) {
        auditChanges.push({
          field: 'Catatan Lapangan',
          after: cleanNote,
        });
      }
      if (cleanClientQueueId || cleanOfflineQueuedAt) {
        auditChanges.push({
          field: 'Sinkronisasi Offline-First',
          before: cleanOfflineQueuedAt ? `Direkam offline (${cleanOfflineQueuedAt})` : 'Direkam offline',
          after: `Disinkronkan otomatis ke server & Supabase (${nowIso})`,
        });
      }

      auditStore.record({
        user,
        req,
        category: 'project_rab',
        action: cleanOfflineQueuedAt
          ? `Laporan Harian Cepat Offline (${progressRes.appliedProgressPercent.toFixed(1)}% · ${presentEmployeeIds.length} pekerja hadir)`
          : `Laporan Harian Cepat (${progressRes.appliedProgressPercent.toFixed(1)}% · ${presentEmployeeIds.length} pekerja hadir)`,
        targetName: `${finalProject.code} — ${finalProject.name}`,
        changes: auditChanges,
      });

      res.status(201).json({
        project: finalProject,
        dailyLog,
        ...(attachedDoc ? { document: attachedDoc } : {}),
      });
    },
  );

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
    const user = getReqUser(req);
    const { id, docId } = req.params;
    const project = dbState.projects.find((p) => p.id === id);
    if (!project) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }
    if (user.role === 'Project Manager' && (project.isPipelineDraft || !isApprovedRecord(project))) {
      res.status(403).json({
        error: 'Akses ditolak: Dokumen draf pipeline sebelum Won hanya tersedia untuk Administrator & Estimator.',
      });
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
    const matchedLive = accountingStore
      .getState()
      .expenses.find((e) => e.proofFile?.storedFileName === safeName)?.proofFile;
    let matchedPending: ExpenseProofFile | undefined;
    if (!matchedLive) {
      for (const dc of dualControlStore.list()) {
        if (dc.module !== 'accounting_expense') continue;
        const afterPf = (dc.afterPayload as Partial<CompanyExpenseEntry> | undefined)?.proofFile;
        if (afterPf?.storedFileName === safeName) {
          matchedPending = afterPf;
          break;
        }
        const beforePf = (dc.beforeSnapshot as Partial<CompanyExpenseEntry> | undefined)?.proofFile;
        if (beforePf?.storedFileName === safeName) {
          matchedPending = beforePf;
          break;
        }
      }
    }
    const resolvedProof = matchedLive || matchedPending;
    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', resolvedProof?.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${(resolvedProof?.fileName || safeName).replace(/"/g, '')}"`,
    );
    res.sendFile(filePath);
  });

  // CHART OF ACCOUNTS (COA) & JURNAL UMUM (NON-KAS) + TAGGING PAJAK
  app.post(
    '/api/accounting/coa',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menambah akun COA.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { account, state } = accountingStore.addCoaAccount(req.body);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Menambahkan akun Chart of Accounts (COA)',
          targetName: `${account.code} — ${account.name}`,
          changes: [
            { field: 'Kategori Akun', after: account.category },
            { field: 'Saldo Normal', after: account.normalBalance },
            { field: 'Saldo Awal', after: fmtRp(account.openingBalance) },
          ],
        });
        res.status(201).json({
          account,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data akun COA tidak valid.' });
      }
    },
  );

  app.put(
    '/api/accounting/coa/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mengubah akun COA.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { before, account, state } = accountingStore.updateCoaAccount(req.params.id, req.body);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Memperbarui akun Chart of Accounts (COA)',
          targetName: `${account.code} — ${account.name}`,
          changes: [
            { field: 'Nama Akun', before: before.name, after: account.name },
            { field: 'Saldo Awal', before: fmtRp(before.openingBalance), after: fmtRp(account.openingBalance) },
            { field: 'Status Aktif', before: String(before.isActive), after: String(account.isActive) },
          ],
        });
        res.json({
          account,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui akun COA.' });
      }
    },
  );

  app.delete(
    '/api/accounting/coa/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus akun COA.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { deleted, state } = accountingStore.deleteCoaAccount(req.params.id);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Menghapus akun Chart of Accounts (COA)',
          targetName: `${deleted.code} — ${deleted.name}`,
          changes: [{ field: 'Akun Dihapus', before: `${deleted.code} (${deleted.category})` }],
        });
        res.json({
          deleted,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus akun COA.' });
      }
    },
  );

  app.post(
    '/api/accounting/journals',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mencatat Jurnal Umum.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { journal, state } = accountingStore.addJournalEntry(req.body, user.username);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: `Mencatat Jurnal Umum (${journal.status.toUpperCase()})`,
          targetName: `${journal.journalNo} — ${journal.description}`,
          changes: [
            { field: 'Jenis Jurnal', after: journal.entryType },
            { field: 'Total Debit / Kredit', after: fmtRp(journal.totalDebit) },
            { field: 'Status Posting', after: journal.status },
          ],
        });
        res.status(201).json({
          journal,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Entri Jurnal Umum tidak valid.' });
      }
    },
  );

  app.put(
    '/api/accounting/journals/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang memperbarui Jurnal Umum.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { before, journal, state } = accountingStore.updateJournalEntry(req.params.id, req.body);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Memperbarui entri Jurnal Umum',
          targetName: `${journal.journalNo} — ${journal.description}`,
          changes: [
            { field: 'Status', before: before.status, after: journal.status },
            { field: 'Nominal', before: fmtRp(before.totalDebit), after: fmtRp(journal.totalDebit) },
          ],
        });
        res.json({
          journal,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui Jurnal Umum.' });
      }
    },
  );

  app.delete(
    '/api/accounting/journals/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus Jurnal Umum.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { deleted, state } = accountingStore.deleteJournalEntry(req.params.id);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Menghapus entri Jurnal Umum',
          targetName: `${deleted.journalNo} — ${deleted.description}`,
          changes: [{ field: 'Nominal Jurnal', before: fmtRp(deleted.totalDebit) }],
        });
        res.json({
          deleted,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus Jurnal Umum.' });
      }
    },
  );

  app.patch(
    '/api/accounting/tax-tags',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang memperbarui klasifikasi pajak transaksi.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const body = (req.body || {}) as {
          sourceType?: 'income' | 'expense';
          id?: string;
          vatEnabled?: boolean;
          vatRate?: number;
          pphType?: 'none' | 'pph_4_2' | 'pph_21' | 'pph_23';
          pphRate?: number;
          taxDeductibility?: 'deductible' | 'non_deductible';
          taxInvoiceNo?: string;
        };
        if ((body.sourceType !== 'income' && body.sourceType !== 'expense') || !body.id) {
          throw new Error('Parameter transaksi pajak tidak valid.');
        }
        const { targetLabel, state } = accountingStore.updateTransactionTaxTag({
          sourceType: body.sourceType,
          id: body.id,
          vatEnabled: Boolean(body.vatEnabled),
          vatRate: Number(body.vatRate ?? 11),
          pphType: body.pphType || 'none',
          pphRate: Number(body.pphRate ?? 0),
          taxDeductibility: body.taxDeductibility,
          taxInvoiceNo: body.taxInvoiceNo,
        });
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Memperbarui klasifikasi pajak & deductibility transaksi',
          targetName: targetLabel,
          changes: [
            { field: 'PPN', after: body.vatEnabled ? `Ya (${Number(body.vatRate ?? 11)}%)` : 'Non-PPN' },
            { field: 'PPh', after: `${body.pphType || 'none'} (${Number(body.pphRate ?? 0)}%)` },
            ...(body.taxDeductibility ? [{ field: 'Sifat Fiskal', after: body.taxDeductibility }] : []),
          ],
        });
        res.json({
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui klasifikasi pajak.' });
      }
    },
  );

  // DIREKTORI VENDOR & REKANAN (ADMIN CRUD, ESTIMATOR READ-ONLY)
  app.post(
    '/api/accounting/vendors',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang mendaftarkan vendor atau rekanan baru.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { vendor, state } = accountingStore.addVendor(req.body);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Menambahkan vendor / rekanan baru ke direktori',
          targetName: `${vendor.code} — ${vendor.name}`,
          changes: [
            { field: 'Jenis & Kualifikasi', after: `${vendor.vendorType} (${vendor.qualification})` },
            { field: 'Nilai Kontrak', after: fmtRp(vendor.contractValue) },
          ],
        });
        res.status(201).json({
          vendor,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambahkan data vendor.' });
      }
    },
  );

  app.put(
    '/api/accounting/vendors/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang memperbarui profil vendor atau rekanan.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { before, vendor, state } = accountingStore.updateVendor(req.params.id, req.body);
        const changes: AuditChangeDetail[] = [];
        if (before.name !== vendor.name) changes.push({ field: 'Nama Vendor', before: before.name, after: vendor.name });
        if (before.qualification !== vendor.qualification) changes.push({ field: 'Kualifikasi', before: before.qualification, after: vendor.qualification });
        if (before.contractValue !== vendor.contractValue) changes.push({ field: 'Nilai Kontrak', before: fmtRp(before.contractValue), after: fmtRp(vendor.contractValue) });
        if (before.status !== vendor.status) changes.push({ field: 'Status', before: before.status, after: vendor.status });
        if (changes.length === 0) changes.push({ field: 'Pembaruan Profil Vendor', after: `${vendor.code} — ${vendor.name}` });

        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Memperbarui profil vendor / rekanan',
          targetName: `${vendor.code} — ${vendor.name}`,
          changes,
        });
        res.json({
          vendor,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui profil vendor.' });
      }
    },
  );

  app.delete(
    '/api/accounting/vendors/:id',
    requireRole(['Administrator'], 'Hanya Administrator yang berwenang menghapus data vendor atau rekanan.'),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const { deleted, state } = accountingStore.deleteVendor(req.params.id);
        auditStore.record({
          user,
          req,
          category: 'accounting',
          action: 'Menghapus vendor / rekanan dari direktori',
          targetName: `${deleted.code} — ${deleted.name}`,
          changes: [{ field: 'Nilai Kontrak Terdaftar', before: fmtRp(deleted.contractValue) }],
        });
        res.json({
          deleted,
          state,
          loanLedgerState: loanLedger.getPublicState(),
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus data vendor.' });
      }
    },
  );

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
        pipelineDeals: pipelineStore.list(),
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

      if (Array.isArray(payload.modules.pipelineDeals)) {
        pipelineStore.restoreDeals(payload.modules.pipelineDeals);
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

  // PIPELINE BISNIS & TENDER (SALES & PROJECT PIPELINE)
  app.get('/api/pipeline', (req, res) => {
    const user = getReqUser(req);
    const allDeals = pipelineStore.list();
    // RBAC: Project Manager can ONLY see deals whose stage is 'won'
    const visibleDeals =
      user.role === 'Project Manager'
        ? allDeals.filter((d) => d.stage === 'won')
        : allDeals;

    res.json({
      deals: visibleDeals,
      nextProspectCode: pipelineStore.nextProspectCode(),
    });
  });

  app.post(
    '/api/pipeline',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Administrator atau Estimator yang berwenang membuat entri prospek pipeline baru.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const body = (req.body || {}) as Partial<PipelineDeal> & {
        torUpload?: { fileName?: string; mimeType?: string; base64Content?: string; notes?: string };
      };
      let validated: ReturnType<typeof validatePipelineDealInput>;
      try {
        validated = validatePipelineDealInput(body);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Data prospek pipeline tidak valid.',
        });
        return;
      }

      if (validated.stage === 'won') {
        res.status(400).json({
          error:
            'Status Won (Kontrak Diterima) wajib melalui alur Konversi Won dengan unggah dokumen SPK dan persetujuan Dual Control.',
        });
        return;
      }

      let torAttachments: PipelineAttachment[] = [];
      if (body.torUpload?.fileName && body.torUpload?.base64Content) {
        try {
          const att = pipelineStore.saveAttachmentFile({
            docType: 'tor',
            fileName: body.torUpload.fileName,
            mimeType: body.torUpload.mimeType,
            base64Content: body.torUpload.base64Content,
            uploadedBy: user,
            notes: body.torUpload.notes,
          });
          torAttachments = [att];
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Gagal menyimpan lampiran dokumen TOR.',
          });
          return;
        }
      }

      const created = pipelineStore.create(
        {
          ...validated,
          torAttachments,
        },
        user,
      );

      auditStore.record({
        user,
        req,
        category: 'pipeline',
        action: `Menambah Prospek Pipeline (${created.prospectCode})`,
        targetName: `${created.prospectCode} — ${created.projectName}`,
        changes: [
          {
            field: 'Calon Klien & Sektor',
            after: `${created.clientName} · ${created.sector}`,
          },
          {
            field: 'Estimasi Kontrak & Probabilitas',
            after: `${fmtRp(created.estimatedValue)} (${created.winProbability}%)`,
          },
          {
            field: 'Tahap Awal & Target Closing',
            after: `${created.stage} · Target ${created.targetClosingDate}`,
          },
          ...(torAttachments.length > 0
            ? [{ field: 'Dokumen TOR / Tender', after: torAttachments[0].fileName }]
            : []),
        ],
      });

      res.status(201).json({
        deal: created,
        nextProspectCode: pipelineStore.nextProspectCode(),
      });
    },
  );

  app.put(
    '/api/pipeline/:id',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Administrator atau Estimator yang berwenang memperbarui data atau tahapan pipeline.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const existing = pipelineStore.getById(id);
      if (!existing) {
        res.status(404).json({ error: 'Entri prospek pipeline tidak ditemukan.' });
        return;
      }

      if (existing.approvalStatus === 'pending_approval') {
        res.status(409).json({
          error:
            'Prospek ini sedang menunggu persetujuan Konversi Won pada antrean Dual Control dan belum dapat diubah.',
        });
        return;
      }

      const body = (req.body || {}) as Partial<PipelineDeal> & {
        historyNote?: string;
        torUpload?: { fileName?: string; mimeType?: string; base64Content?: string; notes?: string };
      };

      if (body.stage === 'won' && existing.stage !== 'won') {
        res.status(400).json({
          error:
            'Perpindahan ke tahap Won (Kontrak Diterima) wajib melalui modal Konversi Won (unggah SPK + Dual Control).',
        });
        return;
      }

      if (existing.stage === 'won' && body.stage && body.stage !== 'won') {
        res.status(400).json({
          error:
            'Prospek berstatus Won yang sudah dikonversi menjadi kontrak aktif tidak dapat dipindahkan mundur.',
        });
        return;
      }

      let validated: ReturnType<typeof validatePipelineDealInput>;
      try {
        validated = validatePipelineDealInput({
          ...existing,
          ...body,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Pembaruan data pipeline tidak valid.',
        });
        return;
      }

      const nextAttachments = [...(existing.torAttachments || [])];
      if (body.torUpload?.fileName && body.torUpload?.base64Content) {
        try {
          const att = pipelineStore.saveAttachmentFile({
            docType: 'tor',
            fileName: body.torUpload.fileName,
            mimeType: body.torUpload.mimeType,
            base64Content: body.torUpload.base64Content,
            uploadedBy: user,
            notes: body.torUpload.notes,
          });
          nextAttachments.unshift(att);
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Gagal menyimpan dokumen TOR tambahan.',
          });
          return;
        }
      }

      // If linked to an existing RAB project, keep live estimatedValue authoritative
      let effectiveEstimatedValue = validated.estimatedValue;
      const linkedProjId = existing.wonConvertedProjectId || existing.linkedRabProjectId;
      if (linkedProjId) {
        const linkedProj = dbState.projects.find((p) => p.id === linkedProjId);
        if (linkedProj) {
          const liveTotal = computeProjectSummary(
            linkedProj,
            dbState.unitPrices,
            dbState.ahspRecipes,
            'id',
          ).grandTotalBudget;
          if (liveTotal > 0) {
            effectiveEstimatedValue = Math.round(liveTotal);
          }
        }
      }

      const updated = pipelineStore.update(
        id,
        {
          ...validated,
          estimatedValue: effectiveEstimatedValue,
          torAttachments: nextAttachments,
        },
        user,
        {
          historyNote: sanitizeText(body.historyNote, 250, {
            fieldLabel: 'Catatan Riwayat Status',
            rejectAngleBrackets: true,
          }) || undefined,
        },
      );

      const changes: AuditChangeDetail[] = [];
      if (existing.stage !== updated.stage) {
        changes.push({
          field: 'Tahap Pipeline',
          before: existing.stage,
          after: updated.stage,
        });
      }
      if (existing.estimatedValue !== updated.estimatedValue) {
        changes.push({
          field: 'Estimasi Nilai Kontrak',
          before: fmtRp(existing.estimatedValue),
          after: fmtRp(updated.estimatedValue),
        });
      }
      if (existing.winProbability !== updated.winProbability) {
        changes.push({
          field: 'Probabilitas Menang',
          before: `${existing.winProbability}%`,
          after: `${updated.winProbability}%`,
        });
      }
      if (existing.targetClosingDate !== updated.targetClosingDate) {
        changes.push({
          field: 'Target Closing',
          before: existing.targetClosingDate,
          after: updated.targetClosingDate,
        });
      }
      if (changes.length === 0) {
        changes.push({
          field: 'Pembaruan Data Prospek',
          after: `${updated.clientName} · ${updated.picName}`,
        });
      }

      auditStore.record({
        user,
        req,
        category: 'pipeline',
        action:
          existing.stage !== updated.stage
            ? `Mengubah Tahap Pipeline (${updated.prospectCode}: ${existing.stage} → ${updated.stage})`
            : `Memperbarui Prospek Pipeline (${updated.prospectCode})`,
        targetName: `${updated.prospectCode} — ${updated.projectName}`,
        changes,
      });

      res.json({ deal: updated });
    },
  );

  app.post(
    '/api/pipeline/:id/attachments',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Administrator atau Estimator yang berwenang mengunggah dokumen tender/TOR.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const existing = pipelineStore.getById(id);
      if (!existing) {
        res.status(404).json({ error: 'Entri prospek pipeline tidak ditemukan.' });
        return;
      }
      const { fileName, mimeType, base64Content, notes } = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        base64Content?: string;
        notes?: string;
      };
      if (!fileName || !base64Content) {
        res.status(400).json({ error: 'Berkas dokumen tender/TOR wajib dipilih untuk diunggah.' });
        return;
      }

      let attachment: PipelineAttachment;
      try {
        attachment = pipelineStore.saveAttachmentFile({
          docType: 'tor',
          fileName,
          mimeType,
          base64Content,
          uploadedBy: user,
          notes: notes
            ? sanitizeText(notes, 200, { fieldLabel: 'Catatan Lampiran', rejectAngleBrackets: true })
            : undefined,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menyimpan dokumen tender/TOR.',
        });
        return;
      }

      const updated = pipelineStore.addTorAttachment(id, attachment, user);
      auditStore.record({
        user,
        req,
        category: 'pipeline',
        action: `Mengunggah Dokumen TOR Pipeline (${updated.prospectCode})`,
        targetName: `${updated.prospectCode} — ${attachment.fileName}`,
        changes: [
          {
            field: 'Lampiran TOR / Tender',
            after: `${attachment.fileName} (${Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB)`,
          },
        ],
      });
      res.status(201).json({ deal: updated, attachment });
    },
  );

  app.get('/api/pipeline/:id/attachments/:storedFileName', (req, res) => {
    const user = getReqUser(req);
    const { id, storedFileName } = req.params;
    const deal = pipelineStore.getById(id);
    if (!deal) {
      res.status(404).json({ error: 'Entri prospek pipeline tidak ditemukan.' });
      return;
    }

    // RBAC: Project Manager can only access documents of Won deals
    if (user.role === 'Project Manager' && deal.stage !== 'won') {
      res.status(403).json({
        error: 'Akses ditolak: Project Manager hanya dapat melihat lampiran proyek berstatus Won.',
      });
      return;
    }

    const cleanParamName = path.basename(storedFileName);
    const matchedTor = (deal.torAttachments || []).find(
      (a) => a.storedFileName === cleanParamName,
    );
    const matchedSpk =
      deal.spkAttachment?.storedFileName === cleanParamName ? deal.spkAttachment : undefined;
    // Also check pending dual control request SPK attachment so Checker can preview prior to approval
    const pendingDc =
      !matchedSpk && deal.dualControlRequestId
        ? dualControlStore.getById(deal.dualControlRequestId)
        : undefined;
    const pendingSpkPayload = pendingDc?.afterPayload as
      | { spkAttachment?: PipelineAttachment }
      | undefined;
    const matchedPendingSpk =
      pendingSpkPayload?.spkAttachment?.storedFileName === cleanParamName
        ? pendingSpkPayload.spkAttachment
        : undefined;

    const attachment = matchedTor || matchedSpk || matchedPendingSpk;
    if (!attachment) {
      res.status(404).json({ error: 'Berkas lampiran pipeline tidak ditemukan.' });
      return;
    }

    let filePath: string;
    try {
      filePath = pipelineStore.resolveAttachmentPath(attachment.storedFileName);
    } catch {
      res.status(400).json({ error: 'Jalur berkas lampiran tidak valid.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Berkas fisik lampiran tidak ditemukan di server.' });
      return;
    }

    const buffer = fs.readFileSync(filePath);
    const diskHash = crypto.createHash('sha256').update(buffer).digest('hex');
    if (diskHash !== attachment.sha256) {
      res.status(409).json({ error: 'Integritas checksum SHA-256 berkas lampiran tidak cocok.' });
      return;
    }

    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${attachment.fileName.replace(/"/g, '')}"`,
    );
    res.setHeader('X-Document-SHA256', attachment.sha256);
    res.send(buffer);
  });

  app.post(
    '/api/pipeline/:id/create-rab-draft',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Administrator atau Estimator yang berwenang membuat atau membuka Draf RAB Penawaran dari Pipeline.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const deal = pipelineStore.getById(id);
      if (!deal) {
        res.status(404).json({ error: 'Entri prospek pipeline tidak ditemukan.' });
        return;
      }

      const existingLinkedId = deal.wonConvertedProjectId || deal.linkedRabProjectId;
      if (existingLinkedId) {
        const existingProject = dbState.projects.find((p) => p.id === existingLinkedId);
        if (existingProject) {
          res.json({ deal, project: existingProject, dbState });
          return;
        }
      }

      const today = new Date().toISOString().slice(0, 10);
      const endDate =
        deal.targetClosingDate && deal.targetClosingDate >= today
          ? (() => {
              const dt = new Date(deal.targetClosingDate);
              dt.setDate(dt.getDate() + 90);
              return dt.toISOString().slice(0, 10);
            })()
          : (() => {
              const dt = new Date();
              dt.setDate(dt.getDate() + 90);
              return dt.toISOString().slice(0, 10);
            })();

      const projectId = `proj-draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const projectCode = `QUO-${deal.prospectCode.replace(/^PIP-/, '')}`;
      const baseNetEstimate =
        deal.estimatedValue > 0 ? Math.max(1, Math.round(deal.estimatedValue / 1.11)) : 0;

      const draftProject: RabProject = syncProjectSCurveWithWbs(
        {
          id: projectId,
          code: projectCode,
          name: deal.projectName,
          sector: deal.sector,
          client: deal.clientName,
          location: deal.location || 'Indonesia',
          projectPicName: deal.picName,
          regionalIndex: 1,
          taxPercent: 11,
          defaultOverheadPercent: 10,
          status: 'Perencanaan',
          startDate: today,
          endDate,
          divisions: [
            {
              id: `div-${Date.now()}-1`,
              code: 'DIV-01',
              name: 'Lingkup Pekerjaan Penawaran Awal',
              items:
                baseNetEstimate > 0
                  ? [
                      {
                        id: `item-${Date.now()}-1`,
                        code: 'QUO-001',
                        description: `Penawaran Awal — ${deal.projectName}`,
                        unit: 'ls',
                        volume: 1,
                        sourceType: 'custom',
                        customUnitPrice: baseNetEstimate,
                        categoryOverride: 'jasa',
                        overheadPercent: 0,
                        actualCost: 0,
                        physicalProgress: 0,
                        notes: `Draf otomatis dari Prospek ${deal.prospectCode}`,
                      },
                    ]
                  : [],
            },
          ],
          sCurve: [
            { id: `p-${Date.now()}-1`, periodLabel: 'Bulan 1', plannedPercent: 25, earnedPercent: 0, actualCost: 0 },
            { id: `p-${Date.now()}-2`, periodLabel: 'Bulan 2', plannedPercent: 60, earnedPercent: 0, actualCost: 0 },
            { id: `p-${Date.now()}-3`, periodLabel: 'Bulan 3', plannedPercent: 100, earnedPercent: 0, actualCost: 0 },
          ],
          updatedAt: today,
          documents: [],
          revisions: [],
          approvalStatus: 'pending_approval',
          isPipelineDraft: true,
          pipelineDealId: deal.id,
        },
        dbState.unitPrices,
        dbState.ahspRecipes,
      );

      const withBaseline = appendProjectRevisionSnapshot(draftProject, {
        user,
        reason: `Inisiasi Draf RAB Penawaran dari Pipeline (${deal.prospectCode})`,
        source: 'baseline',
      }).updated;

      dbState = {
        ...dbState,
        projects: [withBaseline, ...dbState.projects],
      };
      saveDb(dbState);

      const computedTotal = computeProjectSummary(
        withBaseline,
        dbState.unitPrices,
        dbState.ahspRecipes,
        'id',
      ).grandTotalBudget;
      const updatedDeal = pipelineStore.linkDraftRab(
        deal.id,
        withBaseline.id,
        computedTotal > 0 ? computedTotal : deal.estimatedValue,
        user,
        withBaseline.code,
      );

      auditStore.record({
        user,
        req,
        category: 'pipeline',
        action: `Membuat Draf RAB Penawaran (${withBaseline.code}) dari ${deal.prospectCode}`,
        targetName: `${deal.prospectCode} — ${withBaseline.name}`,
        changes: [
          {
            field: 'Draf RAB Tertaut',
            after: `${withBaseline.code} (${fmtRp(computedTotal)})`,
          },
        ],
      });

      res.status(201).json({
        deal: updatedDeal,
        project: withBaseline,
        dbState,
      });
    },
  );

  app.post(
    '/api/pipeline/:id/convert-won',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Administrator atau Estimator yang berwenang mengajukan Konversi Won Pipeline.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const deal = pipelineStore.getById(id);
      if (!deal) {
        res.status(404).json({ error: 'Entri prospek pipeline tidak ditemukan.' });
        return;
      }
      if (deal.stage === 'won') {
        res.status(400).json({ error: 'Prospek ini sudah berstatus Won dan telah dikonversi.' });
        return;
      }
      if (deal.approvalStatus === 'pending_approval') {
        res.status(409).json({
          error: 'Pengajuan Konversi Won untuk prospek ini sudah berada di antrean Dual Control.',
        });
        return;
      }

      const body = (req.body || {}) as {
        spkUpload?: { fileName?: string; mimeType?: string; base64Content?: string };
        contractStartDate?: string;
        contractEndDate?: string;
        conversionNote?: string;
      };

      if (!body.spkUpload?.fileName || !body.spkUpload?.base64Content) {
        res.status(400).json({
          error:
            'Konversi ke status Won (Kontrak Diterima) wajib melampirkan berkas dokumen SPK / Kontrak.',
        });
        return;
      }

      let cleanNote: string | undefined;
      try {
        cleanNote = body.conversionNote
          ? sanitizeText(body.conversionNote, 300, {
              fieldLabel: 'Catatan Konversi Kontrak',
              rejectAngleBrackets: true,
            })
          : undefined;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Catatan konversi tidak valid.',
        });
        return;
      }

      const cleanStartDate =
        typeof body.contractStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.contractStartDate)
          ? body.contractStartDate
          : undefined;
      const cleanEndDate =
        typeof body.contractEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.contractEndDate)
          ? body.contractEndDate
          : undefined;
      if (cleanStartDate && cleanEndDate && cleanEndDate < cleanStartDate) {
        res.status(400).json({ error: 'Tanggal selesai kontrak tidak boleh lebih awal dari tanggal mulai.' });
        return;
      }

      let spkAttachment: PipelineAttachment;
      try {
        spkAttachment = pipelineStore.saveAttachmentFile({
          docType: 'spk',
          fileName: body.spkUpload.fileName,
          mimeType: body.spkUpload.mimeType,
          base64Content: body.spkUpload.base64Content,
          uploadedBy: user,
          notes: cleanNote,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menyimpan berkas SPK / Kontrak.',
        });
        return;
      }

      const linkedProj = deal.linkedRabProjectId
        ? dbState.projects.find((p) => p.id === deal.linkedRabProjectId)
        : undefined;
      const liveValue = linkedProj
        ? computeProjectSummary(linkedProj, dbState.unitPrices, dbState.ahspRecipes, 'id')
            .grandTotalBudget
        : deal.estimatedValue;

      const reqId = nextDualControlId();
      const changesSummary: AuditChangeDetail[] = [
        {
          field: 'Tahap Pipeline',
          before: deal.stage,
          after: 'won (Kontrak Diterima · Aktivasi Proyek)',
        },
        {
          field: 'Klien & Paket Pekerjaan',
          after: `${deal.clientName} — ${deal.projectName}`,
        },
        {
          field: 'Nilai Kontrak & Draf RAB',
          after: `${fmtRp(liveValue || deal.estimatedValue)}${linkedProj ? ` · Draf RAB ${linkedProj.code} (${linkedProj.revisions?.length || 0} revisi)` : ' · Buat Proyek RAB Baru'}`,
        },
        {
          field: 'Dokumen Wajib SPK / Kontrak',
          after: `${spkAttachment.fileName} (${Math.max(1, Math.round(spkAttachment.sizeBytes / 1024))} KB)`,
        },
        ...(cleanNote ? [{ field: 'Catatan Maker', after: cleanNote }] : []),
      ];

      const dcReq = dualControlStore.enqueue({
        id: reqId,
        module: 'pipeline_won',
        actionType: 'update',
        targetId: deal.id,
        targetLabel: `${deal.prospectCode} — ${deal.projectName}`,
        maker: user,
        beforeSnapshot: deal,
        afterPayload: {
          dealId: deal.id,
          linkedRabProjectId: deal.linkedRabProjectId,
          spkAttachment,
          contractStartDate: cleanStartDate,
          contractEndDate: cleanEndDate,
          conversionNote: cleanNote,
        },
        changesSummary,
      });

      const updatedDeal = pipelineStore.markPendingWonApproval(deal.id, dcReq.id, user, cleanNote);

      auditStore.record({
        user,
        req,
        category: 'dual_control',
        action: `Mengajukan Konversi Won & SPK Pipeline (${deal.prospectCode} · Pending Approval)`,
        targetName: `${deal.prospectCode} — ${deal.projectName}`,
        dualControlRequestId: dcReq.id,
        makerUsername: user.username,
        makerFullName: user.fullName,
        makerSubmittedAt: dcReq.createdAt,
        changes: changesSummary,
      });

      res.status(202).json({
        pendingApproval: true,
        message:
          'Pengajuan Konversi Won + dokumen SPK dikirim ke antrean persetujuan Dual Control (Maker-Checker). Proyek akan aktif otomatis setelah disetujui Checker.',
        deal: updatedDeal,
        request: dcReq,
      });
    },
  );

  app.delete(
    '/api/pipeline/:id',
    requireRole(
      ['Administrator', 'Estimator'],
      'Hanya Administrator atau Estimator yang berwenang menghapus entri pipeline.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { id } = req.params;
      const existing = pipelineStore.getById(id);
      if (!existing) {
        res.status(404).json({ error: 'Entri prospek pipeline tidak ditemukan.' });
        return;
      }
      if (existing.stage === 'won') {
        res.status(400).json({
          error: 'Prospek berstatus Won yang sudah dikonversi menjadi kontrak aktif tidak dapat dihapus.',
        });
        return;
      }
      if (existing.approvalStatus === 'pending_approval') {
        res.status(409).json({
          error: 'Prospek sedang menunggu keputusan Dual Control dan tidak dapat dihapus.',
        });
        return;
      }

      const deleted = pipelineStore.delete(id);
      if (deleted.linkedRabProjectId) {
        const draftProj = dbState.projects.find((p) => p.id === deleted.linkedRabProjectId);
        if (draftProj?.isPipelineDraft) {
          dbState = {
            ...dbState,
            projects: dbState.projects.filter((p) => p.id !== draftProj.id),
          };
          saveDb(dbState);
        }
      }

      auditStore.record({
        user,
        req,
        category: 'pipeline',
        action: `Menghapus Prospek Pipeline (${deleted.prospectCode})`,
        targetName: `${deleted.prospectCode} — ${deleted.projectName}`,
        changes: [
          {
            field: 'Prospek Dihapus',
            before: `${deleted.clientName} (${fmtRp(deleted.estimatedValue)})`,
          },
        ],
      });

      res.json({ deleted: id, dbState });
    },
  );

  // MANAJEMEN KEPEGAWAIAN & SDM (PERSONNEL & PAYROLL HUB)
  app.get('/api/hr/employees', (req, res) => {
    const user = getReqUser(req);
    const canManageHr = user.role === 'Administrator' || user.role === 'HR';
    res.json({
      employees: hrStore.listEmployees(user.role),
      nextEmployeeCode: canManageHr ? hrStore.nextEmployeeCode() : undefined,
      canManageHr,
      canViewSalary: canManageHr,
    });
  });

  app.post(
    '/api/hr/employees',
    requireRole(
      ['Administrator', 'HR'],
      'Hanya Administrator atau HR yang berwenang menambah data pegawai.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      let validated: ReturnType<typeof validateHrEmployeeInput>;
      try {
        validated = validateHrEmployeeInput(req.body);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Data pegawai tidak valid.',
        });
        return;
      }

      try {
        const created = hrStore.createEmployee(validated);
        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Menambah Data Pegawai (${created.employeeCode})`,
          targetName: `${created.employeeCode} — ${created.fullName}`,
          changes: [
            {
              field: 'Jabatan & Departemen',
              after: `${created.position} · ${created.department}`,
            },
            {
              field: 'Status Kepegawaian & Tanggal Bergabung',
              after: `${created.employmentStatus} · Mulai ${created.joinDate}`,
            },
            {
              field: 'Alokasi Proyek',
              after: `${created.assignedProjectIds.length} proyek tertaut`,
            },
          ],
        });
        res.status(201).json({
          employee: created,
          nextEmployeeCode: hrStore.nextEmployeeCode(),
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menyimpan data pegawai baru.',
        });
      }
    },
  );

  app.put(
    '/api/hr/employees/:id',
    requireRole(
      ['Administrator', 'HR'],
      'Hanya Administrator atau HR yang berwenang mengubah data pegawai.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      let validated: ReturnType<typeof validateHrEmployeeInput>;
      try {
        validated = validateHrEmployeeInput(req.body);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Pembaruan data pegawai tidak valid.',
        });
        return;
      }

      try {
        const { before, after } = hrStore.updateEmployee(req.params.id, validated);
        const changes: AuditChangeDetail[] = [];
        if (before.position !== after.position) {
          changes.push({ field: 'Jabatan', before: before.position, after: after.position });
        }
        if (before.department !== after.department) {
          changes.push({ field: 'Departemen', before: before.department, after: after.department });
        }
        if (before.employmentStatus !== after.employmentStatus) {
          changes.push({
            field: 'Status Kepegawaian',
            before: before.employmentStatus,
            after: after.employmentStatus,
          });
        }
        if (before.assignedProjectIds.join(',') !== after.assignedProjectIds.join(',')) {
          changes.push({
            field: 'Alokasi Proyek',
            before: `${before.assignedProjectIds.length} proyek`,
            after: `${after.assignedProjectIds.length} proyek`,
          });
        }
        if (JSON.stringify(before.salary) !== JSON.stringify(after.salary)) {
          changes.push({
            field: 'Struktur Kompensasi Privat',
            after: 'Diperbarui (Tersandi RBAC HR)',
          });
        }
        if (changes.length === 0) {
          changes.push({
            field: 'Pembaruan Profil Pegawai',
            after: `${after.employeeCode} — ${after.fullName}`,
          });
        }

        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Memperbarui Data Pegawai (${after.employeeCode})`,
          targetName: `${after.employeeCode} — ${after.fullName}`,
          changes,
        });
        res.json({ employee: after });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui data pegawai.';
        res.status(message.includes('tidak ditemukan') ? 404 : 400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/hr/employees/:id',
    requireRole(
      ['Administrator', 'HR'],
      'Hanya Administrator atau HR yang berwenang menghapus data pegawai.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const deleted = hrStore.deleteEmployee(req.params.id);
        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Menghapus Data Pegawai (${deleted.employeeCode})`,
          targetName: `${deleted.employeeCode} — ${deleted.fullName}`,
          changes: [
            {
              field: 'Pegawai Dihapus',
              before: `${deleted.fullName} · ${deleted.position} (${deleted.department})`,
            },
          ],
        });
        res.json({ deleted: deleted.id });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus data pegawai.';
        res.status(message.includes('tidak ditemukan') ? 404 : 400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/hr/employees/:id/cv',
    requireRole(
      ['Administrator', 'HR'],
      'Hanya Administrator atau HR yang berwenang mengunggah riwayat CV pegawai.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const { fileName, mimeType, base64Content } = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        base64Content?: string;
      };
      if (!fileName || !base64Content) {
        res.status(400).json({ error: 'Berkas CV wajib dipilih untuk diunggah.' });
        return;
      }
      try {
        const result = hrStore.saveCvFile({
          employeeId: req.params.id,
          fileName,
          mimeType,
          base64Content,
          uploadedBy: user,
        });
        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Mengunggah Berkas CV (${result.employee.employeeCode})`,
          targetName: `${result.employee.employeeCode} — ${result.employee.fullName}`,
          changes: [
            {
              field: 'Riwayat CV',
              after: `${result.cvAttachment.fileName} (${Math.max(1, Math.round(result.cvAttachment.sizeBytes / 1024))} KB)`,
            },
          ],
        });
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menyimpan berkas CV.';
        res.status(message.includes('tidak ditemukan') ? 404 : 400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/hr/employees/:id/cv',
    requireRole(
      ['Administrator', 'HR'],
      'Hanya Administrator atau HR yang berwenang menghapus lampiran CV pegawai.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const updated = hrStore.deleteEmployeeCv(req.params.id);
        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Menghapus Lampiran CV (${updated.employeeCode})`,
          targetName: `${updated.employeeCode} — ${updated.fullName}`,
          changes: [{ field: 'Riwayat CV', after: 'Lampiran dihapus' }],
        });
        res.json({ employee: updated });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus lampiran CV.';
        res.status(message.includes('tidak ditemukan') ? 404 : 400).json({ error: message });
      }
    },
  );

  app.get('/api/hr/employees/:id/cv/download', (req, res) => {
    const emp = hrStore.getRawEmployeeById(req.params.id);
    if (!emp || !emp.cvAttachment) {
      res.status(404).json({ error: 'Berkas CV pegawai tidak ditemukan.' });
      return;
    }
    const cv = emp.cvAttachment;
    let targetPath: string;
    try {
      targetPath = hrStore.resolveCvPath(cv.storedFileName);
    } catch {
      res.status(400).json({ error: 'Jalur berkas CV tidak valid.' });
      return;
    }
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Berkas fisik CV tidak ditemukan di server.' });
      return;
    }
    const buffer = fs.readFileSync(targetPath);
    const diskHash = crypto.createHash('sha256').update(buffer).digest('hex');
    if (diskHash !== cv.sha256) {
      res.status(409).json({ error: 'Integritas checksum SHA-256 berkas CV tidak cocok.' });
      return;
    }
    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', cv.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${cv.fileName.replace(/"/g, '')}"`,
    );
    res.setHeader('X-Document-SHA256', cv.sha256);
    res.send(buffer);
  });

  // PAYROLL & COA INTEGRATION (STRICTLY ADMINISTRATOR & HR)
  app.get(
    '/api/hr/payroll',
    requireRole(
      ['Administrator', 'HR'],
      'Akses ditolak: komponen gaji dan penggajian (Payroll) hanya dapat diakses oleh Administrator dan HR.',
    ),
    (_req, res) => {
      const coaList = accountingStore.getState().chartOfAccounts || [];
      const pickCoa = (code: string, fallbackName: string) => {
        const found = coaList.find((a) => a.code === code);
        return {
          code,
          name: found?.name || fallbackName,
        };
      };
      res.json({
        payrollRuns: hrStore.listPayrollRuns(),
        coaAccountsPreview: {
          debitOffice: pickCoa('6-1001', 'Beban Gaji & Tunjangan Staf Kantor'),
          debitProject: pickCoa('5-1002', 'HPP Proyek — Biaya Langsung & Subkontraktor'),
          creditCash: pickCoa('1-1001', 'Kas & Bank Operasional Terpadu'),
          creditTax: pickCoa('2-1102', 'Utang PPh Pasal 21'),
          creditAccrued: pickCoa('2-1201', 'Beban Masih Harus Dibayar (Accrued Expenses)'),
        },
      });
    },
  );

  app.post(
    '/api/hr/payroll',
    requireRole(
      ['Administrator', 'HR'],
      'Akses ditolak: hanya Administrator atau HR yang berwenang menyusun daftar penggajian.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      let validated: ReturnType<typeof validateHrPayrollRunInput>;
      try {
        validated = validateHrPayrollRunInput(req.body);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Data penggajian tidak valid.',
        });
        return;
      }

      try {
        const created = hrStore.createPayrollRun(validated, user);
        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Menyusun Draf Payroll (${created.payrollNo})`,
          targetName: `${created.payrollNo} — ${created.periodLabel}`,
          changes: [
            {
              field: 'Periode & Jumlah Pegawai',
              after: `${created.periodLabel} · ${created.items.length} pegawai · Tanggal Bayar ${created.payDate}`,
            },
          ],
        });
        res.status(201).json({ payrollRun: created });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal membuat draf penggajian.',
        });
      }
    },
  );

  app.put(
    '/api/hr/payroll/:id',
    requireRole(
      ['Administrator', 'HR'],
      'Akses ditolak: hanya Administrator atau HR yang berwenang memperbarui daftar penggajian.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      let validated: ReturnType<typeof validateHrPayrollRunInput>;
      try {
        validated = validateHrPayrollRunInput(req.body);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Pembaruan data penggajian tidak valid.',
        });
        return;
      }

      try {
        const updated = hrStore.updatePayrollRun(req.params.id, validated);
        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Memperbarui Draf Payroll (${updated.payrollNo})`,
          targetName: `${updated.payrollNo} — ${updated.periodLabel}`,
          changes: [
            {
              field: 'Periode Penggajian',
              after: `${updated.periodLabel} · ${updated.items.length} pegawai`,
            },
          ],
        });
        res.json({ payrollRun: updated });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui draf penggajian.';
        res.status(message.includes('tidak ditemukan') ? 404 : 400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/hr/payroll/:id',
    requireRole(
      ['Administrator', 'HR'],
      'Akses ditolak: hanya Administrator atau HR yang berwenang menghapus draf penggajian.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      try {
        const deleted = hrStore.deletePayrollRun(req.params.id);
        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Menghapus Draf Payroll (${deleted.payrollNo})`,
          targetName: `${deleted.payrollNo} — ${deleted.periodLabel}`,
          changes: [
            {
              field: 'Draf Payroll Dihapus',
              before: `${deleted.payrollNo} (${deleted.periodLabel})`,
            },
          ],
        });
        res.json({ deleted: deleted.id });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus draf penggajian.';
        res.status(message.includes('tidak ditemukan') ? 404 : 400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/hr/payroll/:id/post-to-coa',
    requireRole(
      ['Administrator', 'HR'],
      'Akses ditolak: hanya Administrator atau HR yang berwenang memposting penggajian ke Buku Besar COA.',
    ),
    (req, res) => {
      const user = getReqUser(req);
      const run = hrStore.getPayrollRunById(req.params.id);
      if (!run) {
        res.status(404).json({ error: 'Data periode penggajian tidak ditemukan.' });
        return;
      }
      if (run.status === 'posted') {
        res.status(409).json({
          error: `Payroll ${run.payrollNo} sudah diposting ke Buku Besar COA (${run.journalNo || '-'}).`,
        });
        return;
      }

      const coaAccounts = accountingStore.getState().chartOfAccounts || [];
      const resolveCoa = (code: string, fallbackName: string) => {
        const found = coaAccounts.find((a) => a.code === code);
        return {
          accountId: found?.id || `coa-${code}`,
          accountCode: code,
          accountName: found?.name || fallbackName,
        };
      };

      const lines: GeneralJournalLine[] = [];
      let lineSeq = 1;

      if (run.totalBaseSalary > 0) {
        const acc = resolveCoa(
          run.coaDebitOfficeAccountCode || '6-1001',
          'Beban Gaji & Tunjangan Staf Kantor',
        );
        lines.push({
          id: `gjl-pay-${Date.now()}-${lineSeq++}`,
          ...acc,
          memo: `Beban gaji pokok ${run.periodLabel} (${run.items.length} pegawai)`,
          debit: run.totalBaseSalary,
          credit: 0,
        });
      }
      if (run.totalProjectAllowance > 0) {
        const acc = resolveCoa(
          run.coaDebitProjectAccountCode || '5-1002',
          'HPP Proyek — Biaya Langsung & Subkontraktor',
        );
        lines.push({
          id: `gjl-pay-${Date.now()}-${lineSeq++}`,
          ...acc,
          memo: `Tunjangan proyek personel ${run.periodLabel}`,
          debit: run.totalProjectAllowance,
          credit: 0,
        });
      }
      if (run.totalNetPay > 0) {
        const acc = resolveCoa(
          run.coaCreditCashAccountCode || '1-1001',
          'Kas & Bank Operasional Terpadu',
        );
        lines.push({
          id: `gjl-pay-${Date.now()}-${lineSeq++}`,
          ...acc,
          memo: `Pembayaran gaji bersih (Take-Home Pay) ${run.periodLabel}`,
          debit: 0,
          credit: run.totalNetPay,
        });
      }
      if (run.totalPph21 > 0) {
        const acc = resolveCoa(
          run.coaCreditTaxAccountCode || '2-1102',
          'Utang PPh Pasal 21',
        );
        lines.push({
          id: `gjl-pay-${Date.now()}-${lineSeq++}`,
          ...acc,
          memo: `Pemotongan PPh Pasal 21 payroll ${run.periodLabel}`,
          debit: 0,
          credit: run.totalPph21,
        });
      }
      if (run.totalOtherDeductions > 0) {
        const acc = resolveCoa(
          run.coaCreditAccruedAccountCode || '2-1201',
          'Beban Masih Harus Dibayar (Accrued Expenses)',
        );
        lines.push({
          id: `gjl-pay-${Date.now()}-${lineSeq++}`,
          ...acc,
          memo: `Akrual BPJS Kesehatan, Ketenagakerjaan & potongan lain ${run.periodLabel}`,
          debit: 0,
          credit: run.totalOtherDeductions,
        });
      }

      if (lines.length < 2) {
        res.status(400).json({
          error: 'Payroll tidak memiliki minimal 2 baris Debit/Kredit seimbang untuk diposting ke COA.',
        });
        return;
      }

      const existingJournals = accountingStore.getState().journalEntries || [];
      let journalNo = `JU-${run.payrollNo}`;
      if (existingJournals.some((j) => j.journalNo.toLowerCase() === journalNo.toLowerCase())) {
        journalNo = `JU-${run.payrollNo}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      }

      const distinctProjects = Array.from(
        new Set(run.items.map((it) => it.primaryProjectId).filter((pid): pid is string => Boolean(pid))),
      );

      try {
        const { journal } = accountingStore.addJournalEntry(
          {
            journalNo,
            date: run.payDate,
            description: `Posting Payroll ${run.periodLabel} (${run.payrollNo}) — ${run.items.length} Pegawai`,
            referenceNo: run.payrollNo,
            ...(distinctProjects.length === 1 ? { projectId: distinctProjects[0] } : {}),
            entryType: 'payroll',
            status: 'posted',
            vatType: 'none',
            vatAmount: 0,
            pphType: run.totalPph21 > 0 ? 'pph_21' : 'none',
            pphAmount: run.totalPph21,
            taxDeductibility: 'deductible',
            lines,
            totalDebit: run.totalGrossPay,
            totalCredit: run.totalGrossPay,
          },
          user.username,
        );

        const postedRun = hrStore.markPayrollRunPosted(
          run.id,
          journal.id,
          journal.journalNo,
          user,
        );
        loanLedger.recalculateWithAccounting(accountingStore.getState());

        auditStore.record({
          user,
          req,
          category: 'hr',
          action: `Memposting Payroll ke Buku Besar COA (${run.payrollNo} → ${journal.journalNo})`,
          targetName: `${run.payrollNo} — ${run.periodLabel}`,
          changes: [
            {
              field: 'Jurnal Akuntansi COA',
              after: `${journal.journalNo} · Status Posted · ${lines.length} baris jurnal seimbang`,
            },
            {
              field: 'Akun Terhubung',
              after: `${run.coaDebitOfficeAccountCode}, ${run.coaDebitProjectAccountCode} → ${run.coaCreditCashAccountCode}, ${run.coaCreditTaxAccountCode}, ${run.coaCreditAccruedAccountCode}`,
            },
          ],
        });

        res.json({
          payrollRun: postedRun,
          journalEntry: journal,
        });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Gagal memposting jurnal penggajian ke Buku Besar COA.',
        });
      }
    },
  );

  app.get('/api/integrations/supabase/status', requireAuth, (_req, res) => {
    res.json(getSupabaseSyncStatus());
  });

  app.post('/api/integrations/supabase/pull', requireAuth, async (_req, res) => {
    try {
      const pullResult = await pullStoresFromSupabase();
      if (pullResult.configured && pullResult.hydratedKeys.length > 0) {
        dbState = ensureDb();
        accountingStore.reloadFromDisk();
        pipelineStore.reloadFromDisk();
        hrStore.reloadFromDisk();
        dualControlStore.reloadFromDisk();
        loanLedger.reloadFromDisk();
        auditStore.reloadFromDisk();
        loanLedger.recalculateWithAccounting(accountingStore.getState());
      }
      res.json({
        ...pullResult.status,
        hydratedKeys: pullResult.hydratedKeys,
        pulledAt: pullResult.pulledAt,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menarik pembaruan state dari Supabase.',
      });
    }
  });

  app.post(
    '/api/integrations/supabase/sync',
    requireAuth,
    requireRole(
      ['Administrator'],
      'Hanya Administrator yang berwenang memicu sinkronisasi manual Supabase.',
    ),
    async (_req, res) => {
      const result = await pushAllStoresToSupabase({ onlyMissing: false });
      res.json({
        ...getSupabaseSyncStatus(),
        pushedKeys: result.pushedKeys,
        skippedKeys: result.skippedKeys,
      });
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
