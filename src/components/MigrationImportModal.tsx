import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  MigrationDatasetType,
  MigrationImportMode,
  MigrationImportResult,
} from '../types/rab.ts';
import { formatIDR } from '../utils/calculations.ts';

interface MigrationImportModalProps {
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
  onMigrationApplied: (result: MigrationImportResult) => void;
}

function readFileAsBase64(
  file: File,
  errInvalidRead: string,
  errGenericRead: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(errInvalidRead));
      }
    };
    reader.onerror = () => reject(new Error(errGenericRead));
    reader.readAsDataURL(file);
  });
}

export function MigrationImportModal({
  apiFetch,
  onClose,
  onMigrationApplied,
}: MigrationImportModalProps) {
  const { t, language } = useLanguage();
  const me = t.migrationExtra;
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [datasetType, setDatasetType] = useState<MigrationDatasetType>('auto');
  const [importMode, setImportMode] = useState<MigrationImportMode>('merge');
  const [loadingDryRun, setLoadingDryRun] = useState(false);
  const [applying, setApplying] = useState(false);
  const [downloadingTpl, setDownloadingTpl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<MigrationImportResult | null>(null);
  const [committedResult, setCommittedResult] = useState<MigrationImportResult | null>(null);

  const handleDownloadTemplate = async (format: 'xlsx' | 'csv' | 'json') => {
    setError(null);
    setDownloadingTpl(format);
    try {
      const res = await apiFetch(`/api/migration/template?format=${format}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.migration.downloadError);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        format === 'xlsx'
          ? 'TEMPLATE_MIGRASI_RANCANGRAB.xlsx'
          : format === 'csv'
            ? 'TEMPLATE_MIGRASI_COA_RANCANGRAB.csv'
            : 'TEMPLATE_MIGRASI_RANCANGRAB.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.migration.downloadError);
    } finally {
      setDownloadingTpl(null);
    }
  };

  const runMigration = async (dryRun: boolean) => {
    if (!selectedFile) {
      setError(t.migration.selectFilePrompt);
      return;
    }
    setError(null);
    if (dryRun) {
      setLoadingDryRun(true);
      setCommittedResult(null);
    } else {
      setApplying(true);
    }
    try {
      const base64Content = await readFileAsBase64(
        selectedFile,
        me.errReadMigrationFile,
        me.errFileReadGeneric,
      );
      const res = await apiFetch('/api/migration/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: selectedFile.name,
          base64Content,
          datasetType,
          importMode,
          dryRun,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | (MigrationImportResult & { error?: string })
        | { error?: string }
        | null;
      if (!res.ok) {
        throw new Error(body?.error || t.migration.importFailed);
      }
      const result = body as MigrationImportResult;
      if (dryRun) {
        setPreviewResult(result);
      } else {
        setPreviewResult(result);
        setCommittedResult(result);
        onMigrationApplied(result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.migration.readFileError);
    } finally {
      setLoadingDryRun(false);
      setApplying(false);
    }
  };

  const activeReport = committedResult || previewResult;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="migration-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 id="migration-modal-title" className="text-sm font-semibold text-slate-900">
                {t.migration.modalTitle}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{t.migration.modalSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto scroll-thin p-5 text-xs">
          {/* Template Downloads */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="font-semibold text-slate-900">
                  {t.migration.downloadTemplateTitle}
                </div>
                <div className="text-[11px] leading-relaxed text-slate-500">{t.migration.downloadTemplateSub}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingTpl !== null}
                  onClick={() => void handleDownloadTemplate('xlsx')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingTpl === 'xlsx' ? me.downloadingBtn : t.migration.btnExcelShort}
                </button>
                <button
                  type="button"
                  disabled={downloadingTpl !== null}
                  onClick={() => void handleDownloadTemplate('csv')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingTpl === 'csv' ? me.downloadingBtn : t.migration.btnCsvCoaShort}
                </button>
                <button
                  type="button"
                  disabled={downloadingTpl !== null}
                  onClick={() => void handleDownloadTemplate('json')}
                  className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingTpl === 'json' ? me.downloadingBtn : me.btnJsonPack}
                </button>
              </div>
            </div>
          </div>

          {/* File Input & Options */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="migration-file-input"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {me.pickFileLabel}
              </label>
              <label
                htmlFor="migration-file-input"
                className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-5 text-center transition-colors hover:border-blue-500 hover:bg-blue-50/30"
              >
                <Upload className="mb-2 h-6 w-6 text-blue-700" />
                <span className="max-w-full truncate font-semibold text-slate-800" title={selectedFile?.name}>
                  {selectedFile ? selectedFile.name : me.clickToPickOldFile}
                </span>
                <span className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  {selectedFile
                    ? me.fileReadySize((selectedFile.size / 1024).toFixed(1))
                    : me.supportedFormatsHint}
                </span>
                <input
                  id="migration-file-input"
                  type="file"
                  accept=".json,.csv,.xlsx,.xls"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setSelectedFile(f);
                    setPreviewResult(null);
                    setCommittedResult(null);
                    setError(null);
                  }}
                  className="sr-only"
                />
              </label>
            </div>

            <div>
              <label htmlFor="migration-dataset" className="mb-1.5 block text-xs font-medium text-slate-700">
                {me.datasetSingleLabel}
              </label>
              <select
                id="migration-dataset"
                value={datasetType}
                onChange={(e) => setDatasetType(e.target.value as MigrationDatasetType)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="auto">{me.optAutoRecommended}</option>
                <option value="coa">{me.optCoa}</option>
                <option value="loans">{me.optLoans}</option>
                <option value="journals">{me.optJournals}</option>
                <option value="rab_projects">{me.optRab}</option>
              </select>
            </div>

            <div>
              <label htmlFor="migration-mode" className="mb-1.5 block text-xs font-medium text-slate-700">
                {me.consolidateModeLabel}
              </label>
              <select
                id="migration-mode"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as MigrationImportMode)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="merge">{me.optMergeUpsert}</option>
                <option value="replace">{me.optReplaceModule}</option>
              </select>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-blue-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
            <div>{me.securityNote}</div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
              <span className="font-medium">{error}</span>
            </div>
          )}

          {activeReport && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <CheckCircle2
                    className={`h-4 w-4 ${
                      activeReport.reconciliation.allSyncedZeroGap
                        ? 'text-emerald-600'
                        : 'text-amber-600'
                    }`}
                  />
                  <span>
                    {committedResult ? me.committedResultTitle : me.dryRunResultTitle}
                  </span>
                </div>
                <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600 border border-slate-200">
                  {activeReport.detectedFormat.toUpperCase()} · {activeReport.importMode.toUpperCase()}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="truncate text-[11px] text-slate-500" title={me.metricCoa}>
                    {me.metricCoa}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeReport.counts.coaImported}
                  </div>
                </div>
                <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="truncate text-[11px] text-slate-500" title={me.metricLoans}>
                    {me.metricLoans}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeReport.counts.loansImported}
                  </div>
                </div>
                <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="truncate text-[11px] text-slate-500" title={me.metricJournals}>
                    {me.metricJournals}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeReport.counts.journalsImported}
                  </div>
                </div>
                <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="truncate text-[11px] text-slate-500" title={me.metricRab}>
                    {me.metricRab}
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeReport.counts.projectsImported}
                  </div>
                </div>
              </div>

              {activeReport.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-900">
                  <div className="font-semibold">
                    {me.parsingNotesTitle(activeReport.warnings.length)}
                  </div>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5">
                    {activeReport.warnings.slice(0, 5).map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Automatic Reconciliation Summary */}
              <div className="rounded-lg border border-emerald-200 bg-white p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{me.reconAutoTitle}</span>
                  <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 whitespace-nowrap">
                    {activeReport.reconciliation.allSyncedZeroGap
                      ? me.reconStatusSynced
                      : me.reconStatusPending}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
                  <div className="min-w-0 rounded border border-slate-100 bg-slate-50 p-2">
                    <div className="truncate text-slate-500" title={me.cashVsCoaTitle}>
                      {me.cashVsCoaTitle}
                    </div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(activeReport.reconciliation.accountingCashBalance, language)}
                    </div>
                    <div className="mt-0.5 font-mono text-emerald-700 tabular-nums leading-relaxed">
                      {me.cashVarShort}{' '}
                      <span className="whitespace-nowrap">
                        {formatIDR(Math.abs(activeReport.reconciliation.cashGap), language)}
                      </span>{' '}
                      / {me.coaVarShort}{' '}
                      <span className="whitespace-nowrap">
                        {formatIDR(Math.abs(activeReport.reconciliation.coaCashGap), language)}
                      </span>
                    </div>
                  </div>
                  <div className="min-w-0 rounded border border-slate-100 bg-slate-50 p-2">
                    <div className="truncate text-slate-500" title={me.loanVsCoaTitle}>
                      {me.loanVsCoaTitle}
                    </div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(activeReport.reconciliation.loanTotalOutstanding, language)}
                    </div>
                    <div className="mt-0.5 font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                      {me.liabilityVarShort}{' '}
                      {formatIDR(Math.abs(activeReport.reconciliation.loanLiabilityGap), language)}
                    </div>
                  </div>
                  <div className="min-w-0 rounded border border-slate-100 bg-slate-50 p-2">
                    <div className="truncate text-slate-500" title={me.rabVsBookTitle}>
                      {me.rabVsBookTitle}
                    </div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(activeReport.reconciliation.rabTotalActualCost, language)}
                    </div>
                    <div className="mt-0.5 font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                      {me.rabVarShort}{' '}
                      {formatIDR(Math.abs(activeReport.reconciliation.rabExpenseGap), language)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            {committedResult ? me.closeModalDoneBtn : t.common.cancel}
          </button>
          <button
            type="button"
            disabled={!selectedFile || loadingDryRun || applying}
            onClick={() => void runMigration(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loadingDryRun ? 'animate-spin' : ''}`} />
            {loadingDryRun ? me.processingBtn : me.dryRunBtn}
          </button>
          <button
            type="button"
            disabled={!selectedFile || loadingDryRun || applying}
            onClick={() => void runMigration(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {applying ? me.migratingBtn : me.commitBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
