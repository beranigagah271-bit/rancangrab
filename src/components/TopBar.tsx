import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bell,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Download,
  LogOut,
  Menu,
  Plus,
  Printer,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type { ActiveView, AuthUser, RabProject } from '../types/rab.ts';
import type { ProjectAlert } from '../utils/calculations.ts';
import { getRolePermissions, sanitizeViewForRole } from '../utils/rbac.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';

interface TopBarProps {
  activeView: ActiveView;
  activeProject?: RabProject;
  currentUser: AuthUser;
  alerts?: ProjectAlert[];
  syncStatus?: 'synced' | 'unsynced' | 'syncing';
  onSelectAlertTarget?: (projectId: string, view: ActiveView) => void;
  onOpenMobileNav: () => void;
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
  syncStatus = 'synced',
  onSelectAlertTarget,
  onOpenMobileNav,
  onExportCsv,
  onOpenPrintReport,
  onOpenNewProject,
  onOpenAccountModal,
  onLogout,
}: TopBarProps) {
  const { t } = useLanguage();
  const { compactMode, toggleCompactMode } = useUiDensity();
  const perms = getRolePermissions(currentUser.role);
  const isPmView = activeView.startsWith('pm_');
  const isAccountingView = activeView.startsWith('fin_');
  const isGovernanceView =
    activeView === 'user_management' ||
    activeView === 'account_approval' ||
    activeView === 'dual_control_queue';

  const [bellOpen, setBellOpen] = useState(false);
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
  const filteredAlerts = alerts.filter((a) => {
    if (bellFilter === 'schedule') {
      return a.alertType === 'schedule_critical' || a.alertType === 'schedule_spi_lag';
    }
    if (bellFilter === 'budget') {
      return a.alertType === 'budget_low_10' || a.alertType === 'budget_overrun';
    }
    return true;
  });

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6 no-print">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label={t.nav.openNavigation}
          className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden text-slate-500 sm:inline whitespace-nowrap shrink-0">
            {isGovernanceView
              ? t.nav.breadcrumbs.governance
              : isAccountingView
                ? t.nav.breadcrumbs.accounting
                : isPmView
                  ? t.nav.breadcrumbs.pm
                  : t.nav.breadcrumbs.project}
          </span>
          <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
            /
          </span>
          {activeProject && !isAccountingView && !isGovernanceView && (
            <>
              <span
                title={activeProject.name}
                className="max-w-[160px] truncate font-medium text-slate-700 sm:max-w-[240px]"
              >
                {activeProject.name}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
            </>
          )}
          <span
            title={t.nav.views[activeView]}
            className="truncate font-semibold text-slate-900"
          >
            {t.nav.views[activeView]}
          </span>
        </nav>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {activeProject && (
          <>
            <button
              type="button"
              onClick={onExportCsv}
              className="hidden xl:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {t.common.exportCsv}
            </button>
            <button
              type="button"
              onClick={onOpenPrintReport}
              className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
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

        <button
          type="button"
          onClick={toggleCompactMode}
          aria-pressed={compactMode}
          title={compactMode ? t.common.compactModeActiveHint : t.common.compactModeHint}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
          <span className="hidden sm:inline">
            {compactMode ? t.common.compactModeActive : t.common.compactMode}
          </span>
        </button>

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
            className={`hidden md:inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 ${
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

        {/* Language Selector [ID | EN] */}
        <LanguageSwitcher compact />

        {/* Notification Bell & Alert Drawer */}
        <div className="relative" ref={bellRef}>
          <button
            type="button"
            onClick={() => setBellOpen((prev) => !prev)}
            aria-expanded={bellOpen}
            aria-label={t.nav.alerts.drawerTitle}
            title={t.nav.alerts.drawerTitle}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              criticalCount > 0
                ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                : alerts.length > 0
                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Bell className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{t.common.notifications}</span>
            {alerts.length > 0 && (
              <span className="font-mono font-semibold tabular-nums">({alerts.length})</span>
            )}
          </button>

          {bellOpen && (
            <div className="fixed inset-x-3 top-16 z-50 rounded-lg border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[480px]">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    {t.nav.alerts.drawerTitle}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {t.nav.alerts.drawerStats(alerts.length, criticalCount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBellOpen(false)}
                  aria-label={t.common.close}
                  className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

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
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-l border-slate-200 pl-2.5 ml-0.5 shrink-0">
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
    </header>
  );
});


