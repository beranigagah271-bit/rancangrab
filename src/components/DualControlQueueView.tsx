import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  Lock,
  Paperclip,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type {
  AuthUser,
  CompanyAccountingState,
  DualControlActionType,
  DualControlModule,
  DualControlRequest,
  DualControlStatus,
  LoanLedgerSyncState,
  PipelineDeal,
  RabDatabaseState,
} from '../types/rab.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import { DualControlDocPreviewModal } from './DualControlDocPreviewModal.tsx';

export interface DualControlAppliedPayload {
  request: DualControlRequest;
  dbState?: RabDatabaseState;
  accountingState?: CompanyAccountingState;
  loanLedgerState?: LoanLedgerSyncState;
  pipelineDeals?: PipelineDeal[];
}

interface DualControlQueueViewProps {
  currentUser: AuthUser;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  returnView?: 'fin_dashboard' | 'dashboard';
  onBackToDashboard?: () => void;
  onPendingCountChange?: (pendingCount: number) => void;
  onDualControlApplied?: (payload: DualControlAppliedPayload) => void;
}

const MODULE_BADGE_CLASS: Record<DualControlModule, string> = {
  unit_price: 'border-amber-200 bg-amber-50 text-amber-800',
  ahsp: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  rab_project: 'border-blue-200 bg-blue-50 text-blue-800',
  pipeline_won: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  accounting_capital: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  accounting_income: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  accounting_expense: 'border-rose-200 bg-rose-50 text-rose-800',
  loan_ledger: 'border-slate-300 bg-slate-100 text-slate-800',
  user_account: 'border-teal-200 bg-teal-50 text-teal-800',
};

function formatDateTime(iso: string | undefined, intlLocale: string): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(intlLocale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const DualControlQueueView = memo(function DualControlQueueView({
  currentUser,
  apiFetch,
  returnView = 'fin_dashboard',
  onBackToDashboard,
  onPendingCountChange,
  onDualControlApplied,
}: DualControlQueueViewProps) {
  const { t, intlLocale } = useLanguage();
  const { fieldMode } = useUiDensity();
  const MODULE_LABELS = t.dualControl.modules;
  const ACTION_LABELS = t.dualControl.actions;
  const [requests, setRequests] = useState<DualControlRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | DualControlStatus>('pending_approval');
  const [moduleFilter, setModuleFilter] = useState<'all' | DualControlModule>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<DualControlRequest | null>(null);
  const [expandedDetailsById, setExpandedDetailsById] = useState<Record<string, boolean>>({});

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/dual-control/requests');
      const data = (await res.json().catch(() => null)) as {
        requests?: DualControlRequest[];
        pendingCount?: number;
        error?: string;
      } | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || t.dualControl.loadError);
      }
      const list = data.requests || [];
      setRequests(list);
      const pendingCount =
        typeof data.pendingCount === 'number'
          ? data.pendingCount
          : list.filter((r) => r.status === 'pending_approval').length;
      onPendingCountChange?.(pendingCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.dualControl.loadError);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onPendingCountChange, t.dualControl.loadError]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const isEligibleReviewer = useCallback(
    (item: DualControlRequest): { allowed: boolean; reason?: string } => {
      if (item.status !== 'pending_approval') {
        return { allowed: false, reason: t.dualControl.processedWarning };
      }
      if (item.makerUserId === currentUser.id) {
        return {
          allowed: false,
          reason: t.dualControl.selfApprovalWarning,
        };
      }
      if (item.module === 'user_account' && currentUser.role !== 'Estimator') {
        return {
          allowed: false,
          reason: t.dualControl.estimatorOnlyUserWarning,
        };
      }
      return { allowed: true };
    },
    [
      currentUser.id,
      currentUser.role,
      t.dualControl.estimatorOnlyUserWarning,
      t.dualControl.processedWarning,
      t.dualControl.selfApprovalWarning,
    ],
  );

  const metrics = useMemo(() => {
    const pending = requests.filter((r) => r.status === 'pending_approval');
    const reviewable = pending.filter((r) => isEligibleReviewer(r).allowed).length;
    const approved = requests.filter((r) => r.status === 'approved').length;
    const rejected = requests.filter((r) => r.status === 'rejected').length;
    return {
      pendingCount: pending.length,
      reviewableCount: reviewable,
      approvedCount: approved,
      rejectedCount: rejected,
    };
  }, [requests, isEligibleReviewer]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (moduleFilter !== 'all' && r.module !== moduleFilter) return false;
      if (!q) return true;
      const haystack = [
        r.id,
        r.targetLabel,
        MODULE_LABELS[r.module],
        ACTION_LABELS[r.actionType],
        r.makerFullName,
        r.makerUsername,
        r.checkerFullName || '',
        r.checkerUsername || '',
        r.reviewNote || '',
        ...r.changesSummary.flatMap((c) => [c.field, c.before || '', c.after || '']),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [requests, statusFilter, moduleFilter, searchQuery, MODULE_LABELS, ACTION_LABELS]);

  const handleReview = async (item: DualControlRequest, decision: 'approve' | 'reject') => {
    setFeedback(null);
    const note = (notesById[item.id] || '').trim();
    if (note.length < 3) {
      setFeedback({
        type: 'err',
        text: t.dualControl.decisionNoteRequired(item.targetLabel, decision),
      });
      return;
    }
    setReviewingId(item.id);
    try {
      const res = await apiFetch(`/api/dual-control/requests/${item.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          note,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | (DualControlAppliedPayload & { error?: string })
        | null;
      if (!res.ok || !body?.request) {
        throw new Error(body?.error || t.dualControl.processError);
      }

      const nextList = requests.map((r) => (r.id === body.request.id ? body.request : r));
      setRequests(nextList);
      onPendingCountChange?.(nextList.filter((r) => r.status === 'pending_approval').length);
      onDualControlApplied?.(body);
      setNotesById((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      setFeedback({
        type: 'ok',
        text:
          decision === 'approve'
            ? t.dualControl.approveSuccess(item.targetLabel, MODULE_LABELS[item.module])
            : t.dualControl.rejectSuccess(item.targetLabel),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.dualControl.processError,
      });
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        {onBackToDashboard && (
          <div className="mb-4 flex flex-col gap-2 border-b border-slate-100 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>
                {returnView === 'dashboard'
                  ? t.dualControl.backToMainDashboard
                  : t.dualControl.backToFinanceDashboard}
              </span>
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500"
            >
              <button
                type="button"
                onClick={onBackToDashboard}
                className="font-medium text-slate-600 transition-colors hover:text-blue-700 hover:underline whitespace-nowrap"
              >
                {returnView === 'dashboard'
                  ? t.dualControl.breadcrumbMainDashboard
                  : t.dualControl.breadcrumbFinanceDashboard}
              </button>
              <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="font-semibold text-slate-800 whitespace-nowrap">
                {t.dualControl.breadcrumbCurrentQueue}
              </span>
            </nav>
          </div>
        )}

        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
              <ShieldCheck className="h-4 w-4" />
              <span>{t.dualControl.queueEyebrow}</span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {t.dualControl.queueTitle}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.dualControl.queueSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-auto">
            <NavigationControlBar
              onBackOverride={onBackToDashboard}
              onExtraRefresh={loadQueue}
              externalRefreshing={loading}
            />
          </div>
        </div>

        {/* 4 KPI Strip */}
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="min-w-0 rounded-lg border border-amber-300 bg-amber-50/70 p-3.5">
            <div
              className="truncate text-xs font-semibold text-amber-950"
              title={t.dualControl.kpiPendingTitle}
            >
              {t.dualControl.kpiPendingTitle}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-950 tabular-nums">
              {metrics.pendingCount}
            </div>
            {!fieldMode && (
              <div
                className="mt-0.5 truncate text-[11px] text-amber-800"
                title={t.dualControl.kpiPendingSub}
              >
                {t.dualControl.kpiPendingSub}
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-lg border border-blue-300 bg-blue-50/70 p-3.5">
            <div
              className="truncate text-xs font-semibold text-blue-950"
              title={t.dualControl.kpiReviewableTitle}
            >
              {t.dualControl.kpiReviewableTitle}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-blue-950 tabular-nums">
              {metrics.reviewableCount}
            </div>
            {!fieldMode && (
              <div
                className="mt-0.5 truncate text-[11px] text-blue-800"
                title={t.dualControl.kpiReviewableSub}
              >
                {t.dualControl.kpiReviewableSub}
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-lg border border-emerald-300 bg-emerald-50/70 p-3.5">
            <div
              className="truncate text-xs font-semibold text-emerald-950"
              title={t.dualControl.kpiApprovedTitle}
            >
              {t.dualControl.kpiApprovedTitle}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-950 tabular-nums">
              {metrics.approvedCount}
            </div>
            {!fieldMode && (
              <div
                className="mt-0.5 truncate text-[11px] text-emerald-800"
                title={t.dualControl.kpiApprovedSub}
              >
                {t.dualControl.kpiApprovedSub}
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-lg border border-rose-300 bg-rose-50/60 p-3.5">
            <div
              className="truncate text-xs font-semibold text-rose-950"
              title={t.dualControl.kpiRejectedTitle}
            >
              {t.dualControl.kpiRejectedTitle}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-rose-950 tabular-nums">
              {metrics.rejectedCount}
            </div>
            {!fieldMode && (
              <div
                className="mt-0.5 truncate text-[11px] text-rose-800"
                title={t.dualControl.kpiRejectedSub}
              >
                {t.dualControl.kpiRejectedSub}
              </div>
            )}
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-xs font-medium ${
            feedback.type === 'err'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.type === 'err' ? (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Filter & Search Strip */}
      <CollapsibleSection
        title={t.dualControl.filterSectionTitle}
        icon={<Search className="h-4 w-4" />}
        summaryText={t.dualControl.filteredQueueSummary(filteredRequests.length)}
        defaultOpen={true}
        collapseInCompact={true}
        collapseInField={true}
        bodyClassName="p-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.dualControl.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.dualControl.filterByModuleAria}
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value as 'all' | DualControlModule)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{t.dualControl.allModulesOption}</option>
              {(Object.keys(MODULE_LABELS) as DualControlModule[]).map((mod) => (
                <option key={mod} value={mod}>
                  {MODULE_LABELS[mod]}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'pending_approval', label: t.dualControl.statusPendingCount(metrics.pendingCount) },
                  { id: 'approved', label: t.dualControl.tabApproved },
                  { id: 'rejected', label: t.dualControl.tabRejected },
                  { id: 'all', label: t.dualControl.tabAll },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </CollapsibleSection>

      {/* Queue List */}
      <CollapsibleSection
        title={t.dualControl.listSectionTitle}
        icon={<ShieldCheck className="h-4 w-4" />}
        summaryText={t.dualControl.listSectionSummary(metrics.reviewableCount)}
        defaultOpen={true}
        collapseInCompact={false}
        bodyClassName="p-4"
      >
      {error ? (
        <div className="rounded-lg border border-rose-200 bg-white p-8 text-center">
          <p className="text-xs font-medium text-rose-700">{error}</p>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="mt-3 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
          >
            {t.common.retry}
          </button>
        </div>
      ) : loading && requests.length === 0 ? (
        <div className="space-y-3">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-32 animate-pulse rounded-lg border border-slate-200 bg-white" />
          ))}
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
          <UserCheck className="mx-auto h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-900">
            {t.dualControl.emptyQueueTitle}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {t.dualControl.emptyQueueHint}
          </p>
        </div>
      ) : (
        <div className="max-h-[580px] space-y-4 overflow-y-auto scroll-thin pr-1">
          {filteredRequests.map((item) => {
            const eligibility = isEligibleReviewer(item);
            const isPending = item.status === 'pending_approval';
            const isApproved = item.status === 'approved';
            const isReviewing = reviewingId === item.id;
            const showFullDetails = !fieldMode || Boolean(expandedDetailsById[item.id]);
            const primaryChange = item.changesSummary[0];

            return (
              <article
                key={item.id}
                className={`rounded-xl border bg-white ${fieldMode ? 'p-4 sm:p-5' : 'p-5'} ${
                  isPending
                    ? fieldMode
                      ? 'border-amber-400'
                      : 'border-amber-200'
                    : isApproved
                      ? fieldMode
                        ? 'border-emerald-400'
                        : 'border-emerald-200'
                      : fieldMode
                        ? 'border-rose-400'
                        : 'border-rose-200'
                }`}
              >
                {/* Top Metadata Row */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
                          isPending
                            ? 'border-amber-300 bg-amber-50 text-amber-900'
                            : isApproved
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : 'border-rose-300 bg-rose-50 text-rose-800'
                        }`}
                      >
                        {isPending ? (
                          <Clock className="h-3 w-3" />
                        ) : isApproved ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        {isPending
                          ? t.common.pendingApproval
                          : isApproved
                            ? t.dualControl.kpiApprovedTitle
                            : t.common.rejected}
                      </span>

                      <span
                        className={`rounded border px-2 py-0.5 font-semibold ${MODULE_BADGE_CLASS[item.module]}`}
                      >
                        {MODULE_LABELS[item.module]}
                      </span>

                      {!fieldMode && (
                        <>
                          <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700">
                            {ACTION_LABELS[item.actionType]}
                          </span>
                          <span className="font-mono text-slate-400">{item.id}</span>
                        </>
                      )}
                    </div>

                    <h2
                      className={`line-clamp-2 font-semibold leading-relaxed text-slate-950 ${
                        fieldMode ? 'text-base font-bold' : 'text-sm'
                      }`}
                      title={item.targetLabel}
                    >
                      {item.targetLabel}
                    </h2>

                    {fieldMode && (
                      <div className="text-xs font-medium text-slate-700">
                        {item.makerFullName}{' '}
                        <span className="font-mono text-slate-600">@{item.makerUsername}</span> ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatDateTime(item.createdAt, intlLocale)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-start gap-2 text-[11px] text-slate-500 sm:items-end sm:text-right shrink-0">
                    {!fieldMode && (
                      <div>
                        <div>{t.common.maker}</div>
                        <div className="font-mono font-medium text-slate-700 tabular-nums">
                          {formatDateTime(item.createdAt, intlLocale)}
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      aria-label={t.dualControl.previewDocAria(item.targetLabel)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border font-semibold transition-colors whitespace-nowrap ${
                        fieldMode ? 'min-h-[44px] px-3.5 py-2 text-xs' : 'px-2.5 py-1.5 text-xs font-medium'
                      } ${
                        (item.supportingDocuments?.length || 0) > 0
                          ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {(item.supportingDocuments?.length || 0) > 0 ? (
                        <Paperclip className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                      )}
                      {(item.supportingDocuments?.length || 0) > 0
                        ? t.dualControl.previewDocCountBtn(item.supportingDocuments!.length)
                        : t.dualControl.previewDocBtn}
                    </button>
                  </div>
                </div>

                {fieldMode && primaryChange && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-600">{primaryChange.field}</div>
                      <div className="mt-0.5 break-words font-mono text-sm font-bold text-slate-950">
                        {primaryChange.after || primaryChange.before || '—'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetailsById((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                    >
                      {showFullDetails ? (
                        <>
                          <ChevronUp className="h-4 w-4" />
                          {t.common.fieldModeHideDetails}
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4" />
                          {t.common.fieldModeShowDetails}
                        </>
                      )}
                    </button>
                  </div>
                )}

                {showFullDetails && (
                  <>
                    {/* Maker & Checker Identity Strip */}
                    <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
                      <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          {t.common.maker}
                        </div>
                        <div
                          className="mt-1 truncate font-medium text-slate-900"
                          title={`${item.makerFullName} @${item.makerUsername}`}
                        >
                          {item.makerFullName}{' '}
                          <span className="font-mono text-slate-600">@{item.makerUsername}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                          {t.domain.userRoles[item.makerRole] || item.makerRole} ·{' '}
                          {formatDateTime(item.createdAt, intlLocale)}
                        </div>
                      </div>

                      <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          {t.common.checker}
                        </div>
                        {item.checkerUsername ? (
                          <>
                            <div
                              className="mt-1 truncate font-medium text-slate-900"
                              title={`${item.checkerFullName || ''} @${item.checkerUsername}`}
                            >
                              {item.checkerFullName}{' '}
                              <span className="font-mono text-slate-600">@{item.checkerUsername}</span>
                            </div>
                            <div className="mt-0.5 break-words text-[11px] leading-relaxed text-slate-500">
                              {(item.checkerRole && t.domain.userRoles[item.checkerRole]) || item.checkerRole} ·{' '}
                              {formatDateTime(item.reviewedAt, intlLocale)}
                              {item.reviewNote ? ` — "${item.reviewNote}"` : ''}
                            </div>
                          </>
                        ) : (
                          <div className="mt-1 text-slate-500">{t.common.pendingApproval}</div>
                        )}
                      </div>
                    </div>

                    {/* Diff Summary Table */}
                    {item.changesSummary.length > 0 && (
                      <div className="mt-3.5 overflow-x-auto scroll-thin rounded-md border border-slate-200">
                        <table className="w-full min-w-[540px] border-collapse text-left text-xs text-slate-700">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                              <th className="min-w-[130px] px-3 py-2">{t.dualControl.fieldLabel}</th>
                              <th className="min-w-[190px] px-3 py-2">{t.dualControl.beforeLabel}</th>
                              <th className="min-w-[190px] px-3 py-2">{t.dualControl.afterLabel}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {item.changesSummary.map((ch, cIdx) => (
                              <tr key={`${item.id}-ch-${cIdx}`}>
                                <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                                  {ch.field}
                                </td>
                                <td
                                  className="max-w-[260px] break-words px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-500"
                                  title={ch.before || ''}
                                >
                                  {ch.before || '—'}
                                </td>
                                <td
                                  className="max-w-[260px] break-words px-3 py-2 font-mono text-[11px] font-medium leading-relaxed text-slate-900"
                                  title={ch.after || ''}
                                >
                                  {ch.after || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}

                {/* Decision Bar for Pending Requests */}
                {isPending && (
                  <div className="mt-4 border-t border-slate-100 pt-3.5">
                    {!eligibility.allowed ? (
                      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950">
                        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>{eligibility.reason}</span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-slate-700">
                          {t.dualControl.reviewNoteRequiredLabel}
                        </div>
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                          <input
                            type="text"
                            value={notesById[item.id] || ''}
                            onChange={(e) =>
                              setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder={t.dualControl.reviewNotePlaceholder}
                            disabled={isReviewing}
                            className={`flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3.5 text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none ${
                              fieldMode ? 'min-h-[48px] py-2.5 text-sm' : 'py-2 text-xs'
                            }`}
                          />

                          <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center shrink-0">
                            <button
                              type="button"
                              disabled={isReviewing}
                              onClick={() => void handleReview(item, 'reject')}
                              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 font-semibold text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-60 whitespace-nowrap ${
                                fieldMode ? 'min-h-[48px] px-4 py-2.5 text-sm' : 'px-3.5 py-2 text-xs font-medium'
                              }`}
                            >
                              <AlertTriangle className="h-4 w-4" />
                              {t.common.rejectWithNote}
                            </button>
                            <button
                              type="button"
                              disabled={isReviewing}
                              onClick={() => void handleReview(item, 'approve')}
                              className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap ${
                                fieldMode ? 'min-h-[48px] px-4 py-2.5 text-sm' : 'px-4 py-2 text-xs font-medium'
                              }`}
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              {isReviewing ? t.common.saving : t.common.approveAndApply}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      </CollapsibleSection>

      {previewItem && (
        <DualControlDocPreviewModal
          request={previewItem}
          apiFetch={apiFetch}
          onClose={() => setPreviewItem(null)}
        />
      )}
    </div>
  );
});
