import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { AuthUser, ProjectStatus, RabProject } from '../types/rab.ts';
import {
  type ComputedProjectSummary,
  evaluateProjectCompileReadiness,
  formatIDR,
} from '../utils/calculations.ts';

interface EstimatorApprovalModalProps {
  summary: ComputedProjectSummary;
  currentUser: AuthUser;
  onClose: () => void;
  onApproveProject: (params: {
    projectId: string;
    decision: 'approved' | 'revision_requested';
    note?: string;
    compiledTotal: number;
    itemCount: number;
    divisionCount: number;
    finalizeStatus?: ProjectStatus;
  }) => Promise<RabProject>;
}

export function EstimatorApprovalModal({
  summary,
  currentUser,
  onClose,
  onApproveProject,
}: EstimatorApprovalModalProps) {
  const { t, language } = useLanguage();
  const am = t.modals.approveModal;
  const { project } = summary;
  const compileCheck = evaluateProjectCompileReadiness(summary, language);

  const canApproveRole =
    currentUser.role === 'Estimator' || currentUser.role === 'Administrator';

  const [note, setNote] = useState(project.estimatorApproval?.note || am.defaultNote);
  const [finalizeStatus, setFinalizeStatus] = useState<ProjectStatus>(
    project.status === 'Perencanaan' ? 'Review' : project.status,
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAction = async (decision: 'approved' | 'revision_requested') => {
    setErrorMsg(null);
    if (decision === 'approved' && !compileCheck.isCompiledReady) {
      setErrorMsg(am.errCompileIncomplete);
      return;
    }
    if (decision === 'revision_requested' && !note.trim()) {
      setErrorMsg(am.errRevisionNoteRequired);
      return;
    }

    setSubmitting(true);
    try {
      await onApproveProject({
        projectId: project.id,
        decision,
        note: note.trim(),
        compiledTotal: Math.round(summary.grandTotalBudget),
        itemCount: compileCheck.totalItems,
        divisionCount: compileCheck.totalDivisions,
        finalizeStatus: decision === 'approved' ? finalizeStatus : undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : am.errProcessFailed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="approve-modal-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 shrink-0 text-blue-700" />
              <h2 id="approve-modal-title" className="text-base font-semibold text-slate-900">
                {am.title}
              </h2>
            </div>
            <p
              className="mt-1 truncate text-xs leading-relaxed text-slate-600"
              title={`${project.code} · ${project.name}`}
            >
              {project.code} · {project.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={am.closeAria}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto scroll-thin p-6 text-xs">
          {/* Compile Verification Checklist */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <span className="font-semibold text-slate-900">{am.checklistTitle}</span>
              {compileCheck.isCompiledReady ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {am.readyBadge}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {am.notReadyBadge}
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-200/80">
              {compileCheck.checks.map((chk) => (
                <div key={chk.id} className="flex items-start gap-2.5 py-2 first:pt-0 last:pb-0">
                  {chk.passed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium leading-relaxed text-slate-900">{chk.label}</div>
                    <div className="mt-0.5 font-mono leading-relaxed text-slate-600 tabular-nums">{chk.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Compiled Financial Summary */}
          <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="min-w-0 p-3.5">
              <div className="text-slate-500">{am.subtotalLabel}</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-slate-900">
                {formatIDR(summary.subtotalBudget, language)}
              </div>
            </div>
            <div className="min-w-0 p-3.5">
              <div className="text-slate-500">{am.taxAndIkwLabel(project.taxPercent)}</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-slate-900">
                {formatIDR(summary.taxAmount, language)} · {project.regionalIndex.toFixed(2)}x
              </div>
            </div>
            <div className="min-w-0 p-3.5">
              <div className="text-slate-500">{am.compiledTotalLabel}</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-blue-700">
                {formatIDR(summary.grandTotalBudget, language)}
              </div>
            </div>
          </div>

          {/* Approving User Identity */}
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-700 shrink-0" />
              <div>
                <div className="font-medium text-slate-900">
                  {am.activeApproverLabel(currentUser.fullName)}
                </div>
                <div className="text-slate-500">
                  <span className="font-mono">@{currentUser.username}</span> · {am.rolePrefix}{' '}
                  <span className="font-medium text-slate-800">
                    {t.domain.userRoles[currentUser.role] || currentUser.role}
                  </span>
                </div>
              </div>
            </div>

            {!canApproveRole && (
              <span className="font-medium text-red-700">{am.roleAuthorityWarning}</span>
            )}
          </div>

          {/* Target Project Stage Upon Approval */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="approve-status-select"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {am.targetStatusLabel}
              </label>
              <select
                id="approve-status-select"
                value={finalizeStatus}
                onChange={(e) => setFinalizeStatus(e.target.value as ProjectStatus)}
                disabled={!canApproveRole || submitting}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
              >
                <option value="Review">{am.optReview}</option>
                <option value="Berjalan">{am.optProgress}</option>
                <option value="Selesai">{am.optCompleted}</option>
              </select>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-medium text-slate-700">{am.currentStatusLabel}</div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                {project.estimatorApproval?.status === 'approved'
                  ? am.statusApprovedAt(
                      project.estimatorApproval.approvedByUsername || '-',
                      project.estimatorApproval.approvedAt?.slice(0, 10) || '',
                    )
                  : project.estimatorApproval?.status === 'revision_requested'
                    ? am.statusRevisionNeeded(project.estimatorApproval.approvedByUsername || '-')
                    : am.statusPending}
              </div>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="approve-note" className="mb-1.5 block text-xs font-medium text-slate-700">
              {am.noteLabel}
            </label>
            <textarea
              id="approve-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={!canApproveRole || submitting}
              placeholder={am.notePlaceholder}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {t.common.cancel}
            </button>

            {canApproveRole && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleAction('revision_requested')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {am.returnRevisionBtn}
                </button>
                <button
                  type="button"
                  disabled={submitting || !compileCheck.isCompiledReady}
                  onClick={() => handleAction('approved')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {submitting
                    ? am.savingApprovalBtn
                    : project.estimatorApproval?.status === 'approved'
                      ? am.updateApproveBtn
                      : am.approveFinalBtn}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
