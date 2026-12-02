import {
  AlertCircle,
  FileCode2,
  FileImage,
  FileText,
  Paperclip,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  DualControlRequest,
  DualControlSupportingDocument,
  InitialCapitalEntry,
  LoanLedgerFacility,
  PipelineAttachment,
  PipelineDeal,
  ProjectDocument,
  RabProject,
  UnitPriceItem,
} from '../types/rab.ts';
import { formatIDR } from '../utils/calculations.ts';

interface DualControlDocPreviewModalProps {
  request: DualControlRequest;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
}

type PreviewKind = 'image' | 'pdf' | 'text' | 'unsupported';

function detectPreviewKind(mimeType: string, fileName: string): PreviewKind {
  const mime = (mimeType || '').toLowerCase();
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)
  ) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    ['txt', 'csv', 'json', 'md', 'log'].includes(ext)
  ) {
    return 'text';
  }
  return 'unsupported';
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractFallbackDocs(req: DualControlRequest): DualControlSupportingDocument[] {
  if (Array.isArray(req.supportingDocuments) && req.supportingDocuments.length > 0) {
    return req.supportingDocuments;
  }
  const fallback: DualControlSupportingDocument[] = [];
  const seen = new Set<string>();

  if (req.module === 'accounting_expense') {
    for (const src of [req.afterPayload, req.beforeSnapshot]) {
      const exp = src as Partial<CompanyExpenseEntry> | undefined;
      if (exp?.proofFile?.storedFileName && !seen.has(exp.proofFile.storedFileName)) {
        seen.add(exp.proofFile.storedFileName);
        fallback.push({
          id: `proof-${exp.proofFile.storedFileName}`,
          title: exp.proofNote || exp.proofFile.fileName,
          fileName: exp.proofFile.fileName,
          mimeType: exp.proofFile.mimeType || 'application/octet-stream',
          sizeBytes: exp.proofFile.sizeBytes,
          category: 'bukti_pengeluaran',
          uploadedAt: exp.proofFile.uploadedAt,
          uploadedBy: req.makerFullName || req.makerUsername,
          notes: exp.proofNote,
          previewUrl: `/api/accounting/proofs/${encodeURIComponent(exp.proofFile.storedFileName)}?inline=1`,
        });
      }
    }
  } else if (req.module === 'rab_project') {
    for (const src of [req.afterPayload, req.beforeSnapshot]) {
      const proj = src as Partial<RabProject> | undefined;
      const projectId = req.targetId || proj?.id;
      if (!projectId || !Array.isArray(proj?.documents)) continue;
      for (const doc of proj.documents as ProjectDocument[]) {
        if (!doc?.id || seen.has(doc.id)) continue;
        seen.add(doc.id);
        fallback.push({
          id: doc.id,
          title: doc.title || doc.fileName,
          fileName: doc.fileName,
          mimeType: doc.mimeType || 'application/octet-stream',
          sizeBytes: doc.sizeBytes,
          category: doc.category,
          uploadedAt: doc.uploadedAt,
          uploadedBy: doc.uploadedByName || doc.uploadedByUsername,
          notes: doc.notes,
          previewUrl: `/api/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(doc.id)}/download?inline=1`,
        });
      }
    }
  } else if (req.module === 'pipeline_won') {
    const dealSnap = req.beforeSnapshot as Partial<PipelineDeal> | undefined;
    const afterObj = (req.afterPayload || {}) as {
      dealId?: string;
      spkAttachment?: PipelineAttachment;
      conversionNote?: string;
    };
    const dealId = afterObj.dealId || req.targetId || dealSnap?.id;
    if (dealId && afterObj.spkAttachment?.storedFileName) {
      const spk = afterObj.spkAttachment;
      seen.add(spk.storedFileName);
      fallback.push({
        id: spk.id || `spk-${spk.storedFileName}`,
        title: `SPK / Kontrak — ${spk.fileName}`,
        fileName: spk.fileName,
        mimeType: spk.mimeType || 'application/octet-stream',
        sizeBytes: spk.sizeBytes,
        category: 'spk_kontrak',
        uploadedAt: spk.uploadedAt,
        uploadedBy: spk.uploadedByName || req.makerFullName || req.makerUsername,
        notes: afterObj.conversionNote || spk.notes,
        previewUrl: `/api/pipeline/${encodeURIComponent(dealId)}/attachments/${encodeURIComponent(spk.storedFileName)}?inline=1`,
      });
    }
    if (dealId && Array.isArray(dealSnap?.torAttachments)) {
      for (const tor of dealSnap.torAttachments) {
        if (!tor?.storedFileName || seen.has(tor.storedFileName)) continue;
        seen.add(tor.storedFileName);
        fallback.push({
          id: tor.id || `tor-${tor.storedFileName}`,
          title: `TOR / Tender — ${tor.fileName}`,
          fileName: tor.fileName,
          mimeType: tor.mimeType || 'application/octet-stream',
          sizeBytes: tor.sizeBytes,
          category: 'tor_tender',
          uploadedAt: tor.uploadedAt,
          uploadedBy: tor.uploadedByName || req.makerFullName || req.makerUsername,
          notes: tor.notes,
          previewUrl: `/api/pipeline/${encodeURIComponent(dealId)}/attachments/${encodeURIComponent(tor.storedFileName)}?inline=1`,
        });
      }
    }
  }
  return fallback;
}

export function DualControlDocPreviewModal({
  request,
  apiFetch,
  onClose,
}: DualControlDocPreviewModalProps) {
  const { t, language, intlLocale } = useLanguage();
  const dp = t.pendingQueueWidget.docPreview;
  const MODULE_LABELS = t.dualControl.modules;
  const ACTION_LABELS = t.dualControl.actions;

  const docs = useMemo(() => extractFallbackDocs(request), [request]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(docs[0]?.id ?? null);
  const [loadingBlob, setLoadingBlob] = useState(false);
  const [blobError, setBlobError] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDocId(docs[0]?.id ?? null);
  }, [docs]);

  const activeDoc = useMemo(
    () => docs.find((d) => d.id === selectedDocId) ?? docs[0] ?? null,
    [docs, selectedDocId],
  );

  const previewKind = useMemo(
    () => (activeDoc ? detectPreviewKind(activeDoc.mimeType, activeDoc.fileName) : 'unsupported'),
    [activeDoc],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    let localUrl: string | null = null;

    setBlobError(null);
    setObjectUrl(null);
    setTextContent(null);

    if (!activeDoc || previewKind === 'unsupported') {
      setLoadingBlob(false);
      return;
    }

    setLoadingBlob(true);
    void (async () => {
      try {
        const res = await apiFetch(activeDoc.previewUrl);
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(errBody?.error || dp.previewLoadError);
        }
        const blob = await res.blob();
        if (cancelled) return;
        if (previewKind === 'text') {
          const txt = await blob.text();
          if (!cancelled) {
            setTextContent(txt);
          }
        } else {
          const typedBlob =
            activeDoc.mimeType && blob.type !== activeDoc.mimeType
              ? new Blob([blob], { type: activeDoc.mimeType })
              : blob;
          localUrl = URL.createObjectURL(typedBlob);
          if (!cancelled) {
            setObjectUrl(localUrl);
          } else {
            URL.revokeObjectURL(localUrl);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setBlobError(err instanceof Error ? err.message : dp.previewLoadError);
        }
      } finally {
        if (!cancelled) {
          setLoadingBlob(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (localUrl) {
        URL.revokeObjectURL(localUrl);
      }
    };
  }, [activeDoc, previewKind, apiFetch, dp.previewLoadError]);

  const metadataRows = useMemo(() => {
    const rows: { label: string; value: string }[] = [];
    const payload = (request.afterPayload || request.beforeSnapshot || {}) as Record<string, unknown>;

    if (request.module === 'accounting_expense') {
      const exp = payload as Partial<CompanyExpenseEntry>;
      if (exp.receiptNo) rows.push({ label: dp.receiptRefLabel, value: exp.receiptNo });
      if (typeof exp.realizedAmount === 'number') {
        rows.push({ label: dp.amountLabel, value: formatIDR(exp.realizedAmount, language) });
      }
      if (exp.vendorName) rows.push({ label: dp.vendorRefLabel, value: exp.vendorName });
      if (exp.paymentMethod) rows.push({ label: dp.paymentMethodLabel, value: exp.paymentMethod });
      if (exp.proofNote) rows.push({ label: dp.proofNoteLabel, value: exp.proofNote });
    } else if (request.module === 'accounting_income') {
      const inc = payload as Partial<CompanyIncomeEntry>;
      if (inc.transactionNo) rows.push({ label: dp.receiptRefLabel, value: inc.transactionNo });
      if (typeof inc.realizedAmount === 'number') {
        rows.push({ label: dp.amountLabel, value: formatIDR(inc.realizedAmount, language) });
      }
      if (inc.source) rows.push({ label: dp.vendorRefLabel, value: inc.source });
    } else if (request.module === 'accounting_capital') {
      const cap = payload as Partial<InitialCapitalEntry>;
      if (cap.referenceNo) rows.push({ label: dp.receiptRefLabel, value: cap.referenceNo });
      if (typeof cap.amount === 'number') {
        rows.push({ label: dp.amountLabel, value: formatIDR(cap.amount, language) });
      }
      if (cap.contributorName) rows.push({ label: dp.vendorRefLabel, value: cap.contributorName });
    } else if (request.module === 'rab_project') {
      const proj = (request.actionType === 'delete'
        ? request.beforeSnapshot
        : request.afterPayload) as Partial<RabProject> | undefined;
      if (proj?.client || proj?.location) {
        rows.push({
          label: dp.clientLocationLabel,
          value: [proj.client, proj.location].filter(Boolean).join(' · '),
        });
      }
    } else if (request.module === 'unit_price') {
      const up = payload as Partial<UnitPriceItem>;
      if (up.vendorName || up.supplier) {
        rows.push({ label: dp.vendorRefLabel, value: up.vendorName || up.supplier || '-' });
      }
      if (typeof up.basePrice === 'number') {
        rows.push({ label: dp.amountLabel, value: formatIDR(up.basePrice, language) });
      }
    } else if (request.module === 'loan_ledger') {
      const loan = payload as Partial<LoanLedgerFacility>;
      if (loan.agreement_no) rows.push({ label: dp.receiptRefLabel, value: loan.agreement_no });
      if (loan.bank_name) rows.push({ label: dp.vendorRefLabel, value: loan.bank_name });
      if (typeof loan.plafond === 'number') {
        rows.push({ label: dp.amountLabel, value: formatIDR(loan.plafond, language) });
      }
    } else if (request.module === 'pipeline_won') {
      const deal = (request.beforeSnapshot || {}) as Partial<PipelineDeal>;
      const afterObj = (request.afterPayload || {}) as { conversionNote?: string };
      if (deal.prospectCode) {
        rows.push({ label: dp.prospectCodeLabel, value: deal.prospectCode });
      }
      if (deal.clientName || deal.location) {
        rows.push({
          label: dp.clientLocationLabel,
          value: [deal.clientName, deal.location].filter(Boolean).join(' · '),
        });
      }
      if (typeof deal.estimatedValue === 'number') {
        rows.push({ label: dp.amountLabel, value: formatIDR(deal.estimatedValue, language) });
      }
      if (afterObj.conversionNote) {
        rows.push({ label: dp.proofNoteLabel, value: afterObj.conversionNote });
      }
    }

    return rows;
  }, [request, dp, language]);

  const formatTimestamp = (iso?: string) => {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(intlLocale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={dp.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-blue-700">
              <Paperclip className="h-3.5 w-3.5 shrink-0" />
              <span>{dp.title}</span>
              <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-700">
                {dp.subtitle(MODULE_LABELS[request.module], ACTION_LABELS[request.actionType])}
              </span>
            </div>
            <h3 className="mt-1 truncate text-sm font-semibold text-slate-900" title={request.targetLabel}>
              {request.targetLabel}
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {dp.makerLabel}: <span className="font-medium text-slate-700">{request.makerFullName}</span>{' '}
              <span className="font-mono">(@{request.makerUsername})</span> ·{' '}
              {formatTimestamp(request.createdAt)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={dp.closeBtn}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 scroll-thin">
          {/* Attachment Viewer Section */}
          {docs.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800">
                  {dp.attachmentsHeader(docs.length)}
                </div>
                {activeDoc && (
                  <div className="text-[11px] font-mono text-slate-500">
                    {activeDoc.fileName}
                    {activeDoc.sizeBytes ? ` · ${formatFileSize(activeDoc.sizeBytes)}` : ''}
                  </div>
                )}
              </div>

              {docs.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {docs.map((doc) => {
                    const isActive = doc.id === activeDoc?.id;
                    const kind = detectPreviewKind(doc.mimeType, doc.fileName);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => setSelectedDocId(doc.id)}
                        className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          isActive
                            ? 'border-blue-600 bg-blue-50 text-blue-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {kind === 'image' ? (
                          <FileImage className="h-3.5 w-3.5 shrink-0" />
                        ) : kind === 'text' ? (
                          <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="max-w-[200px] truncate">{doc.title || doc.fileName}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeDoc && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  {loadingBlob ? (
                    <div className="flex h-48 items-center justify-center text-xs text-slate-600">
                      <span className="animate-pulse">{dp.loadingPreview}</span>
                    </div>
                  ) : blobError ? (
                    <div className="flex items-start gap-2.5 rounded-md border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="font-semibold">{dp.previewLoadError}</div>
                        <div className="mt-0.5 text-[11px]">{blobError}</div>
                      </div>
                    </div>
                  ) : previewKind === 'image' && objectUrl ? (
                    <div className="flex justify-center overflow-hidden rounded-md bg-white p-2 border border-slate-200">
                      <img
                        src={objectUrl}
                        alt={activeDoc.fileName}
                        className="max-h-[54vh] w-auto rounded object-contain"
                      />
                    </div>
                  ) : previewKind === 'pdf' && objectUrl ? (
                    <iframe
                      src={objectUrl}
                      title={activeDoc.fileName}
                      className="h-[56vh] w-full rounded-md border border-slate-200 bg-white"
                    />
                  ) : previewKind === 'text' && textContent !== null ? (
                    <pre className="max-h-[50vh] overflow-auto rounded-md border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                      {textContent}
                    </pre>
                  ) : (
                    <div className="rounded-md border border-slate-200 bg-white p-5 text-center">
                      <FileText className="mx-auto h-7 w-7 text-slate-400" />
                      <p className="mt-2 text-xs font-semibold text-slate-800">
                        {dp.unsupportedFormatTitle}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {dp.unsupportedFormatDesc(activeDoc.mimeType)}
                      </p>
                    </div>
                  )}

                  {/* Active File Metadata */}
                  <div className="mt-3 grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-white px-3 py-2.5 text-[11px] sm:grid-cols-3">
                    <div>
                      <span className="text-slate-500">{dp.categoryLabel}: </span>
                      <span className="font-medium text-slate-800">
                        {activeDoc.category || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{dp.uploadedByLabel}: </span>
                      <span className="font-medium text-slate-800">
                        {activeDoc.uploadedBy || request.makerFullName}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">{dp.notesLabel}: </span>
                      <span className="font-medium text-slate-800">
                        {activeDoc.notes || '-'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3.5 text-xs">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <div className="font-semibold text-slate-800">{dp.noAttachmentTitle}</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                  {dp.noAttachmentDesc}
                </p>
              </div>
            </div>
          )}

          {/* Structured Payload Details */}
          {metadataRows.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800">{dp.payloadDetailsTitle}</div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {metadataRows.map((row) => (
                  <div
                    key={row.label}
                    className="rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                      {row.label}
                    </div>
                    <div className="mt-0.5 break-words font-semibold text-slate-900">
                      {row.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Changes Summary Table */}
          {request.changesSummary.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800">{dp.changesSummaryTitle}</div>
              <div className="overflow-x-auto scroll-thin rounded-md border border-slate-200">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs text-slate-700">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[140px] px-3 py-2">{dp.fieldCol}</th>
                      <th className="min-w-[180px] px-3 py-2">{dp.beforeCol}</th>
                      <th className="min-w-[180px] px-3 py-2">{dp.afterCol}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {request.changesSummary.map((ch, idx) => (
                      <tr key={`${request.id}-pv-${idx}`}>
                        <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                          {ch.field}
                        </td>
                        <td className="max-w-[240px] break-words px-3 py-2 font-mono text-[11px] text-slate-500">
                          {ch.before || '—'}
                        </td>
                        <td className="max-w-[240px] break-words px-3 py-2 font-mono text-[11px] font-semibold text-slate-900">
                          {ch.after || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {dp.closeBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
