import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Download,
  GitBranch,
  Home,
  LogOut,
  Menu,
  Plus,
  Printer,
  Radio,
  RefreshCw,
  Search,
  Smartphone,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import { useFinancialEcosystem } from '../context/FinancialEcosystemContext.tsx';
import type {
  ActiveView,
  ActivityNotificationItem,
  AuthUser,
  RabProject,
} from '../types/rab.ts';
import type { ProjectAlert } from '../utils/calculations.ts';
import { getRolePermissions, sanitizeViewForRole } from '../utils/rbac.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import { OfflineStatusIndicator } from './OfflineStatusIndicator.tsx';
import { SupabaseStatusIndicator } from './SupabaseStatusIndicator.tsx';

interface TopBarProps {
  activeView: ActiveView;
  activeProject?: RabProject;
  currentUser: AuthUser;
  alerts?: ProjectAlert[];
  activityFeed?: ActivityNotificationItem[];
  unreadActivityCount?: number;
  liveStreamConnected?: boolean;
  onMarkActivitiesRead?: () => void;
  syncStatus?: 'synced' | 'unsynced' | 'syncing';
  returnDashboardView?: 'fin_dashboard' | 'dashboard';
  onNavigate?: (view: ActiveView) => void;
  onSelectAlertTarget?: (projectId: string, view: ActiveView) => void;
  onOpenMobileNav: () => void;
  onOpenGlobalSearch?: () => void;
  onExportCsv: () => void;
  onOpenPrintReport: () => void;
  onOpenNewProject: () => void;
  onOpenAccountModal: () => void;
  onLogout: () => void;
}

export const TopBar = memo(function TopBar({
  activeView,
  activeProject,
  currentUser,
  alerts = [],
  activityFeed = [],
  unreadActivityCount = 0,
  liveStreamConnected = false,
  onMarkActivitiesRead,
  syncStatus = 'synced',
  returnDashboardView = 'fin_dashboard',
  onNavigate,
  onSelectAlertTarget,
  onOpenMobileNav,
  onOpenGlobalSearch,
  onExportCsv,
  onOpenPrintReport,
  onOpenNewProject,
  onOpenAccountModal,
  onLogout,
}: TopBarProps) {
  const { t, intlLocale } = useLanguage();
  const nav = useOptionalNavigation();
  const { compactMode, toggleCompactMode, fieldMode, toggleFieldMode } = useUiDensity();
  const ecosystem = useFinancialEcosystem();
  const perms = getRolePermissions(currentUser.role);
  const isPmView = activeView.startsWith('pm_');
  const isPipelineView = activeView === 'pipeline';
  const isHrView = activeView === 'hr_payroll';
  const isVendorView = activeView === 'fin_vendors';
  const isAccountingView = activeView.startsWith('fin_') && !isVendorView;
  const isGovernanceView =
    activeView === 'user_management' ||
    activeView === 'account_approval' ||
    activeView === 'dual_control_queue';

  const [bellOpen, setBellOpen] = useState(false);
  const [bellTab, setBellTab] = useState<'activities' | 'alerts'>('activities');
  const [activityFilter, setActivityFilter] = useState<'all' | 'decisions'>('all');
  const [bellFilter, setBellFilter] = useState<'all' | 'schedule' | 'budget'>('all');
  const bellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!bellOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBellOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [bellOpen]);

  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
  const totalBadgeCount = alerts.length + unreadActivityCount;
  const filteredAlerts = alerts.filter((a) => {
    if (bellFilter === 'schedule') {
      return a.alertType === 'schedule_critical' || a.alertType === 'schedule_spi_lag';
    }
    if (bellFilter === 'budget') {
      return a.alertType === 'budget_low_10' || a.alertType === 'budget_overrun';
    }
    return true;
  });
  const filteredActivities = activityFeed.filter((item) => {
    if (activityFilter === 'decisions') {
      return (
        item.outcome === 'approved' ||
        item.outcome === 'rejected' ||
        item.outcome === 'revision' ||
        item.outcome === 'submitted'
      );
    }
    return true;
  });

  const breadcrumbs = nav?.breadcrumbs || [];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white no-print">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-[220px] max-w-full flex-1 items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label={t.nav.openNavigation}
            className="shrink-0 rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          <NavigationControlBar compact className="shrink-0" />

          <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
            {activeView === 'dual_control_queue' && onNavigate ? (
              <button
                type="button"
                onClick={() => onNavigate(returnDashboardView)}
                className="hidden max-w-[180px] truncate text-slate-500 transition-colors hover:text-blue-700 hover:underline md:inline shrink-0"
              >
                {returnDashboardView === 'dashboard'
                  ? t.dualControl.breadcrumbMainDashboard
                  : t.dualControl.breadcrumbFinanceDashboard}
              </button>
            ) : (
              <span className="hidden max-w-[160px] truncate text-slate-500 md:inline shrink-0">
                {isPipelineView
                  ? t.nav.breadcrumbs.pipeline
                  : isHrView
                    ? t.nav.breadcrumbs.hr
                    : isGovernanceView
                      ? t.nav.breadcrumbs.governance
                      : isVendorView
                        ? t.nav.breadcrumbs.vendors
                        : isAccountingView
                          ? t.nav.breadcrumbs.accounting
                          : isPmView
                            ? t.nav.breadcrumbs.pm
                            : t.nav.breadcrumbs.project}
              </span>
            )}
            <span className="hidden shrink-0 text-slate-300 md:inline" aria-hidden="true">
              /
            </span>
            <span
              title={t.nav.views[activeView]}
              className="min-w-0 truncate font-semibold text-slate-900"
            >
              {t.nav.views[activeView]}
            </span>
          </div>
        </div>

        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
        {onOpenGlobalSearch && (
          <button
            type="button"
            onClick={onOpenGlobalSearch}
            title={`${t.globalSearch.triggerLabel} (${t.globalSearch.shortcutHint})`}
            aria-label={t.globalSearch.triggerLabel}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="hidden md:inline max-w-[160px] truncate text-slate-500">
              {t.globalSearch.triggerPlaceholder}
            </span>
            <kbd className="hidden sm:inline-block rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
              {t.globalSearch.shortcutHint}
            </kbd>
          </button>
        )}
        {activeProject &&
          !isPipelineView &&
          !isHrView &&
          !isVendorView &&
          !isAccountingView &&
          !isGovernanceView && (
          <>
            <button
              type="button"
              onClick={onExportCsv}
              className="hidden 2xl:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {t.common.exportCsv}
            </button>
            <button
              type="button"
              onClick={onOpenPrintReport}
              className="hidden 2xl:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              {t.common.printPreview}
            </button>
          </>
        )}
        {perms.canCreateOrDeleteProject && (
          <button
            type="button"
            onClick={onOpenNewProject}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.common.newProject}
          </button>
        )}

        {/* Field Mode (Mode Lapangan) Interactive Toggle */}
        <button
          type="button"
          onClick={toggleFieldMode}
          aria-pressed={fieldMode}
          title={fieldMode ? t.common.fieldModeActiveHint : t.common.fieldModeHint}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            fieldMode
              ? 'border-amber-600 bg-amber-400 text-slate-950 shadow-xs hover:bg-amber-300'
              : 'border-slate-300 bg-white text-slate-800 hover:border-amber-400 hover:bg-amber-50'
          }`}
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          <span>{fieldMode ? t.common.fieldModeActive : t.common.fieldMode}</span>
        </button>

        {!fieldMode && (
          <button
            type="button"
            onClick={toggleCompactMode}
            aria-pressed={compactMode}
            title={compactMode ? t.common.compactModeActiveHint : t.common.compactModeHint}
            className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              compactMode
                ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {compactMode ? (
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronsDownUp className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden 2xl:inline">
              {compactMode ? t.common.compactModeActive : t.common.compactMode}
            </span>
          </button>
        )}

        {/* Single Automatic Sync Status Indicator */}
        {!perms.isPmExclusiveMode && (
          <div
            role="status"
            aria-live="polite"
            title={
              syncStatus === 'syncing'
                ? t.nav.syncTooltips.syncing
                : syncStatus === 'synced'
                  ? t.nav.syncTooltips.synced
                  : t.nav.syncTooltips.unsynced
            }
            className={`hidden xl:inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 ${
              syncStatus === 'syncing'
                ? 'border-blue-200 bg-blue-50 text-blue-700'
                : syncStatus === 'synced'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {syncStatus === 'syncing' ? (
              <RefreshCw className="h-3 w-3 animate-spin shrink-0" />
            ) : (
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  syncStatus === 'synced' ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              />
            )}
            <span>
              {syncStatus === 'syncing'
                ? t.common.syncing
                : syncStatus === 'synced'
                  ? t.common.synced
                  : t.common.needsSync}
            </span>
          </div>
        )}

        {/* Offline-First Connection & Local Sync Queue Indicator */}
        <OfflineStatusIndicator />

        {/* Real-Time Supabase Connection & Sync Dot Indicator */}
        {ecosystem && (
          <SupabaseStatusIndicator
            supabaseStatus={ecosystem.supabaseStatus}
            realtimeStatus={ecosystem.supabaseRealtimeStatus}
            browserOnline={ecosystem.browserOnline}
            serverReachable={ecosystem.serverReachable}
            isSyncing={ecosystem.supabaseSyncing}
            canManualSync={currentUser.role === 'Administrator'}
            onRefreshStatus={ecosystem.loadSupabaseStatus}
            onSyncNow={ecosystem.syncSupabaseNow}
          />
        )}

        {/* Language Selector [ID | EN] */}
        <LanguageSwitcher compact />

        {/* Notification Bell & Alert / Real-Time Activity Drawer */}
        <div className="relative" ref={bellRef}>
          <button
            type="button"
            onClick={() => {
              setBellOpen((prev) => {
                const next = !prev;
                if (next && unreadActivityCount === 0 && alerts.length > 0 && activityFeed.length === 0) {
                  setBellTab('alerts');
                }
                return next;
              });
            }}
            aria-expanded={bellOpen}
            aria-label={t.activityFeed.headerTitle}
            title={t.activityFeed.headerTitle}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              criticalCount > 0
                ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                : unreadActivityCount > 0
                  ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                  : alerts.length > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Bell className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden 2xl:inline">{t.common.notifications}</span>
            {totalBadgeCount > 0 && (
              <span className="font-mono font-semibold tabular-nums">({totalBadgeCount})</span>
            )}
          </button>

          {bellOpen && (
            <div className="fixed inset-x-3 top-16 z-50 rounded-lg border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[500px]">
              <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {bellTab === 'activities'
                        ? t.activityFeed.headerTitle
                        : t.nav.alerts.drawerTitle}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                        liveStreamConnected
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <Radio className="h-2.5 w-2.5 shrink-0" />
                      {liveStreamConnected
                        ? t.activityFeed.liveConnectedBadge
                        : t.activityFeed.pollingBadge}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                    {bellTab === 'activities'
                      ? t.activityFeed.headerStats(unreadActivityCount, activityFeed.length)
                      : t.nav.alerts.drawerStats(alerts.length, criticalCount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBellOpen(false)}
                  aria-label={t.common.close}
                  className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Segmented Top Tabs: System Activities vs Project Alerts */}
              <div className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-slate-100 p-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setBellTab('activities')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    bellTab === 'activities'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{t.activityFeed.tabActivities}</span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    ({unreadActivityCount > 0 ? `${unreadActivityCount}/` : ''}
                    {activityFeed.length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setBellTab('alerts')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    bellTab === 'alerts'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{t.activityFeed.tabProjectAlerts}</span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    ({alerts.length})
                  </span>
                </button>
              </div>

              {bellTab === 'activities' ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setActivityFilter('all')}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                          activityFilter === 'all'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.activityFeed.filterAllOutcomes}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivityFilter('decisions')}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                          activityFilter === 'decisions'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.activityFeed.filterDecisionsOnly}
                      </button>
                    </div>

                    {onMarkActivitiesRead && unreadActivityCount > 0 && (
                      <button
                        type="button"
                        onClick={onMarkActivitiesRead}
                        className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                      >
                        <CheckCheck className="h-3 w-3 shrink-0" />
                        {t.activityFeed.markAllReadBtn}
                      </button>
                    )}
                  </div>

                  <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
                    {filteredActivities.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-slate-500">
                        {t.activityFeed.emptyActivities}
                      </div>
                    ) : (
                      filteredActivities.map((item) => {
                        const outcomeStyles =
                          item.outcome === 'approved'
                            ? {
                                badge: 'border-emerald-200 bg-emerald-50 text-emerald-800',
                                rowBg: 'bg-emerald-50/20',
                                label: t.activityFeed.outcomeApproved,
                                Icon: CheckCircle2,
                              }
                            : item.outcome === 'rejected'
                              ? {
                                  badge: 'border-rose-200 bg-rose-50 text-rose-800',
                                  rowBg: 'bg-rose-50/25',
                                  label: t.activityFeed.outcomeRejected,
                                  Icon: XCircle,
                                }
                              : item.outcome === 'revision'
                                ? {
                                    badge: 'border-indigo-200 bg-indigo-50 text-indigo-800',
                                    rowBg: 'bg-indigo-50/20',
                                    label: t.activityFeed.outcomeRevision,
                                    Icon: GitBranch,
                                  }
                                : item.outcome === 'submitted'
                                  ? {
                                      badge: 'border-amber-200 bg-amber-50 text-amber-800',
                                      rowBg: 'bg-amber-50/20',
                                      label: t.activityFeed.outcomeSubmitted,
                                      Icon: Clock,
                                    }
                                  : {
                                      badge: 'border-slate-200 bg-slate-100 text-slate-700',
                                      rowBg: 'bg-white',
                                      label: t.activityFeed.outcomeInfo,
                                      Icon: Bell,
                                    };
                        const OutcomeIcon = outcomeStyles.Icon;

                        return (
                          <div key={item.id} className={`p-3.5 ${outcomeStyles.rowBg}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${outcomeStyles.badge}`}
                              >
                                <OutcomeIcon className="h-3 w-3 shrink-0" />
                                {outcomeStyles.label}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {new Date(item.timestamp).toLocaleString(intlLocale)}
                              </span>
                            </div>

                            <div className="mt-1.5 text-xs font-semibold text-slate-900 break-words">
                              {item.targetName}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-700 break-words">
                              {item.summaryDetail || item.action}
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                              {item.makerUsername ? (
                                <span>
                                  <span className="font-medium text-slate-500">
                                    {t.activityFeed.makerLabel}:
                                  </span>{' '}
                                  <span className="font-mono text-slate-800">
                                    @{item.makerUsername}
                                  </span>
                                </span>
                              ) : (
                                <span>
                                  <span className="font-medium text-slate-500">
                                    {t.activityFeed.actorLabel}:
                                  </span>{' '}
                                  <span className="font-mono text-slate-800">
                                    @{item.actorUsername}
                                  </span>
                                </span>
                              )}
                              {item.checkerUsername && (
                                <span>
                                  <span className="font-medium text-slate-500">
                                    {t.activityFeed.checkerLabel}:
                                  </span>{' '}
                                  <span className="font-mono text-slate-800">
                                    @{item.checkerUsername}
                                  </span>
                                </span>
                              )}
                            </div>

                            {item.note && (
                              <div className="mt-1.5 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700 break-words">
                                <span className="font-semibold text-slate-900">
                                  {t.activityFeed.notePrefix}{' '}
                                </span>
                                {item.note}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setBellFilter('all')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        bellFilter === 'all'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t.nav.alerts.filterAll(alerts.length)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBellFilter('schedule')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        bellFilter === 'schedule'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t.nav.alerts.filterSchedule}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBellFilter('budget')}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        bellFilter === 'budget'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t.nav.alerts.filterBudget}
                    </button>
                  </div>

                  <div className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
                    {filteredAlerts.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        {t.nav.alerts.emptyCategory}
                      </div>
                    ) : (
                      filteredAlerts.map((alert) => {
                        const isCritical = alert.severity === 'critical';
                        const isBudget =
                          alert.alertType === 'budget_low_10' || alert.alertType === 'budget_overrun';

                        return (
                          <div
                            key={alert.id}
                            className={`p-3.5 ${isCritical ? 'bg-red-50/35' : 'bg-amber-50/30'}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold ${
                                      isCritical ? 'text-red-700' : 'text-amber-800'
                                    }`}
                                  >
                                    {isCritical ? (
                                      <AlertOctagon className="h-3 w-3 shrink-0" />
                                    ) : (
                                      <AlertTriangle className="h-3 w-3 shrink-0" />
                                    )}
                                    {isCritical
                                      ? t.nav.alerts.criticalBadge
                                      : t.nav.alerts.warningBadge}
                                  </span>
                                  <span className="text-slate-300" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                    {isBudget ? (
                                      <Wallet className="h-3 w-3 text-slate-500" />
                                    ) : (
                                      <Clock className="h-3 w-3 text-slate-500" />
                                    )}
                                    {alert.alertTypeLabel}
                                  </span>
                                </div>

                                <div className="mt-1 text-xs font-semibold leading-relaxed text-slate-900 break-words">
                                  <span className="font-mono text-slate-600">{alert.projectCode}</span>{' '}
                                  — {alert.projectName}
                                </div>
                                <p className="mt-0.5 text-xs leading-relaxed text-slate-700 break-words">
                                  {alert.headline}
                                </p>
                                <div className="mt-1 font-mono text-[11px] font-medium text-slate-600 tabular-nums">
                                  {alert.summaryMetric}
                                </div>
                              </div>

                              {onSelectAlertTarget && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectAlertTarget(
                                      alert.projectId,
                                      sanitizeViewForRole(currentUser.role, alert.targetView),
                                    );
                                    setBellOpen(false);
                                  }}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-slate-800"
                                >
                                  {t.common.open}
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            {alert.causes.length > 0 && (
                              <div className="mt-2.5 rounded-md border border-slate-200 bg-white p-2.5 space-y-1.5">
                                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                  {t.nav.alerts.causesHeader(alert.causes.length)}
                                </div>
                                {alert.causes.slice(0, 3).map((cause, idx) => (
                                  <div
                                    key={`${alert.id}-bell-c-${idx}`}
                                    className="text-[11px] text-slate-700 leading-relaxed break-words"
                                  >
                                    <span className="font-semibold text-slate-900">
                                      [{cause.kindLabel}]
                                    </span>{' '}
                                    <span className="font-mono text-slate-600">{cause.code}</span>{' '}
                                    {cause.title} — {cause.detail}
                                    {cause.resourceType ? ` (${cause.resourceType})` : ''}
                                  </div>
                                ))}
                                {alert.causes.length > 3 && (
                                  <div className="text-[11px] font-medium text-blue-700">
                                    {t.nav.alerts.moreCauses(alert.causes.length - 3)}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 sm:ml-0.5 sm:border-l sm:border-slate-200 sm:pl-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenAccountModal}
            title={t.nav.accountSettingsTitle}
            className="hidden md:inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            <span className="font-mono text-slate-900">@{currentUser.username}</span>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-600">{t.domain.userRoles[currentUser.role] || currentUser.role}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 hover:border-red-300 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>{t.common.logOut}</span>
          </button>
        </div>
        </div>
      </div>

      {/* Interactive Hierarchical Breadcrumb Strip directly below TopBar */}
      {breadcrumbs.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/90 px-4 py-1.5 sm:px-6">
          <nav
            aria-label={t.nav.controls.breadcrumbAria}
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-[11px] scroll-thin"
          >
            <Home className="mr-0.5 h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
            {breadcrumbs.map((seg, idx) => (
              <span key={seg.id} className="inline-flex items-center gap-1 shrink-0">
                {idx > 0 && (
                  <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                )}
                {seg.isCurrent || !seg.onClick ? (
                  <span
                    aria-current={seg.isCurrent ? 'page' : undefined}
                    title={seg.label}
                    className="max-w-[240px] truncate font-semibold text-slate-900"
                  >
                    {seg.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={seg.onClick}
                    title={seg.label}
                    className="max-w-[180px] truncate font-medium text-slate-600 transition-colors hover:text-blue-700 hover:underline"
                  >
                    {seg.label}
                  </button>
                )}
              </span>
            ))}
          </nav>

          {(nav?.refreshError || nav?.lastRefreshedAt) && (
            <div
              className={`hidden shrink-0 font-mono text-[10px] tabular-nums sm:block ${
                nav.refreshError ? 'text-rose-700' : 'text-slate-500'
              }`}
            >
              {nav.refreshError
                ? nav.refreshError
                : nav.lastRefreshedAt
                  ? t.nav.controls.refreshedAt(nav.lastRefreshedAt)
                  : null}
            </div>
          )}
        </div>
      )}
    </header>
  );
});


