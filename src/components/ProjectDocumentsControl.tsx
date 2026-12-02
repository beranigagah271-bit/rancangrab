import {
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileText,
  IdCard,
  Lock,
  MapPin,
  Paperclip,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UploadCloud,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  AuthUser,
  DocumentCategory,
  DocumentSecurityStatus,
  ProjectDocument,
  RabProject,
} from '../types/rab.ts';
import { formatBytes, formatIDR } from '../utils/calculations.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';

interface ProjectDocumentsControlProps {
  project: RabProject;
  currentUser: AuthUser;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onProjectUpdated: (updated: RabProject) => void;
  defaultDivisionId?: string;
  defaultCategory?: DocumentCategory;
  financialMode?: boolean;
  headingOverride?: string;
  onClose?: () => void;
}

const ACCEPTED_EXTENSIONS =
  '.pdf,.xlsx,.xls,.csv,.doc,.docx,.dwg,.dxf,.png,.jpg,.jpeg,.webp,.zip,.txt';

function readFileAsBase64(file: File, readErrorMsg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(readErrorMsg));
    reader.readAsDataURL(file);
  });
}

export function ProjectDocumentsControl({
  project,
  currentUser,
  apiFetch,
  onProjectUpdated,
  defaultDivisionId,
  defaultCategory,
  financialMode = false,
  headingOverride,
  onClose,
}: ProjectDocumentsControlProps) {
  const { t, language, intlLocale } = useLanguage();
  const d = t.projectManagement.documents;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docs = project.documents || [];

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>(defaultCategory || 'rab_softcopy');
  const [divisionId, setDivisionId] = useState<string>(defaultDivisionId || '');
  const [version, setVersion] = useState('v1.0');
  const [creditTime, setCreditTime] = useState('');
  const [creditLocation, setCreditLocation] = useState('');
  const [creditAmount, setCreditAmount] = useState('');
  const [identityHolderName, setIdentityHolderName] = useState('');
  const [identityHolderRole, setIdentityHolderRole] = useState('Penanggung Jawab Project');
  const [notes, setNotes] = useState('');
  const [autoVerify, setAutoVerify] = useState(false);

  const showFinancialFields =
    financialMode ||
    category === 'bukti_pengkreditan' ||
    category === 'persetujuan_anggaran';
  const showIdentityFields = category === 'dokumen_identitas';

  const [uploading, setUploading] = useState(false);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<'all' | DocumentCategory>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | DocumentSecurityStatus>('all');
  const [filterDivision, setFilterDivision] = useState<string>(defaultDivisionId || 'all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const canUploadDocs =
    currentUser.role === 'Administrator' || currentUser.role === 'Project Manager';
  const canControlSecurity =
    currentUser.role === 'Estimator' || currentUser.role === 'Administrator';
  const canDeleteDocs = currentUser.role === 'Administrator';

  const stats = useMemo(() => {
    const scoped =
      filterDivision === 'all'
        ? docs
        : filterDivision === 'general'
          ? docs.filter((d) => !d.divisionId)
          : docs.filter((d) => d.divisionId === filterDivision);
    const total = scoped.length;
    const verified = scoped.filter((d) => d.securityStatus === 'verified_compiled').length;
    const locked = scoped.filter((d) => d.securityStatus === 'locked').length;
    const draft = scoped.filter((d) => d.securityStatus === 'draft').length;
    return { total, verified, locked, draft, compiledOrLocked: verified + locked };
  }, [docs, filterDivision]);

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => {
      if (filterCategory !== 'all' && d.category !== filterCategory) return false;
      if (filterStatus !== 'all' && d.securityStatus !== filterStatus) return false;
      if (filterDivision === 'general' && d.divisionId) return false;
      if (filterDivision !== 'all' && filterDivision !== 'general' && d.divisionId !== filterDivision) {
        return false;
      }
      return true;
    });
  }, [docs, filterCategory, filterStatus, filterDivision]);

  const handleFilePicked = (file: File | null) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg(d.errFileSize);
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      const base = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      setTitle(base);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!selectedFile) {
      setErrorMsg(d.errPickFile);
      return;
    }

    setUploading(true);
    try {
      const parsedAmount = creditAmount.trim() ? Number(creditAmount) : undefined;
      const base64Content = await readFileAsBase64(selectedFile, d.errReadFile);
      const res = await apiFetch(`/api/projects/${project.id}/documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || selectedFile.name,
          category,
          divisionId: divisionId || undefined,
          version: version.trim() || 'v1.0',
          creditTime: creditTime.trim() || undefined,
          creditLocation: creditLocation.trim() || undefined,
          creditAmount:
            parsedAmount !== undefined && Number.isFinite(parsedAmount) && parsedAmount > 0
              ? parsedAmount
              : undefined,
          identityHolderName: showIdentityFields ? identityHolderName.trim() || undefined : undefined,
          identityHolderRole: showIdentityFields ? identityHolderRole.trim() || undefined : undefined,
          notes: notes.trim() || undefined,
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'application/octet-stream',
          base64Content,
          autoVerify: canControlSecurity && autoVerify,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        project?: RabProject;
        document?: ProjectDocument;
        error?: string;
      } | null;
      if (!res.ok || !body?.project) {
        throw new Error(body?.error || d.errUpload);
      }
      onProjectUpdated(body.project);
      setSelectedFile(null);
      setTitle('');
      setCreditTime('');
      setCreditLocation('');
      setCreditAmount('');
      setIdentityHolderName('');
      setNotes('');
      setAutoVerify(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setSuccessMsg(
        d.msgUploadSuccess(
          body.document?.fileName || selectedFile.name,
          body.document?.sha256.slice(0, 12) || '',
        ),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : d.errUpload);
    } finally {
      setUploading(false);
    }
  };

  const handleChangeControlStatus = async (
    doc: ProjectDocument,
    nextStatus: DocumentSecurityStatus,
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyDocId(doc.id);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/documents/${doc.id}/control`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ securityStatus: nextStatus }),
      });
      const body = (await res.json().catch(() => null)) as {
        project?: RabProject;
        error?: string;
      } | null;
      if (!res.ok || !body?.project) {
        throw new Error(body?.error || d.errControlStatus);
      }
      onProjectUpdated(body.project);
      setSuccessMsg(
        nextStatus === 'locked'
          ? d.msgLocked(doc.title)
          : nextStatus === 'verified_compiled'
            ? d.msgVerified(doc.title)
            : d.msgUnlocked(doc.title),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : d.errControlStatus);
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDownload = async (doc: ProjectDocument) => {
    setErrorMsg(null);
    setBusyDocId(doc.id);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/documents/${doc.id}/download`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || d.errDownload);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : d.errDownload);
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDelete = async (doc: ProjectDocument) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyDocId(doc.id);
    try {
      const res = await apiFetch(`/api/projects/${project.id}/documents/${doc.id}`, {
        method: 'DELETE',
      });
      const body = (await res.json().catch(() => null)) as {
        project?: RabProject;
        error?: string;
      } | null;
      if (!res.ok || !body?.project) {
        throw new Error(body?.error || d.errDelete);
      }
      onProjectUpdated(body.project);
      setConfirmDeleteId(null);
      setSuccessMsg(d.msgDeleted(doc.title));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : d.errDelete);
    } finally {
      setBusyDocId(null);
    }
  };

  const roleLabelMap: Record<string, string> = {
    'Penanggung Jawab Project': d.idRoleOpts.picProject,
    'Penanggung Jawab Lapangan': d.idRoleOpts.picField,
    'Kantor / Perusahaan (NIB / NPWP)': d.idRoleOpts.companyEntity,
    'Tim Pelaksana Divisi': d.idRoleOpts.divTeam,
  };

  const statsBadgeStrip = (
    <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50 text-center text-xs sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      <div className="px-3 py-1.5">
        <div className="text-[10px] font-medium text-slate-500">{d.totalFiles}</div>
        <div className="font-mono font-semibold text-slate-900 tabular-nums">{stats.total}</div>
      </div>
      <div className="px-3 py-1.5">
        <div className="text-[10px] font-medium text-slate-500">{d.compiled}</div>
        <div className="font-mono font-semibold text-emerald-700 tabular-nums">
          {stats.verified}
        </div>
      </div>
      <div className="px-3 py-1.5">
        <div className="text-[10px] font-medium text-slate-500">{d.secureLock}</div>
        <div className="font-mono font-semibold text-blue-700 tabular-nums">{stats.locked}</div>
      </div>
    </div>
  );

  const sectionSubtitle = financialMode ? d.subtitleFinancial : d.subtitleGeneral;

  const contentBody = (
    <div className="p-4 sm:p-5 space-y-5">
        {/* Upload Softcopy Form (Administrator & Project Manager; Estimator inquiry & Verify/Lock only) */}
        {canUploadDocs ? (
        <form
          onSubmit={handleUpload}
          className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">
              {d.uploadFormTitle}
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              PDF · XLSX/CSV · DOCX · DWG/DXF · PNG/JPG · ZIP
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-4">
              <label htmlFor="doc-file-input" className="mb-1 block text-xs font-medium text-slate-700">
                {d.fileLabel}
              </label>
              <input
                ref={fileInputRef}
                id="doc-file-input"
                type="file"
                accept={ACCEPTED_EXTENSIONS}
                onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                className="block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 file:mr-2.5 file:rounded file:border-0 file:bg-slate-900 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-white hover:file:bg-slate-800"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="doc-title-input" className="mb-1 block text-xs font-medium text-slate-700">
                {d.docTitleLabel}
              </label>
              <input
                id="doc-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={d.docTitlePlaceholder}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="md:col-span-3">
              <label htmlFor="doc-cat-select" className="mb-1.5 block text-xs font-medium text-slate-700">
                {d.docCategoryLabel}
              </label>
              <select
                id="doc-cat-select"
                value={category}
                onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {Object.entries(t.domain.docCategories).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="doc-ver-input" className="mb-1.5 block text-xs font-medium text-slate-700">
                {d.versionLabel}
              </label>
              <input
                id="doc-ver-input"
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="v1.0"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label htmlFor="doc-div-select" className="mb-1.5 block text-xs font-medium text-slate-700">
                {d.wbsDivLabel}
              </label>
              <select
                id="doc-div-select"
                value={divisionId}
                onChange={(e) => setDivisionId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="">{d.allDivsOpt}</option>
                {project.divisions.map((div) => (
                  <option key={div.id} value={div.id}>
                    {div.code} — {div.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-7 flex flex-col justify-end">
              <label htmlFor="doc-note-input" className="mb-1 block text-xs font-medium text-slate-700">
                {d.refNotesLabel}
              </label>
              <input
                id="doc-note-input"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  showFinancialFields
                    ? d.refNotesFinancialPlaceholder
                    : d.refNotesGeneralPlaceholder
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {showIdentityFields && (
            <div className="grid grid-cols-1 gap-3 rounded-md border border-blue-200 bg-white p-3 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="doc-id-holder" className="text-xs font-medium text-slate-700">
                    {d.idHolderLabel}
                  </label>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {(() => {
                      const activeDiv = divisionId
                        ? project.divisions.find((div) => div.id === divisionId)
                        : undefined;
                      const picProj = activeDiv?.projectPicName || project.projectPicName;
                      const picField = activeDiv?.fieldPicName || project.fieldPicName;
                      return (
                        <>
                          {picProj && (
                            <button
                              type="button"
                              onClick={() => {
                                setIdentityHolderName(picProj);
                                setIdentityHolderRole('Penanggung Jawab Project');
                              }}
                              className="font-medium text-blue-700 hover:underline"
                            >
                              {d.fillPicProjBtn}
                            </button>
                          )}
                          {picField && (
                            <button
                              type="button"
                              onClick={() => {
                                setIdentityHolderName(picField);
                                setIdentityHolderRole('Penanggung Jawab Lapangan');
                              }}
                              className="font-medium text-blue-700 hover:underline"
                            >
                              {d.fillPicFieldBtn}
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
                <input
                  id="doc-id-holder"
                  type="text"
                  value={identityHolderName}
                  onChange={(e) => setIdentityHolderName(e.target.value)}
                  placeholder={d.idHolderPlaceholder}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-6">
                <label htmlFor="doc-id-role" className="mb-1 block text-xs font-medium text-slate-700">
                  {d.idRoleLabel}
                </label>
                <select
                  id="doc-id-role"
                  value={identityHolderRole}
                  onChange={(e) => setIdentityHolderRole(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="Penanggung Jawab Project">{d.idRoleOpts.picProject}</option>
                  <option value="Penanggung Jawab Lapangan">{d.idRoleOpts.picField}</option>
                  <option value="Kantor / Perusahaan (NIB / NPWP)">{d.idRoleOpts.companyEntity}</option>
                  <option value="Tim Pelaksana Divisi">{d.idRoleOpts.divTeam}</option>
                </select>
              </div>
            </div>
          )}

          {showFinancialFields && (
            <div className="grid grid-cols-1 gap-3 rounded-md border border-blue-200 bg-white p-3 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="doc-credit-time" className="text-xs font-medium text-slate-700">
                    {d.creditTimeLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      const offsetMs = now.getTimezoneOffset() * 60000;
                      setCreditTime(new Date(now.getTime() - offsetMs).toISOString().slice(0, 16));
                    }}
                    className="text-[11px] font-medium text-blue-700 hover:underline"
                  >
                    {d.nowBtn}
                  </button>
                </div>
                <input
                  id="doc-credit-time"
                  type="datetime-local"
                  value={creditTime}
                  onChange={(e) => setCreditTime(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="doc-credit-loc" className="mb-1 block text-xs font-medium text-slate-700">
                  {d.creditLocLabel}
                </label>
                <input
                  id="doc-credit-loc"
                  type="text"
                  value={creditLocation}
                  onChange={(e) => setCreditLocation(e.target.value)}
                  placeholder={d.creditLocPlaceholder}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="doc-credit-amount" className="mb-1 block text-xs font-medium text-slate-700">
                  {d.creditAmountLabel}
                </label>
                <input
                  id="doc-credit-amount"
                  type="number"
                  min={0}
                  step={100000}
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  placeholder={d.creditAmountPlaceholder}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {canControlSecurity && (
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoVerify}
                    onChange={(e) => setAutoVerify(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  {d.autoVerifyCheckbox}
                </label>
              )}

              <button
                type="submit"
                disabled={uploading || !selectedFile}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                {uploading ? d.uploadingBtn : d.attachSoftcopyBtn}
              </button>
            </div>
          </div>

          {selectedFile && (
            <div className="text-[11px] text-slate-600 font-mono tabular-nums">
              {d.fileReadyLabel} <span className="font-semibold">{selectedFile.name}</span> (
              {formatBytes(selectedFile.size)})
            </div>
          )}
        </form>
        ) : (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            {d.estimatorInquiryBanner}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-medium text-slate-700">
            {d.listTitle(filteredDocs.length, docs.length)}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label={d.filterDivAria}
              value={filterDivision}
              onChange={(e) => setFilterDivision(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{d.allDivisionsFilter}</option>
              <option value="general">{d.generalDocsFilter}</option>
              {project.divisions.map((div) => (
                <option key={div.id} value={div.id}>
                  {div.code} — {div.name}
                </option>
              ))}
            </select>
            <select
              aria-label={d.filterCatAria}
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value as 'all' | DocumentCategory)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{d.allCategoriesFilter}</option>
              {Object.entries(t.domain.docCategories).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={d.filterStatusAria}
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as 'all' | DocumentSecurityStatus)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{d.allStatusFilter}</option>
              <option value="draft">{d.statusDraftOpt}</option>
              <option value="verified_compiled">{d.statusVerifiedOpt}</option>
              <option value="locked">{d.statusLockedOpt}</option>
            </select>
          </div>
        </div>

        {/* Documents Table */}
        <div className="max-h-[380px] overflow-x-auto overflow-y-auto scroll-thin rounded-lg border border-slate-200">
          <table className="w-full min-w-[860px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[260px] py-3 pl-4 pr-3">{d.colDocAndFile}</th>
                <th className="min-w-[160px] px-3 py-3">{d.colCategory}</th>
                <th className="min-w-[175px] px-3 py-3">{d.colShaAndUploader}</th>
                <th className="min-w-[140px] px-3 py-3">{d.colControlStatus}</th>
                <th className="min-w-[165px] py-3 pl-3 pr-4 text-right">{d.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                    {d.emptyDocs}
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc) => {
                  const isBusy = busyDocId === doc.id;
                  const isLocked = doc.securityStatus === 'locked';
                  const isCompiled = doc.securityStatus === 'verified_compiled';

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pl-4 pr-3 max-w-sm">
                        <div className="flex items-start gap-2 min-w-0">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                          <div className="min-w-0 flex-1">
                            <div
                              title={`${doc.title} (${doc.version})`}
                              className="line-clamp-2 font-semibold leading-relaxed text-slate-900"
                            >
                              {doc.title}{' '}
                              <span className="font-mono text-[11px] font-normal text-slate-500">
                                ({doc.version})
                              </span>
                            </div>
                            <div
                              title={`${doc.fileName} · ${formatBytes(doc.sizeBytes)}`}
                              className="mt-0.5 truncate font-mono text-[11px] text-slate-600 tabular-nums"
                            >
                              {doc.fileName} · {formatBytes(doc.sizeBytes)}
                            </div>
                            {doc.notes && (
                              <div
                                title={doc.notes}
                                className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500"
                              >
                                {doc.notes}
                              </div>
                            )}
                            {(doc.identityHolderName || doc.identityHolderRole) && (
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-700">
                                <span className="inline-flex items-center gap-1 font-medium text-blue-800">
                                  <IdCard className="h-3 w-3" />
                                  {doc.identityHolderName || d.identityFallback}
                                </span>
                                {doc.identityHolderRole && (
                                  <span className="text-slate-500">
                                    · {roleLabelMap[doc.identityHolderRole] || doc.identityHolderRole}
                                  </span>
                                )}
                              </div>
                            )}
                            {(doc.creditTime || doc.creditLocation || doc.creditAmount !== undefined) && (
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                                {doc.creditTime && (
                                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                    <Clock className="h-3 w-3 text-blue-700" />
                                    {Number.isNaN(new Date(doc.creditTime).getTime())
                                      ? doc.creditTime
                                      : new Date(doc.creditTime).toLocaleString(intlLocale)}
                                  </span>
                                )}
                                {doc.creditLocation && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3 w-3 text-slate-500" />
                                    {doc.creditLocation}
                                  </span>
                                )}
                                {typeof doc.creditAmount === 'number' && doc.creditAmount > 0 && (
                                  <span className="font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                                    {formatIDR(doc.creditAmount, language)}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-slate-700 whitespace-nowrap max-w-[200px]">
                        <div>{t.domain.docCategories[doc.category]}</div>
                        {doc.divisionCode && (
                          <div
                            title={`${doc.divisionCode} — ${doc.divisionName}`}
                            className="mt-0.5 truncate font-mono text-[11px] font-medium text-blue-700"
                          >
                            {doc.divisionCode} — {doc.divisionName}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        <div
                          className="font-mono text-[11px] text-slate-700"
                          title={`SHA-256: ${doc.sha256}`}
                        >
                          SHA256: {doc.sha256.slice(0, 14)}...
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          {d.byUploaderPrefix} @{doc.uploadedByUsername} ·{' '}
                          {new Date(doc.uploadedAt).toLocaleDateString(intlLocale)}
                        </div>
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        {isLocked ? (
                          <div className="inline-flex items-center gap-1.5 font-semibold text-blue-800">
                            <Lock className="h-3.5 w-3.5" />
                            {d.statusSecureLocked}
                          </div>
                        ) : isCompiled ? (
                          <div className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {d.statusVerifiedCompiled}
                          </div>
                        ) : (
                          <div className="font-medium text-slate-600">{d.statusDraftSoftcopy}</div>
                        )}
                        {doc.verifiedByUsername && (
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {d.checkedByPrefix} @{doc.verifiedByUsername}
                          </div>
                        )}
                      </td>

                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDownload(doc)}
                            title={d.downloadTooltip}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3 w-3" />
                            {d.downloadBtn}
                          </button>

                          {canControlSecurity && doc.securityStatus === 'draft' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleChangeControlStatus(doc, 'verified_compiled')}
                              className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                            >
                              <FileCheck2 className="h-3 w-3" />
                              {d.verifyCompileBtn}
                            </button>
                          )}

                          {canControlSecurity && !isLocked && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleChangeControlStatus(doc, 'locked')}
                              className="inline-flex items-center gap-1 rounded border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-100"
                            >
                              <Lock className="h-3 w-3" />
                              {d.lockSecureBtn}
                            </button>
                          )}

                          {canControlSecurity && isLocked && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleChangeControlStatus(doc, 'verified_compiled')}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Unlock className="h-3 w-3" />
                              {d.unlockBtn}
                            </button>
                          )}

                          {canDeleteDocs &&
                            !isLocked &&
                            (confirmDeleteId === doc.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDelete(doc)}
                                  className="rounded bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-700"
                                >
                                  {t.common.delete}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                                >
                                  {t.common.cancel}
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(doc.id)}
                                aria-label={d.deleteAria(doc.title)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
  );

  if (onClose) {
    return (
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Paperclip className="h-4 w-4 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">
                {headingOverride || d.defaultHeading}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">{sectionSubtitle}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {statsBadgeStrip}
            <button
              type="button"
              onClick={onClose}
              aria-label={d.closePanelAria}
              className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {contentBody}
      </section>
    );
  }

  return (
    <CollapsibleSection
      title={headingOverride || d.defaultHeading}
      subtitle={sectionSubtitle}
      icon={<Paperclip className="h-4 w-4 text-blue-700" />}
      summaryText={d.summaryCount(stats.total, stats.compiledOrLocked)}
      defaultOpen={false}
      collapseInCompact={true}
      headerExtra={statsBadgeStrip}
    >
      {contentBody}
    </CollapsibleSection>
  );
}
