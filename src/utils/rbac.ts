import type { ActiveView, UserRole } from '../types/rab.ts';

export type MenuGroupId = 'fin' | 'rab' | 'pm';

export interface RolePermissionMatrix {
  role: UserRole;
  label: string;
  shortAccessRule: string;
  defaultView: ActiveView;
  allowedMenuGroups: MenuGroupId[];
  allowedViews: ActiveView[];
  // CRUD & Operational permissions
  canManageMasterData: boolean; // Unit prices, AHSP recipes
  canManageRabStructure: boolean; // Create/edit/delete RAB divisions & items, project charter
  canManageAccounting: boolean; // Capital, Income, Expense CRUD
  canManageLoans: boolean; // Internal Loan Ledger CRUD & push journal
  canSyncEcosystem: boolean; // Global sync trigger
  canCreateOrDeleteProject: boolean; // Create/duplicate/delete project
  canImportDocuments: boolean; // Import Excel/Word RAB
  canManageUsersAndBackup: boolean; // User management, JSON backup/restore, Reset demo
  canApproveRabAndDocuments: boolean; // Estimator final RAB approval & document security verify/lock
  canTrackPmExecution: boolean; // Update PM stage, S-curve, division schedule/PIC, physicalProgress/actualCost
  canUploadProjectDocuments: boolean; // Upload supporting project documents (Admin & PM)
  canDeleteProjectDocuments: boolean; // Delete project documents (Admin only)
  canCreatePendingUsers: boolean; // Maker: Admin can propose new Estimator / PM accounts
  canReviewPendingUsers: boolean; // Checker: Estimator can approve/reject pending user accounts
  canReviewDualControl: boolean; // Checker: Estimator & Admin pengawas can access Dual Control Queue
  isReadOnlyInquiryOnMasterAndFinance: boolean; // Estimator: read-only inquiry on finance, RAB, AHSP, database
  isPmExclusiveMode: boolean; // Project Manager: isolated exclusively inside Project Management
}

const FIN_VIEWS: ActiveView[] = [
  'fin_dashboard',
  'fin_capital',
  'fin_income',
  'fin_expense',
  'fin_periods',
  'fin_reports',
];

const RAB_VIEWS: ActiveView[] = ['dashboard', 'rab', 'ahsp', 'database', 'history'];

const PM_VIEWS: ActiveView[] = [
  'pm_overview',
  'pm_planning',
  'pm_progress',
  'pm_financial',
  'pm_reports',
];

export const RBAC_POLICIES: Record<UserRole, RolePermissionMatrix> = {
  Administrator: {
    role: 'Administrator',
    label: 'ADMIN',
    shortAccessRule:
      'Full CRUD (Create, Read, Update, Delete) ke seluruh modul: Database Harga, AHSP, Pembukuan Keuangan, RAB, Project Management, serta Backup & User.',
    defaultView: 'fin_dashboard',
    allowedMenuGroups: ['fin', 'rab', 'pm'],
    allowedViews: [...FIN_VIEWS, ...RAB_VIEWS, ...PM_VIEWS, 'user_management', 'dual_control_queue'],
    canManageMasterData: true,
    canManageRabStructure: true,
    canManageAccounting: true,
    canManageLoans: true,
    canSyncEcosystem: true,
    canCreateOrDeleteProject: true,
    canImportDocuments: true,
    canManageUsersAndBackup: true,
    canApproveRabAndDocuments: true,
    canTrackPmExecution: true,
    canUploadProjectDocuments: true,
    canDeleteProjectDocuments: true,
    canCreatePendingUsers: true,
    canReviewPendingUsers: false,
    canReviewDualControl: true,
    isReadOnlyInquiryOnMasterAndFinance: false,
    isPmExclusiveMode: false,
  },
  Estimator: {
    role: 'Estimator',
    label: 'ESTIMATOR',
    shortAccessRule:
      'Hanya memiliki hak akses Inquiry (melihat data, pencarian, pratinjau, ekspor) & Approval (persetujuan dokumen/RAB final & persetujuan antrean Dual Control). Tidak dapat input/edit master harga, AHSP, atau pembukuan.',
    defaultView: 'dashboard',
    allowedMenuGroups: ['fin', 'rab', 'pm'],
    allowedViews: [...FIN_VIEWS, ...RAB_VIEWS, ...PM_VIEWS, 'account_approval', 'dual_control_queue'],
    canManageMasterData: false,
    canManageRabStructure: false,
    canManageAccounting: false,
    canManageLoans: false,
    canSyncEcosystem: false,
    canCreateOrDeleteProject: false,
    canImportDocuments: false,
    canManageUsersAndBackup: false,
    canApproveRabAndDocuments: true,
    canTrackPmExecution: false,
    canUploadProjectDocuments: false,
    canDeleteProjectDocuments: false,
    canCreatePendingUsers: false,
    canReviewPendingUsers: true,
    canReviewDualControl: true,
    isReadOnlyInquiryOnMasterAndFinance: true,
    isPmExclusiveMode: false,
  },
  'Project Manager': {
    role: 'Project Manager',
    label: 'PROJECT MANAGER (PM)',
    shortAccessRule:
      'Eksklusif hanya mengakses modul Project Management (Overview, Planning, Progress, Financial Control, Reports). Modul Pembukuan Keuangan, Database Harga & RAB Analisa disembunyikan total.',
    defaultView: 'pm_overview',
    allowedMenuGroups: ['pm'],
    allowedViews: [...PM_VIEWS],
    canManageMasterData: false,
    canManageRabStructure: false,
    canManageAccounting: false,
    canManageLoans: false,
    canSyncEcosystem: false,
    canCreateOrDeleteProject: false,
    canImportDocuments: false,
    canManageUsersAndBackup: false,
    canApproveRabAndDocuments: false,
    canTrackPmExecution: true,
    canUploadProjectDocuments: true,
    canDeleteProjectDocuments: false,
    canCreatePendingUsers: false,
    canReviewPendingUsers: false,
    canReviewDualControl: false,
    isReadOnlyInquiryOnMasterAndFinance: false,
    isPmExclusiveMode: true,
  },
};

export function getRolePermissions(role: UserRole): RolePermissionMatrix {
  return RBAC_POLICIES[role] || RBAC_POLICIES['Project Manager'];
}

export function getDefaultViewForRole(role: UserRole): ActiveView {
  return getRolePermissions(role).defaultView;
}

export function canAccessMenuGroup(role: UserRole, group: MenuGroupId): boolean {
  return getRolePermissions(role).allowedMenuGroups.includes(group);
}

export function canAccessView(role: UserRole, view: ActiveView): boolean {
  return getRolePermissions(role).allowedViews.includes(view);
}

export function sanitizeViewForRole(role: UserRole, requestedView: ActiveView): ActiveView {
  if (canAccessView(role, requestedView)) {
    return requestedView;
  }
  if (role === 'Project Manager') {
    if (requestedView === 'rab' || requestedView === 'dashboard' || requestedView.startsWith('fin_')) {
      return 'pm_financial';
    }
    return 'pm_overview';
  }
  return getDefaultViewForRole(role);
}
