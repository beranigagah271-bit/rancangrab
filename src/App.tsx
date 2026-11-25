/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccountModal, type AccountModalTab } from './components/AccountModal.tsx';
import { AccountingDashboardView } from './components/AccountingDashboardView.tsx';
import { AccountingReportsView } from './components/AccountingReportsView.tsx';
import { AhspBuilderView } from './components/AhspBuilderView.tsx';
import { AuditHistoryView } from './components/AuditHistoryView.tsx';
import { CompanyExpenseView } from './components/CompanyExpenseView.tsx';
import { CompanyIncomeView } from './components/CompanyIncomeView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import {
  type DualControlAppliedPayload,
  DualControlQueueView,
} from './components/DualControlQueueView.tsx';
import { DualControlUserView } from './components/DualControlUserView.tsx';
import { EditProjectModal } from './components/EditProjectModal.tsx';
import { EstimatorApprovalModal } from './components/EstimatorApprovalModal.tsx';
import { ImportDocumentModal } from './components/ImportDocumentModal.tsx';
import { InitialCapitalView } from './components/InitialCapitalView.tsx';
import { LoginView, type LogoutSummaryInfo } from './components/LoginView.tsx';
import { MigrationImportModal } from './components/MigrationImportModal.tsx';
import { NewProjectModal } from './components/NewProjectModal.tsx';
import { PeriodLedgerView } from './components/PeriodLedgerView.tsx';
import { PrintReportView } from './components/PrintReportView.tsx';
import {
  ProjectManagementView,
  type ProjectManagementSubView,
} from './components/ProjectManagementViews.tsx';
import { RabBuilderView } from './components/RabBuilderView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { UnitPriceDbView } from './components/UnitPriceDbView.tsx';
import {
  FinancialEcosystemProvider,
  useFinancialEcosystem,
} from './context/FinancialEcosystemContext.tsx';
import { useLanguage } from './context/LanguageContext.tsx';
import { UiDensityProvider } from './context/UiDensityContext.tsx';
import type {
  ActiveView,
  AhspRecipe,
  AuthSessionResponse,
  AuthUser,
  BackupRestoreResult,
  CompanyAccountingState,
  MigrationImportResult,
  ProjectStatus,
  RabDatabaseState,
  RabProject,
  ResourceCategory,
  UnitPriceItem,
} from './types/rab.ts';
import {
  computeProjectSummary,
  exportProjectRabToCsv,
  isApprovedRecord,
} from './utils/calculations.ts';
import {
  canAccessView,
  getDefaultViewForRole,
  getRolePermissions,
  sanitizeViewForRole,
} from './utils/rbac.ts';

interface AppWorkspaceProps {
  authToken: string;
  currentUser: AuthUser;
  dbState: RabDatabaseState | null;
  loading: boolean;
  error: string | null;
  activeProjectId: string;
  setActiveProjectId: React.Dispatch<React.SetStateAction<string>>;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onLoadInitialData: () => Promise<void>;
  onResetDbState: (nextDb: RabDatabaseState) => void;
  onUpdateDbState: React.Dispatch<React.SetStateAction<RabDatabaseState | null>>;
  onClearSession: () => void;
  onLogout: () => Promise<void>;
}

function AppWorkspace({
  authToken,
  currentUser,
  dbState,
  loading,
  error,
  activeProjectId,
  setActiveProjectId,
  apiFetch,
  onLoadInitialData,
  onResetDbState,
  onUpdateDbState,
  onClearSession,
  onLogout,
}: AppWorkspaceProps) {
  const { t, language } = useLanguage();
  const ecosystem = useFinancialEcosystem()!;

  const perms = useMemo(() => getRolePermissions(currentUser.role), [currentUser.role]);
  const [activeView, setActiveView] = useState<ActiveView>(() =>
    getDefaultViewForRole(currentUser.role),
  );

  // Enforce route guard whenever activeView or user role changes
  useEffect(() => {
    if (!canAccessView(currentUser.role, activeView)) {
      setActiveView(sanitizeViewForRole(currentUser.role, activeView));
    }
  }, [currentUser.role, activeView]);

  const navigateSafely = useCallback(
    (requestedView: ActiveView) => {
      setActiveView(sanitizeViewForRole(currentUser.role, requestedView));
    },
    [currentUser.role],
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showEditProjectModal, setShowEditProjectModal] = useState(false);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<AccountModalTab>('password');
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showMigrationModal, setShowMigrationModal] = useState(false);
  const [pendingAccountApprovals, setPendingAccountApprovals] = useState<number>(0);
  const [pendingDualControlCount, setPendingDualControlCount] = useState<number>(0);

  useEffect(() => {
    if (!perms.canCreatePendingUsers && !perms.canReviewPendingUsers) {
      setPendingAccountApprovals(0);
      return;
    }
    let cancelled = false;
    apiFetch('/api/auth/users')
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { pendingCount?: number };
        if (!cancelled && typeof data.pendingCount === 'number') {
          setPendingAccountApprovals(data.pendingCount);
        }
      })
      .catch(() => {
        // Ignore transient badge poll failure
      });
    return () => {
      cancelled = true;
    };
  }, [
    apiFetch,
    perms.canCreatePendingUsers,
    perms.canReviewPendingUsers,
    activeView,
    ecosystem.dualControlRevision,
  ]);

  useEffect(() => {
    if (!perms.canReviewDualControl) {
      setPendingDualControlCount(0);
      return;
    }
    let cancelled = false;
    apiFetch('/api/dual-control/requests')
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { pendingCount?: number };
        if (!cancelled && typeof data.pendingCount === 'number') {
          setPendingDualControlCount(data.pendingCount);
        }
      })
      .catch(() => {
        // Ignore transient badge poll failure
      });
    return () => {
      cancelled = true;
    };
  }, [apiFetch, perms.canReviewDualControl, activeView, ecosystem.dualControlRevision]);

  const activeProject = useMemo(() => {
    if (!dbState) return undefined;
    return dbState.projects.find((p) => p.id === activeProjectId) || dbState.projects[0];
  }, [dbState, activeProjectId]);

  const activeSummary = useMemo(() => {
    if (!activeProject || !dbState) return null;
    return (
      ecosystem.projectSummaryById.get(activeProject.id) ||
      computeProjectSummary(activeProject, dbState.unitPrices, dbState.ahspRecipes, language)
    );
  }, [activeProject, dbState, ecosystem.projectSummaryById, language]);

  // Stable UI callbacks to prevent cascading re-renders across heavy charts/tables
  const handleSelectAlertTarget = useCallback(
    (projectId: string, view: ActiveView) => {
      setActiveProjectId(projectId);
      setActiveView(sanitizeViewForRole(currentUser.role, view));
    },
    [currentUser.role, setActiveProjectId],
  );

  const handleOpenMobileNav = useCallback(() => setMobileNavOpen(true), []);
  const handleCloseMobileNav = useCallback(() => setMobileNavOpen(false), []);
  const handleOpenNewProject = useCallback(() => {
    if (!perms.canCreateOrDeleteProject) return;
    setShowNewProjectModal(true);
  }, [perms.canCreateOrDeleteProject]);
  const handleOpenEditProject = useCallback(() => {
    if (!perms.canManageRabStructure) return;
    setShowEditProjectModal(true);
  }, [perms.canManageRabStructure]);
  const handleOpenApproveModal = useCallback(() => {
    if (!perms.canApproveRabAndDocuments) return;
    setShowApproveModal(true);
  }, [perms.canApproveRabAndDocuments]);
  const handleOpenAccountModal = useCallback(() => {
    setAccountModalTab('password');
    setShowAccountModal(true);
  }, []);
  const handleOpenBackupModal = useCallback(() => {
    if (!perms.canManageUsersAndBackup) return;
    setAccountModalTab('backup');
    setShowAccountModal(true);
  }, [perms.canManageUsersAndBackup]);
  const handleOpenPrintReport = useCallback(() => setShowPrintModal(true), []);
  const handleOpenImportModal = useCallback(() => {
    if (!perms.canImportDocuments) return;
    setShowImportModal(true);
  }, [perms.canImportDocuments]);

  const handleBackupRestored = useCallback(
    (result: BackupRestoreResult) => {
      onUpdateDbState(result.dbState);
      ecosystem.setAccountingState(result.accountingState);
      ecosystem.setLoanLedgerState(result.loanLedgerState);
      setActiveProjectId((prev) => {
        if (prev && result.dbState.projects.some((p) => p.id === prev)) return prev;
        return result.dbState.projects[0]?.id || '';
      });
    },
    [ecosystem, onUpdateDbState, setActiveProjectId],
  );

  const handleOpenMigrationModal = useCallback(() => {
    if (!perms.canManageUsersAndBackup) return;
    setShowMigrationModal(true);
  }, [perms.canManageUsersAndBackup]);

  const handleMigrationApplied = useCallback(
    (result: MigrationImportResult) => {
      onUpdateDbState(result.dbState);
      ecosystem.setAccountingState(result.accountingState);
      ecosystem.setLoanLedgerState(result.loanLedgerState);
      setActiveProjectId((prev) => {
        if (prev && result.dbState.projects.some((p) => p.id === prev)) return prev;
        return result.dbState.projects[0]?.id || '';
      });
      ecosystem.bumpDualControlRevision();
    },
    [ecosystem, onUpdateDbState, setActiveProjectId],
  );

  const handleProjectSaved = useCallback(
    (saved: RabProject) => {
      onUpdateDbState((prev) =>
        prev
          ? { ...prev, projects: prev.projects.map((p) => (p.id === saved.id ? saved : p)) }
          : prev,
      );
    },
    [onUpdateDbState],
  );

  const handleUpdateProject = useCallback(
    async (updated: RabProject) => {
      const res = await apiFetch(`/api/projects/${updated.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errUpdateProject);
      }
      const body = (await res.json()) as
        | RabProject
        | { pendingApproval?: boolean; message?: string; project?: RabProject };
      const saved =
        'project' in body && body.project ? body.project : (body as RabProject);
      onUpdateDbState((prev) =>
        prev
          ? { ...prev, projects: prev.projects.map((p) => (p.id === saved.id ? saved : p)) }
          : prev,
      );
      if ('pendingApproval' in body && body.pendingApproval) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcProjectUpdateSubmitted);
        ecosystem.bumpDualControlRevision();
      }
    },
    [apiFetch, ecosystem, onUpdateDbState, t.app],
  );

  const handleApproveProject = useCallback(
    async (params: {
      projectId: string;
      decision: 'approved' | 'revision_requested';
      note?: string;
      compiledTotal: number;
      itemCount: number;
      divisionCount: number;
      finalizeStatus?: ProjectStatus;
    }): Promise<RabProject> => {
      const res = await apiFetch(`/api/projects/${params.projectId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: params.decision,
          note: params.note,
          compiledTotal: params.compiledTotal,
          itemCount: params.itemCount,
          divisionCount: params.divisionCount,
          finalizeStatus: params.finalizeStatus,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errApproveRab);
      }
      const saved = (await res.json()) as RabProject;
      onUpdateDbState((prev) =>
        prev
          ? { ...prev, projects: prev.projects.map((p) => (p.id === saved.id ? saved : p)) }
          : prev,
      );
      return saved;
    },
    [apiFetch, onUpdateDbState, t.app],
  );

  const handleCreateProject = useCallback(
    async (payload: Omit<RabProject, 'id' | 'updatedAt'>) => {
      const res = await apiFetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errCreateProject);
      }
      const body = (await res.json()) as
        | RabProject
        | { pendingApproval?: boolean; message?: string; project?: RabProject };
      const created =
        'project' in body && body.project ? body.project : (body as RabProject);
      onUpdateDbState((prev) =>
        prev ? { ...prev, projects: [created, ...prev.projects] } : prev,
      );
      if ('pendingApproval' in body && body.pendingApproval) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcProjectCreateSubmitted);
        ecosystem.bumpDualControlRevision();
      }
      setActiveProjectId(created.id);
      setActiveView('rab');
    },
    [apiFetch, ecosystem, onUpdateDbState, setActiveProjectId, t.app],
  );

  const handleDuplicateProject = useCallback(
    async (source: RabProject) => {
      const { id: _id, updatedAt: _upd, ...rest } = source;
      await handleCreateProject({
        ...rest,
        code: `${source.code}-COPY`,
        name: `${source.name} ${t.app.copySuffix}`,
      });
    },
    [handleCreateProject, t.app.copySuffix],
  );

  const handleDeleteProject = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errDeleteProject);
      }
      const body = (await res.json().catch(() => null)) as {
        pendingApproval?: boolean;
        message?: string;
        deleted?: string | null;
      } | null;
      if (body?.pendingApproval && !body.deleted) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcProjectDeleteSubmitted);
        ecosystem.bumpDualControlRevision();
        return;
      }
      onUpdateDbState((prev) => {
        if (!prev) return prev;
        const remaining = prev.projects.filter((p) => p.id !== id);
        if (activeProjectId === id) {
          setActiveProjectId(remaining[0]?.id || '');
        }
        return { ...prev, projects: remaining };
      });
      ecosystem.bumpDualControlRevision();
    },
    [apiFetch, ecosystem, onUpdateDbState, activeProjectId, setActiveProjectId, t.app],
  );

  const handleUpdateUnitPrice = useCallback(
    async (id: string, patch: Partial<UnitPriceItem> & { priceNote?: string }) => {
      const res = await apiFetch(`/api/unit-prices/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errUpdateUnitPrice);
      }
      const body = (await res.json()) as
        | UnitPriceItem
        | { pendingApproval?: boolean; message?: string; item?: UnitPriceItem };
      const saved = 'item' in body && body.item ? body.item : (body as UnitPriceItem);
      onUpdateDbState((prev) =>
        prev
          ? { ...prev, unitPrices: prev.unitPrices.map((u) => (u.id === saved.id ? saved : u)) }
          : prev,
      );
      if ('pendingApproval' in body && body.pendingApproval) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcUnitPriceUpdateSubmitted);
        ecosystem.bumpDualControlRevision();
      }
    },
    [apiFetch, ecosystem, onUpdateDbState, t.app],
  );

  const handleCreateUnitPrice = useCallback(
    async (payload: Omit<UnitPriceItem, 'id' | 'updatedAt' | 'priceHistory'>) => {
      const res = await apiFetch('/api/unit-prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errCreateUnitPrice);
      }
      const body = (await res.json()) as
        | UnitPriceItem
        | { pendingApproval?: boolean; message?: string; item?: UnitPriceItem };
      const created = 'item' in body && body.item ? body.item : (body as UnitPriceItem);
      onUpdateDbState((prev) =>
        prev ? { ...prev, unitPrices: [created, ...prev.unitPrices] } : prev,
      );
      if ('pendingApproval' in body && body.pendingApproval) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcUnitPriceCreateSubmitted);
        ecosystem.bumpDualControlRevision();
      }
    },
    [apiFetch, ecosystem, onUpdateDbState, t.app],
  );

  const handleEscalatePrices = useCallback(
    async (category: ResourceCategory | 'all', percent: number, note?: string) => {
      const res = await apiFetch('/api/unit-prices/escalate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, percent, note }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errEscalatePrices);
      }
      const body = (await res.json()) as
        | UnitPriceItem[]
        | { pendingApproval?: boolean; message?: string; unitPrices?: UnitPriceItem[] };
      const updatedList = Array.isArray(body) ? body : body.unitPrices;
      if (updatedList) {
        onUpdateDbState((prev) => (prev ? { ...prev, unitPrices: updatedList } : prev));
      }
      if (!Array.isArray(body) && body.pendingApproval) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcUnitPriceEscalateSubmitted);
        ecosystem.bumpDualControlRevision();
      }
    },
    [apiFetch, ecosystem, onUpdateDbState, t.app],
  );

  const handleCreateAhsp = useCallback(
    async (payload: Omit<AhspRecipe, 'id'>): Promise<AhspRecipe> => {
      const res = await apiFetch('/api/ahsp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errCreateAhsp);
      }
      const body = (await res.json()) as
        | AhspRecipe
        | { pendingApproval?: boolean; message?: string; recipe?: AhspRecipe };
      const created = 'recipe' in body && body.recipe ? body.recipe : (body as AhspRecipe);
      onUpdateDbState((prev) =>
        prev ? { ...prev, ahspRecipes: [created, ...prev.ahspRecipes] } : prev,
      );
      if ('pendingApproval' in body && body.pendingApproval) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcAhspCreateSubmitted);
        ecosystem.bumpDualControlRevision();
      }
      return created;
    },
    [apiFetch, ecosystem, onUpdateDbState, t.app],
  );

  const handleUpdateAhsp = useCallback(
    async (recipe: AhspRecipe) => {
      const res = await apiFetch(`/api/ahsp/${recipe.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recipe),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errUpdateAhsp);
      }
      const body = (await res.json()) as
        | AhspRecipe
        | { pendingApproval?: boolean; message?: string; recipe?: AhspRecipe };
      const saved = 'recipe' in body && body.recipe ? body.recipe : (body as AhspRecipe);
      onUpdateDbState((prev) =>
        prev
          ? { ...prev, ahspRecipes: prev.ahspRecipes.map((a) => (a.id === saved.id ? saved : a)) }
          : prev,
      );
      if ('pendingApproval' in body && body.pendingApproval) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcAhspUpdateSubmitted);
        ecosystem.bumpDualControlRevision();
      }
    },
    [apiFetch, ecosystem, onUpdateDbState, t.app],
  );

  const handleDeleteAhsp = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/ahsp/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || t.app.errDeleteAhsp);
      }
      const body = (await res.json().catch(() => null)) as {
        pendingApproval?: boolean;
        message?: string;
        deleted?: string | null;
      } | null;
      if (body?.pendingApproval && !body.deleted) {
        ecosystem.emitDualControlNotice(body.message || t.app.dcAhspDeleteSubmitted);
        ecosystem.bumpDualControlRevision();
        return;
      }
      onUpdateDbState((prev) =>
        prev ? { ...prev, ahspRecipes: prev.ahspRecipes.filter((a) => a.id !== id) } : prev,
      );
      ecosystem.bumpDualControlRevision();
    },
    [apiFetch, ecosystem, onUpdateDbState, t.app],
  );

  const handleDualControlApplied = useCallback(
    (payload: DualControlAppliedPayload) => {
      if (payload.dbState) {
        onUpdateDbState(payload.dbState);
        setActiveProjectId((prev) => {
          if (prev && payload.dbState!.projects.some((p) => p.id === prev)) return prev;
          return payload.dbState!.projects[0]?.id || '';
        });
      }
      if (payload.accountingState) {
        ecosystem.setAccountingState(payload.accountingState);
      }
      if (payload.loanLedgerState) {
        ecosystem.setLoanLedgerState(payload.loanLedgerState);
      }
      ecosystem.bumpDualControlRevision();
    },
    [ecosystem, onUpdateDbState, setActiveProjectId],
  );

  const handleResetDemo = useCallback(async () => {
    const res = await apiFetch('/api/reset-demo', { method: 'POST' });
    if (!res.ok) return;
    const data = (await res.json()) as RabDatabaseState & {
      accountingState?: CompanyAccountingState;
    };
    onResetDbState({
      unitPrices: data.unitPrices,
      ahspRecipes: data.ahspRecipes,
      projects: data.projects,
    });
    if (data.accountingState) {
      ecosystem.setAccountingState(data.accountingState);
    }
    setActiveProjectId(data.projects[0]?.id || '');
    ecosystem.bumpDualControlRevision();
  }, [apiFetch, ecosystem, onResetDbState, setActiveProjectId]);

  const handleExportCsv = useCallback(() => {
    if (!activeSummary) return;
    const csv = exportProjectRabToCsv(activeSummary, language);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `RAB_${activeSummary.project.code}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [activeSummary, language]);

  if (loading && !dbState) {
    return (
      <div className="flex min-h-screen bg-slate-50">
        <div className="hidden w-[264px] shrink-0 bg-slate-900 lg:block" />
        <div className="flex-1 p-6 space-y-6">
          <div className="h-12 w-full animate-pulse rounded-lg bg-slate-200" />
          <div className="grid grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-lg bg-slate-200" />
            ))}
          </div>
          <div className="h-80 animate-pulse rounded-lg bg-slate-200" />
        </div>
      </div>
    );
  }

  if (error || !dbState) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
          <h1 className="text-base font-semibold text-slate-900">{t.app.loadFailedTitle}</h1>
          <p className="mt-2 text-xs text-slate-600">{error || t.app.dataUnavailable}</p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={onLoadInitialData}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              {t.app.reloadData}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {t.common.logOut}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const {
    accountingState,
    loanLedgerState,
    loanLedgerSyncing,
    allModulesSyncing,
    portfolioSummaries,
    portfolioAlerts,
    accountingSummary,
    reconciliationByProjectId,
    headerSyncStatus,
  } = ecosystem;

  const isAdmin = currentUser.role === 'Administrator';
  const safeActiveView = sanitizeViewForRole(currentUser.role, activeView);

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar
        activeView={safeActiveView}
        onSelectView={navigateSafely}
        projects={dbState.projects}
        activeProjectId={activeProject?.id || ''}
        onSelectProject={setActiveProjectId}
        onOpenNewProject={handleOpenNewProject}
        onResetDemo={handleResetDemo}
        currentUser={currentUser}
        pendingAccountApprovals={pendingAccountApprovals}
        pendingDualControlCount={pendingDualControlCount}
        onOpenAccountModal={handleOpenAccountModal}
        onOpenBackupModal={isAdmin ? handleOpenBackupModal : undefined}
        onLogout={onLogout}
        mobileOpen={mobileNavOpen}
        onCloseMobile={handleCloseMobileNav}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          activeView={safeActiveView}
          activeProject={activeProject}
          currentUser={currentUser}
          alerts={portfolioAlerts}
          syncStatus={headerSyncStatus}
          onSelectAlertTarget={handleSelectAlertTarget}
          onOpenMobileNav={handleOpenMobileNav}
          onExportCsv={handleExportCsv}
          onOpenPrintReport={handleOpenPrintReport}
          onOpenNewProject={handleOpenNewProject}
          onOpenAccountModal={handleOpenAccountModal}
          onLogout={onLogout}
        />

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6 no-print">
          {ecosystem.dualControlNotice && (
            <div
              role="status"
              className="mb-5 flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-950 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <div>
                  <span className="font-semibold">{t.dualControl.activeBannerPrefix}</span>{' '}
                  {ecosystem.dualControlNotice}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {perms.canReviewDualControl && safeActiveView !== 'dual_control_queue' && (
                  <button
                    type="button"
                    onClick={() => navigateSafely('dual_control_queue')}
                    className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    {t.dualControl.openApprovalQueue}
                  </button>
                )}
                <button
                  type="button"
                  onClick={ecosystem.clearDualControlNotice}
                  aria-label={t.dualControl.closeNoticeAria}
                  className="rounded-lg p-1 text-blue-700 hover:bg-blue-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {perms.canReviewDualControl &&
            pendingDualControlCount > 0 &&
            safeActiveView !== 'dual_control_queue' && (
              <div className="mb-5 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <span className="font-semibold">
                      {t.dualControl.pendingQueueBannerTitle(pendingDualControlCount)}
                    </span>{' '}
                    {t.dualControl.pendingQueueBannerBody}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigateSafely('dual_control_queue')}
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-800 whitespace-nowrap"
                >
                  {t.dualControl.reviewPendingQueue}
                </button>
              </div>
            )}

          {safeActiveView === 'fin_dashboard' && accountingState && accountingSummary && (
            <AccountingDashboardView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              portfolioSummaries={portfolioSummaries}
              accountingSummary={accountingSummary}
              activeProjectId={activeProject?.id || ''}
              userRole={currentUser.role}
              loanLedgerState={loanLedgerState}
              loanLedgerSyncing={loanLedgerSyncing}
              syncingAll={allModulesSyncing}
              onSelectProject={setActiveProjectId}
              onAddLoan={ecosystem.addLoan}
              onUpdateLoan={ecosystem.updateLoan}
              onDeleteLoan={ecosystem.deleteLoan}
              onPushLoanLedgerJournal={ecosystem.pushLoanLedgerJournal}
              onSyncAllModules={ecosystem.syncAllModules}
              onOpenBackupModal={isAdmin ? handleOpenBackupModal : undefined}
              onOpenMigrationModal={isAdmin ? handleOpenMigrationModal : undefined}
              onNavigate={navigateSafely}
              onUpdateCompanyName={ecosystem.updateCompanyName}
            />
          )}

          {safeActiveView === 'fin_capital' && accountingState && accountingSummary && (
            <InitialCapitalView
              accounting={accountingState}
              accountingSummary={accountingSummary}
              canManage={isAdmin}
              onAddCapital={ecosystem.addCapital}
              onUpdateCapital={ecosystem.updateCapital}
              onDeleteCapital={ecosystem.deleteCapital}
            />
          )}

          {safeActiveView === 'fin_income' && accountingState && (
            <CompanyIncomeView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              canManage={isAdmin}
              onAddIncome={ecosystem.addIncome}
              onUpdateIncome={ecosystem.updateIncome}
              onDeleteIncome={ecosystem.deleteIncome}
            />
          )}

          {safeActiveView === 'fin_expense' && accountingState && accountingSummary && (
            <CompanyExpenseView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              accountingSummary={accountingSummary}
              canManage={isAdmin}
              apiFetch={apiFetch}
              onAddExpense={ecosystem.addExpense}
              onUpdateExpense={ecosystem.updateExpense}
              onDeleteExpense={ecosystem.deleteExpense}
            />
          )}

          {safeActiveView === 'fin_periods' && accountingState && (
            <PeriodLedgerView accounting={accountingState} loanLedgerState={loanLedgerState} />
          )}

          {safeActiveView === 'fin_reports' && accountingState && accountingSummary && (
            <AccountingReportsView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              portfolioSummaries={portfolioSummaries}
              accountingSummary={accountingSummary}
            />
          )}

          {safeActiveView === 'dashboard' && activeSummary && (
            <DashboardView
              summary={activeSummary}
              canEditProject={perms.canManageRabStructure}
              canApprove={perms.canApproveRabAndDocuments}
              onNavigate={navigateSafely}
              onOpenEditProject={handleOpenEditProject}
              onOpenApproveModal={handleOpenApproveModal}
            />
          )}

          {safeActiveView === 'rab' && activeSummary && (
            <RabBuilderView
              summary={activeSummary}
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              canEdit={perms.canManageRabStructure}
              canApprove={perms.canApproveRabAndDocuments}
              onUpdateProject={handleUpdateProject}
              onOpenEditProject={handleOpenEditProject}
              onOpenApproveModal={handleOpenApproveModal}
              onOpenImportModal={handleOpenImportModal}
            />
          )}

          {safeActiveView === 'ahsp' && (
            <AhspBuilderView
              ahspRecipes={dbState.ahspRecipes}
              unitPrices={dbState.unitPrices}
              projects={dbState.projects}
              regionalIndex={activeProject?.regionalIndex || 1}
              userRole={currentUser.role}
              onCreateAhsp={handleCreateAhsp}
              onUpdateAhsp={handleUpdateAhsp}
              onDeleteAhsp={handleDeleteAhsp}
            />
          )}

          {safeActiveView === 'database' && (
            <UnitPriceDbView
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              projects={dbState.projects}
              canEdit={perms.canManageMasterData}
              onUpdateUnitPrice={handleUpdateUnitPrice}
              onCreateUnitPrice={handleCreateUnitPrice}
              onEscalatePrices={handleEscalatePrices}
            />
          )}

          {safeActiveView === 'history' && <AuditHistoryView apiFetch={apiFetch} />}

          {(safeActiveView === 'pm_overview' ||
            safeActiveView === 'pm_planning' ||
            safeActiveView === 'pm_progress' ||
            safeActiveView === 'pm_financial' ||
            safeActiveView === 'pm_reports') &&
            activeSummary && (
              <ProjectManagementView
                mode={safeActiveView as ProjectManagementSubView}
                summary={activeSummary}
                unitPrices={dbState.unitPrices}
                ahspRecipes={dbState.ahspRecipes}
                portfolioSummaries={portfolioSummaries}
                portfolioAlerts={portfolioAlerts}
                currentUser={currentUser}
                apiFetch={apiFetch}
                reconciliationByProjectId={reconciliationByProjectId}
                onSelectProject={setActiveProjectId}
                onNavigate={navigateSafely}
                onUpdateProject={handleUpdateProject}
                onProjectSaved={handleProjectSaved}
                onOpenNewProject={handleOpenNewProject}
                onOpenEditProject={handleOpenEditProject}
                onOpenApproveModal={handleOpenApproveModal}
                onOpenPrintReport={handleOpenPrintReport}
                onOpenImportModal={handleOpenImportModal}
                onExportCsv={handleExportCsv}
              />
            )}
          {safeActiveView === 'dual_control_queue' && perms.canReviewDualControl && (
            <DualControlQueueView
              currentUser={currentUser}
              apiFetch={apiFetch}
              onPendingCountChange={setPendingDualControlCount}
              onDualControlApplied={handleDualControlApplied}
            />
          )}

          {safeActiveView === 'user_management' && perms.canCreatePendingUsers && (
            <DualControlUserView
              mode="maker"
              currentUser={currentUser}
              apiFetch={apiFetch}
              onPendingCountChange={setPendingAccountApprovals}
              onQueueMutated={ecosystem.bumpDualControlRevision}
            />
          )}

          {safeActiveView === 'account_approval' && perms.canReviewPendingUsers && (
            <DualControlUserView
              mode="checker"
              currentUser={currentUser}
              apiFetch={apiFetch}
              onPendingCountChange={setPendingAccountApprovals}
              onQueueMutated={ecosystem.bumpDualControlRevision}
            />
          )}
        </main>
      </div>

      {showNewProjectModal && perms.canCreateOrDeleteProject && (
        <NewProjectModal
          onClose={() => setShowNewProjectModal(false)}
          onCreateProject={handleCreateProject}
        />
      )}

      {showEditProjectModal && perms.canManageRabStructure && activeProject && (
        <EditProjectModal
          project={activeProject}
          canDelete={isAdmin && dbState.projects.length > 1}
          canDuplicate={perms.canCreateOrDeleteProject}
          canSave={perms.canManageRabStructure}
          onClose={() => setShowEditProjectModal(false)}
          onSaveProject={handleUpdateProject}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
          onOpenIdentityDocs={() => navigateSafely('pm_planning')}
        />
      )}

      {showAccountModal && (
        <AccountModal
          currentUser={currentUser}
          authToken={authToken}
          defaultTab={accountModalTab}
          onBackupRestored={handleBackupRestored}
          onClose={() => setShowAccountModal(false)}
          onSessionInvalid={onClearSession}
        />
      )}

      {showApproveModal && perms.canApproveRabAndDocuments && activeSummary && (
        <EstimatorApprovalModal
          summary={activeSummary}
          currentUser={currentUser}
          onClose={() => setShowApproveModal(false)}
          onApproveProject={handleApproveProject}
        />
      )}

      {showPrintModal && activeSummary && (
        <PrintReportView summary={activeSummary} onClose={() => setShowPrintModal(false)} />
      )}

      {showImportModal && perms.canImportDocuments && activeProject && (
        <ImportDocumentModal
          activeProject={activeProject}
          apiFetch={apiFetch}
          onClose={() => setShowImportModal(false)}
          onApplyToActiveProject={async (updated) => {
            await handleUpdateProject(updated);
            navigateSafely('rab');
          }}
          onCreateNewProject={handleCreateProject}
        />
      )}

      {showMigrationModal && isAdmin && (
        <MigrationImportModal
          apiFetch={apiFetch}
          onClose={() => setShowMigrationModal(false)}
          onMigrationApplied={handleMigrationApplied}
        />
      )}
    </div>
  );
}

export default function App() {
  const { t, intlLocale } = useLanguage();
  // Keep authToken exclusively in memory rather than localStorage for stronger session security
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(false);

  const [dbState, setDbState] = useState<RabDatabaseState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [logoutSummary, setLogoutSummary] = useState<LogoutSummaryInfo | null>(null);

  const clearSession = useCallback(() => {
    setAuthToken(null);
    setCurrentUser(null);
    setDbState(null);
  }, []);

  const apiFetch = useCallback(
    async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && !headers.has('X-Client-Timezone')) {
        headers.set('X-Client-Timezone', tz);
      }
      const res = await fetch(input, { ...init, headers });
      if (res.status === 401) {
        clearSession();
        throw new Error(t.errors.sessionExpired);
      }
      return res;
    },
    [authToken, clearSession, t.errors.sessionExpired],
  );

  // Verify active in-memory token if user is not yet loaded
  useEffect(() => {
    if (!authToken || currentUser) {
      setAuthChecking(false);
      return;
    }
    let cancelled = false;
    setAuthChecking(true);
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Token invalid');
        const data = (await res.json()) as { user: AuthUser };
        if (!cancelled) setCurrentUser(data.user);
      })
      .catch(() => {
        if (!cancelled) clearSession();
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken, currentUser, clearSession]);

  const loadInitialProjects = useCallback(async () => {
    if (!authToken || !currentUser) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/state');
      if (!res.ok) throw new Error(t.errors.failedLoadRabState);
      const data = (await res.json()) as RabDatabaseState;
      setDbState(data);
      setActiveProjectId((prev) => {
        if (prev && data.projects.some((p) => p.id === prev)) return prev;
        return data.projects[0]?.id || '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errors.genericLoadError);
    } finally {
      setLoading(false);
    }
  }, [authToken, currentUser, apiFetch, t.errors.failedLoadRabState, t.errors.genericLoadError]);

  const handleAuthenticated = useCallback((session: AuthSessionResponse) => {
    setLogoutSummary(null);
    setAuthToken(session.token);
    setCurrentUser(session.user);
    setError(null);
  }, []);

  const handleLogout = useCallback(async () => {
    const exitingUser = currentUser;
    if (authToken) {
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${authToken}`,
            ...(tz ? { 'X-Client-Timezone': tz } : {}),
          },
        });
      } catch {
        // Ignore network errors during logout
      }
    }
    if (exitingUser) {
      const nowTime = new Date().toLocaleTimeString(intlLocale, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLogoutSummary({
        loggedOutAt: nowTime,
      });
    }
    clearSession();
  }, [authToken, currentUser, clearSession, intlLocale]);

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-sm space-y-3 rounded-lg border border-slate-200 bg-white p-6 text-center">
          <div className="mx-auto h-5 w-32 animate-pulse rounded bg-slate-200" />
          <p className="text-xs text-slate-500">{t.common.loadingVerifySession}</p>
        </div>
      </div>
    );
  }

  if (!authToken || !currentUser) {
    return <LoginView onAuthenticated={handleAuthenticated} logoutSummary={logoutSummary} />;
  }

  return (
    <UiDensityProvider>
      <FinancialEcosystemProvider
        authenticated={Boolean(authToken && currentUser)}
        dbState={dbState}
        apiFetch={apiFetch}
        onApplySyncedDbState={setDbState}
      >
        <EcosystemBootstrap
          onMountLoad={loadInitialProjects}
          authToken={authToken}
          currentUser={currentUser}
          dbState={dbState}
          loading={loading}
          error={error}
          activeProjectId={activeProjectId}
          setActiveProjectId={setActiveProjectId}
          apiFetch={apiFetch}
          onResetDbState={setDbState}
          onUpdateDbState={setDbState}
          onClearSession={clearSession}
          onLogout={handleLogout}
        />
      </FinancialEcosystemProvider>
    </UiDensityProvider>
  );
}

function EcosystemBootstrap(
  props: Omit<AppWorkspaceProps, 'onLoadInitialData'> & { onMountLoad: () => Promise<void> },
) {
  const ecosystem = useFinancialEcosystem()!;
  const { loadAccounting, loadLoanLedger } = ecosystem;
  const { onMountLoad, currentUser } = props;
  const isPmExclusive = currentUser.role === 'Project Manager';

  const loadAll = useCallback(async () => {
    if (isPmExclusive) {
      await onMountLoad();
      return;
    }
    await Promise.all([onMountLoad(), loadAccounting(), loadLoanLedger()]);
  }, [onMountLoad, loadAccounting, loadLoanLedger, isPmExclusive]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return <AppWorkspace {...props} onLoadInitialData={loadAll} />;
}
