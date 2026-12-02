import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Lock,
  Paperclip,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type { AuthUser, DualControlModule, DualControlRequest } from '../types/rab.ts';
import { DualControlDocPreviewModal } from './DualControlDocPreviewModal.tsx';
import type { DualControlAppliedPayload } from './DualControlQueueView.tsx';

interface PendingTaskQueueWidgetProps {
  currentUser: AuthUser;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  dualControlRevision?: number;
  onPendingCountChange?: (pendingCount: number) => void;
  onDualControlApplied?: (payload: DualControlAppliedPayload) => void;
  onOpenFullQueue: () => void;
  collapsible?: boolean;
  defaultOpen?: boolean;
}

type CategoryFilter = 'all' | 'rab_opname' | 'finance' | 'master_other';

const MAX_WIDGET_ROWS = 6;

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

function getCategoryGroup(mod: DualControlModule): Exclude<CategoryFilter, 'all'> {
  if (mod === 'rab_project' || mod === 'pipeline_won') return 'rab_opname';
  if (
    mod === 'accounting_capital' ||
    mod === 'accounting_income' ||
    mod === 'accounting_expense' ||
    mod === 'loan_ledger'
  ) {
    return 'finance';
  }
  return 'master_other';
}

function formatShortDateTime(iso: string | undefined, intlLocale: string): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(intlLocale, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const PendingTaskQueueWidget = memo(function PendingTaskQueueWidget({
  currentUser,
  apiFetch,
  dualControlRevision = 0,
  onPendingCountChange,
  onDualControlApplied,
  onOpenFullQueue,
  collapsible = false,
  defaultOpen = true,
}: PendingTaskQueueWidgetProps) {
  const { t, intlLocale } = useLanguage();
  const { fieldMode } = useUiDensity();
  const wTxt = t.pendingQueueWidget;
  const MODULE_LABELS = t.dualControl.modules;
  const ACTION_LABELS = t.dualControl.actions;

  const [isOpen, setIsOpen] = useState<boolean>(() => (collapsible ? defaultOpen : true));
  const [requests, setRequests] = useState<DualControlRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [decisionDraft, setDecisionDraft] = useState<{
    id: string;
    decision: 'approve' | 'reject';
  } | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<DualControlRequest | null>(null);

  const loadPending = useCallback(async () => {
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
        throw new Error(data?.error || wTxt.loadError);
      }
      const list = data.requests || [];
      setRequests(list);
      const pendingCount =
        typeof data.pendingCount === 'number'
          ? data.pendingCount
          : list.filter((r) => r.status === 'pending_approval').length;
      onPendingCountChange?.(pendingCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : wTxt.loadError);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onPendingCountChange, wTxt.loadError]);

  useEffect(() => {
    void loadPending();
  }, [loadPending, dualControlRevision]);

  const pendingItems = useMemo(
    () => requests.filter((r) => r.status === 'pending_approval'),
    [requests],
  );

  const counts = useMemo(() => {
    let rabOpname = 0;
    let finance = 0;
    let masterOther = 0;
    for (const r of pendingItems) {
      const grp = getCategoryGroup(r.module);
      if (grp === 'rab_opname') rabOpname++;
      else if (grp === 'finance') finance++;
      else masterOther++;
    }
    return {
      all: pendingItems.length,
      rab_opname: rabOpname,
      finance,
      master_other: masterOther,
    };
  }, [pendingItems]);

  const filteredItems = useMemo(() => {
    if (categoryFilter === 'all') return pendingItems;
    return pendingItems.filter((r) => getCategoryGroup(r.module) === categoryFilter);
  }, [pendingItems, categoryFilter]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, MAX_WIDGET_ROWS),
    [filteredItems],
  );

  const getEligibility = useCallback(
    (item: DualControlRequest): { allowed: boolean; hint?: string } => {
      if (item.makerUserId === currentUser.id) {
        return { allowed: false, hint: wTxt.selfLockHint };
      }
      if (item.module === 'user_account' && currentUser.role !== 'Estimator') {
        return { allowed: false, hint: wTxt.estimatorOnlyHint };
      }
      return { allowed: true };
    },
    [currentUser.id, currentUser.role, wTxt.estimatorOnlyHint, wTxt.selfLockHint],
  );

  const handleDecision = async (item: DualControlRequest, decision: 'approve' | 'reject') => {
    setFeedback(null);
    const note = (notesById[item.id] || '').trim();
    if (note.length < 3) {
      setFeedback({
        type: 'err',
        text: wTxt.auditNoteRequired(item.targetLabel, decision),
      });
      return;
    }

    setProcessingId(item.id);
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
        throw new Error(body?.error || wTxt.processError);
      }

      const nextList = requests.map((r) => (r.id === body.request.id ? body.request : r));
      setRequests(nextList);
      onPendingCountChange?.(nextList.filter((r) => r.status === 'pending_approval').length);
      onDualControlApplied?.(body);
      setDecisionDraft(null);
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      setFeedback({
        type: 'ok',
        text:
          decision === 'approve'
            ? wTxt.approveSuccess(item.targetLabel, MODULE_LABELS[item.module])
            : wTxt.rejectSuccess(item.targetLabel),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : wTxt.processError,
      });
    } finally {
      setProcessingId(null);
    }
  };

  const contentVisible = !collapsible || isOpen;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-5 py-4 transition-colors ${
          contentVisible ? 'border-b border-slate-200' : ''
        } ${collapsible ? 'hover:bg-slate-100' : ''}`}
      >
        <div
          onClick={() => {
            if (collapsible) setIsOpen((prev) => !prev);
          }}
          className={`min-w-0 flex-1 ${collapsible ? 'cursor-pointer select-none' : ''}`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Clock className="h-5 w-5 shrink-0 text-blue-500" />
            <h2 className="text-sm font-bold text-slate-900">{wTxt.title}</h2>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                counts.all > 0
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {wTxt.pendingBadge(counts.all)}
            </span>
          </div>
          {contentVisible && (
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{wTxt.subtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPending()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {wTxt.reloadBtn}
          </button>
          <button
            type="button"
            onClick={onOpenFullQueue}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
          >
            {wTxt.viewAllBtn}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          {collapsible && (
            <button
              type="button"
              onClick={() => setIsOpen((prev) => !prev)}
              aria-expanded={isOpen}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
            >
              {isOpen ? (
                <>
                  <ChevronUp className="h-4 w-4 text-slate-500" />
                  <span>{t.common.minimize}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                  <span>{t.common.expand}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {contentVisible && (
        <>
          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: wTxt.filterAll(counts.all) },
              { id: 'rab_opname', label: wTxt.filterRabOpname(counts.rab_opname) },
              { id: 'finance', label: wTxt.filterFinance(counts.finance) },
              { id: 'master_other', label: wTxt.filterMasterOther(counts.master_other) },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                categoryFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Feedback / Error Banner */}
      {(feedback || error) && (
        <div className="px-5 pt-3">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {feedback && (
            <div
              role={feedback.type === 'err' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-md border px-3.5 py-2.5 text-xs font-medium ${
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
        </div>
      )}

      {/* Body / Scrollable Responsive Queue Table */}
      <div className="p-0">
        {loading && requests.length === 0 ? (
          <div className="space-y-2 p-5">
            <div className="h-12 animate-pulse rounded bg-slate-100" />
            <div className="h-12 animate-pulse rounded bg-slate-100" />
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <UserCheck className="mx-auto h-6 w-6 text-emerald-600" />
            <p className="mt-2 text-xs font-semibold text-slate-900">{wTxt.emptyTitle}</p>
            <p className="mt-1 text-[11px] text-slate-500">{wTxt.emptyDesc}</p>
          </div>
        ) : fieldMode ? (
          <div className="space-y-3 p-3 sm:p-4">
            {visibleItems.map((item) => {
              const eligibility = getEligibility(item);
              const isBusy = processingId === item.id;
              const activeDraft =
                decisionDraft?.id === item.id ? decisionDraft.decision : null;
              const primaryChange = item.changesSummary[0];
              const docCount = item.supportingDocuments?.length || 0;

              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-slate-300 bg-white p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${MODULE_BADGE_CLASS[item.module]}`}
                      >
                        {MODULE_LABELS[item.module]}
                      </span>
                      <span className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {ACTION_LABELS[item.actionType]}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      aria-label={wTxt.previewBtnAria(item.targetLabel)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        docCount > 0
                          ? 'border-blue-400 bg-blue-50 text-blue-900 hover:bg-blue-100'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      {docCount > 0 ? (
                        <Paperclip className="h-4 w-4 shrink-0" />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0" />
                      )}
                      <span>
                        {docCount > 0 ? wTxt.previewCountBadge(docCount) : wTxt.previewBtn}
                      </span>
                    </button>
                  </div>

                  <div>
                    <h3 className="text-base font-bold leading-snug text-slate-950">
                      {item.targetLabel}
                    </h3>
                    <div className="mt-1 text-xs font-medium text-slate-700">
                      {item.makerFullName} ·{' '}
                      <span className="font-mono text-slate-600">@{item.makerUsername}</span> ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatShortDateTime(item.createdAt, intlLocale)}
                      </span>
                    </div>
                  </div>

                  {primaryChange && (
                    <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5">
                      <div className="text-xs font-semibold text-slate-600">
                        {primaryChange.field}
                        {item.changesSummary.length > 1
                          ? ` (+${item.changesSummary.length - 1})`
                          : ''}
                      </div>
                      <div className="mt-0.5 break-words font-mono text-sm font-bold text-slate-950">
                        {primaryChange.after || primaryChange.before || '—'}
                      </div>
                    </div>
                  )}

                  {!eligibility.allowed ? (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-950">
                      <Lock className="h-4 w-4 shrink-0" />
                      <span>{eligibility.hint}</span>
                    </div>
                  ) : activeDraft ? (
                    <div className="space-y-2.5 pt-1">
                      <input
                        type="text"
                        autoFocus
                        value={notesById[item.id] || ''}
                        onChange={(e) =>
                          setNotesById((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleDecision(item, activeDraft);
                          } else if (e.key === 'Escape') {
                            setDecisionDraft(null);
                          }
                        }}
                        placeholder={
                          activeDraft === 'approve'
                            ? wTxt.approveReasonPlaceholder
                            : wTxt.rejectReasonPlaceholder
                        }
                        disabled={isBusy}
                        className={`w-full min-h-[46px] rounded-lg border-2 bg-white px-3.5 py-2.5 text-sm text-slate-950 placeholder:text-slate-500 focus:outline-none ${
                          activeDraft === 'approve'
                            ? 'border-emerald-500 focus:border-emerald-700'
                            : 'border-rose-500 focus:border-rose-700'
                        }`}
                      />
                      <p className="text-xs font-medium text-slate-600">{wTxt.auditNoteHint}</p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDecisionDraft(null)}
                          className="min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                        >
                          {wTxt.cancelBtn}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDecision(item, activeDraft)}
                          className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-sm font-bold text-white disabled:opacity-60 whitespace-nowrap ${
                            activeDraft === 'approve'
                              ? 'bg-emerald-700 hover:bg-emerald-800'
                              : 'bg-rose-700 hover:bg-rose-800'
                          }`}
                        >
                          {activeDraft === 'approve' ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                          ) : (
                            <XCircle className="h-4 w-4 shrink-0" />
                          )}
                          {isBusy
                            ? t.common.saving
                            : activeDraft === 'approve'
                              ? wTxt.confirmApproveBtn
                              : wTxt.confirmRejectBtn}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setFeedback(null);
                          setDecisionDraft({ id: item.id, decision: 'reject' });
                        }}
                        className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg border border-rose-400 bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-900 hover:bg-rose-100 disabled:opacity-60 whitespace-nowrap"
                      >
                        <XCircle className="h-4 w-4 shrink-0" />
                        {wTxt.rejectBtn}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setFeedback(null);
                          setDecisionDraft({ id: item.id, decision: 'approve' });
                        }}
                        className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        {wTxt.approveBtn}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[920px] border-collapse text-left text-xs text-slate-700">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[260px] py-2.5 pl-5 pr-3">{wTxt.colModuleItem}</th>
                  <th className="min-w-[165px] px-3 py-2.5">{wTxt.colMaker}</th>
                  <th className="min-w-[250px] px-3 py-2.5">{wTxt.colSummary}</th>
                  <th className="min-w-[245px] py-2.5 pl-3 pr-5 text-right">{wTxt.colAction}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.map((item) => {
                  const eligibility = getEligibility(item);
                  const isBusy = processingId === item.id;
                  const activeDraft =
                    decisionDraft?.id === item.id ? decisionDraft.decision : null;
                  const primaryChange = item.changesSummary[0];
                  const docCount = item.supportingDocuments?.length || 0;

                  const previewButton = (
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      aria-label={wTxt.previewBtnAria(item.targetLabel)}
                      title={wTxt.previewBtnAria(item.targetLabel)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        docCount > 0
                          ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {docCount > 0 ? (
                        <Paperclip className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {docCount > 0 ? wTxt.previewCountBadge(docCount) : wTxt.previewBtn}
                      </span>
                    </button>
                  );

                  return (
                    <tr key={item.id} className="align-top hover:bg-slate-50/70">
                      <td className="py-3 pl-5 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${MODULE_BADGE_CLASS[item.module]}`}
                          >
                            {MODULE_LABELS[item.module]}
                          </span>
                          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 whitespace-nowrap">
                            {ACTION_LABELS[item.actionType]}
                          </span>
                        </div>
                        <div
                          className="mt-1 line-clamp-2 font-semibold leading-relaxed text-slate-900"
                          title={item.targetLabel}
                        >
                          {item.targetLabel}
                        </div>
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{item.makerFullName}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          <span className="font-mono">@{item.makerUsername}</span> ·{' '}
                          {formatShortDateTime(item.createdAt, intlLocale)}
                        </div>
                      </td>

                      <td className="max-w-xs px-3 py-3">
                        {primaryChange ? (
                          <div className="space-y-0.5">
                            <div className="text-[11px] font-medium text-slate-600">
                              {primaryChange.field}
                            </div>
                            <div className="break-words font-mono text-[11px] font-semibold text-slate-900">
                              {primaryChange.after || primaryChange.before || '—'}
                            </div>
                            {item.changesSummary.length > 1 && (
                              <div className="text-[10px] text-slate-500">
                                +{item.changesSummary.length - 1}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 pl-3 pr-5 text-right">
                        {!eligibility.allowed ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {previewButton}
                            <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 whitespace-nowrap">
                              <Lock className="h-3 w-3 shrink-0" />
                              {eligibility.hint}
                            </span>
                          </div>
                        ) : activeDraft ? (
                          <div className="flex flex-col items-end gap-1.5">
                            <div className="w-full min-w-[230px] max-w-[300px] text-left">
                              <input
                                type="text"
                                autoFocus
                                value={notesById[item.id] || ''}
                                onChange={(e) =>
                                  setNotesById((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleDecision(item, activeDraft);
                                  } else if (e.key === 'Escape') {
                                    setDecisionDraft(null);
                                  }
                                }}
                                placeholder={
                                  activeDraft === 'approve'
                                    ? wTxt.approveReasonPlaceholder
                                    : wTxt.rejectReasonPlaceholder
                                }
                                disabled={isBusy}
                                className={`w-full rounded-md border bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none ${
                                  activeDraft === 'approve'
                                    ? 'border-emerald-300 focus:border-emerald-600'
                                    : 'border-rose-300 focus:border-rose-600'
                                }`}
                              />
                              <p className="mt-1 text-[10px] text-slate-500">
                                {wTxt.auditNoteHint}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {previewButton}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setDecisionDraft(null)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                              >
                                {wTxt.cancelBtn}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDecision(item, activeDraft)}
                                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-60 whitespace-nowrap ${
                                  activeDraft === 'approve'
                                    ? 'bg-emerald-700 hover:bg-emerald-800'
                                    : 'bg-rose-700 hover:bg-rose-800'
                                }`}
                              >
                                {activeDraft === 'approve' ? (
                                  <CheckCircle2 className="h-3 w-3" />
                                ) : (
                                  <XCircle className="h-3 w-3" />
                                )}
                                {isBusy
                                  ? t.common.saving
                                  : activeDraft === 'approve'
                                    ? wTxt.confirmApproveBtn
                                    : wTxt.confirmRejectBtn}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {previewButton}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setFeedback(null);
                                setDecisionDraft({ id: item.id, decision: 'reject' });
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60 whitespace-nowrap"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              {wTxt.rejectBtn}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setFeedback(null);
                                setDecisionDraft({ id: item.id, decision: 'approve' });
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {wTxt.approveBtn}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredItems.length > visibleItems.length && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-2.5 text-[11px] text-slate-600">
            <span>{wTxt.showingCapNotice(visibleItems.length, filteredItems.length)}</span>
            <button
              type="button"
              onClick={onOpenFullQueue}
              className="font-semibold text-blue-700 hover:underline whitespace-nowrap"
            >
              {wTxt.viewAllBtn}
            </button>
          </div>
        )}
      </div>
        </>
      )}

      {previewItem && (
        <DualControlDocPreviewModal
          request={previewItem}
          apiFetch={apiFetch}
          onClose={() => setPreviewItem(null)}
        />
      )}
    </section>
  );
});
