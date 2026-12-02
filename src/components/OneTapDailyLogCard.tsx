import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ImagePlus,
  Send,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { CloudOff, WifiOff } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useFinancialEcosystem } from '../context/FinancialEcosystemContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOfflineSync } from '../context/OfflineSyncContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type { AuthUser, DailyFieldLogEntry, ProjectDocument, RabProject } from '../types/rab.ts';
import { type ComputedProjectSummary, formatBytes } from '../utils/calculations.ts';
import { isLikelyNetworkError } from '../utils/offlineStore.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';

interface OneTapDailyLogCardProps {
  project: RabProject;
  summary: ComputedProjectSummary;
  currentUser: AuthUser;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  canTrackExecution: boolean;
  onProjectSaved: (updated: RabProject) => void;
  defaultOpen?: boolean;
}

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

function readFileAsDataUrl(file: File, errorMsg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(errorMsg));
    reader.readAsDataURL(file);
  });
}

export const OneTapDailyLogCard = memo(function OneTapDailyLogCard({
  project,
  summary,
  currentUser: _currentUser,
  apiFetch,
  canTrackExecution,
  onProjectSaved,
  defaultOpen = true,
}: OneTapDailyLogCardProps) {
  const { t } = useLanguage();
  const { fieldMode } = useUiDensity();
  const ecosystem = useFinancialEcosystem();
  const offlineSync = useOfflineSync();
  const isDeviceOnline = offlineSync?.isDeviceOnline ?? true;
  const hrEmployees = ecosystem?.hrEmployees ?? [];
  const loadHrPersonnel = ecosystem?.loadHrPersonnel;
  const dl = t.projectManagement.dailyLog;

  const baselineProgress = useMemo(() => {
    const raw =
      summary.subtotalBudget > 0
        ? summary.physicalProgressPercent
        : project.sCurve.filter((p) => p.earnedPercent > 0).slice(-1)[0]?.earnedPercent ?? 0;
    return Math.round(Math.min(100, Math.max(0, raw)) * 10) / 10;
  }, [summary.subtotalBudget, summary.physicalProgressPercent, project.sCurve]);

  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [targetPeriodId, setTargetPeriodId] = useState('');
  const [sliderProgress, setSliderProgress] = useState<number>(baselineProgress);
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [workerFilterMode, setWorkerFilterMode] = useState<'assigned' | 'all'>('assigned');
  const [note, setNote] = useState('');

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [modalPhoto, setModalPhoto] = useState<{
    title: string;
    objectUrl: string;
    fileName: string;
  } | null>(null);
  const [loadingPhotoId, setLoadingPhotoId] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate HR personnel list once if not yet loaded
  useEffect(() => {
    if (hrEmployees.length === 0 && loadHrPersonnel) {
      void loadHrPersonnel();
    }
  }, [hrEmployees.length, loadHrPersonnel]);

  const activeWorkers = useMemo(
    () => hrEmployees.filter((emp) => emp.isActive !== false),
    [hrEmployees],
  );

  const assignedWorkers = useMemo(
    () => activeWorkers.filter((emp) => emp.assignedProjectIds.includes(project.id)),
    [activeWorkers, project.id],
  );

  // Sync slider to project baseline whenever project or baseline progress changes
  useEffect(() => {
    setSliderProgress(baselineProgress);
    setTargetPeriodId('');
    setErrorMsg(null);
  }, [project.id, baselineProgress]);

  // Initialize worker filter and pre-fill yesterday/latest crew attendance when switching projects or HR finishes loading
  const hydratedForProjRef = useRef<string>('');
  useEffect(() => {
    if (activeWorkers.length === 0) return;
    const key = `${project.id}:${activeWorkers.length}`;
    if (hydratedForProjRef.current === key) return;
    hydratedForProjRef.current = key;

    const hasAssigned = assignedWorkers.length > 0;
    setWorkerFilterMode(hasAssigned ? 'assigned' : 'all');
    const latestLog = project.dailyLogs?.[0];
    if (latestLog && Array.isArray(latestLog.presentEmployeeIds)) {
      const activeIdSet = new Set(activeWorkers.map((w) => w.id));
      setSelectedEmpIds(latestLog.presentEmployeeIds.filter((id) => activeIdSet.has(id)));
    } else {
      setSelectedEmpIds([]);
    }
  }, [project.id, project.dailyLogs, assignedWorkers.length, activeWorkers]);

  // Revoke preview URL cleanly on change/unmount
  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  useEffect(() => {
    return () => {
      if (modalPhoto?.objectUrl) {
        URL.revokeObjectURL(modalPhoto.objectUrl);
      }
    };
  }, [modalPhoto]);

  const visibleWorkers = useMemo(() => {
    if (workerFilterMode === 'assigned' && assignedWorkers.length > 0) {
      return assignedWorkers;
    }
    return workerFilterMode === 'assigned' ? [] : activeWorkers;
  }, [workerFilterMode, assignedWorkers, activeWorkers]);

  const selectedSet = useMemo(() => new Set(selectedEmpIds), [selectedEmpIds]);
  const deltaValue = Math.round((sliderProgress - baselineProgress) * 10) / 10;
  const recentLogs = useMemo(() => (project.dailyLogs || []).slice(0, 5), [project.dailyLogs]);

  const handleToggleWorker = (empId: string) => {
    if (!canTrackExecution) return;
    setSelectedEmpIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId],
    );
  };

  const handleSelectAllVisible = () => {
    if (!canTrackExecution) return;
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      for (const w of visibleWorkers) {
        next.add(w.id);
      }
      return Array.from(next);
    });
  };

  const handleClearVisible = () => {
    if (!canTrackExecution) return;
    const visibleSet = new Set(visibleWorkers.map((w) => w.id));
    setSelectedEmpIds((prev) => prev.filter((id) => !visibleSet.has(id)));
  };

  const handleNudgeProgress = (delta: number) => {
    if (!canTrackExecution) return;
    setSliderProgress((prev) => {
      const next = Math.min(100, Math.max(0, Math.round((prev + delta) * 10) / 10));
      return next;
    });
  };

  const handlePhotoPicked = (file: File | null) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!file) return;
    if (file.size > MAX_PHOTO_BYTES) {
      setErrorMsg(dl.errPhotoTooLarge);
      return;
    }
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const handleRemovePhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTrackExecution) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      let photoUpload:
        | { fileName: string; mimeType: string; base64Content: string }
        | undefined;
      if (photoFile) {
        const base64Content = await readFileAsDataUrl(photoFile, dl.errReadPhoto);
        photoUpload = {
          fileName: photoFile.name,
          mimeType: photoFile.type || 'image/jpeg',
          base64Content,
        };
      }

      const poolCount =
        visibleWorkers.length > 0
          ? Math.max(visibleWorkers.length, selectedEmpIds.length)
          : Math.max(activeWorkers.length, selectedEmpIds.length);

      const requestPayload = {
        date: reportDate,
        progressPercent: sliderProgress,
        periodId: targetPeriodId || undefined,
        presentEmployeeIds: selectedEmpIds,
        totalWorkerPool: poolCount,
        note: note.trim() || undefined,
        photoUpload: photoUpload || null,
      };

      const saveLocallyToQueue = async () => {
        if (!offlineSync) {
          throw new Error(dl.errSubmit);
        }
        const { optimisticProject } = await offlineSync.enqueueOfflineDailyLog({
          project,
          payload: requestPayload,
        });
        onProjectSaved(optimisticProject);
        setNote('');
        handleRemovePhoto();
        setSuccessMsg(
          t.offlineFirst.dailyLogQueuedBanner(
            sliderProgress.toFixed(1),
            selectedEmpIds.length,
          ),
        );
      };

      if (!isDeviceOnline && offlineSync) {
        await saveLocallyToQueue();
        return;
      }

      try {
        const res = await apiFetch(`/api/projects/${project.id}/daily-logs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
        });

        const body = (await res.json().catch(() => null)) as {
          project?: RabProject;
          dailyLog?: DailyFieldLogEntry;
          document?: ProjectDocument;
          error?: string;
        } | null;

        if (!res.ok || !body?.project || !body?.dailyLog) {
          throw new Error(body?.error || dl.errSubmit);
        }

        onProjectSaved(body.project);
        window.dispatchEvent(new CustomEvent('rancangrab:supabase-sync-ping'));
        setNote('');
        handleRemovePhoto();
        setSuccessMsg(
          dl.successBanner(
            body.dailyLog.reportedProgressPercent.toFixed(1),
            body.dailyLog.attendanceCount,
            body.dailyLog.periodLabel,
          ),
        );
      } catch (innerErr) {
        if (offlineSync && isLikelyNetworkError(innerErr)) {
          await saveLocallyToQueue();
          return;
        }
        throw innerErr;
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : dl.errSubmit);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePreviewLogPhoto = async (log: DailyFieldLogEntry) => {
    if (!log.photoDocumentId) return;
    setLoadingPhotoId(log.id);
    setErrorMsg(null);
    try {
      const res = await apiFetch(
        `/api/projects/${project.id}/documents/${log.photoDocumentId}/download?inline=1`,
      );
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || dl.errSubmit);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      setModalPhoto({
        title: `${log.date} · ${log.photoFileName || 'Dokumentasi Lapangan'}`,
        objectUrl,
        fileName: log.photoFileName || `dokumentasi-${log.date}.jpg`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : dl.errSubmit);
    } finally {
      setLoadingPhotoId(null);
    }
  };

  const controlBorder = fieldMode ? 'border-slate-300' : 'border-slate-200';
  const hitBtnMinH = fieldMode ? 'min-h-[48px]' : 'min-h-[44px]';

  return (
    <>
      <CollapsibleSection
        title={dl.title}
        subtitle={dl.subtitle}
        icon={<ClipboardCheck className="h-4 w-4 text-blue-700" />}
        summaryText={dl.summaryBadge(
          baselineProgress.toFixed(1),
          (project.dailyLogs || []).length,
        )}
        defaultOpen={defaultOpen}
        collapseInCompact={false}
        bodyClassName="p-4 sm:p-5"
        headerExtra={
          <span className="font-mono text-xs font-semibold text-blue-800 tabular-nums whitespace-nowrap">
            {project.code} · {baselineProgress.toFixed(1)}%
          </span>
        }
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {!canTrackExecution && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{dl.readOnlyHint}</span>
            </div>
          )}

          {!isDeviceOnline && canTrackExecution && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950"
            >
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{t.offlineFirst.dailyLogOfflineNotice}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="rounded px-2 py-0.5 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                {t.common.close}
              </button>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                {successMsg}
              </span>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                className="rounded px-2 py-0.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                {t.common.close}
              </button>
            </div>
          )}

          {/* Report Date & Target S-Curve Period */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {dl.reportDateLabel}
              </label>
              <input
                type="date"
                disabled={!canTrackExecution || submitting}
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className={`w-full ${hitBtnMinH} rounded-lg border ${controlBorder} bg-white px-3 py-2 font-mono text-sm font-medium text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {dl.targetPeriodLabel}
              </label>
              <select
                disabled={!canTrackExecution || submitting}
                value={targetPeriodId}
                onChange={(e) => setTargetPeriodId(e.target.value)}
                className={`w-full ${hitBtnMinH} rounded-lg border ${controlBorder} bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-700 focus:outline-none disabled:bg-slate-100`}
              >
                <option value="">{dl.autoActivePeriodOpt}</option>
                {project.sCurve.map((period) => (
                  <option key={period.id} value={period.id}>
                    {period.periodLabel} ({period.earnedPercent.toFixed(1)}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* 1. Interactive Physical Progress S-Curve Slider (0% - 100%) */}
            <div className={`lg:col-span-6 rounded-xl border ${controlBorder} bg-slate-50/70 p-4 space-y-4`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    {dl.sliderTitle}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {dl.currentBaselineLabel(baselineProgress.toFixed(1))}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-3xl font-bold text-blue-700 tabular-nums whitespace-nowrap">
                    {sliderProgress.toFixed(1)}%
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                      deltaValue > 0
                        ? 'text-emerald-700'
                        : deltaValue < 0
                          ? 'text-amber-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {deltaValue > 0
                      ? dl.deltaPositive(deltaValue.toFixed(1))
                      : deltaValue < 0
                        ? dl.deltaNegative(deltaValue.toFixed(1))
                        : dl.deltaZero}
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  disabled={!canTrackExecution || submitting}
                  aria-label={dl.sliderAria}
                  value={sliderProgress}
                  onChange={(e) => setSliderProgress(Number(e.target.value))}
                  className="h-3.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-blue-700 disabled:cursor-not-allowed"
                />
                <div className="mt-1.5 flex justify-between font-mono text-[11px] text-slate-500 tabular-nums">
                  <span>0%</span>
                  <span>25%</span>
                  <span>50%</span>
                  <span>75%</span>
                  <span>100%</span>
                </div>
              </div>

              {canTrackExecution && (
                <div className="grid grid-cols-5 gap-1.5 pt-1">
                  {[-5, -1, 1, 5].map((step) => (
                    <button
                      key={step}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleNudgeProgress(step)}
                      className={`${hitBtnMinH} rounded-lg border ${controlBorder} bg-white px-2 font-mono text-xs font-bold text-slate-800 hover:bg-slate-100 active:scale-[0.98] disabled:opacity-50 tabular-nums`}
                    >
                      {step > 0 ? `+${step}%` : `${step}%`}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setSliderProgress(100)}
                    className={`${hitBtnMinH} rounded-lg border border-emerald-300 bg-emerald-50 px-2 font-mono text-xs font-bold text-emerald-800 hover:bg-emerald-100 active:scale-[0.98] disabled:opacity-50 tabular-nums`}
                  >
                    100%
                  </button>
                </div>
              )}

              {/* 3. Field Photo Documentation Shortcut */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    {dl.photoSectionTitle}
                  </span>
                </div>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => handlePhotoPicked(e.target.files?.[0] || null)}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  className="hidden"
                  onChange={(e) => handlePhotoPicked(e.target.files?.[0] || null)}
                />

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={!canTrackExecution || submitting}
                    onClick={() => cameraInputRef.current?.click()}
                    className={`inline-flex ${hitBtnMinH} items-center justify-center gap-2 rounded-lg border border-blue-700 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap`}
                  >
                    <Camera className="h-4 w-4 shrink-0" />
                    {dl.takePhotoCameraBtn}
                  </button>
                  <button
                    type="button"
                    disabled={!canTrackExecution || submitting}
                    onClick={() => galleryInputRef.current?.click()}
                    className={`inline-flex ${hitBtnMinH} items-center justify-center gap-2 rounded-lg border ${controlBorder} bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap`}
                  >
                    <ImagePlus className="h-4 w-4 shrink-0" />
                    {dl.pickGalleryBtn}
                  </button>
                </div>

                {photoFile && photoPreviewUrl ? (
                  <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-white p-2.5">
                    <img
                      src={photoPreviewUrl}
                      alt={photoFile.name}
                      className="h-14 w-14 shrink-0 rounded-md border border-slate-200 object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-slate-900">
                        {dl.photoSelectedLabel(
                          photoFile.name,
                          formatBytes(photoFile.size),
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleRemovePhoto}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 shrink-0 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {dl.removePhotoBtn}
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">{dl.photoHint}</p>
                )}
              </div>
            </div>

            {/* 2. One-Tap HR Worker Attendance Checklist */}
            <div className={`lg:col-span-6 rounded-xl border ${controlBorder} bg-white p-4 flex flex-col gap-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-blue-700 shrink-0" />
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                    {dl.attendanceTitle}
                  </span>
                </div>
                <span className="font-mono text-xs font-bold text-blue-800 tabular-nums whitespace-nowrap">
                  {dl.attendanceCounter(
                    selectedEmpIds.length,
                    visibleWorkers.length || activeWorkers.length,
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setWorkerFilterMode('assigned')}
                    className={`min-h-[36px] rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                      workerFilterMode === 'assigned'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {dl.filterAssignedBtn(assignedWorkers.length)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkerFilterMode('all')}
                    className={`min-h-[36px] rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                      workerFilterMode === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {dl.filterAllWorkersBtn(activeWorkers.length)}
                  </button>
                </div>

                {canTrackExecution && visibleWorkers.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSelectAllVisible}
                      className="min-h-[36px] rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      {dl.selectAllBtn}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleClearVisible}
                      className="min-h-[36px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {dl.clearAllBtn}
                    </button>
                  </div>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto scroll-thin divide-y divide-slate-100 rounded-lg border border-slate-200">
                {visibleWorkers.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    {dl.emptyWorkersHint}
                  </div>
                ) : (
                  visibleWorkers.map((emp) => {
                    const checked = selectedSet.has(emp.id);
                    const isAssigned = emp.assignedProjectIds.includes(project.id);
                    return (
                      <label
                        key={emp.id}
                        className={`flex min-h-[52px] cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors select-none ${
                          checked ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                        } ${!canTrackExecution ? 'cursor-default opacity-80' : ''}`}
                      >
                        <input
                          type="checkbox"
                          disabled={!canTrackExecution || submitting}
                          checked={checked}
                          onChange={() => handleToggleWorker(emp.id)}
                          className="h-5 w-5 shrink-0 rounded border-slate-300 accent-blue-700"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {emp.fullName}
                            </span>
                            {isAssigned && (
                              <span className="text-[11px] font-semibold text-emerald-700">
                                · {dl.assignedTag}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            <span className="font-mono text-slate-600">{emp.employeeCode}</span> ·{' '}
                            {emp.position} ({emp.department})
                          </div>
                        </div>
                        {checked && (
                          <UserCheck className="h-4 w-4 shrink-0 text-blue-700" />
                        )}
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* 4. Optional Quick Note + One-Tap Submit & Sync Bar */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {dl.quickNoteLabel}
              </label>
              <input
                type="text"
                maxLength={280}
                disabled={!canTrackExecution || submitting}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={dl.quickNotePlaceholder}
                className={`w-full ${hitBtnMinH} rounded-lg border ${controlBorder} bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none disabled:bg-slate-100`}
              />
            </div>

            {canTrackExecution && (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[50px] shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-6 py-3 text-sm font-bold text-white hover:bg-blue-800 active:scale-[0.99] disabled:opacity-60 whitespace-nowrap"
              >
                <Send className="h-4 w-4 shrink-0" />
                {submitting ? dl.submittingBtn : dl.submitBtn}
              </button>
            )}
          </div>

          {/* Recent Daily Logs Audit Feed */}
          <div className="border-t border-slate-200 pt-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                {dl.recentLogsTitle((project.dailyLogs || []).length)}
              </div>
            </div>

            {recentLogs.length === 0 ? (
              <p className="text-xs text-slate-500">{dl.emptyRecentLogs}</p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/50">
                {recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="font-mono font-semibold text-slate-900">{log.date}</span>
                        <span className="font-mono font-bold text-blue-700 tabular-nums">
                          {dl.logProgressDelta(
                            log.previousProgressPercent.toFixed(1),
                            log.reportedProgressPercent.toFixed(1),
                          )}
                        </span>
                        <span className="text-slate-600">· {log.periodLabel}</span>
                        <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                          · {dl.logAttendanceSummary(log.attendanceCount, log.totalWorkerPool)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {log.submittedByName} (@{log.submittedByUsername})
                        {log.note ? ` · "${log.note}"` : ''}
                        {log.id.startsWith('dlog-local-') ? (
                          <span className="ml-2 inline-flex items-center gap-1 font-semibold text-amber-800">
                            <CloudOff className="h-3 w-3" />
                            {t.offlineFirst.logPendingSyncTag}
                          </span>
                        ) : log.syncedFromOffline ? (
                          <span className="ml-2 font-semibold text-emerald-700">
                            · {t.offlineFirst.logSyncedOfflineTag}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {log.photoDocumentId && (
                      <button
                        type="button"
                        disabled={loadingPhotoId === log.id}
                        onClick={() => handlePreviewLogPhoto(log)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                      >
                        <Camera className="h-3.5 w-3.5 text-blue-700" />
                        {dl.viewPhotoBtn}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </CollapsibleSection>

      {/* Inline Photo Preview Modal */}
      {modalPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <h3 className="truncate text-sm font-semibold text-slate-900">
                {modalPhoto.title}
              </h3>
              <button
                type="button"
                onClick={() => setModalPhoto(null)}
                aria-label={dl.photoModalCloseBtn}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto bg-slate-100 p-4 text-center">
              <img
                src={modalPhoto.objectUrl}
                alt={modalPhoto.fileName}
                className="mx-auto max-h-[62vh] rounded-lg object-contain"
              />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3">
              <a
                href={modalPhoto.objectUrl}
                download={modalPhoto.fileName}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
              >
                {dl.viewPhotoBtn}
              </a>
              <button
                type="button"
                onClick={() => setModalPhoto(null)}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                {dl.photoModalCloseBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
