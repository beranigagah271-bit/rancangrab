import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  Pencil,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { memo, useMemo } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ActiveView } from '../types/rab.ts';
import {
  type ComputedProjectSummary,
  evaluateProjectCompileReadiness,
  formatCompactIDR,
  formatIDR,
} from '../utils/calculations.ts';
import { SCurveChart } from './SCurveChart.tsx';
import { DualControlStatusBadge } from './DualControlBadge.tsx';
import { CollapsibleSection } from './CollapsibleSection.tsx';

interface DashboardViewProps {
  summary: ComputedProjectSummary;
  canEditProject?: boolean;
  canApprove?: boolean;
  onNavigate: (view: ActiveView) => void;
  onOpenEditProject: () => void;
  onOpenApproveModal: () => void;
}

export const DashboardView = memo(function DashboardView({
  summary,
  canEditProject = true,
  canApprove = true,
  onNavigate,
  onOpenEditProject,
  onOpenApproveModal,
}: DashboardViewProps) {
  const { t, language, intlLocale } = useLanguage();
  const { project } = summary;

  const totalDirect =
    summary.categoryShare.material +
    summary.categoryShare.upah +
    summary.categoryShare.alat +
    summary.categoryShare.jasa;

  const categoryRows: {
    key: 'material' | 'upah' | 'alat' | 'jasa';
    label: string;
    color: string;
    value: number;
    pct: number;
  }[] = [
    {
      key: 'material',
      label: t.domain.categories.material,
      color: 'bg-blue-700',
      value: summary.categoryShare.material,
      pct: totalDirect > 0 ? (summary.categoryShare.material / totalDirect) * 100 : 0,
    },
    {
      key: 'alat',
      label: t.domain.categories.alat,
      color: 'bg-slate-800',
      value: summary.categoryShare.alat,
      pct: totalDirect > 0 ? (summary.categoryShare.alat / totalDirect) * 100 : 0,
    },
    {
      key: 'upah',
      label: t.domain.categories.upah,
      color: 'bg-teal-600',
      value: summary.categoryShare.upah,
      pct: totalDirect > 0 ? (summary.categoryShare.upah / totalDirect) * 100 : 0,
    },
    {
      key: 'jasa',
      label: t.domain.categories.jasa,
      color: 'bg-amber-600',
      value: summary.categoryShare.jasa,
      pct: totalDirect > 0 ? (summary.categoryShare.jasa / totalDirect) * 100 : 0,
    },
  ];

  const cpiLabel =
    summary.cpi >= 1
      ? t.rabAndPm.cpiEfficient
      : summary.cpi >= 0.92
        ? t.rabAndPm.cpiCaution
        : t.rabAndPm.cpiOverrun;

  const spiLabel =
    summary.spi >= 0.98
      ? t.rabAndPm.spiOnTrack
      : summary.spi >= 0.9
        ? t.rabAndPm.spiSlightLag
        : t.rabAndPm.spiSignificantLag;

  const isCompleted = project.status === 'Selesai';
  const compileCheck = useMemo(() => evaluateProjectCompileReadiness(summary), [summary]);
  const approval = project.estimatorApproval;

  return (
    <div className="space-y-6">
      {/* Project Header Context */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono font-medium text-slate-700">{project.code}</span>
            <span aria-hidden="true">·</span>
            <span>{t.domain.sectors[project.sector]?.label || project.sector}</span>
            {project.subType && (
              <>
                <span aria-hidden="true">·</span>
                <span>{project.subType}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{project.location}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-medium ${
                isCompleted
                  ? 'text-emerald-700'
                  : project.status === 'Berjalan'
                    ? 'text-blue-700'
                    : 'text-slate-700'
              }`}
            >
              {t.domain.projectStatuses[project.status] || project.status}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {project.name}
            </h1>
            <DualControlStatusBadge status={project.approvalStatus} />
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {t.rabAndPm.clientLabel} {project.client} · {project.startDate} {t.rabAndPm.periodTo}{' '}
            {project.endDate} · IKW{' '}
            <span className="font-mono tabular-nums font-medium text-slate-800">
              {project.regionalIndex.toFixed(2)}x
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canEditProject && (
            <button
              type="button"
              onClick={onOpenEditProject}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5" />
              {t.rabAndPm.editProjectDetails}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('pm_overview')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            {t.rabAndPm.projectPortfolioPm}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('rab')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            {t.rabAndPm.openRabEditor}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {(project.approvalStatus === 'pending_approval' ||
        project.approvalStatus === 'rejected') && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${
            project.approvalStatus === 'pending_approval'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {project.approvalStatus === 'pending_approval'
              ? t.dashboard.draftPendingBanner
              : t.dashboard.draftRejectedBanner}
          </span>
        </div>
      )}

      {/* Compile Verification & Estimator Approval Strip */}
      <CollapsibleSection
        title={t.dashboard.compileSectionTitle}
        icon={<ClipboardCheck className="h-4 w-4 text-blue-700" />}
        defaultOpen={true}
        collapseInCompact={true}
        summaryText={
          approval?.status === 'approved'
            ? t.dashboard.compileSummaryApproved(
                compileCheck.totalDivisions,
                formatCompactIDR(summary.grandTotalBudget, language),
              )
            : t.dashboard.compileSummaryPending(
                compileCheck.isCompiledReady,
                compileCheck.totalItems,
              )
        }
        headerExtra={
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('pm_progress')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {t.dashboard.pmStageProgressBtn}
            </button>
            {canApprove && (
              <button
                type="button"
                onClick={onOpenApproveModal}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  approval?.status === 'approved'
                    ? 'border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50'
                    : 'bg-blue-700 text-white hover:bg-blue-800'
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                {approval?.status === 'approved'
                  ? t.dashboard.viewUpdateApproveBtn
                  : t.dashboard.toolsApproveBtn}
              </button>
            )}
          </div>
        }
        bodyClassName="p-4"
      >
        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {approval?.status === 'approved' ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <ShieldCheck className="h-4 w-4" />
                {t.dashboard.approvedFinalStatus}
              </span>
            ) : approval?.status === 'revision_requested' ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                <AlertTriangle className="h-4 w-4" />
                {t.dashboard.revisionReturnedStatus}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <ClipboardCheck className="h-4 w-4 text-blue-700" />
                {t.dashboard.pendingVerifyStatus}
              </span>
            )}
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            {compileCheck.isCompiledReady ? (
              <span className="font-mono font-medium text-emerald-700 tabular-nums">
                {t.dashboard.compileValidText(
                  compileCheck.totalDivisions,
                  compileCheck.totalItems,
                  formatIDR(summary.grandTotalBudget, language),
                )}
              </span>
            ) : (
              <span className="font-medium text-amber-700">
                {t.dashboard.compileIncompleteText(compileCheck.invalidItemCodes.length)}
              </span>
            )}
          </div>

          {approval?.status === 'approved' ? (
            <p className="text-slate-600">
              {t.dashboard.approvedByText(
                approval.approvedByName || '-',
                approval.approvedByUsername || '-',
                approval.approvedByRole
                  ? t.domain.userRoles[approval.approvedByRole] || approval.approvedByRole
                  : '-',
                approval.approvedAt ? new Date(approval.approvedAt).toLocaleString(intlLocale) : '-',
              )}
              {approval.note ? ` — "${approval.note}"` : ''}
            </p>
          ) : approval?.status === 'revision_requested' ? (
            <p className="text-slate-600">
              {t.dashboard.revisionByText(
                approval.approvedByName || '-',
                approval.approvedByUsername || '-',
                approval.note || t.dashboard.defaultRevisionHint,
              )}
            </p>
          ) : (
            <p className="text-slate-500">{t.dashboard.pendingApprovalHint}</p>
          )}
        </div>
      </CollapsibleSection>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t.dashboard.kpiGrandTotalRab}</div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums whitespace-nowrap">
            {formatCompactIDR(summary.grandTotalBudget, language)}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
            <span className="whitespace-nowrap">
              {t.dashboard.kpiSubtotal} {formatCompactIDR(summary.subtotalBudget, language)}
            </span>
            <span className="whitespace-nowrap">{t.dashboard.kpiTax(project.taxPercent)}</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t.dashboard.kpiActualCost}</div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums whitespace-nowrap">
            {formatCompactIDR(summary.totalActualCost, language)}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
            <span className="text-slate-500">
              {t.dashboard.kpiAbsorption}{' '}
              <span className="font-mono font-medium text-slate-800 tabular-nums">
                {summary.financialAbsorptionPercent.toFixed(1)}%
              </span>
            </span>
            <span className="text-slate-500">
              {t.dashboard.kpiPhysical}{' '}
              <span
                className={`font-mono font-medium tabular-nums ${
                  isCompleted ? 'text-emerald-700' : 'text-blue-700'
                }`}
              >
                {summary.physicalProgressPercent.toFixed(1)}%
              </span>
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">{t.dashboard.kpiPerfIndex}</div>
          <div className="mt-2 flex items-baseline gap-4">
            <div>
              <span className="text-xs text-slate-500">CPI </span>
              <span
                className={`font-mono text-2xl font-semibold tabular-nums ${
                  summary.cpi >= 1
                    ? 'text-emerald-700'
                    : summary.cpi >= 0.92
                      ? 'text-amber-700'
                      : 'text-red-700'
                }`}
              >
                {summary.cpi.toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500">SPI </span>
              <span
                className={`font-mono text-2xl font-semibold tabular-nums ${
                  summary.spi >= 0.98
                    ? 'text-emerald-700'
                    : summary.spi >= 0.9
                      ? 'text-amber-700'
                      : 'text-red-700'
                }`}
              >
                {summary.spi.toFixed(2)}
              </span>
            </div>
          </div>
          <div className="mt-2 text-xs text-slate-600">
            {cpiLabel} · {spiLabel}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">
            {isCompleted ? t.dashboard.kpiFinalCost : t.dashboard.kpiEacCost}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums whitespace-nowrap">
            {formatCompactIDR(
              isCompleted
                ? summary.totalActualCost * (1 + (project.taxPercent || 0) / 100)
                : summary.eac,
              language,
            )}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-xs">
            {summary.vac >= 0 ? (
              <TrendingUp className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5 text-red-700 shrink-0" />
            )}
            <span
              className={`font-mono font-medium tabular-nums whitespace-nowrap ${
                summary.vac >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {summary.vac >= 0 ? t.dashboard.kpiSavingPrefix : t.dashboard.kpiOverrunPrefix}
              {formatCompactIDR(Math.abs(summary.vac), language)}
            </span>
          </div>
        </div>
      </div>

      {/* Main Analytics Split: S-Curve + Resource Composition */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <CollapsibleSection
          className="xl:col-span-8"
          title={t.dashboard.sCurveTitle}
          subtitle={t.dashboard.sCurveSubtitle}
          icon={<TrendingUp className="h-4 w-4 text-blue-700" />}
          defaultOpen={true}
          collapseInCompact={true}
          summaryText={t.dashboard.sCurveSummary(
            formatCompactIDR(summary.totalEarnedValue, language),
            summary.physicalProgressPercent.toFixed(1),
          )}
          headerExtra={
            <button
              type="button"
              onClick={() => onNavigate('pm_progress')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              {t.dashboard.updateProgressInPm}
            </button>
          }
          bodyClassName="p-5"
        >
          <SCurveChart periods={project.sCurve} subtotalBudget={summary.subtotalBudget} />
        </CollapsibleSection>

        <CollapsibleSection
          className="xl:col-span-4"
          title={t.dashboard.resourceCompTitle}
          subtitle={t.dashboard.resourceCompSubtitle}
          defaultOpen={true}
          collapseInCompact={true}
          summaryText={t.dashboard.resourceCompSummary(
            summary.costVariance >= 0 ? '+' : '-',
            formatCompactIDR(Math.abs(summary.costVariance), language),
          )}
          bodyClassName="p-5"
        >
          {/* Segmented Horizontal Composition Bar */}
          <div className="mb-5 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
            {categoryRows.map((row) =>
              row.pct > 0 ? (
                <div
                  key={row.key}
                  style={{ width: `${row.pct}%` }}
                  className={`${row.color} transition-all`}
                  title={`${row.label}: ${row.pct.toFixed(1)}%`}
                />
              ) : null,
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {categoryRows.map((row) => (
              <div key={row.key} className="flex items-center justify-between py-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={`h-2.5 w-2.5 rounded-xs shrink-0 ${row.color}`} />
                  <span title={row.label} className="truncate font-medium text-slate-700">
                    {row.label}
                  </span>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0 pl-3">
                  <div className="text-xs font-semibold text-slate-900 whitespace-nowrap">
                    {formatCompactIDR(row.value, language)}
                  </div>
                  <div className="text-[11px] text-slate-500 whitespace-nowrap">
                    {row.pct.toFixed(1)}%
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 border-t border-slate-200 pt-3 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600">{t.dashboard.costVarianceEvAc}</span>
            <span
              className={`font-mono font-semibold tabular-nums whitespace-nowrap ${
                summary.costVariance >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {summary.costVariance >= 0 ? '+' : ''}
              {formatIDR(summary.costVariance, language)}
            </span>
          </div>
        </CollapsibleSection>
      </div>

      {/* WBS Division Cost Progress & Variance Table (Canonical WBS EVM View) */}
      <CollapsibleSection
        title={t.dashboard.wbsTableTitle}
        subtitle={t.dashboard.wbsTableSubtitle}
        defaultOpen={true}
        collapseInCompact={true}
        summaryText={t.dashboard.wbsTableSummary(
          summary.divisions.length,
          formatCompactIDR(summary.subtotalBudget, language),
          formatCompactIDR(summary.totalActualCost, language),
        )}
        headerExtra={
          <button
            type="button"
            onClick={() => onNavigate('database')}
            className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
          >
            {t.dashboard.manageHsdLink}
          </button>
        }
        bodyClassName="p-0"
      >
        <div className="max-h-[380px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="px-5 py-3">{t.dashboard.colCode}</th>
                <th className="px-4 py-3">{t.dashboard.colDivision}</th>
                <th className="px-4 py-3 text-right">{t.dashboard.colBudget}</th>
                <th className="px-4 py-3 text-right">{t.dashboard.colEv}</th>
                <th className="px-4 py-3 text-right">{t.dashboard.colActual}</th>
                <th className="px-4 py-3 text-right">{t.dashboard.colCv}</th>
                <th className="px-4 py-3 w-44 text-right">{t.dashboard.colProgress}</th>
                <th className="px-5 py-3">{t.dashboard.colBudgetStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summary.divisions.map((div) => {
                const statusColor =
                  div.budgetStatus === 'Sesuai Anggaran'
                    ? 'text-emerald-700'
                    : div.budgetStatus === 'Waspada Deviasi'
                      ? 'text-amber-700'
                      : 'text-red-700';

                return (
                  <tr key={div.division.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs font-medium text-slate-600 whitespace-nowrap">
                      {div.division.code}
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div
                        title={div.division.name}
                        className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                      >
                        {div.division.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {t.dashboard.itemsCountSuffix(div.items.length)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(div.totalBudget, language)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-blue-700 tabular-nums whitespace-nowrap">
                      {formatIDR(div.totalEarnedValue, language)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                      {formatIDR(div.totalActualCost, language)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono text-xs font-medium tabular-nums whitespace-nowrap ${
                        div.costVariance >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {div.costVariance >= 0 ? '+' : ''}
                      {formatCompactIDR(div.costVariance, language)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${
                              div.physicalProgressPercent >= 100 ? 'bg-emerald-600' : 'bg-blue-700'
                            }`}
                            style={{ width: `${Math.min(100, div.physicalProgressPercent)}%` }}
                          />
                        </div>
                        <span className="w-11 text-right font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {div.physicalProgressPercent.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className={`px-5 py-3 text-xs font-medium whitespace-nowrap ${statusColor}`}>
                      {t.domain.budgetStatuses[div.budgetStatus] || div.budgetStatus}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
    </div>
  );
});
