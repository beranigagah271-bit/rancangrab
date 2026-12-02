import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  GitBranch,
  GitCompare,
  History,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  AhspRecipe,
  AuthUser,
  RabProject,
  RabRevisionSnapshot,
  RabRevisionSource,
  UnitPriceItem,
} from '../types/rab.ts';
import { exportExcelWorkbook, generateCorporateDocRef } from '../utils/accounting.ts';
import { formatIDR, formatNumber } from '../utils/calculations.ts';
import {
  compareRabRevisions,
  formatRevisionCode,
  projectToComparableSnapshot,
} from '../utils/rabVersioning.ts';

interface RabVersionHistoryModalProps {
  project: RabProject;
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  currentUser: AuthUser;
  companyName?: string;
  canRecordRevision: boolean;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onProjectSaved: (updated: RabProject) => void;
  onClose: () => void;
}

export function RabVersionHistoryModal({
  project,
  unitPrices,
  ahspRecipes,
  currentUser,
  companyName = 'RancangRAB Enterprise',
  canRecordRevision,
  apiFetch,
  onProjectSaved,
  onClose,
}: RabVersionHistoryModalProps) {
  const { t, language, intlLocale } = useLanguage();
  const rv = t.rabVersioning;
  const cr = t.corporateReport;

  const revisions = useMemo<RabRevisionSnapshot[]>(() => {
    const list = Array.isArray(project.revisions) ? [...project.revisions] : [];
    return list.sort((a, b) => a.revisionNumber - b.revisionNumber);
  }, [project.revisions]);

  const currentLiveSnapshot = useMemo(
    () => projectToComparableSnapshot(project, unitPrices, ahspRecipes, rv.currentActiveLabel),
    [project, unitPrices, ahspRecipes, rv.currentActiveLabel],
  );

  const [activeTab, setActiveTab] = useState<'timeline' | 'compare'>('timeline');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const allComparableOptions = useMemo(() => {
    return [...revisions, currentLiveSnapshot];
  }, [revisions, currentLiveSnapshot]);

  const [baseId, setBaseId] = useState<string>(() => revisions[0]?.id || '__active__');
  const [targetId, setTargetId] = useState<string>(() =>
    revisions.length >= 2 ? revisions[revisions.length - 1].id : '__active__',
  );
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (revisions.length > 0 && baseId === '__active__') {
      setBaseId(revisions[0].id);
    }
  }, [revisions, baseId]);

  const nextRevisionCode = useMemo(() => {
    const maxNum = revisions.reduce((m, r) => Math.max(m, r.revisionNumber), 0);
    return formatRevisionCode(maxNum + 1);
  }, [revisions]);

  const sourceLabel = (source: RabRevisionSource): string => {
    switch (source) {
      case 'baseline':
        return rv.baselineSource;
      case 'dual_control_approval':
        return rv.dualControlSource;
      case 'estimator_approval':
        return rv.estimatorApprovalSource;
      default:
        return rv.manualAddendumSource;
    }
  };

  const handleRecordRevision = async (customReason?: string) => {
    if (!canRecordRevision || saving) return;
    const effectiveReason = (customReason ?? reason).trim();
    if (effectiveReason.length < 3) {
      setNotice({ type: 'error', text: rv.saveRevisionError });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/revisions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: effectiveReason }),
      });
      const body = (await res.json().catch(() => null)) as {
        project?: RabProject;
        revision?: RabRevisionSnapshot;
        error?: string;
      } | null;
      if (!res.ok || !body?.project) {
        throw new Error(body?.error || rv.saveRevisionError);
      }
      onProjectSaved(body.project);
      setReason('');
      if (body.revision) {
        setBaseId((prev) => (prev === '__active__' ? body.revision!.id : prev));
        setNotice({ type: 'success', text: rv.saveRevisionSuccess(body.revision.revisionCode) });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : rv.saveRevisionError,
      });
    } finally {
      setSaving(false);
    }
  };

  const baseRevision = useMemo(
    () => allComparableOptions.find((r) => r.id === baseId) || allComparableOptions[0],
    [allComparableOptions, baseId],
  );
  const targetRevision = useMemo(
    () =>
      allComparableOptions.find((r) => r.id === targetId) ||
      allComparableOptions[allComparableOptions.length - 1],
    [allComparableOptions, targetId],
  );

  const comparison = useMemo(() => {
    if (!baseRevision || !targetRevision) return null;
    return compareRabRevisions(baseRevision, targetRevision, unitPrices, ahspRecipes);
  }, [baseRevision, targetRevision, unitPrices, ahspRecipes]);

  const filteredDiffRows = useMemo(() => {
    if (!comparison) return [];
    const q = searchQuery.trim().toLowerCase();
    return comparison.rows.filter((row) => {
      if (onlyChanged && row.status === 'unchanged') return false;
      if (!q) return true;
      return (
        row.divisionCode.toLowerCase().includes(q) ||
        row.divisionName.toLowerCase().includes(q) ||
        row.itemCode.toLowerCase().includes(q) ||
        row.descriptionBefore.toLowerCase().includes(q) ||
        row.descriptionAfter.toLowerCase().includes(q)
      );
    });
  }, [comparison, onlyChanged, searchQuery]);

  const handleExportComparisonExcel = () => {
    if (!comparison) return;
    const today = new Date().toISOString().slice(0, 10);
    const docRef = generateCorporateDocRef(
      'REV',
      project.code,
      `${comparison.baseRevision.revisionCode}-VS-${comparison.targetRevision.revisionCode}`,
      today,
    );
    const summaryHeaders = [
      rv.colRevision,
      rv.colDateAuthor,
      rv.colReasonSource,
      rv.colItemsCount,
      rv.colSubtotal,
      rv.colGrandTotal,
    ];
    const summaryRows: (string | number)[][] = [
      [
        comparison.baseRevision.revisionCode,
        `${new Date(comparison.baseRevision.createdAt).toLocaleString(intlLocale)} (${comparison.baseRevision.createdByName})`,
        comparison.baseRevision.reason,
        `${comparison.baseRevision.divisionCount} / ${comparison.baseRevision.itemCount}`,
        comparison.subtotalBefore,
        comparison.grandTotalBefore,
      ],
      [
        comparison.targetRevision.revisionCode,
        `${new Date(comparison.targetRevision.createdAt).toLocaleString(intlLocale)} (${comparison.targetRevision.createdByName})`,
        comparison.targetRevision.reason,
        `${comparison.targetRevision.divisionCount} / ${comparison.targetRevision.itemCount}`,
        comparison.subtotalAfter,
        comparison.grandTotalAfter,
      ],
      [
        'DELTA',
        '',
        rv.kpiItemsChangedSub(
          comparison.addedCount,
          comparison.modifiedCount,
          comparison.removedCount,
        ),
        '',
        comparison.subtotalDelta,
        comparison.grandTotalDelta,
      ],
    ];

    const diffHeaders = [
      rv.colCompDivisionCode,
      rv.colCompDescription,
      rv.colCompStatus,
      'Vol. Base',
      'Vol. Target',
      'Δ Vol',
      'Harga Base',
      'Harga Target',
      'Δ Harga',
      'Total Base',
      'Total Target',
      'Δ Total',
    ];
    const diffRows: (string | number)[][] = filteredDiffRows.map((r) => [
      `${r.divisionCode} / ${r.itemCode}`,
      r.descriptionAfter !== '-' ? r.descriptionAfter : r.descriptionBefore,
      r.status === 'added'
        ? rv.statusAdded
        : r.status === 'removed'
          ? rv.statusRemoved
          : r.status === 'modified'
            ? rv.statusModified
            : rv.statusUnchanged,
      r.volumeBefore,
      r.volumeAfter,
      r.volumeDelta,
      r.unitPriceBefore,
      r.unitPriceAfter,
      r.unitPriceDelta,
      r.totalBefore,
      r.totalAfter,
      r.totalDelta,
    ]);

    exportExcelWorkbook(
      [
        { sheetName: rv.excelSheetSummary, headers: summaryHeaders, rows: summaryRows },
        { sheetName: rv.excelSheetDiffs, headers: diffHeaders, rows: diffRows },
      ],
      `RAB_Perbandingan_${project.code}_${today}.xlsx`,
      {
        companyName,
        reportTitle: `${rv.modalTitle} (${comparison.baseRevision.revisionCode} → ${comparison.targetRevision.revisionCode})`,
        documentRef: docRef,
        periodOrScope: `${project.code} — ${project.name}`,
        printedAt: new Date().toLocaleString(intlLocale),
        makerLabel: `${currentUser.fullName} (@${currentUser.username} · ${currentUser.role})`,
        checkerLabel: project.estimatorApproval?.approvedByName
          ? `${project.estimatorApproval.approvedByName} (@${project.estimatorApproval.approvedByUsername})`
          : '-',
        approvalStatusLabel:
          project.estimatorApproval?.status === 'approved'
            ? cr.verificationBadgeApproved
            : cr.verificationBadgePending,
        labels: {
          docRef: cr.docRefLabel,
          scope: cr.scopePeriodLabel,
          printedAt: cr.printedAtLabel,
          makerCheckerHeader: cr.makerCheckerSectionTitle,
          makerBy: cr.makerBoxTitle,
          checkerBy: cr.checkerBoxTitle,
          auditNote: cr.auditNotePrefix,
          signatureLine: cr.digitalParafPlaceholder,
        },
      },
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={rv.modalTitle}
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
              <GitBranch className="h-4 w-4 shrink-0" />
              <span>{rv.modalTitle}</span>
            </div>
            <h2 className="mt-0.5 truncate text-base font-semibold text-slate-900">
              {rv.modalSubtitle(project.code, project.name)}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('timeline')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'timeline'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                {rv.tabTimeline} ({revisions.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('compare')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'compare'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GitCompare className="h-3.5 w-3.5" />
                {rv.tabCompare}
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.common.close}
              className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {notice && (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                notice.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <span className="flex items-center gap-2">
                {notice.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                {notice.text}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="rounded p-0.5 hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'timeline' && (
            <>
              {canRecordRevision && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-semibold text-slate-900">
                    {rv.saveRevisionCardTitle}
                  </div>
                  <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        {rv.saveRevisionReasonLabel}
                      </label>
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={rv.saveRevisionReasonPlaceholder}
                        className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={saving || reason.trim().length < 3}
                      onClick={() => handleRecordRevision()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {saving ? rv.savingRevisionBtn : rv.saveRevisionBtn(nextRevisionCode)}
                    </button>
                  </div>
                </div>
              )}

              {revisions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-8 text-center">
                  <History className="mx-auto h-8 w-8 text-slate-400" />
                  <h3 className="mt-3 text-sm font-semibold text-slate-900">
                    {rv.emptyRevisionsTitle}
                  </h3>
                  <p className="mx-auto mt-1 max-w-lg text-xs text-slate-600">
                    {rv.emptyRevisionsDesc}
                  </p>
                  {canRecordRevision && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleRecordRevision('Baseline RAB Awal (Rev.01)')}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {rv.captureBaselineBtn}
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 scroll-thin">
                  <table className="w-full min-w-[920px] border-collapse text-left text-xs text-slate-700">
                    <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr className="border-b border-slate-200">
                        <th className="px-4 py-3 whitespace-nowrap">{rv.colRevision}</th>
                        <th className="px-3 py-3 whitespace-nowrap">{rv.colDateAuthor}</th>
                        <th className="min-w-[220px] px-3 py-3">{rv.colReasonSource}</th>
                        <th className="px-3 py-3 text-center whitespace-nowrap">{rv.colItemsCount}</th>
                        <th className="px-3 py-3 text-right whitespace-nowrap">{rv.colSubtotal}</th>
                        <th className="px-3 py-3 text-right whitespace-nowrap">{rv.colGrandTotal}</th>
                        <th className="px-3 py-3 text-right whitespace-nowrap">{rv.colDeltaPrev}</th>
                        <th className="px-4 py-3 text-right whitespace-nowrap">{rv.colActions}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {/* Live Active Row */}
                      <tr className="bg-blue-50/40">
                        <td className="px-4 py-3 font-mono font-semibold text-blue-800 whitespace-nowrap">
                          {rv.currentActiveLabel}
                        </td>
                        <td className="px-3 py-3 text-[11px] text-slate-600 whitespace-nowrap">
                          <div className="font-mono tabular-nums">{project.updatedAt}</div>
                          <div>{project.code}</div>
                        </td>
                        <td className="px-3 py-3 text-slate-700">
                          {project.estimatorApproval?.status === 'approved'
                            ? rv.estimatorApprovalSource
                            : t.common.approvedActive}
                        </td>
                        <td className="px-3 py-3 text-center font-mono tabular-nums whitespace-nowrap">
                          {currentLiveSnapshot.divisionCount} / {currentLiveSnapshot.itemCount}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatIDR(currentLiveSnapshot.subtotalBudget, language)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatIDR(currentLiveSnapshot.grandTotalBudget, language)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {(() => {
                            const latestRev = revisions[revisions.length - 1];
                            const delta =
                              currentLiveSnapshot.grandTotalBudget -
                              (latestRev?.grandTotalBudget ?? currentLiveSnapshot.grandTotalBudget);
                            if (delta === 0) return 'Rp 0';
                            return (
                              <span className={delta > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                                {delta > 0 ? '+' : '-'}
                                {formatIDR(Math.abs(delta), language)}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">—</td>
                      </tr>

                      {[...revisions].reverse().map((rev, revIdx, arr) => {
                        const prevRev = arr[revIdx + 1];
                        const deltaPrev = prevRev ? rev.grandTotalBudget - prevRev.grandTotalBudget : 0;
                        const isLatest = revIdx === 0;
                        return (
                          <tr key={rev.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className="font-mono font-bold text-slate-900">
                                {rev.revisionCode}
                              </span>
                              {isLatest && (
                                <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700">
                                  · {rv.latestTag}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-[11px] whitespace-nowrap">
                              <div className="font-mono text-slate-600 tabular-nums">
                                {new Date(rev.createdAt).toLocaleString(intlLocale)}
                              </div>
                              <div className="font-medium text-slate-900">
                                {rev.createdByName}{' '}
                                <span className="font-mono text-slate-500">@{rev.createdByUsername}</span>
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-medium text-slate-900">{rev.reason}</div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {sourceLabel(rev.source)}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-center font-mono tabular-nums whitespace-nowrap">
                              {rev.divisionCount} / {rev.itemCount}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {formatIDR(rev.subtotalBudget, language)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatIDR(rev.grandTotalBudget, language)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {!prevRev ? (
                                <span className="text-slate-400">—</span>
                              ) : deltaPrev === 0 ? (
                                <span className="text-slate-500">Rp 0</span>
                              ) : (
                                <span className={deltaPrev > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                                  {deltaPrev > 0 ? '+' : '-'}
                                  {formatIDR(Math.abs(deltaPrev), language)}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setBaseId(rev.id);
                                  setTargetId('__active__');
                                  setActiveTab('compare');
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <GitCompare className="h-3 w-3" />
                                {rv.compareWithCurrentBtn}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {activeTab === 'compare' && (
            <>
              {revisions.length === 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
                  {rv.needRevisionNotice}
                </div>
              )}

              {/* Comparison Selector Controls */}
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {rv.compareBaseLabel}
                  </label>
                  <select
                    value={baseRevision?.id || '__active__'}
                    onChange={(e) => setBaseId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {allComparableOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.revisionCode} — {opt.reason} ({formatIDR(opt.grandTotalBudget, language)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {rv.compareTargetLabel}
                  </label>
                  <select
                    value={targetRevision?.id || '__active__'}
                    onChange={(e) => setTargetId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {allComparableOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.revisionCode} — {opt.reason} ({formatIDR(opt.grandTotalBudget, language)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {comparison && (
                <>
                  {/* KPI Delta Strip */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">
                        {rv.kpiParamTitle}
                      </div>
                      <div className="mt-1 space-y-0.5 text-xs font-semibold text-slate-900">
                        {!comparison.ikwChanged &&
                        !comparison.taxPercentChanged &&
                        !comparison.overheadChanged ? (
                          <span className="text-slate-600">{rv.paramUnchanged}</span>
                        ) : (
                          <>
                            {comparison.ikwChanged && (
                              <div className="font-mono tabular-nums">
                                {rv.paramIkwChanged(
                                  comparison.baseRevision.snapshot.regionalIndex.toFixed(2),
                                  comparison.targetRevision.snapshot.regionalIndex.toFixed(2),
                                )}
                              </div>
                            )}
                            {comparison.taxPercentChanged && (
                              <div className="font-mono tabular-nums">
                                {rv.paramTaxChanged(
                                  comparison.baseRevision.snapshot.taxPercent,
                                  comparison.targetRevision.snapshot.taxPercent,
                                )}
                              </div>
                            )}
                            {comparison.overheadChanged && (
                              <div className="font-mono tabular-nums">
                                {rv.paramOverheadChanged(
                                  comparison.baseRevision.snapshot.defaultOverheadPercent,
                                  comparison.targetRevision.snapshot.defaultOverheadPercent,
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">
                        {rv.kpiItemsChangedTitle}
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {comparison.addedCount + comparison.modifiedCount + comparison.removedCount}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                        {rv.kpiItemsChangedSub(
                          comparison.addedCount,
                          comparison.modifiedCount,
                          comparison.removedCount,
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">
                        {rv.kpiSubtotalDeltaTitle}
                      </div>
                      <div
                        className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                          comparison.subtotalDelta > 0
                            ? 'text-rose-700'
                            : comparison.subtotalDelta < 0
                              ? 'text-emerald-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {comparison.subtotalDelta > 0 ? '+' : comparison.subtotalDelta < 0 ? '-' : ''}
                        {formatIDR(Math.abs(comparison.subtotalDelta), language)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatIDR(comparison.subtotalBefore, language)} →{' '}
                        {formatIDR(comparison.subtotalAfter, language)}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">
                        {rv.kpiGrandTotalDeltaTitle}
                      </div>
                      <div
                        className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                          comparison.grandTotalDelta > 0
                            ? 'text-rose-700'
                            : comparison.grandTotalDelta < 0
                              ? 'text-emerald-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {comparison.grandTotalDelta > 0
                          ? '+'
                          : comparison.grandTotalDelta < 0
                            ? '-'
                            : ''}
                        {formatIDR(Math.abs(comparison.grandTotalDelta), language)} (
                        {comparison.grandTotalDelta >= 0 ? '+' : ''}
                        {comparison.grandTotalDeltaPct.toFixed(2)}%)
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatIDR(comparison.grandTotalBefore, language)} →{' '}
                        {formatIDR(comparison.grandTotalAfter, language)}
                      </div>
                    </div>
                  </div>

                  {/* Filter + Export Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="relative w-full sm:w-72">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder={rv.searchItemsPlaceholder}
                          className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={onlyChanged}
                          onChange={(e) => setOnlyChanged(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                        />
                        {rv.showChangedOnlyLabel}
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={handleExportComparisonExcel}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {rv.exportComparisonExcelBtn}
                    </button>
                  </div>

                  {/* Comparison Table */}
                  <div className="overflow-x-auto rounded-lg border border-slate-200 scroll-thin">
                    <table className="w-full min-w-[980px] border-collapse text-left text-xs text-slate-700">
                      <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <tr className="border-b border-slate-200">
                          <th className="px-3 py-3 whitespace-nowrap">{rv.colCompDivisionCode}</th>
                          <th className="min-w-[210px] px-3 py-3">{rv.colCompDescription}</th>
                          <th className="px-3 py-3 whitespace-nowrap">{rv.colCompStatus}</th>
                          <th className="px-3 py-3 text-right whitespace-nowrap">{rv.colCompVolume}</th>
                          <th className="px-3 py-3 text-right whitespace-nowrap">{rv.colCompUnitPrice}</th>
                          <th className="px-3 py-3 text-right whitespace-nowrap">{rv.colCompTotal}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {filteredDiffRows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                              {rv.noDiffRows}
                            </td>
                          </tr>
                        ) : (
                          filteredDiffRows.map((row) => {
                            const statusText =
                              row.status === 'added'
                                ? rv.statusAdded
                                : row.status === 'removed'
                                  ? rv.statusRemoved
                                  : row.status === 'modified'
                                    ? rv.statusModified
                                    : rv.statusUnchanged;
                            const statusColor =
                              row.status === 'added'
                                ? 'text-blue-700'
                                : row.status === 'removed'
                                  ? 'text-rose-700'
                                  : row.status === 'modified'
                                    ? 'text-amber-700'
                                    : 'text-slate-500';
                            const rowBg =
                              row.status === 'added'
                                ? 'bg-blue-50/25'
                                : row.status === 'removed'
                                  ? 'bg-rose-50/25'
                                  : row.status === 'modified'
                                    ? 'bg-amber-50/20'
                                    : '';

                            return (
                              <tr key={row.key} className={rowBg}>
                                <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">{row.divisionCode}</div>
                                  <div className="text-slate-500">{row.itemCode}</div>
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="font-medium text-slate-900">
                                    {row.descriptionAfter !== '-'
                                      ? row.descriptionAfter
                                      : row.descriptionBefore}
                                  </div>
                                  {row.descriptionBefore !== '-' &&
                                    row.descriptionAfter !== '-' &&
                                    row.descriptionBefore !== row.descriptionAfter && (
                                      <div className="text-[11px] text-slate-500 line-through">
                                        {row.descriptionBefore}
                                      </div>
                                    )}
                                  <div className="font-mono text-[10px] text-slate-500">
                                    {row.unitAfter !== '-' ? row.unitAfter : row.unitBefore}
                                  </div>
                                </td>
                                <td className={`px-3 py-2.5 font-semibold whitespace-nowrap ${statusColor}`}>
                                  {statusText}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  <div className="text-slate-800">
                                    {formatNumber(row.volumeBefore, 2, language)} →{' '}
                                    <span className="font-semibold text-slate-950">
                                      {formatNumber(row.volumeAfter, 2, language)}
                                    </span>
                                  </div>
                                  {row.volumeChanged && (
                                    <div
                                      className={`text-[10px] font-semibold ${
                                        row.volumeDelta > 0 ? 'text-rose-700' : 'text-emerald-700'
                                      }`}
                                    >
                                      {row.volumeDelta > 0 ? '+' : ''}
                                      {formatNumber(row.volumeDelta, 2, language)}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  <div className="text-slate-800">
                                    {formatIDR(row.unitPriceBefore, language)} →{' '}
                                    <span className="font-semibold text-slate-950">
                                      {formatIDR(row.unitPriceAfter, language)}
                                    </span>
                                  </div>
                                  {row.unitPriceChanged && (
                                    <div
                                      className={`text-[10px] font-semibold ${
                                        row.unitPriceDelta > 0 ? 'text-rose-700' : 'text-emerald-700'
                                      }`}
                                    >
                                      {row.unitPriceDelta > 0 ? '+' : '-'}
                                      {formatIDR(Math.abs(row.unitPriceDelta), language)}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  <div className="text-slate-800">
                                    {formatIDR(row.totalBefore, language)} →{' '}
                                    <span className="font-semibold text-slate-950">
                                      {formatIDR(row.totalAfter, language)}
                                    </span>
                                  </div>
                                  {row.totalDelta !== 0 && (
                                    <div
                                      className={`text-[10px] font-semibold ${
                                        row.totalDelta > 0 ? 'text-rose-700' : 'text-emerald-700'
                                      }`}
                                    >
                                      {row.totalDelta > 0 ? '+' : '-'}
                                      {formatIDR(Math.abs(row.totalDelta), language)}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
