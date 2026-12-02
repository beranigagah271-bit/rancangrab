import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderPlus,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  ProjectSector,
  RabLineItem,
  RabProject,
  ResourceCategory,
  WbsDivision,
} from '../types/rab.ts';
import { formatIDR } from '../utils/calculations.ts';

export interface ParsedImportItem {
  code: string;
  description: string;
  unit: string;
  volume: number;
  unitPrice: number;
  totalPrice: number;
  category: ResourceCategory;
  notes?: string;
}

export interface ParsedImportDivision {
  code: string;
  name: string;
  terminLabel?: string;
  projectPicName?: string;
  fieldPicName?: string;
  items: ParsedImportItem[];
}

export interface ParsedProjectMetadata {
  name?: string;
  code?: string;
  client?: string;
  location?: string;
  projectPicName?: string;
  fieldPicName?: string;
  officePhone?: string;
  mobilePhone?: string;
  officeAddress?: string;
  taxPercent?: number;
}

export interface ParsedImportResult {
  fileName: string;
  fileType: 'excel' | 'word';
  sheetNames: string[];
  selectedSheet: string;
  metadata: ParsedProjectMetadata;
  divisions: ParsedImportDivision[];
  warnings: string[];
  rawRowsCount: number;
}

type ImportApplyMode = 'append_active' | 'replace_active' | 'new_project';

interface ImportDocumentModalProps {
  activeProject: RabProject;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
  onApplyToActiveProject: (updated: RabProject) => Promise<void>;
  onCreateNewProject: (payload: Omit<RabProject, 'id' | 'updatedAt'>) => Promise<void>;
}

const ACCEPTED_EXTS = '.xlsx,.xls,.csv,.ods,.docx';

function readFileAsBase64(file: File, errReadMsg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const raw = result.includes(',') ? result.split(',')[1] || '' : result;
      resolve(raw);
    };
    reader.onerror = () => reject(new Error(errReadMsg));
    reader.readAsDataURL(file);
  });
}

export function ImportDocumentModal({
  activeProject,
  apiFetch,
  onClose,
  onApplyToActiveProject,
  onCreateNewProject,
}: ImportDocumentModalProps) {
  const { t, language } = useLanguage();
  const idoc = t.modals.importDoc;
  const sectorEntries = Object.entries(t.domain.sectors) as Array<
    [ProjectSector, { label: string; shortLabel: string; scopeHint: string }]
  >;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [cachedBase64, setCachedBase64] = useState<string>('');
  const [parsing, setParsing] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [parsedResult, setParsedResult] = useState<ParsedImportResult | null>(null);
  const [editableMeta, setEditableMeta] = useState<ParsedProjectMetadata>({});
  const [editableDivisions, setEditableDivisions] = useState<ParsedImportDivision[]>([]);
  const [sector, setSector] = useState<ProjectSector>(activeProject.sector);

  const [applyMode, setApplyMode] = useState<ImportApplyMode>('append_active');
  const [applyMetadataToActive, setApplyMetadataToActive] = useState(true);

  const populateFromParsed = (data: ParsedImportResult) => {
    setParsedResult(data);
    setEditableMeta({
      name: data.metadata.name || '',
      code:
        data.metadata.code ||
        `PRJ-IMP-${new Date().getFullYear()}-${Math.floor(10 + Math.random() * 89)}`,
      client: data.metadata.client || '',
      location: data.metadata.location || '',
      projectPicName: data.metadata.projectPicName || '',
      fieldPicName: data.metadata.fieldPicName || '',
      officePhone: data.metadata.officePhone || '',
      mobilePhone: data.metadata.mobilePhone || '',
      officeAddress: data.metadata.officeAddress || '',
      taxPercent: typeof data.metadata.taxPercent === 'number' ? data.metadata.taxPercent : 11,
    });
    setEditableDivisions(
      data.divisions.map((d) => ({
        ...d,
        items: d.items.map((it) => ({ ...it })),
      })),
    );
  };

  const runServerParse = async (name: string, base64Content: string, sheetName?: string) => {
    setParsing(true);
    setError(null);
    try {
      const res = await apiFetch('/api/import/parse-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: name,
          base64Content,
          sheetName,
        }),
      });
      const body = (await res.json().catch(() => null)) as
        | ParsedImportResult
        | { error?: string }
        | null;
      if (!res.ok || !body || 'error' in body) {
        throw new Error(
          (body && 'error' in body && body.error) || idoc.errParse,
        );
      }
      populateFromParsed(body as ParsedImportResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : idoc.errReadFileGeneric);
    } finally {
      setParsing(false);
    }
  };

  const handleFilePicked = async (file: File | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.doc')) {
      setError(idoc.errDocLegacy);
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError(idoc.errFileSize);
      return;
    }
    try {
      const base64 = await readFileAsBase64(file, idoc.errReadDevice);
      setFileName(file.name);
      setCachedBase64(base64);
      await runServerParse(file.name, base64);
    } catch (err) {
      setError(err instanceof Error ? err.message : idoc.errReadFileGeneric);
    }
  };

  const handleSheetChange = async (nextSheet: string) => {
    if (!fileName || !cachedBase64) return;
    await runServerParse(fileName, cachedBase64, nextSheet);
  };

  const handleDownloadSampleExcel = async () => {
    setDownloadingTemplate(true);
    setError(null);
    try {
      const res = await apiFetch('/api/import/sample-excel');
      if (!res.ok) throw new Error(idoc.errDownloadTemplate);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'TEMPLATE_IMPORT_RAB.xlsx';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : idoc.errDownloadTemplate);
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const previewStats = useMemo(() => {
    const totalItems = editableDivisions.reduce((acc, d) => acc + d.items.length, 0);
    const subtotal = editableDivisions.reduce(
      (acc, d) =>
        acc + d.items.reduce((s, it) => s + (Number(it.volume) || 0) * (Number(it.unitPrice) || 0), 0),
      0,
    );
    const taxPercent = Number(editableMeta.taxPercent) || 0;
    const taxAmount = subtotal * (taxPercent / 100);
    return {
      divisionCount: editableDivisions.length,
      itemCount: totalItems,
      subtotal,
      taxAmount,
      grandTotal: subtotal + taxAmount,
    };
  }, [editableDivisions, editableMeta.taxPercent]);

  const updateDivisionField = (
    divIdx: number,
    patch: Partial<Pick<ParsedImportDivision, 'code' | 'name'>>,
  ) => {
    setEditableDivisions((prev) =>
      prev.map((d, idx) => (idx === divIdx ? { ...d, ...patch } : d)),
    );
  };

  const removeDivision = (divIdx: number) => {
    setEditableDivisions((prev) => prev.filter((_, idx) => idx !== divIdx));
  };

  const updateItemField = (
    divIdx: number,
    itemIdx: number,
    patch: Partial<ParsedImportItem>,
  ) => {
    setEditableDivisions((prev) =>
      prev.map((d, dI) => {
        if (dI !== divIdx) return d;
        return {
          ...d,
          items: d.items.map((it, iI) => {
            if (iI !== itemIdx) return it;
            const next = { ...it, ...patch };
            next.totalPrice = Math.round((Number(next.volume) || 0) * (Number(next.unitPrice) || 0));
            return next;
          }),
        };
      }),
    );
  };

  const removeItem = (divIdx: number, itemIdx: number) => {
    setEditableDivisions((prev) =>
      prev.map((d, dI) =>
        dI === divIdx ? { ...d, items: d.items.filter((_, iI) => iI !== itemIdx) } : d,
      ),
    );
  };

  const addEmptyItem = (divIdx: number) => {
    setEditableDivisions((prev) =>
      prev.map((d, dI) => {
        if (dI !== divIdx) return d;
        const nextNum = d.items.length + 1;
        return {
          ...d,
          items: [
            ...d.items,
            {
              code: `${dI + 1}.${nextNum}`,
              description: idoc.extraItemDesc,
              unit: 'unit',
              volume: 1,
              unitPrice: 0,
              totalPrice: 0,
              category: 'jasa',
            },
          ],
        };
      }),
    );
  };

  const buildWbsDivisions = (): WbsDivision[] => {
    const stamp = Date.now();
    return editableDivisions
      .filter((d) => d.items.length > 0)
      .map((div, dIdx) => ({
        id: `div-imp-${stamp}-${dIdx}`,
        code: div.code.trim() || `DIV-${dIdx + 1}`,
        name: div.name.trim() || idoc.defaultDivName(dIdx + 1),
        terminLabel: div.terminLabel,
        projectPicName: div.projectPicName || editableMeta.projectPicName?.trim() || undefined,
        fieldPicName: div.fieldPicName || editableMeta.fieldPicName?.trim() || undefined,
        items: div.items.map((it, iIdx): RabLineItem => ({
          id: `item-imp-${stamp}-${dIdx}-${iIdx}`,
          code: it.code.trim() || `${dIdx + 1}.${iIdx + 1}`,
          description: it.description.trim() || idoc.defaultItemDesc,
          unit: it.unit.trim() || 'unit',
          volume: Math.max(0, Number(it.volume) || 0),
          sourceType: 'custom',
          customUnitPrice: Math.max(0, Number(it.unitPrice) || 0),
          categoryOverride: it.category,
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
          notes: it.notes,
        })),
      }));
  };

  const handleApplyToSystem = async () => {
    const convertedDivisions = buildWbsDivisions();
    if (convertedDivisions.length === 0) {
      setError(idoc.errMinOneDivision);
      return;
    }

    setApplying(true);
    setError(null);
    try {
      if (applyMode === 'new_project') {
        const today = new Date().toISOString().slice(0, 10);
        const sixMonthsLater = new Date(Date.now() + 180 * 86400 * 1000)
          .toISOString()
          .slice(0, 10);

        await onCreateNewProject({
          code:
            editableMeta.code?.trim() ||
            `PRJ-IMP-${new Date().getFullYear()}-${Math.floor(10 + Math.random() * 89)}`,
          name:
            editableMeta.name?.trim() ||
            fileName.replace(/\.[^.]+$/, '') ||
            idoc.importedProjectFallback,
          sector,
          client: editableMeta.client?.trim() || idoc.defaultClientFallback,
          location: editableMeta.location?.trim() || t.validation.defaultLocation,
          projectPicName: editableMeta.projectPicName?.trim() || undefined,
          fieldPicName: editableMeta.fieldPicName?.trim() || undefined,
          officePhone: editableMeta.officePhone?.trim() || undefined,
          mobilePhone: editableMeta.mobilePhone?.trim() || undefined,
          officeAddress: editableMeta.officeAddress?.trim() || undefined,
          regionalIndex: 1,
          taxPercent: Math.max(0, Number(editableMeta.taxPercent) || 11),
          defaultOverheadPercent: 10,
          status: 'Perencanaan',
          startDate: today,
          endDate: sixMonthsLater,
          divisions: convertedDivisions,
          sCurve: [
            { id: 'sc-1', periodLabel: t.modals.newProject.monthLabel(1), plannedPercent: 10, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-2', periodLabel: t.modals.newProject.monthLabel(2), plannedPercent: 25, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-3', periodLabel: t.modals.newProject.monthLabel(3), plannedPercent: 48, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-4', periodLabel: t.modals.newProject.monthLabel(4), plannedPercent: 72, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-5', periodLabel: t.modals.newProject.monthLabel(5), plannedPercent: 90, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-6', periodLabel: t.modals.newProject.monthLabel(6), plannedPercent: 100, earnedPercent: 0, actualCost: 0 },
          ],
        });
        onClose();
        return;
      }

      // Append or Replace active project
      const nextDivisions =
        applyMode === 'replace_active'
          ? convertedDivisions
          : [...activeProject.divisions, ...convertedDivisions];

      const updatedProject: RabProject = {
        ...activeProject,
        divisions: nextDivisions,
        ...(applyMetadataToActive
          ? {
              client: editableMeta.client?.trim() || activeProject.client,
              location: editableMeta.location?.trim() || activeProject.location,
              projectPicName:
                editableMeta.projectPicName?.trim() || activeProject.projectPicName,
              fieldPicName: editableMeta.fieldPicName?.trim() || activeProject.fieldPicName,
              officePhone: editableMeta.officePhone?.trim() || activeProject.officePhone,
              mobilePhone: editableMeta.mobilePhone?.trim() || activeProject.mobilePhone,
              officeAddress:
                editableMeta.officeAddress?.trim() || activeProject.officeAddress,
            }
          : {}),
      };

      await onApplyToActiveProject(updatedProject);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : idoc.errSaveConverted);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">{idoc.title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{idoc.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            aria-label={idoc.closeAria}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto scroll-thin p-5">
          {/* Upload & Sample Template Bar */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dropped = e.dataTransfer.files?.[0] || null;
                void handleFilePicked(dropped);
              }}
              className="flex flex-col justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 lg:col-span-8 sm:flex-row sm:items-center"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700">
                  {parsedResult?.fileType === 'word' ? (
                    <FileText className="h-5 w-5 text-blue-700" />
                  ) : (
                    <FileUp className="h-5 w-5 text-emerald-700" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900">
                    {fileName || idoc.dropPrompt}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {parsedResult
                      ? idoc.detectedSummary(
                          previewStats.divisionCount,
                          previewStats.itemCount,
                          parsedResult.rawRowsCount,
                        )
                      : idoc.dropHint}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_EXTS}
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] || null;
                    void handleFilePicked(picked);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {parsing ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileUp className="h-3.5 w-3.5" />
                  )}
                  {fileName ? idoc.changeFileBtn : idoc.pickFileBtn}
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 lg:col-span-4">
              <div>
                <div className="text-xs font-semibold text-slate-900">{idoc.templateTitle}</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{idoc.templateDesc}</p>
              </div>
              <button
                type="button"
                disabled={downloadingTemplate}
                onClick={handleDownloadSampleExcel}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                {downloadingTemplate ? idoc.downloadingBtn : idoc.downloadTemplateBtn}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {parsedResult && parsedResult.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                {idoc.warningsTitle}
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[11px]">
                {parsedResult.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {parsedResult && (
            <>
              {/* Sheet selector + Mode selector */}
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 lg:grid-cols-12">
                {parsedResult.fileType === 'excel' && parsedResult.sheetNames.length > 0 && (
                  <div className="lg:col-span-4">
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.worksheetLabel}
                    </label>
                    <select
                      value={parsedResult.selectedSheet}
                      disabled={parsing}
                      onChange={(e) => void handleSheetChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                    >
                      {parsedResult.sheetNames.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div
                  className={
                    parsedResult.fileType === 'excel' && parsedResult.sheetNames.length > 0
                      ? 'lg:col-span-8'
                      : 'lg:col-span-12'
                  }
                >
                  <div className="mb-1.5 text-xs font-medium text-slate-700">
                    {idoc.targetModeTitle}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => setApplyMode('append_active')}
                      className={`min-w-0 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        applyMode === 'append_active'
                          ? 'border-blue-700 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate" title={idoc.modeAppendTitle}>
                          {idoc.modeAppendTitle}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 text-[11px] opacity-80 truncate"
                        title={idoc.modeAppendSub(activeProject.code)}
                      >
                        {idoc.modeAppendSub(activeProject.code)}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setApplyMode('replace_active')}
                      className={`min-w-0 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        applyMode === 'replace_active'
                          ? 'border-blue-700 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        <Layers className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate" title={idoc.modeReplaceTitle}>
                          {idoc.modeReplaceTitle}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 text-[11px] opacity-80 truncate"
                        title={idoc.modeReplaceSub(activeProject.code)}
                      >
                        {idoc.modeReplaceSub(activeProject.code)}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setApplyMode('new_project')}
                      className={`min-w-0 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        applyMode === 'new_project'
                          ? 'border-blue-700 bg-blue-50 text-blue-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate" title={idoc.modeNewTitle}>
                          {idoc.modeNewTitle}
                        </span>
                      </div>
                      <div
                        className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed opacity-80"
                        title={idoc.modeNewSub}
                      >
                        {idoc.modeNewSub}
                      </div>
                    </button>
                  </div>
                </div>
              </div>

              {/* Extracted Metadata Editor */}
              <section className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                      {idoc.metaEditorTitle}
                    </h3>
                    <p className="text-[11px] text-slate-500">{idoc.metaEditorSub}</p>
                  </div>
                  {applyMode !== 'new_project' && (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyMetadataToActive}
                        onChange={(e) => setApplyMetadataToActive(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                      />
                      {idoc.applyMetaCheckbox}
                    </label>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {applyMode === 'new_project' && (
                    <>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-700">
                          {idoc.projNameLabel}
                        </label>
                        <input
                          type="text"
                          value={editableMeta.name || ''}
                          onChange={(e) =>
                            setEditableMeta((p) => ({ ...p, name: e.target.value }))
                          }
                          placeholder={idoc.metaNamePlaceholder}
                          className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-700">
                          {idoc.projCodeLabel}
                        </label>
                        <input
                          type="text"
                          value={editableMeta.code || ''}
                          onChange={(e) =>
                            setEditableMeta((p) => ({ ...p, code: e.target.value }))
                          }
                          className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-700">
                          {idoc.projSectorLabel}
                        </label>
                        <select
                          value={sector}
                          onChange={(e) => setSector(e.target.value as ProjectSector)}
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                        >
                          {sectorEntries.map(([sectorId, opt]) => (
                            <option key={sectorId} value={sectorId}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-700">
                          {idoc.taxLabel}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={30}
                          step={0.5}
                          value={editableMeta.taxPercent ?? 11}
                          onChange={(e) =>
                            setEditableMeta((p) => ({
                              ...p,
                              taxPercent: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.clientLabel}
                    </label>
                    <input
                      type="text"
                      value={editableMeta.client || ''}
                      onChange={(e) =>
                        setEditableMeta((p) => ({ ...p, client: e.target.value }))
                      }
                      placeholder={idoc.metaClientPlaceholder}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.locationLabel}
                    </label>
                    <input
                      type="text"
                      value={editableMeta.location || ''}
                      onChange={(e) =>
                        setEditableMeta((p) => ({ ...p, location: e.target.value }))
                      }
                      placeholder={idoc.metaLocationPlaceholder}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.picProjLabel}
                    </label>
                    <input
                      type="text"
                      value={editableMeta.projectPicName || ''}
                      onChange={(e) =>
                        setEditableMeta((p) => ({ ...p, projectPicName: e.target.value }))
                      }
                      placeholder={idoc.metaPicProjPlaceholder}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.picFieldLabel}
                    </label>
                    <input
                      type="text"
                      value={editableMeta.fieldPicName || ''}
                      onChange={(e) =>
                        setEditableMeta((p) => ({ ...p, fieldPicName: e.target.value }))
                      }
                      placeholder={idoc.metaPicFieldPlaceholder}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.officePhoneLabel}
                    </label>
                    <input
                      type="text"
                      value={editableMeta.officePhone || ''}
                      onChange={(e) =>
                        setEditableMeta((p) => ({ ...p, officePhone: e.target.value }))
                      }
                      placeholder="(021) ..."
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.mobilePhoneLabel}
                    </label>
                    <input
                      type="text"
                      value={editableMeta.mobilePhone || ''}
                      onChange={(e) =>
                        setEditableMeta((p) => ({ ...p, mobilePhone: e.target.value }))
                      }
                      placeholder="08..."
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {idoc.officeAddressLabel}
                    </label>
                    <input
                      type="text"
                      value={editableMeta.officeAddress || ''}
                      onChange={(e) =>
                        setEditableMeta((p) => ({ ...p, officeAddress: e.target.value }))
                      }
                      placeholder={idoc.metaOfficeAddrPlaceholder}
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              </section>

              {/* Extracted WBS Divisions & Line Items Preview/Editor */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800">
                      {idoc.previewTitle(previewStats.divisionCount, previewStats.itemCount)}
                    </h3>
                    <p className="text-[11px] text-slate-500">{idoc.previewSubtitle}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-right font-mono text-xs tabular-nums">
                    <span className="text-slate-500">{idoc.convertedSubtotalLabel}: </span>
                    <span className="font-semibold text-slate-900 whitespace-nowrap">
                      {formatIDR(previewStats.subtotal, language)}
                    </span>
                  </div>
                </div>

                {editableDivisions.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                    {idoc.emptyDivisions}
                  </div>
                ) : (
                  editableDivisions.map((div, dIdx) => {
                    const divSubtotal = div.items.reduce(
                      (acc, it) => acc + (Number(it.volume) || 0) * (Number(it.unitPrice) || 0),
                      0,
                    );
                    return (
                      <div
                        key={`imp-div-${dIdx}`}
                        className="overflow-hidden rounded-lg border border-slate-200 bg-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                          <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[240px]">
                            <input
                              type="text"
                              value={div.code}
                              onChange={(e) =>
                                updateDivisionField(dIdx, { code: e.target.value })
                              }
                              className="w-24 rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={div.name}
                              onChange={(e) =>
                                updateDivisionField(dIdx, { name: e.target.value })
                              }
                              className="min-w-[220px] flex-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                            />
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                              {formatIDR(divSubtotal, language)}
                            </span>
                            <button
                              type="button"
                              onClick={() => addEmptyItem(dIdx)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Plus className="h-3 w-3" />
                              {idoc.addRowBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeDivision(dIdx)}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              title={idoc.deleteDivTitle}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto scroll-thin">
                          <table className="min-w-[860px] w-full border-collapse text-left text-xs text-slate-700">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                                <th className="w-20 px-3 py-2 text-left">{idoc.colCode}</th>
                                <th className="min-w-[240px] px-2 py-2 text-left">
                                  {idoc.colDescription}
                                </th>
                                <th className="w-28 px-2 py-2 text-left">{idoc.colCategory}</th>
                                <th className="w-20 px-2 py-2 text-left">{idoc.colUnit}</th>
                                <th className="w-24 px-2 py-2 text-right">{idoc.colVolume}</th>
                                <th className="w-36 px-2 py-2 text-right">{idoc.colUnitPrice}</th>
                                <th className="w-36 px-3 py-2 text-right">{idoc.colTotalPrice}</th>
                                <th className="w-10 px-2 py-2" />
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {div.items.map((it, iIdx) => {
                                const rowTotal =
                                  (Number(it.volume) || 0) * (Number(it.unitPrice) || 0);
                                return (
                                  <tr key={`imp-item-${dIdx}-${iIdx}`} className="hover:bg-slate-50/70">
                                    <td className="px-3 py-1.5">
                                      <input
                                        type="text"
                                        value={it.code}
                                        onChange={(e) =>
                                          updateItemField(dIdx, iIdx, { code: e.target.value })
                                        }
                                        className="w-full rounded border border-slate-200 px-1.5 py-1 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
                                      />
                                    </td>
                                    <td className="px-2 py-1.5">
                                      <input
                                        type="text"
                                        value={it.description}
                                        onChange={(e) =>
                                          updateItemField(dIdx, iIdx, {
                                            description: e.target.value,
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                      />
                                    </td>
                                    <td className="px-2 py-1.5">
                                      <select
                                        value={it.category}
                                        onChange={(e) =>
                                          updateItemField(dIdx, iIdx, {
                                            category: e.target.value as ResourceCategory,
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
                                      >
                                        {(Object.keys(t.domain.categories) as ResourceCategory[]).map(
                                          (cat) => (
                                            <option key={cat} value={cat}>
                                              {t.domain.categories[cat]}
                                            </option>
                                          ),
                                        )}
                                      </select>
                                    </td>
                                    <td className="px-2 py-1.5">
                                      <input
                                        type="text"
                                        value={it.unit}
                                        onChange={(e) =>
                                          updateItemField(dIdx, iIdx, { unit: e.target.value })
                                        }
                                        className="w-full rounded border border-slate-200 px-1.5 py-1 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
                                      />
                                    </td>
                                    <td className="px-2 py-1.5">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        value={it.volume}
                                        onChange={(e) =>
                                          updateItemField(dIdx, iIdx, {
                                            volume: Number(e.target.value) || 0,
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 px-1.5 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                                      />
                                    </td>
                                    <td className="px-2 py-1.5">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        value={it.unitPrice}
                                        onChange={(e) =>
                                          updateItemField(dIdx, iIdx, {
                                            unitPrice: Number(e.target.value) || 0,
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                                      />
                                    </td>
                                    <td className="px-3 py-1.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                      {formatIDR(rowTotal, language)}
                                    </td>
                                    <td className="px-2 py-1.5 text-center">
                                      <button
                                        type="button"
                                        onClick={() => removeItem(dIdx, iIdx)}
                                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                        title={idoc.deleteRowTitle}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            {parsedResult ? (
              <>
                {idoc.footerTotalLabel(editableMeta.taxPercent ?? 11)}{' '}
                <span className="font-semibold text-slate-900 whitespace-nowrap">
                  {formatIDR(previewStats.grandTotal, language)}
                </span>
              </>
            ) : (
              idoc.footerUploadHint
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={!parsedResult || previewStats.itemCount === 0 || applying}
              onClick={handleApplyToSystem}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {applying
                ? idoc.savingTemplateBtn
                : applyMode === 'new_project'
                  ? idoc.btnNewProj
                  : applyMode === 'replace_active'
                    ? idoc.btnReplaceActive
                    : idoc.btnAppendActive}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
