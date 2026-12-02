/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Bell, CheckCircle2, CloudOff, GitBranch, RefreshCw, ShieldCheck, WifiOff, X, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountModal, type AccountModalTab } from './components/AccountModal.tsx';
import { AccountingDashboardView } from './components/AccountingDashboardView.tsx';
import { AccountingReportsView } from './components/AccountingReportsView.tsx';
import { AhspBuilderView } from './components/AhspBuilderView.tsx';
import { AuditHistoryView } from './components/AuditHistoryView.tsx';
import { CoaJournalView } from './components/CoaJournalView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { FinancialStatementsView } from './components/FinancialStatementsView.tsx';
import {
  GeneralLedgerHubView,
  type GeneralLedgerTab,
} from './components/GeneralLedgerHubView.tsx';
import {
  GlobalSearchModal,
  type GlobalSearchSelection,
} from './components/GlobalSearchModal.tsx';
import { HrPayrollView } from './components/HrPayrollView.tsx';
import { TaxRecapView } from './components/TaxRecapView.tsx';
import {
  type DualControlAppliedPayload,
  DualControlQueueView,
} from './components/DualControlQueueView.tsx';
import { DualControlUserView } from './components/DualControlUserView.tsx';
import { EditProjectModal } from './components/EditProjectModal.tsx';
import { EstimatorApprovalModal } from './components/EstimatorApprovalModal.tsx';
import { IdleSessionMonitor } from './components/IdleSessionMonitor.tsx';
import { ImportDocumentModal } from './components/ImportDocumentModal.tsx';
import { LoginView, type LogoutSummaryInfo } from './components/LoginView.tsx';
import { MigrationImportModal } from './components/MigrationImportModal.tsx';
import { NewProjectModal } from './components/NewProjectModal.tsx';
import { PipelineView } from './components/PipelineView.tsx';
import { PrintReportView } from './components/PrintReportView.tsx';
import {
  ProjectManagementView,
  type ProjectManagementSubView,
} from './components/ProjectManagementViews.tsx';
import { RabBuilderView } from './components/RabBuilderView.tsx';
import { RabVersionHistoryModal } from './components/RabVersionHistoryModal.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { UnitPriceDbView } from './components/UnitPriceDbView.tsx';
import { VendorDirectoryView } from './components/VendorDirectoryView.tsx';
import {
  FinancialEcosystemProvider,
  useFinancialEcosystem,
} from './context/FinancialEcosystemContext.tsx';
import { useLanguage } from './context/LanguageContext.tsx';
import { NavigationProvider, useNavigation } from './context/NavigationContext.tsx';
import { OfflineSyncProvider, useOfflineSync } from './context/OfflineSyncContext.tsx';
import { UiDensityProvider } from './context/UiDensityContext.tsx';
import type {
  ActiveView,
  ActivityNotificationItem,
  AhspRecipe,
  AuthSessionResponse,
  AuthUser,
  BackupRestoreResult,
  CompanyAccountingState,
  MigrationImportResult,
  PipelineDeal,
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
  getDefaultViewForRole,
  getRolePermissions,
  sanitizeViewForRole,
} from './utils/rbac.ts';
import { isLikelyNetworkError, loadCachedRabState } from './utils/offlineStore.ts';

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
  offlineCacheAt?: string | null;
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
  offlineCacheAt,
}: AppWorkspaceProps) {
  const { t, language } = useLanguage();
  const ecosystem = useFinancialEcosystem()!;
  const nav = useNavigation();
  const offlineSync = useOfflineSync();

  useEffect(() => {
    if (offlineCacheAt) {
      offlineSync?.markUsingCachedData(offlineCacheAt);
    }
  }, [offlineCacheAt, offlineSync]);

  const perms = useMemo(() => getRolePermissions(currentUser.role), [currentUser.role]);
  const activeView = nav.location.view;
  const [queueReturnView, setQueueReturnView] = useState<'fin_dashboard' | 'dashboard'>(() =>
    getDefaultViewForRole(currentUser.role) === 'dashboard' ? 'dashboard' : 'fin_dashboard',
  );

  const navigateSafely = useCallback(
    (requestedView: ActiveView) => {
      const nextView = sanitizeViewForRole(currentUser.role, requestedView);
      if (nextView === 'dual_control_queue' && activeView !== 'dual_control_queue') {
        if (activeView === 'dashboard') {
          setQueueReturnView('dashboard');
        } else if (activeView === 'fin_dashboard' || activeView.startsWith('fin_')) {
          setQueueReturnView('fin_dashboard');
        } else if (
          activeView === 'rab' ||
          activeView === 'ahsp' ||
          activeView === 'database' ||
          activeView === 'history'
        ) {
          setQueueReturnView('dashboard');
        } else {
          setQueueReturnView(
            getDefaultViewForRole(currentUser.role) === 'dashboard'
              ? 'dashboard'
              : 'fin_dashboard',
          );
        }
      }
      nav.navigate({ view: nextView, detail: null });
    },
    [currentUser.role, activeView, nav],
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showEditProjectModal, setShowEditProjectModal] = useState(false);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showVersionHistoryModal, setShowVersionHistoryModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<AccountModalTab>('password');
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showMigrationModal, setShowMigrationModal] = useState(false);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [ledgerSearchPrefill, setLedgerSearchPrefill] = useState<{
    query: string;
    nonce: number;
  }>({ query: '', nonce: 0 });
  const [vendorSearchPrefill, setVendorSearchPrefill] = useState<{
    query: string;
    nonce: number;
  }>({ query: '', nonce: 0 });
  const [journalSearchPrefill, setJournalSearchPrefill] = useState<{
    query: string;
    nonce: number;
  }>({ query: '', nonce: 0 });
  const [pipelineSearchPrefill, setPipelineSearchPrefill] = useState<{
    query: string;
    nonce: number;
  }>({ query: '', nonce: 0 });
  const [pendingAccountApprovals, setPendingAccountApprovals] = useState<number>(0);
  const [pendingDualControlCount, setPendingDualControlCount] = useState<number>(0);
  const [activityFeed, setActivityFeed] = useState<ActivityNotificationItem[]>([]);
  const [unreadActivityCount, setUnreadActivityCount] = useState<number>(0);
  const [liveStreamConnected, setLiveStreamConnected] = useState<boolean>(false);
  const [liveActivityBanner, setLiveActivityBanner] = useState<ActivityNotificationItem | null>(
    null,
  );
  const onLoadInitialDataRef = useRef(onLoadInitialData);
  const loadPipelineRef = useRef(ecosystem.loadPipeline);
  const bumpDualControlRevisionRef = useRef(ecosystem.bumpDualControlRevision);
  useEffect(() => {
    onLoadInitialDataRef.current = onLoadInitialData;
  }, [onLoadInitialData]);
  useEffect(() => {
    loadPipelineRef.current = ecosystem.loadPipeline;
  }, [ecosystem.loadPipeline]);
  useEffect(() => {
    bumpDualControlRevisionRef.current = ecosystem.bumpDualControlRevision;
  }, [ecosystem.bumpDualControlRevision]);

  useEffect(() => {
    const handleGlobalSearchShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowGlobalSearch((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalSearchShortcut);
    return () => window.removeEventListener('keydown', handleGlobalSearchShortcut);
  }, []);

  // Hydrate recent activity logs and open real-time SSE stream with Bearer auth
  useEffect(() => {
    if (!authToken) {
      setActivityFeed([]);
      setLiveStreamConnected(false);
      return;
    }
    let cancelled = false;
    let reconnectTimer: number | undefined;
    let activeController: AbortController | null = null;

    const loadInitialFeed = async () => {
      try {
        const res = await apiFetch('/api/notifications/activity?limit=40');
        if (!res.ok) return;
        const data = (await res.json()) as { items?: ActivityNotificationItem[] };
        if (!cancelled && Array.isArray(data.items)) {
          setActivityFeed(data.items);
        }
      } catch {
        // Ignore transient activity load failure
      }
    };

    const connectStream = async () => {
      if (cancelled) return;
      activeController = new AbortController();
      try {
        const res = await fetch('/api/notifications/stream', {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: activeController.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`Stream status ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const lines = frame.split(/\r?\n/);
            let eventType = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith(':')) continue;
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (eventType === 'connected') {
              if (!cancelled) setLiveStreamConnected(true);
              continue;
            }
            if (dataLines.length === 0) continue;
            try {
              const parsed = JSON.parse(dataLines.join('\n')) as ActivityNotificationItem;
              if (!parsed?.id) continue;
              if (!cancelled) {
                setActivityFeed((prev) =>
                  prev.some((existing) => existing.id === parsed.id)
                    ? prev
                    : [parsed, ...prev].slice(0, 60),
                );
                if (parsed.actorUsername !== currentUser.username) {
                  setUnreadActivityCount((c) => c + 1);
                  setLiveActivityBanner(parsed);
                  if (
                    parsed.category === 'dual_control' ||
                    parsed.category === 'project_rab' ||
                    parsed.category === 'pipeline'
                  ) {
                    bumpDualControlRevisionRef.current();
                    void onLoadInitialDataRef.current();
                    void loadPipelineRef.current();
                  }
                } else if (
                  parsed.outcome === 'approved' ||
                  parsed.outcome === 'rejected' ||
                  parsed.outcome === 'revision'
                ) {
                  setLiveActivityBanner(parsed);
                }
              }
            } catch {
              // Ignore malformed SSE JSON payload
            }
          }
        }
      } catch {
        // Reconnect below if not cancelled
      } finally {
        if (!cancelled) {
          setLiveStreamConnected(false);
          reconnectTimer = window.setTimeout(() => {
            void connectStream();
          }, 3500);
        }
      }
    };

    void loadInitialFeed();
    void connectStream();

    return () => {
      cancelled = true;
      setLiveStreamConnected(false);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (activeController) activeController.abort();
    };
  }, [authToken, apiFetch, currentUser.username]);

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
  const handleSelectProject = useCallback(
    (projectId: string) => {
      nav.setProjectLocation(projectId);
    },
    [nav],
  );

  const handleSelectAlertTarget = useCallback(
    (projectId: string, view: ActiveView) => {
      nav.navigate({
        view: sanitizeViewForRole(currentUser.role, view),
        projectId,
        detail: null,
      });
    },
    [currentUser.role, nav],
  );

  const handleOpenMobileNav = useCallback(() => setMobileNavOpen(true), []);
  const handleCloseMobileNav = useCallback(() => setMobileNavOpen(false), []);
  const handleOpenNewProject = useCallback(() => {
    if (!perms.canCreateOrDeleteProject) return;
    setShowNewProjectModal(true);
  }, [perms.canCreateOrDeleteProject]);
  const handleOpenEditProject = useCallback(() => {
    const canEditDraft =
      Boolean(activeProject?.isPipelineDraft) && perms.canManagePipeline;
    if (!perms.canManageRabStructure && !canEditDraft) return;
    setShowEditProjectModal(true);
  }, [perms.canManageRabStructure, perms.canManagePipeline, activeProject?.isPipelineDraft]);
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
      void ecosystem.loadPipeline();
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
      void ecosystem.loadPipeline();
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
      const mutationType =
        nav.location.view === 'rab' ? 'project_material_volume' : 'project_progress';
      const changeSummary = `${updated.code} · ${
        mutationType === 'project_material_volume'
          ? t.offlineFirst.summaryRabVolumeEdit
          : t.offlineFirst.summaryProgressEdit
      }`;

      if (offlineSync && !offlineSync.isDeviceOnline) {
        await offlineSync.enqueueOfflineProjectUpdate({
          project: updated,
          type: mutationType,
          changedSummary: changeSummary,
        });
        return;
      }

      try {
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
          | {
              pendingApproval?: boolean;
              message?: string;
              project?: RabProject;
              pipelineDeal?: PipelineDeal;
            };
        const saved =
          'project' in body && body.project ? body.project : (body as RabProject);
        onUpdateDbState((prev) =>
          prev
            ? { ...prev, projects: prev.projects.map((p) => (p.id === saved.id ? saved : p)) }
            : prev,
        );
        if ('pipelineDeal' in body && body.pipelineDeal) {
          ecosystem.upsertPipelineDeal(body.pipelineDeal);
        }
        if ('pendingApproval' in body && body.pendingApproval) {
          ecosystem.emitDualControlNotice(body.message || t.app.dcProjectUpdateSubmitted);
          ecosystem.bumpDualControlRevision();
        }
      } catch (err) {
        if (offlineSync && isLikelyNetworkError(err)) {
          await offlineSync.enqueueOfflineProjectUpdate({
            project: updated,
            type: mutationType,
            changedSummary: changeSummary,
          });
          return;
        }
        throw err;
      }
    },
    [
      apiFetch,
      ecosystem,
      nav.location.view,
      offlineSync,
      onUpdateDbState,
      t.app,
      t.offlineFirst.summaryProgressEdit,
      t.offlineFirst.summaryRabVolumeEdit,
    ],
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
      nav.navigate({ view: 'rab', projectId: created.id, detail: null });
    },
    [apiFetch, ecosystem, nav, onUpdateDbState, t.app],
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
      if (payload.pipelineDeals) {
        ecosystem.setPipelineDeals(payload.pipelineDeals);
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
    void ecosystem.loadPipeline();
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
        onSelectProject={handleSelectProject}
        onOpenNewProject={handleOpenNewProject}
        onResetDemo={handleResetDemo}
        currentUser={currentUser}
        pendingAccountApprovals={pendingAccountApprovals}
        pendingDualControlCount={pendingDualControlCount}
        onOpenAccountModal={handleOpenAccountModal}
        onOpenBackupModal={isAdmin ? handleOpenBackupModal : undefined}
        onOpenMigrationModal={isAdmin ? handleOpenMigrationModal : undefined}
        onSyncAllModules={isAdmin ? ecosystem.syncAllModules : undefined}
        syncingAll={allModulesSyncing}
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
          activityFeed={activityFeed}
          unreadActivityCount={unreadActivityCount}
          liveStreamConnected={liveStreamConnected}
          onMarkActivitiesRead={() => setUnreadActivityCount(0)}
          syncStatus={headerSyncStatus}
          returnDashboardView={queueReturnView}
          onNavigate={navigateSafely}
          onSelectAlertTarget={handleSelectAlertTarget}
          onOpenMobileNav={handleOpenMobileNav}
          onOpenGlobalSearch={() => setShowGlobalSearch(true)}
          onExportCsv={handleExportCsv}
          onOpenPrintReport={handleOpenPrintReport}
          onOpenNewProject={handleOpenNewProject}
          onOpenAccountModal={handleOpenAccountModal}
          onLogout={onLogout}
        />

        <main className={`mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6 ${showPrintModal ? 'no-print' : ''}`}>
          {offlineSync && (!offlineSync.isDeviceOnline || offlineSync.isUsingCachedData) && (
            <div
              role="status"
              className="mb-5 flex flex-col gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between no-print"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {!offlineSync.isDeviceOnline ? (
                  <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                )}
                <div className="min-w-0">
                  <span className="font-semibold">{t.offlineFirst.bannerOfflineTitle}: </span>
                  <span>
                    {offlineSync.isDeviceOnline && offlineSync.pendingCount > 0
                      ? t.offlineFirst.bannerPendingOnlineBody(offlineSync.pendingCount)
                      : t.offlineFirst.bannerOfflineBody(offlineSync.pendingCount)}
                  </span>
                </div>
              </div>
              {offlineSync.isDeviceOnline && offlineSync.pendingCount > 0 && (
                <button
                  type="button"
                  disabled={offlineSync.isSyncingQueue}
                  onClick={() => void offlineSync.syncQueueNow()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-900 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${offlineSync.isSyncingQueue ? 'animate-spin' : ''}`}
                  />
                  {t.offlineFirst.bannerSyncNowBtn}
                </button>
              )}
            </div>
          )}

          {offlineSync &&
            offlineSync.isDeviceOnline &&
            offlineSync.lastAutoSyncedCount > 0 && (
              <div
                role="status"
                className="mb-5 flex items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 no-print"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <div className="min-w-0">
                    <span className="font-semibold">{t.offlineFirst.bannerAutoSyncedTitle}: </span>
                    <span>{t.offlineFirst.bannerAutoSyncedBody(offlineSync.lastAutoSyncedCount)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={offlineSync.clearAutoSyncBanner}
                  aria-label={t.common.close}
                  className="rounded-lg p-1 text-emerald-800 hover:bg-emerald-100 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

          {liveActivityBanner && (
            <div
              role="status"
              className={`mb-5 flex flex-col gap-2.5 rounded-xl border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between no-print ${
                liveActivityBanner.outcome === 'approved'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : liveActivityBanner.outcome === 'rejected'
                    ? 'border-rose-200 bg-rose-50 text-rose-950'
                    : liveActivityBanner.outcome === 'revision'
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-950'
                      : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {liveActivityBanner.outcome === 'approved' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : liveActivityBanner.outcome === 'rejected' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                ) : liveActivityBanner.outcome === 'revision' ? (
                  <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" />
                ) : (
                  <Bell className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                )}
                <div className="min-w-0">
                  <span className="font-semibold">{t.activityFeed.liveBannerTitle}: </span>
                  <span className="font-medium">{liveActivityBanner.targetName}</span>
                  {liveActivityBanner.summaryDetail && (
                    <span className="text-slate-700"> — {liveActivityBanner.summaryDetail}</span>
                  )}
                  <span className="ml-1.5 font-mono text-[11px] opacity-75">
                    (@{liveActivityBanner.actorUsername})
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLiveActivityBanner(null)}
                aria-label={t.activityFeed.dismissBannerAria}
                className="self-end rounded-lg p-1 hover:bg-black/5 sm:self-auto shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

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

          {safeActiveView === 'pipeline' && perms.canViewPipeline && (
            <PipelineView
              deals={ecosystem.pipelineDeals}
              nextProspectCode={ecosystem.pipelineNextCode}
              projects={dbState.projects}
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              currentUser={currentUser}
              apiFetch={apiFetch}
              initialSearchQuery={pipelineSearchPrefill.query}
              searchSyncKey={pipelineSearchPrefill.nonce}
              onCreateDeal={ecosystem.createPipelineDeal}
              onUpdateDeal={ecosystem.updatePipelineDeal}
              onDeleteDeal={ecosystem.deletePipelineDeal}
              onUploadAttachment={ecosystem.uploadPipelineAttachment}
              onCreateRabDraft={ecosystem.createPipelineRabDraft}
              onConvertWon={ecosystem.convertPipelineWon}
              onOpenRabProject={(projectId) => {
                nav.navigate({
                  view: perms.isPmExclusiveMode ? 'pm_overview' : 'rab',
                  projectId,
                  detail: null,
                });
              }}
            />
          )}

          {safeActiveView === 'hr_payroll' && perms.canViewHrDirectory && (
            <HrPayrollView
              currentUser={currentUser}
              projects={dbState.projects}
              apiFetch={apiFetch}
            />
          )}

          {safeActiveView === 'fin_dashboard' && accountingState && accountingSummary && (
            <AccountingDashboardView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              portfolioSummaries={portfolioSummaries}
              accountingSummary={accountingSummary}
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              pipelineDeals={ecosystem.pipelineDeals}
              activeProjectId={activeProject?.id || ''}
              userRole={currentUser.role}
              loanLedgerState={loanLedgerState}
              loanLedgerSyncing={loanLedgerSyncing}
              syncingAll={allModulesSyncing}
              onSelectProject={handleSelectProject}
              onAddLoan={ecosystem.addLoan}
              onUpdateLoan={ecosystem.updateLoan}
              onDeleteLoan={ecosystem.deleteLoan}
              onPushLoanLedgerJournal={ecosystem.pushLoanLedgerJournal}
              onSyncAllModules={ecosystem.syncAllModules}
              onOpenBackupModal={isAdmin ? handleOpenBackupModal : undefined}
              onOpenMigrationModal={isAdmin ? handleOpenMigrationModal : undefined}
              onNavigate={navigateSafely}
              onUpdateCompanyName={ecosystem.updateCompanyName}
              currentUser={currentUser}
              apiFetch={apiFetch}
              dualControlRevision={ecosystem.dualControlRevision}
              onPendingCountChange={setPendingDualControlCount}
              onDualControlApplied={handleDualControlApplied}
            />
          )}

          {(safeActiveView === 'fin_ledger' ||
            safeActiveView === 'fin_income' ||
            safeActiveView === 'fin_expense' ||
            safeActiveView === 'fin_periods') &&
            accountingState &&
            accountingSummary && (
              <GeneralLedgerHubView
                accounting={accountingState}
                projects={dbState.projects.filter(isApprovedRecord)}
                accountingSummary={accountingSummary}
                loanLedgerState={loanLedgerState}
                canManage={isAdmin}
                initialTab={
                  safeActiveView === 'fin_income'
                    ? 'income'
                    : safeActiveView === 'fin_expense'
                      ? 'expense'
                      : safeActiveView === 'fin_periods'
                        ? 'periods'
                        : (nav.location.ledgerTab as GeneralLedgerTab | undefined) || 'income'
                }
                initialSearchQuery={ledgerSearchPrefill.query}
                searchSyncKey={ledgerSearchPrefill.nonce}
                onTabChange={(tab) => {
                  nav.setLedgerTabLocation(tab, 'fin_ledger');
                }}
                onClearSearchPrefill={() => setLedgerSearchPrefill({ query: '', nonce: 0 })}
                apiFetch={apiFetch}
                onAddIncome={ecosystem.addIncome}
                onUpdateIncome={ecosystem.updateIncome}
                onDeleteIncome={ecosystem.deleteIncome}
                onAddExpense={ecosystem.addExpense}
                onUpdateExpense={ecosystem.updateExpense}
                onDeleteExpense={ecosystem.deleteExpense}
              />
            )}

          {safeActiveView === 'fin_vendors' && accountingState && (
            <VendorDirectoryView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              canManage={isAdmin}
              initialSearchQuery={vendorSearchPrefill.query}
              searchSyncKey={vendorSearchPrefill.nonce}
              onAddVendor={ecosystem.addVendor}
              onUpdateVendor={ecosystem.updateVendor}
              onDeleteVendor={ecosystem.deleteVendor}
            />
          )}

          {(safeActiveView === 'fin_coa_journal' || safeActiveView === 'fin_capital') &&
            accountingState &&
            accountingSummary && (
              <CoaJournalView
                accounting={accountingState}
                accountingSummary={accountingSummary}
                projects={dbState.projects.filter(isApprovedRecord)}
                loanLedgerState={loanLedgerState}
                canManage={isAdmin}
                initialTab={
                  safeActiveView === 'fin_capital' ? 'equity' : nav.location.coaTab || 'coa'
                }
                onTabChange={(tab) => nav.setCoaTabLocation(tab)}
                initialJournalSearch={journalSearchPrefill.query}
                journalSearchSyncKey={journalSearchPrefill.nonce}
                onAddCapital={ecosystem.addCapital}
                onUpdateCapital={ecosystem.updateCapital}
                onDeleteCapital={ecosystem.deleteCapital}
                onAddCoaAccount={ecosystem.addCoaAccount}
                onUpdateCoaAccount={ecosystem.updateCoaAccount}
                onDeleteCoaAccount={ecosystem.deleteCoaAccount}
                onAddJournalEntry={ecosystem.addJournalEntry}
                onUpdateJournalEntry={ecosystem.updateJournalEntry}
                onDeleteJournalEntry={ecosystem.deleteJournalEntry}
              />
            )}

          {safeActiveView === 'fin_statements' && accountingState && (
            <FinancialStatementsView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              portfolioSummaries={portfolioSummaries}
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              loanLedgerState={loanLedgerState}
              currentUser={currentUser}
            />
          )}

          {safeActiveView === 'fin_tax' && accountingState && (
            <TaxRecapView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              canManage={isAdmin}
              onUpdateTransactionTaxTag={ecosystem.updateTransactionTaxTag}
            />
          )}

          {safeActiveView === 'fin_reports' && accountingState && accountingSummary && (
            <AccountingReportsView
              accounting={accountingState}
              projects={dbState.projects.filter(isApprovedRecord)}
              portfolioSummaries={portfolioSummaries}
              accountingSummary={accountingSummary}
              currentUser={currentUser}
            />
          )}

          {safeActiveView === 'dashboard' && activeSummary && (
            <DashboardView
              summary={activeSummary}
              alerts={portfolioAlerts}
              canEditProject={perms.canManageRabStructure}
              canApprove={perms.canApproveRabAndDocuments}
              onNavigate={navigateSafely}
              onSelectAlertTarget={handleSelectAlertTarget}
              onOpenEditProject={handleOpenEditProject}
              onOpenApproveModal={handleOpenApproveModal}
              onOpenVersionHistory={() => setShowVersionHistoryModal(true)}
              currentUser={currentUser}
              apiFetch={apiFetch}
              dualControlRevision={ecosystem.dualControlRevision}
              onPendingCountChange={setPendingDualControlCount}
              onDualControlApplied={handleDualControlApplied}
            />
          )}

          {safeActiveView === 'rab' && activeSummary && (
            <RabBuilderView
              summary={activeSummary}
              unitPrices={dbState.unitPrices}
              ahspRecipes={dbState.ahspRecipes}
              canEdit={
                perms.canManageRabStructure ||
                (Boolean(activeProject?.isPipelineDraft) && perms.canManagePipeline)
              }
              canApprove={perms.canApproveRabAndDocuments}
              linkedPipelineDeal={
                activeProject?.pipelineDealId
                  ? ecosystem.pipelineDeals.find((d) => d.id === activeProject.pipelineDealId)
                  : undefined
              }
              onBackToPipeline={
                activeProject?.isPipelineDraft ? () => navigateSafely('pipeline') : undefined
              }
              onUpdateProject={handleUpdateProject}
              onOpenEditProject={handleOpenEditProject}
              onOpenApproveModal={handleOpenApproveModal}
              onOpenImportModal={handleOpenImportModal}
              onOpenVersionHistory={() => setShowVersionHistoryModal(true)}
            />
          )}

          {safeActiveView === 'ahsp' && (
            <AhspBuilderView
              ahspRecipes={dbState.ahspRecipes}
              unitPrices={dbState.unitPrices}
              projects={dbState.projects}
              vendors={accountingState?.vendors || []}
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
              vendors={accountingState?.vendors || []}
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
                onSelectProject={handleSelectProject}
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
              returnView={queueReturnView}
              onBackToDashboard={() =>
                nav.canGoBack ? nav.goBack() : navigateSafely(queueReturnView)
              }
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

      {showEditProjectModal &&
        (perms.canManageRabStructure ||
          (Boolean(activeProject?.isPipelineDraft) && perms.canManagePipeline)) &&
        activeProject && (
        <EditProjectModal
          project={activeProject}
          canDelete={isAdmin && dbState.projects.length > 1}
          canDuplicate={perms.canCreateOrDeleteProject}
          canSave={
            perms.canManageRabStructure ||
            (Boolean(activeProject.isPipelineDraft) && perms.canManagePipeline)
          }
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
        <PrintReportView
          summary={activeSummary}
          companyName={accountingState?.companyName}
          currentUser={currentUser}
          onClose={() => setShowPrintModal(false)}
        />
      )}

      {showVersionHistoryModal && activeProject && (
        <RabVersionHistoryModal
          project={activeProject}
          unitPrices={dbState.unitPrices}
          ahspRecipes={dbState.ahspRecipes}
          currentUser={currentUser}
          companyName={accountingState?.companyName}
          canRecordRevision={isAdmin || currentUser.role === 'Estimator'}
          apiFetch={apiFetch}
          onProjectSaved={handleProjectSaved}
          onClose={() => setShowVersionHistoryModal(false)}
        />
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

      <GlobalSearchModal
        open={showGlobalSearch}
        onClose={() => setShowGlobalSearch(false)}
        userRole={currentUser.role}
        projects={dbState.projects}
        pipelineDeals={ecosystem.pipelineDeals}
        hrEmployees={ecosystem.hrEmployees}
        accounting={accountingState}
        onSelectResult={(selection: GlobalSearchSelection) => {
          if (selection.kind === 'hr_employee') {
            nav.navigate({
              view: 'hr_payroll',
              detail: {
                kind: 'hr_employee',
                id: selection.employeeId,
                label: selection.fullName,
              },
            });
            return;
          }
          if (selection.kind === 'pipeline') {
            setPipelineSearchPrefill((prev) => ({ query: selection.query, nonce: prev.nonce + 1 }));
            nav.navigate({ view: 'pipeline', detail: null });
            return;
          }
          if (selection.kind === 'project') {
            nav.navigate({
              view: perms.isPmExclusiveMode ? 'pm_overview' : 'rab',
              projectId: selection.projectId,
              detail: null,
            });
            return;
          }
          if (perms.isPmExclusiveMode || currentUser.role === 'HR') return;
          if (selection.kind === 'vendor') {
            setVendorSearchPrefill((prev) => ({ query: selection.query, nonce: prev.nonce + 1 }));
            nav.navigate({ view: 'fin_vendors', detail: null });
          } else if (selection.kind === 'income') {
            setLedgerSearchPrefill((prev) => ({ query: selection.query, nonce: prev.nonce + 1 }));
            nav.navigate({ view: 'fin_ledger', ledgerTab: 'income', detail: null });
          } else if (selection.kind === 'expense') {
            setLedgerSearchPrefill((prev) => ({ query: selection.query, nonce: prev.nonce + 1 }));
            nav.navigate({ view: 'fin_ledger', ledgerTab: 'expense', detail: null });
          } else if (selection.kind === 'journal') {
            setJournalSearchPrefill((prev) => ({ query: selection.query, nonce: prev.nonce + 1 }));
            nav.navigate({ view: 'fin_coa_journal', coaTab: 'journal', detail: null });
          }
        }}
      />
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
  const [offlineCacheAt, setOfflineCacheAt] = useState<string | null>(null);

  const clearSession = useCallback(() => {
    setAuthToken(null);
    setCurrentUser(null);
    setDbState(null);
    setOfflineCacheAt(null);
  }, []);

  const apiFetch = useCallback(
    async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      if (typeof init?.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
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
      const method = (init?.method || 'GET').toUpperCase();
      if (res.ok && method !== 'GET' && method !== 'HEAD') {
        window.dispatchEvent(new CustomEvent('rancangrab:supabase-sync-ping'));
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
      setOfflineCacheAt(null);
      setActiveProjectId((prev) => {
        if (prev && data.projects.some((p) => p.id === prev)) return prev;
        return data.projects[0]?.id || '';
      });
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        const cached = await loadCachedRabState(currentUser.id);
        if (cached?.data) {
          setDbState(cached.data);
          setOfflineCacheAt(cached.updatedAt);
          setError(null);
          setActiveProjectId((prev) => {
            if (prev && cached.data.projects.some((p) => p.id === prev)) return prev;
            return cached.data.projects[0]?.id || '';
          });
          return;
        }
      }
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

  const handleLogout = useCallback(
    async (reason: 'manual' | 'idle_timeout' = 'manual') => {
      const exitingUser = currentUser;
      const activeToken = authToken;
      if (exitingUser) {
        const nowTime = new Date().toLocaleTimeString(intlLocale, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setLogoutSummary({
          loggedOutAt: nowTime,
          reason,
        });
      }
      // Clear local session state immediately so user returns cleanly to Sign In
      clearSession();
      if (activeToken) {
        try {
          const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${activeToken}`,
              'Content-Type': 'application/json',
              ...(tz ? { 'X-Client-Timezone': tz } : {}),
            },
            body: JSON.stringify({ reason }),
          });
        } catch {
          // Ignore network errors during logout cleanup
        }
      }
    },
    [authToken, currentUser, clearSession, intlLocale],
  );

  const handleManualLogout = useCallback(() => handleLogout('manual'), [handleLogout]);

  const handleIdleTimeoutLogout = useCallback(() => {
    void handleLogout('idle_timeout');
  }, [handleLogout]);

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
        userId={currentUser.id}
        dbState={dbState}
        apiFetch={apiFetch}
        onApplySyncedDbState={setDbState}
        onReloadDbState={loadInitialProjects}
      >
        <IdleSessionMonitor
          enabled={Boolean(authToken && currentUser)}
          onIdleTimeout={handleIdleTimeoutLogout}
          onManualLogout={handleManualLogout}
        />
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
          onLogout={handleManualLogout}
          offlineCacheAt={offlineCacheAt}
        />
      </FinancialEcosystemProvider>
    </UiDensityProvider>
  );
}

function EcosystemBootstrap(
  props: Omit<AppWorkspaceProps, 'onLoadInitialData'> & { onMountLoad: () => Promise<void> },
) {
  const { t } = useLanguage();
  const ecosystem = useFinancialEcosystem()!;
  const {
    loadAccounting,
    loadLoanLedger,
    loadPipeline,
    loadHrPersonnel,
    loadSupabaseStatus,
    bumpDualControlRevision,
  } = ecosystem;
  const { onMountLoad, currentUser, apiFetch, dbState, activeProjectId, setActiveProjectId } = props;
  const isPmExclusive = currentUser.role === 'Project Manager';
  const isHrRole = currentUser.role === 'HR';

  const loadAll = useCallback(async () => {
    if (isHrRole) {
      await Promise.all([onMountLoad(), loadHrPersonnel()]);
      return;
    }
    if (isPmExclusive) {
      await Promise.all([onMountLoad(), loadPipeline(), loadHrPersonnel()]);
      return;
    }
    await Promise.all([
      onMountLoad(),
      loadAccounting(),
      loadLoanLedger(),
      loadPipeline(),
      loadHrPersonnel(),
    ]);
  }, [
    onMountLoad,
    loadAccounting,
    loadLoanLedger,
    loadPipeline,
    loadHrPersonnel,
    isPmExclusive,
    isHrRole,
  ]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const refreshAllFromSupabase = useCallback(async () => {
    const pullRes = await apiFetch('/api/integrations/supabase/pull', { method: 'POST' });
    if (!pullRes.ok) {
      const errBody = (await pullRes.json().catch(() => null)) as { error?: string } | null;
      throw new Error(errBody?.error || t.nav.controls.refreshFailed);
    }
    await loadAll();
    await loadSupabaseStatus();
    bumpDualControlRevision();
  }, [apiFetch, bumpDualControlRevision, loadAll, loadSupabaseStatus, t.nav.controls.refreshFailed]);

  const activeProject = useMemo(() => {
    if (!dbState) return undefined;
    return dbState.projects.find((p) => p.id === activeProjectId) || dbState.projects[0];
  }, [dbState, activeProjectId]);

  const handleOfflineProjectSynced = useCallback(
    (saved: RabProject) => {
      props.onUpdateDbState((prev) =>
        prev
          ? { ...prev, projects: prev.projects.map((p) => (p.id === saved.id ? saved : p)) }
          : prev,
      );
    },
    [props.onUpdateDbState],
  );

  return (
    <OfflineSyncProvider
      currentUser={currentUser}
      dbState={dbState}
      apiFetch={apiFetch}
      onProjectSynced={handleOfflineProjectSynced}
      onUpdateDbState={props.onUpdateDbState}
      onUpsertPipelineDeal={ecosystem.upsertPipelineDeal}
      onDualControlPending={(msg) => {
        ecosystem.emitDualControlNotice(msg || t.app.dcProjectUpdateSubmitted);
        bumpDualControlRevision();
      }}
      onReloadWorkspace={loadAll}
    >
      <NavigationProvider
        userRole={currentUser.role}
        activeProject={activeProject}
        activeProjectId={activeProjectId}
        onSyncProjectId={setActiveProjectId}
        onRefreshSupabase={refreshAllFromSupabase}
      >
        <AppWorkspace {...props} onLoadInitialData={loadAll} />
      </NavigationProvider>
    </OfflineSyncProvider>
  );
}
