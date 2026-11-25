import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Database,
  FileBarChart2,
  FileJson,
  FileSpreadsheet,
  FolderKanban,
  History,
  KeyRound,
  Layers,
  LayoutGrid,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  PiggyBank,
  Plus,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ActiveView, AuthUser, RabProject } from '../types/rab.ts';
import { canAccessMenuGroup, getRolePermissions } from '../utils/rbac.ts';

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
  id: 'fin_dashboard' | 'fin_capital' | 'fin_income' | 'fin_expense' | 'fin_periods' | 'fin_reports';
  icon: typeof BarChart3;
  accentClass?: string;
}[] = [
  { id: 'fin_dashboard', icon: Wallet },
  { id: 'fin_capital', icon: PiggyBank, accentClass: 'text-indigo-400' },
  { id: 'fin_income', icon: ArrowDownLeft, accentClass: 'text-emerald-400' },
  { id: 'fin_expense', icon: ArrowUpRight, accentClass: 'text-rose-400' },
  { id: 'fin_periods', icon: BookOpen },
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

const SIDEBAR_GROUPS_KEY = 'pm_sidebar_groups_v2';

type MenuGroupKey = 'fin' | 'rab' | 'pm' | 'portfolio';

const DEFAULT_OPEN_GROUPS: Record<MenuGroupKey, boolean> = {
  fin: true,
  rab: false,
  pm: false,
  portfolio: false,
};

function loadInitialGroups(): Record<MenuGroupKey, boolean> {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_GROUPS_KEY);
    if (!raw) return { ...DEFAULT_OPEN_GROUPS };
    const parsed = JSON.parse(raw) as Partial<Record<MenuGroupKey, boolean>>;
    return {
      fin: parsed.fin ?? DEFAULT_OPEN_GROUPS.fin,
      rab: parsed.rab ?? DEFAULT_OPEN_GROUPS.rab,
      pm: parsed.pm ?? DEFAULT_OPEN_GROUPS.pm,
      portfolio: parsed.portfolio ?? DEFAULT_OPEN_GROUPS.portfolio,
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
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { t } = useLanguage();
  const perms = getRolePermissions(currentUser.role);
  const isAdmin = currentUser.role === 'Administrator';
  const canCreateProject = perms.canCreateOrDeleteProject;
  const showFinGroup = canAccessMenuGroup(currentUser.role, 'fin');
  const showRabGroup = canAccessMenuGroup(currentUser.role, 'rab');
  const showPmGroup = canAccessMenuGroup(currentUser.role, 'pm');
  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];
  const isFinActive = activeView.startsWith('fin_');
  const isRabActive =
    activeView === 'dashboard' ||
    activeView === 'rab' ||
    activeView === 'ahsp' ||
    activeView === 'database' ||
    activeView === 'history';
  const isPmActive = activeView.startsWith('pm_');

  const [openGroups, setOpenGroups] = useState<Record<MenuGroupKey, boolean>>(() => {
    const initial = loadInitialGroups();
    if (perms.isPmExclusiveMode) {
      return { fin: false, rab: false, pm: true, portfolio: initial.portfolio };
    }
    return initial;
  });

  useEffect(() => {
    if (perms.isPmExclusiveMode) {
      setOpenGroups((prev) => (prev.pm ? prev : { ...prev, fin: false, rab: false, pm: true }));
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
    (showFinGroup && openGroups.fin) ||
    (showRabGroup && openGroups.rab) ||
    (showPmGroup && openGroups.pm) ||
    openGroups.portfolio;

  const toggleAllGroups = () => {
    const nextState = !anyGroupOpen;
    const next: Record<MenuGroupKey, boolean> = {
      fin: showFinGroup ? nextState : false,
      rab: showRabGroup ? nextState : false,
      pm: showPmGroup ? nextState : false,
      portfolio: nextState,
    };
    setOpenGroups(next);
    saveGroups(next);
  };

  const toggleMinimized = () => {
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

        {/* Group 1: Pembukuan & Keuangan */}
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
            <span className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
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

        {/* Group 2: RAB & Analisa Biaya */}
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
            <span className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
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

        {/* Group 3: PROJECT MANAGEMENT */}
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
            <span className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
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

        {/* Dual Control & Governance */}
        {(perms.canReviewDualControl || perms.canCreatePendingUsers || perms.canReviewPendingUsers) && (
          <div className="pt-1 border-t border-slate-800/80 space-y-1">
            {!isCompact && (
              <div className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {t.nav.groups.governance}
              </div>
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
                className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold transition-colors ${
                  isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
                } ${
                  activeView === 'dual_control_queue'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
                  <ShieldCheck
                    className={`h-4 w-4 shrink-0 ${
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
            {perms.canCreatePendingUsers && (
              <button
                type="button"
                title={t.nav.sidebarItems.user_management}
                aria-label={t.nav.sidebarItems.user_management}
                onClick={() => {
                  onSelectView('user_management');
                  onCloseMobile();
                }}
                className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold transition-colors ${
                  isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
                } ${
                  activeView === 'user_management'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
                  <Users
                    className={`h-4 w-4 shrink-0 ${
                      activeView === 'user_management' ? 'text-white' : 'text-cyan-400'
                    }`}
                  />
                  {!isCompact && (
                    <span className="truncate">{t.nav.sidebarItems.user_management}</span>
                  )}
                </span>
                {!isCompact && pendingAccountApprovals > 0 && (
                  <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                    {pendingAccountApprovals}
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
                className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold transition-colors ${
                  isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3'
                } ${
                  activeView === 'account_approval'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
                  <UserCheck
                    className={`h-4 w-4 shrink-0 ${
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

        {/* Group 5: Daftar Portofolio Proyek (Collapsible) */}
        {!isCompact && (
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
      </nav>

      {/* Account & Actions Footer */}
      {isCompact ? (
        <div className="flex flex-col items-center gap-1.5 border-t border-slate-800 px-2 py-2.5">
          <button
            type="button"
            onClick={onOpenAccountModal}
            title={`${currentUser.fullName} (@${currentUser.username}) · ${t.nav.accountSettingsTitle}`}
            aria-label={t.nav.accountSettingsTitle}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-200 transition-colors hover:bg-slate-700 hover:text-white"
          >
            <KeyRound className="h-3.5 w-3.5" />
          </button>
          {isAdmin && onOpenBackupModal && (
            <button
              type="button"
              onClick={onOpenBackupModal}
              title={t.common.backupJson}
              aria-label={t.common.backupJson}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-blue-300 transition-colors hover:bg-slate-700 hover:text-white"
            >
              <FileJson className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            title={t.common.logOut}
            aria-label={t.common.logOut}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-slate-200 transition-colors hover:border-red-800 hover:bg-red-950/60 hover:text-red-200"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={onResetDemo}
              title={t.common.resetStandardData}
              aria-label={t.common.resetStandardData}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="border-t border-slate-800 px-4 py-2.5 space-y-2">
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

          {isAdmin && (
            <div className="grid grid-cols-2 gap-1.5">
              {onOpenBackupModal && (
                <button
                  type="button"
                  title={t.common.backupJson}
                  onClick={() => {
                    onOpenBackupModal();
                    onCloseMobile();
                  }}
                  className="flex min-w-0 items-center justify-center gap-1 rounded-lg border border-blue-800/80 bg-blue-950/50 px-2 py-1.5 text-[11px] font-medium text-blue-200 transition-colors hover:bg-blue-900/60 hover:text-white whitespace-nowrap"
                >
                  <FileJson className="h-3 w-3 shrink-0" />
                  <span className="truncate">{t.common.backupJson}</span>
                </button>
              )}
              <button
                type="button"
                title={t.common.resetDemo}
                onClick={onResetDemo}
                className={`flex min-w-0 items-center justify-center gap-1 rounded-lg border border-slate-700 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap ${
                  onOpenBackupModal ? '' : 'col-span-2'
                }`}
              >
                <RotateCcw className="h-3 w-3 shrink-0" />
                <span className="truncate">{t.common.resetDemo}</span>
              </button>
            </div>
          )}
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
