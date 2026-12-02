import {
  Activity,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Database,
  FileBarChart2,
  FileJson,
  FileSpreadsheet,
  FolderKanban,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  Settings2,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type { ActiveView, AuthUser, RabProject } from '../types/rab.ts';
import { canAccessMenuGroup, canAccessView, getRolePermissions } from '../utils/rbac.ts';

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  projects: RabProject[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onOpenNewProject: () => void;
  onResetDemo: () => void;
  currentUser: AuthUser;
  pendingAccountApprovals?: number;
  pendingDualControlCount?: number;
  onOpenAccountModal: () => void;
  onOpenBackupModal?: () => void;
  onOpenMigrationModal?: () => void;
  onSyncAllModules?: () => Promise<void>;
  syncingAll?: boolean;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const SIDEBAR_MINIMIZED_KEY = 'pm_sidebar_minimized';

const PM_SUB_ITEMS: {
  id: 'pm_overview' | 'pm_planning' | 'pm_progress' | 'pm_financial' | 'pm_reports';
  icon: typeof LayoutGrid;
}[] = [
  { id: 'pm_overview', icon: LayoutGrid },
  { id: 'pm_planning', icon: CalendarRange },
  { id: 'pm_progress', icon: Activity },
  { id: 'pm_financial', icon: Wallet },
  { id: 'pm_reports', icon: FileSpreadsheet },
];

const ACCOUNTING_NAV_ITEMS: {
  id:
    | 'fin_ledger'
    | 'fin_coa_journal'
    | 'fin_statements'
    | 'fin_tax'
    | 'fin_reports';
  icon: typeof BarChart3;
  accentClass?: string;
}[] = [
  { id: 'fin_ledger', icon: BookOpen, accentClass: 'text-emerald-400' },
  { id: 'fin_coa_journal', icon: Layers, accentClass: 'text-indigo-300' },
  { id: 'fin_statements', icon: Scale, accentClass: 'text-teal-400' },
  { id: 'fin_tax', icon: Receipt, accentClass: 'text-amber-400' },
  { id: 'fin_reports', icon: FileBarChart2 },
];

const NAV_ITEMS: {
  id: 'dashboard' | 'rab' | 'ahsp' | 'database' | 'history';
  icon: typeof BarChart3;
}[] = [
  { id: 'dashboard', icon: BarChart3 },
  { id: 'rab', icon: FolderKanban },
  { id: 'ahsp', icon: Calculator },
  { id: 'database', icon: Database },
  { id: 'history', icon: History },
];

const SIDEBAR_GROUPS_KEY = 'pm_sidebar_groups_v3';

type MenuGroupKey =
  | 'dashboard_approval'
  | 'rab'
  | 'fin'
  | 'pm'
  | 'portfolio'
  | 'maintenance';

const DEFAULT_OPEN_GROUPS: Record<MenuGroupKey, boolean> = {
  dashboard_approval: true,
  rab: true,
  fin: false,
  pm: false,
  portfolio: false,
  maintenance: false,
};

function loadInitialGroups(): Record<MenuGroupKey, boolean> {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_GROUPS_KEY);
    if (!raw) return { ...DEFAULT_OPEN_GROUPS };
    const parsed = JSON.parse(raw) as Partial<Record<MenuGroupKey, boolean>>;
    return {
      dashboard_approval: parsed.dashboard_approval ?? DEFAULT_OPEN_GROUPS.dashboard_approval,
      rab: parsed.rab ?? DEFAULT_OPEN_GROUPS.rab,
      fin: parsed.fin ?? DEFAULT_OPEN_GROUPS.fin,
      pm: parsed.pm ?? DEFAULT_OPEN_GROUPS.pm,
      portfolio: parsed.portfolio ?? DEFAULT_OPEN_GROUPS.portfolio,
      maintenance: parsed.maintenance ?? DEFAULT_OPEN_GROUPS.maintenance,
    };
  } catch {
    return { ...DEFAULT_OPEN_GROUPS };
  }
}

export const Sidebar = memo(function Sidebar({
  activeView,
  onSelectView,
  projects,
  activeProjectId,
  onSelectProject,
  onOpenNewProject,
  onResetDemo,
  currentUser,
  pendingAccountApprovals = 0,
  pendingDualControlCount = 0,
  onOpenAccountModal,
  onOpenBackupModal,
  onOpenMigrationModal,
  onSyncAllModules,
  syncingAll = false,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { t } = useLanguage();
  const { compactMode, toggleCompactMode, fieldMode, toggleFieldMode } = useUiDensity();
  const perms = getRolePermissions(currentUser.role);
  const isAdmin = currentUser.role === 'Administrator';
  const canCreateProject = perms.canCreateOrDeleteProject;
  const showFinGroup = canAccessMenuGroup(currentUser.role, 'fin');
  const showRabGroup = canAccessMenuGroup(currentUser.role, 'rab');
  const showPmGroup = canAccessMenuGroup(currentUser.role, 'pm');
  const showPipelineItem = canAccessView(currentUser.role, 'pipeline');
  const showVendorItem = canAccessView(currentUser.role, 'fin_vendors');
  const showHrItem = canAccessView(currentUser.role, 'hr_payroll');
  const showDashboardApprovalGroup =
    (showFinGroup && canAccessView(currentUser.role, 'fin_dashboard')) ||
    perms.canReviewDualControl ||
    perms.canReviewPendingUsers;

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];
  const isPipelineActive = activeView === 'pipeline';
  const isHrActive = activeView === 'hr_payroll';
  const isDashboardApprovalActive =
    activeView === 'fin_dashboard' ||
    activeView === 'dual_control_queue' ||
    activeView === 'account_approval';
  const isVendorActive = activeView === 'fin_vendors';
  const isFinActive =
    activeView.startsWith('fin_') && activeView !== 'fin_dashboard' && activeView !== 'fin_vendors';
  const isRabActive =
    activeView === 'dashboard' ||
    activeView === 'rab' ||
    activeView === 'ahsp' ||
    activeView === 'database' ||
    activeView === 'history';
  const isPmActive = activeView.startsWith('pm_');
  const isMaintenanceActive = activeView === 'user_management';

  const [openGroups, setOpenGroups] = useState<Record<MenuGroupKey, boolean>>(() => {
    const initial = loadInitialGroups();
    if (perms.isPmExclusiveMode) {
      return {
        dashboard_approval: false,
        rab: false,
        fin: false,
        pm: true,
        portfolio: initial.portfolio,
        maintenance: false,
      };
    }
    return initial;
  });

  const [compactMaintenanceOpen, setCompactMaintenanceOpen] = useState(false);
  const compactMaintenanceRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!compactMaintenanceOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        compactMaintenanceRef.current &&
        !compactMaintenanceRef.current.contains(e.target as Node)
      ) {
        setCompactMaintenanceOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompactMaintenanceOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [compactMaintenanceOpen]);

  useEffect(() => {
    if (perms.isPmExclusiveMode) {
      setOpenGroups((prev) =>
        prev.pm
          ? prev
          : { ...prev, dashboard_approval: false, rab: false, fin: false, pm: true },
      );
    }
  }, [perms.isPmExclusiveMode]);
  const [minimized, setMinimized] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_MINIMIZED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const saveGroups = (next: Record<MenuGroupKey, boolean>) => {
    try {
      window.localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const toggleGroup = (key: MenuGroupKey) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveGroups(next);
      return next;
    });
  };

  const anyGroupOpen =
    (showDashboardApprovalGroup && openGroups.dashboard_approval) ||
    (showRabGroup && openGroups.rab) ||
    (showFinGroup && openGroups.fin) ||
    (showPmGroup && openGroups.pm) ||
    openGroups.portfolio ||
    openGroups.maintenance;

  const toggleAllGroups = () => {
    const nextState = !anyGroupOpen;
    const next: Record<MenuGroupKey, boolean> = {
      dashboard_approval: showDashboardApprovalGroup ? nextState : false,
      rab: showRabGroup ? nextState : false,
      fin: showFinGroup ? nextState : false,
      pm: showPmGroup ? nextState : false,
      portfolio: nextState,
      maintenance: nextState,
    };
    setOpenGroups(next);
    saveGroups(next);
  };

  const toggleMinimized = () => {
    setCompactMaintenanceOpen(false);
    setMinimized((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_MINIMIZED_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const renderContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      {/* Header with Minimize / Expand Toggle */}
      <div
        className={`flex items-center border-b border-slate-800 py-3.5 ${
          isCompact ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        {!isCompact && (
          <span className="truncate text-base font-bold tracking-tight text-white whitespace-nowrap">
            {t.nav.projectManagementBrand}
          </span>
        )}

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={toggleMinimized}
            aria-label={isCompact ? t.nav.expandMenuWidth : t.nav.minimizeMenuWidth}
            title={isCompact ? t.nav.expandMenuWidth : t.nav.minimizeMenuWidth}
            className="hidden lg:inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            {isCompact ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t.nav.closeNavigation}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Active Project Switcher (Compact vertically) */}
      {isCompact ? (
        <div className="flex flex-col items-center gap-1.5 border-b border-slate-800 px-2 py-2.5">
          {canCreateProject && (
            <button
              type="button"
              onClick={onOpenNewProject}
              title={t.common.newProject}
              aria-label={t.common.newProject}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-blue-400 transition-colors hover:bg-slate-700 hover:text-blue-300"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
          {activeProject && (
            <button
              type="button"
              onClick={toggleMinimized}
              title={`${t.nav.activeProject}: ${activeProject.code} — ${activeProject.name}`}
              aria-label={`${t.nav.activeProject}: ${activeProject.name}`}
              className="flex h-7 w-full items-center justify-center rounded-md px-1 font-mono text-[10px] font-semibold text-slate-300 hover:bg-slate-800"
            >
              {activeProject.code.slice(0, 6)}
            </button>
          )}
        </div>
      ) : (
        <div className="border-b border-slate-800 px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-400">{t.nav.activeProject}</span>
            {canCreateProject && (
              <button
                type="button"
                onClick={onOpenNewProject}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3 w-3" />
                {t.common.newProject}
              </button>
            )}
          </div>

          <label htmlFor="project-switcher" className="sr-only">
            {t.nav.selectActiveProjectSr}
          </label>
          <select
            id="project-switcher"
            value={activeProject?.id || ''}
            onChange={(e) => onSelectProject(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            {projects.map((proj) => (
              <option key={proj.id} value={proj.id}>
                {proj.code} — {proj.name}
                {proj.approvalStatus === 'pending_approval'
                  ? ` ${t.nav.draftPendingBadge}`
                  : proj.approvalStatus === 'rejected'
                    ? ` [${t.common.rejected}]`
                    : ''}
              </option>
            ))}
          </select>

          {activeProject && (
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span className="truncate font-medium text-slate-300">{activeProject.client}</span>
              <span className="shrink-0 font-mono tabular-nums">
                IKW {activeProject.regionalIndex.toFixed(2)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Main Navigation */}
      <nav
        className={`flex-1 overflow-y-auto space-y-1.5 py-3 ${isCompact ? 'px-2' : 'px-3'}`}
        aria-label={t.nav.mainMenu}
      >
        {!isCompact && (
          <div className="flex items-center justify-between px-2 pb-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {t.nav.mainMenu}
            </span>
            <button
              type="button"
              onClick={toggleAllGroups}
              className="text-[11px] font-medium text-slate-400 hover:text-white transition-colors"
            >
              {anyGroupOpen ? t.nav.minimizeAll : t.nav.expandAll}
            </button>
          </div>
        )}

        {/* Priority 1: Pipeline Bisnis & Tender */}
        {showPipelineItem && (
          <button
            type="button"
            onClick={() => {
              onSelectView('pipeline');
              onCloseMobile();
            }}
            title={t.nav.sidebarItems.pipeline}
            className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
              isCompact ? 'justify-center px-2' : 'gap-2.5 px-3'
            } ${
              isPipelineActive
                ? 'bg-blue-700 text-white'
                : 'text-slate-200 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <TrendingUp
              className={`h-4 w-4 shrink-0 ${
                isPipelineActive ? 'text-white' : 'text-blue-400'
              }`}
            />
            {!isCompact && <span className="truncate">{t.nav.sidebarItems.pipeline}</span>}
          </button>
        )}

        {/* 1. Dashboard & Approval */}
        {showDashboardApprovalGroup && (
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('dashboard_approval')}
              aria-expanded={openGroups.dashboard_approval}
              title={t.nav.groups.dashboardApproval}
              className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
                isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
              } ${
                isDashboardApprovalActive
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-200 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span
                className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              >
                <LayoutDashboard className="h-4 w-4 shrink-0 text-amber-400" />
                {!isCompact && (
                  <span className="truncate">{t.nav.groups.dashboardApproval}</span>
                )}
              </span>
              {!isCompact && (
                <span className="flex items-center gap-1.5 shrink-0">
                  {pendingDualControlCount + pendingAccountApprovals > 0 && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                      {pendingDualControlCount + pendingAccountApprovals}
                    </span>
                  )}
                  {openGroups.dashboard_approval ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                </span>
              )}
            </button>

            {openGroups.dashboard_approval && (
              <div
                className={
                  isCompact
                    ? 'mt-1 space-y-1'
                    : 'mt-1 ml-3 space-y-0.5 border-l border-slate-700/80 pl-2.5'
                }
              >
                {showFinGroup && canAccessView(currentUser.role, 'fin_dashboard') && (
                  <button
                    type="button"
                    title={t.nav.sidebarItems.fin_dashboard}
                    aria-label={t.nav.sidebarItems.fin_dashboard}
                    onClick={() => {
                      onSelectView('fin_dashboard');
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      isCompact ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                    } ${
                      activeView === 'fin_dashboard'
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Wallet
                      className={`h-3.5 w-3.5 shrink-0 ${
                        activeView === 'fin_dashboard' ? 'text-white' : 'text-emerald-400'
                      }`}
                    />
                    {!isCompact && (
                      <span className="truncate">{t.nav.sidebarItems.fin_dashboard}</span>
                    )}
                  </button>
                )}

                {perms.canReviewDualControl && (
                  <button
                    type="button"
                    title={t.nav.views.dual_control_queue}
                    aria-label={t.nav.views.dual_control_queue}
                    onClick={() => {
                      onSelectView('dual_control_queue');
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-2.5'
                    } ${
                      activeView === 'dual_control_queue'
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span
                      className={`flex items-center min-w-0 ${
                        isCompact ? 'justify-center' : 'gap-2.5'
                      }`}
                    >
                      <ShieldCheck
                        className={`h-3.5 w-3.5 shrink-0 ${
                          activeView === 'dual_control_queue' ? 'text-white' : 'text-amber-400'
                        }`}
                      />
                      {!isCompact && (
                        <span className="truncate">{t.nav.sidebarItems.dual_control_queue}</span>
                      )}
                    </span>
                    {!isCompact && pendingDualControlCount > 0 && (
                      <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                        {pendingDualControlCount}
                      </span>
                    )}
                  </button>
                )}

                {perms.canReviewPendingUsers && (
                  <button
                    type="button"
                    title={t.nav.sidebarItems.account_approval}
                    aria-label={t.nav.sidebarItems.account_approval}
                    onClick={() => {
                      onSelectView('account_approval');
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-2.5'
                    } ${
                      activeView === 'account_approval'
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span
                      className={`flex items-center min-w-0 ${
                        isCompact ? 'justify-center' : 'gap-2.5'
                      }`}
                    >
                      <UserCheck
                        className={`h-3.5 w-3.5 shrink-0 ${
                          activeView === 'account_approval' ? 'text-white' : 'text-emerald-400'
                        }`}
                      />
                      {!isCompact && (
                        <span className="truncate">{t.nav.sidebarItems.account_approval}</span>
                      )}
                    </span>
                    {!isCompact && pendingAccountApprovals > 0 && (
                      <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                        {pendingAccountApprovals}
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 2. RAB & AHSP */}
        {showRabGroup && (
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('rab')}
              aria-expanded={openGroups.rab}
              title={t.nav.groups.rab}
              className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
                isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
              } ${
                isRabActive
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-200 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span
                className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              >
                <FolderKanban className="h-4 w-4 shrink-0 text-amber-400" />
                {!isCompact && <span className="truncate">{t.nav.groups.rab}</span>}
              </span>
              {!isCompact &&
                (openGroups.rab ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ))}
            </button>

            {openGroups.rab && (
              <div
                className={
                  isCompact
                    ? 'mt-1 space-y-1'
                    : 'mt-1 ml-3 space-y-0.5 border-l border-slate-700/80 pl-2.5'
                }
              >
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeView === item.id;
                  const itemLabel = t.nav.sidebarItems[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={itemLabel}
                      aria-label={itemLabel}
                      onClick={() => {
                        onSelectView(item.id);
                        onCloseMobile();
                      }}
                      className={`flex w-full items-center rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        isCompact ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                      } ${
                        isActive
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      {!isCompact && <span className="truncate">{itemLabel}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 3. Direktori Vendor & Rekanan (Menu Operasional Mandiri, sejajar dengan RAB & AHSP) */}
        {showVendorItem && (
          <div>
            <button
              type="button"
              title={t.nav.groups.vendors}
              aria-label={t.nav.groups.vendors}
              onClick={() => {
                onSelectView('fin_vendors');
                onCloseMobile();
              }}
              className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
                isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
              } ${
                isVendorActive
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-200 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span
                className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              >
                <Building2
                  className={`h-4 w-4 shrink-0 ${
                    isVendorActive ? 'text-white' : 'text-sky-400'
                  }`}
                />
                {!isCompact && <span className="truncate">{t.nav.groups.vendors}</span>}
              </span>
            </button>
          </div>
        )}

        {/* 4. Keuangan & Akuntansi (COA, Jurnal, Kas) */}
        {showFinGroup && (
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('fin')}
              aria-expanded={openGroups.fin}
              title={t.nav.groups.fin}
              className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
                isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
              } ${
                isFinActive
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-200 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span
                className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              >
                <Wallet className="h-4 w-4 shrink-0 text-emerald-400" />
                {!isCompact && <span className="truncate">{t.nav.groups.fin}</span>}
              </span>
              {!isCompact &&
                (openGroups.fin ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ))}
            </button>

            {openGroups.fin && (
              <div
                className={
                  isCompact
                    ? 'mt-1 space-y-1'
                    : 'mt-1 ml-3 space-y-0.5 border-l border-slate-700/80 pl-2.5'
                }
              >
                {ACCOUNTING_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    activeView === item.id ||
                    (item.id === 'fin_ledger' &&
                      (activeView === 'fin_income' ||
                        activeView === 'fin_expense' ||
                        activeView === 'fin_periods')) ||
                    (item.id === 'fin_coa_journal' && activeView === 'fin_capital');
                  const itemLabel = t.nav.sidebarItems[item.id];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={itemLabel}
                      aria-label={itemLabel}
                      onClick={() => {
                        onSelectView(item.id);
                        onCloseMobile();
                      }}
                      className={`flex w-full items-center rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        isCompact ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                      } ${
                        isActive
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? 'text-white' : item.accentClass || 'text-slate-300'
                        }`}
                      />
                      {!isCompact && <span className="truncate">{itemLabel}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PROJECT MANAGEMENT (Eksekusi Proyek & S-Curve) */}
        {showPmGroup && (
          <div>
            <button
              type="button"
              onClick={() => toggleGroup('pm')}
              aria-expanded={openGroups.pm}
              title={t.nav.groups.pm}
              aria-label={t.nav.groups.pm}
              className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
                isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
              } ${
                isPmActive
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-200 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span
                className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              >
                <Briefcase className="h-4 w-4 shrink-0 text-blue-400" />
                {!isCompact && <span className="truncate">{t.nav.groups.pm}</span>}
              </span>
              {!isCompact &&
                (openGroups.pm ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ))}
            </button>

            {openGroups.pm && (
              <div
                className={
                  isCompact
                    ? 'mt-1 space-y-1'
                    : 'mt-1 ml-3 space-y-0.5 border-l border-slate-700/80 pl-2.5'
                }
              >
                {PM_SUB_ITEMS.map((sub) => {
                  const SubIcon = sub.icon;
                  const active = activeView === sub.id;
                  const subLabel = t.nav.sidebarItems[sub.id];
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      title={subLabel}
                      aria-label={subLabel}
                      onClick={() => {
                        onSelectView(sub.id);
                        onCloseMobile();
                      }}
                      className={`flex w-full items-center rounded-md py-2 text-left text-[11px] font-medium tracking-wide transition-colors ${
                        isCompact ? 'justify-center px-2' : 'gap-2 px-2.5'
                      } ${
                        active
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <SubIcon className="h-3.5 w-3.5 shrink-0" />
                      {!isCompact && <span className="truncate">{subLabel}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* KEPEGAWAIAN & SDM (Personnel & Payroll Hub) */}
        {showHrItem && (
          <div>
            <button
              type="button"
              title={t.nav.sidebarItems.hr_payroll}
              aria-label={t.nav.sidebarItems.hr_payroll}
              onClick={() => {
                onSelectView('hr_payroll');
                onCloseMobile();
              }}
              className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
                isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
              } ${
                isHrActive
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-200 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span
                className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              >
                <Users
                  className={`h-4 w-4 shrink-0 ${
                    isHrActive ? 'text-white' : 'text-indigo-400'
                  }`}
                />
                {!isCompact && <span className="truncate">{t.nav.sidebarItems.hr_payroll}</span>}
              </span>
            </button>
          </div>
        )}

        {/* Daftar Portofolio Proyek (Collapsible) */}
        {!isCompact && currentUser.role !== 'HR' && (
          <div className="pt-1 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => toggleGroup('portfolio')}
              aria-expanded={openGroups.portfolio}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <span className="flex items-center gap-2 truncate">
                <Layers className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{t.nav.groups.portfolio(projects.length)}</span>
              </span>
              {openGroups.portfolio ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
            </button>

            {openGroups.portfolio && (
              <div className="mt-1 space-y-1">
                {projects.map((proj) => {
                  const selected = proj.id === activeProject?.id;
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        onSelectProject(proj.id);
                        onCloseMobile();
                      }}
                      className={`flex w-full items-start gap-2 rounded-lg px-3 py-1.5 text-left text-xs transition-colors ${
                        selected
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                      }`}
                    >
                      <Layers className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
                      <div className="min-w-0 flex-1">
                        <div title={proj.name} className="truncate font-medium">
                          {proj.name}
                          {proj.approvalStatus === 'pending_approval'
                            ? ` (${t.common.draft})`
                            : proj.approvalStatus === 'rejected'
                              ? ` (${t.common.rejected})`
                              : ''}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {t.domain.sectors[proj.sector]?.label || proj.sector} ·{' '}
                          {t.domain.projectStatuses[proj.status] || proj.status}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 5. Pengaturan Sistem / Maintenance (Dropdown) */}
        <div
          className="relative pt-1 border-t border-slate-800/80"
          ref={isCompact ? compactMaintenanceRef : undefined}
        >
          <button
            type="button"
            onClick={() => {
              if (isCompact) {
                setCompactMaintenanceOpen((prev) => !prev);
              } else {
                toggleGroup('maintenance');
              }
            }}
            aria-expanded={isCompact ? compactMaintenanceOpen : openGroups.maintenance}
            title={t.nav.groups.maintenance}
            className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold tracking-wide transition-colors ${
              isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
            } ${
              isMaintenanceActive || (isCompact ? compactMaintenanceOpen : openGroups.maintenance)
                ? 'bg-slate-800 text-white'
                : 'text-slate-200 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <span
              className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
            >
              <Settings2
                className={`h-4 w-4 shrink-0 text-slate-300 ${
                  syncingAll ? 'animate-spin' : ''
                }`}
              />
              {!isCompact && <span className="truncate">{t.nav.groups.maintenance}</span>}
            </span>
            {!isCompact &&
              (openGroups.maintenance ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              ))}
          </button>

          {!isCompact && openGroups.maintenance && (
            <div className="mt-1 ml-3 space-y-0.5 border-l border-slate-700/80 pl-2.5">
              {perms.canCreatePendingUsers && (
                <button
                  type="button"
                  title={t.nav.sidebarItems.user_management}
                  aria-label={t.nav.sidebarItems.user_management}
                  onClick={() => {
                    onSelectView('user_management');
                    onCloseMobile();
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    activeView === 'user_management'
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Users
                      className={`h-3.5 w-3.5 shrink-0 ${
                        activeView === 'user_management' ? 'text-white' : 'text-cyan-400'
                      }`}
                    />
                    <span className="truncate">{t.nav.sidebarItems.user_management}</span>
                  </span>
                  {pendingAccountApprovals > 0 && (
                    <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                      {pendingAccountApprovals}
                    </span>
                  )}
                </button>
              )}

              {isAdmin && onSyncAllModules && (
                <button
                  type="button"
                  disabled={syncingAll}
                  onClick={() => {
                    void onSyncAllModules();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 shrink-0 text-emerald-400 ${
                      syncingAll ? 'animate-spin' : ''
                    }`}
                  />
                  <span className="truncate">
                    {syncingAll ? t.common.syncing : t.common.syncAllModules}
                  </span>
                </button>
              )}

              {isAdmin && onOpenBackupModal && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenBackupModal();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
                >
                  <FileJson className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                  <span className="truncate">{t.common.backupJson}</span>
                </button>
              )}

              {isAdmin && onOpenMigrationModal && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenMigrationModal();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                  <span className="truncate">{t.finance.multiFormatMigration}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onOpenAccountModal();
                  onCloseMobile();
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{t.nav.accountSettingsTitle}</span>
              </button>

              <button
                type="button"
                onClick={toggleFieldMode}
                aria-pressed={fieldMode}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Smartphone
                    className={`h-3.5 w-3.5 shrink-0 ${
                      fieldMode ? 'text-amber-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{t.common.fieldMode}</span>
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    fieldMode
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {fieldMode ? t.finance.compactModeStatusOn : t.finance.compactModeStatusOff}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleCompactMode}
                aria-pressed={compactMode}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {compactMode ? (
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                  ) : (
                    <ChevronsDownUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate">{t.common.compactMode}</span>
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    compactMode
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {compactMode ? t.finance.compactModeStatusOn : t.finance.compactModeStatusOff}
                </span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onResetDemo();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-950/50 hover:text-rose-200 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.common.resetDemo}</span>
                </button>
              )}
            </div>
          )}

          {isCompact && compactMaintenanceOpen && (
            <div
              role="menu"
              className="fixed left-[78px] bottom-16 z-50 w-60 rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-slate-100 shadow-xl"
            >
              <div className="border-b border-slate-800 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {t.nav.groups.maintenance}
              </div>
              {perms.canCreatePendingUsers && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSelectView('user_management');
                    setCompactMaintenanceOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Users className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span className="truncate">{t.nav.sidebarItems.user_management}</span>
                  </span>
                  {pendingAccountApprovals > 0 && (
                    <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                      {pendingAccountApprovals}
                    </span>
                  )}
                </button>
              )}
              {isAdmin && onSyncAllModules && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={syncingAll}
                  onClick={() => {
                    void onSyncAllModules();
                    setCompactMaintenanceOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium hover:bg-slate-800 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 shrink-0 text-emerald-400 ${
                      syncingAll ? 'animate-spin' : ''
                    }`}
                  />
                  <span className="truncate">
                    {syncingAll ? t.common.syncing : t.common.syncAllModules}
                  </span>
                </button>
              )}
              {isAdmin && onOpenBackupModal && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpenBackupModal();
                    setCompactMaintenanceOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium hover:bg-slate-800"
                >
                  <FileJson className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                  <span className="truncate">{t.common.backupJson}</span>
                </button>
              )}
              {isAdmin && onOpenMigrationModal && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpenMigrationModal();
                    setCompactMaintenanceOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium hover:bg-slate-800"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                  <span className="truncate">{t.finance.multiFormatMigration}</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onOpenAccountModal();
                  setCompactMaintenanceOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium hover:bg-slate-800"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{t.nav.accountSettingsTitle}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  toggleFieldMode();
                  setCompactMaintenanceOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium hover:bg-slate-800"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Smartphone
                    className={`h-3.5 w-3.5 shrink-0 ${
                      fieldMode ? 'text-amber-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{t.common.fieldMode}</span>
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    fieldMode ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {fieldMode ? t.finance.compactModeStatusOn : t.finance.compactModeStatusOff}
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  toggleCompactMode();
                  setCompactMaintenanceOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium hover:bg-slate-800"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {compactMode ? (
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                  ) : (
                    <ChevronsDownUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  <span className="truncate">{t.common.compactMode}</span>
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    compactMode ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {compactMode ? t.finance.compactModeStatusOn : t.finance.compactModeStatusOff}
                </span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onResetDemo();
                    setCompactMaintenanceOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-950/60"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.common.resetDemo}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </nav>

      {/* Account & Logout Footer */}
      {isCompact ? (
        <div className="flex flex-col items-center gap-1.5 border-t border-slate-800 px-2 py-2.5">
          <button
            type="button"
            onClick={onLogout}
            title={t.common.logOut}
            aria-label={t.common.logOut}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-200 transition-colors hover:border-red-800 hover:bg-red-950/60 hover:text-red-200"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="border-t border-slate-800 px-4 py-2.5">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-white">{currentUser.fullName}</div>
              <div className="truncate text-[11px] text-slate-400">
                <span className="font-mono">@{currentUser.username}</span> ·{' '}
                {t.domain.userRoles[currentUser.role] || currentUser.role}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onOpenAccountModal();
                  onCloseMobile();
                }}
                title={t.nav.accountSettingsTitle}
                aria-label={t.nav.accountSettingsTitle}
                className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition-colors hover:bg-slate-700 hover:text-white"
              >
                <KeyRound className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onLogout}
                title={t.common.logOut}
                aria-label={t.common.logOut}
                className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition-colors hover:border-red-800 hover:bg-red-950/60 hover:text-red-200"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={`hidden shrink-0 border-r border-slate-200 transition-[width] duration-200 lg:sticky lg:top-0 lg:block lg:h-screen no-print ${
          minimized ? 'w-[72px]' : 'w-[264px]'
        }`}
      >
        {renderContent(minimized)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-72 max-w-[85vw]">{renderContent(false)}</div>
        </div>
      )}
    </>
  );
});
