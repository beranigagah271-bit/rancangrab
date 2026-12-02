import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BellRing,
  ChevronDown,
  ChevronUp,
  Clock,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ActiveView } from '../types/rab.ts';
import type { ProjectAlert, ProjectAlertType } from '../utils/calculations.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';

interface ProjectAlertsPanelProps {
  alerts: ProjectAlert[];
  activeProjectId?: string;
  showScopeToggle?: boolean;
  defaultScope?: 'active' | 'all';
  defaultCategoryFilter?: 'all' | 'schedule' | 'budget';
  title?: string;
  subtitle?: string;
  hideIfEmpty?: boolean;
  defaultOpen?: boolean;
  onSelectAlertTarget?: (projectId: string, view: ActiveView) => void;
}

const SCHEDULE_TYPES: ProjectAlertType[] = ['schedule_critical', 'schedule_spi_lag'];
const BUDGET_TYPES: ProjectAlertType[] = ['budget_low_10', 'budget_overrun'];

export function ProjectAlertsPanel({
  alerts,
  activeProjectId,
  showScopeToggle = false,
  defaultScope = 'active',
  defaultCategoryFilter = 'all',
  title,
  subtitle,
  hideIfEmpty = false,
  defaultOpen,
  onSelectAlertTarget,
}: ProjectAlertsPanelProps) {
  const { t } = useLanguage();
  const [scope, setScope] = useState<'active' | 'all'>(defaultScope);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'schedule' | 'budget'>(
    defaultCategoryFilter,
  );
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const resolvedTitle = title ?? t.dashboard.alertsPanel.defaultTitle;
  const resolvedSubtitle = subtitle ?? t.dashboard.alertsPanel.defaultSubtitle;

  const scopedAlerts = useMemo(() => {
    if (scope === 'active' && activeProjectId) {
      return alerts.filter((a) => a.projectId === activeProjectId);
    }
    return alerts;
  }, [alerts, scope, activeProjectId]);

  const filteredAlerts = useMemo(() => {
    return scopedAlerts.filter((a) => {
      if (categoryFilter === 'schedule') return SCHEDULE_TYPES.includes(a.alertType);
      if (categoryFilter === 'budget') return BUDGET_TYPES.includes(a.alertType);
      return true;
    });
  }, [scopedAlerts, categoryFilter]);

  const criticalCount = scopedAlerts.filter((a) => a.severity === 'critical').length;
  const scheduleCount = scopedAlerts.filter((a) => SCHEDULE_TYPES.includes(a.alertType)).length;
  const budgetCount = scopedAlerts.filter((a) => BUDGET_TYPES.includes(a.alertType)).length;

  if (hideIfEmpty && filteredAlerts.length === 0) {
    return null;
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const headerControls = (
    <div className="flex flex-wrap items-center gap-2">
      {showScopeToggle && activeProjectId && (
        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setScope('active')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
              scope === 'active'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.dashboard.alertsPanel.scopeActive}
          </button>
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
              scope === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.dashboard.alertsPanel.scopeAll(alerts.length)}
          </button>
        </div>
      )}

      {defaultCategoryFilter === 'all' && (
        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
              categoryFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.dashboard.alertsPanel.filterAll(scopedAlerts.length)}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('schedule')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
              categoryFilter === 'schedule'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.dashboard.alertsPanel.filterSchedule(scheduleCount)}
          </button>
          <button
            type="button"
            onClick={() => setCategoryFilter('budget')}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
              categoryFilter === 'budget'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.dashboard.alertsPanel.filterBudget(budgetCount)}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <CollapsibleSection
      title={resolvedTitle}
      subtitle={resolvedSubtitle}
      icon={
        <BellRing
          className={`h-4 w-4 ${
            criticalCount > 0 ? 'text-red-700' : scopedAlerts.length > 0 ? 'text-amber-700' : 'text-emerald-700'
          }`}
        />
      }
      summaryText={t.dashboard.alertsPanel.summaryText(scopedAlerts.length, criticalCount)}
      defaultOpen={defaultOpen ?? scopedAlerts.length > 0}
      collapseInCompact={true}
      headerExtra={headerControls}
    >
      {filteredAlerts.length === 0 ? (
        <div className="px-5 py-4 text-xs text-slate-600">
          {t.dashboard.alertsPanel.emptyScope}
        </div>
      ) : (
        <div className="max-h-[380px] space-y-3 overflow-y-auto p-4 scroll-thin">
          {filteredAlerts.map((alert) => {
            const isCritical = alert.severity === 'critical';
            const isBudget = BUDGET_TYPES.includes(alert.alertType);
            const isExpanded = expandedIds[alert.id] ?? isCritical;

            return (
              <div
                key={alert.id}
                className={`rounded-r-lg border-l-4 p-3.5 ${
                  isCritical
                    ? 'border-rose-500 bg-rose-50'
                    : 'border-amber-500 bg-amber-50'
                }`}
              >
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isCritical ? 'text-red-700' : 'text-amber-800'
                        }`}
                      >
                        {isCritical ? (
                          <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {isCritical
                          ? t.dashboard.alertsPanel.criticalBadge
                          : t.dashboard.alertsPanel.warningBadge}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                        {isBudget ? (
                          <Wallet className="h-3.5 w-3.5 text-slate-500" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 text-slate-500" />
                        )}
                        {alert.alertTypeLabel}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono font-medium text-slate-700">
                        {alert.projectCode}
                      </span>
                      <span
                        title={alert.projectName}
                        className="max-w-full truncate text-slate-600"
                      >
                        {alert.projectName}
                      </span>
                    </div>

                    <div className="text-sm font-semibold leading-relaxed text-slate-900 break-words">
                      {alert.headline}
                    </div>

                    <div className="font-mono text-xs font-medium text-slate-600 tabular-nums">
                      {alert.summaryMetric} · {t.dashboard.alertsPanel.causesCountSuffix(alert.causes.length)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(alert.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          {t.dashboard.alertsPanel.hideCauses}
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          {t.dashboard.alertsPanel.viewCauses(alert.causes.length)}
                        </>
                      )}
                    </button>

                    {onSelectAlertTarget && (
                      <button
                        type="button"
                        onClick={() => onSelectAlertTarget(alert.projectId, alert.targetView)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
                      >
                        {t.dashboard.alertsPanel.followUpBtn}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && alert.causes.length > 0 && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-white">
                    <div className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {t.dashboard.alertsPanel.causesBoxTitle}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {alert.causes.map((cause, idx) => (
                        <div
                          key={`${alert.id}-cause-${idx}`}
                          className="flex flex-col justify-between gap-1.5 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] font-semibold text-slate-700">
                                {cause.code}
                              </span>
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-semibold text-slate-900">{cause.title}</span>
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={`font-medium ${
                                  isCritical ? 'text-red-700' : 'text-amber-800'
                                }`}
                              >
                                {cause.kindLabel}
                              </span>
                            </div>
                            <div className="mt-0.5 leading-relaxed text-slate-600 break-words">
                              {cause.detail}
                            </div>
                          </div>

                          {cause.resourceType && (
                            <div className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-700 whitespace-nowrap">
                              {cause.resourceType}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </CollapsibleSection>
  );
}
