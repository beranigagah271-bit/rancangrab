import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Columns3,
  Download,
  Eye,
  FileCode2,
  FileImage,
  FileText,
  FolderKanban,
  Paperclip,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Table2,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  AhspRecipe,
  AuthUser,
  PipelineAttachment,
  PipelineDeal,
  PipelineStage,
  ProjectSector,
  RabProject,
  UnitPriceItem,
} from '../types/rab.ts';
import {
  PROJECT_SECTOR_OPTIONS,
  formatCompactIDR,
  formatIDR,
} from '../utils/calculations.ts';
import {
  PIPELINE_STAGES,
  type EnrichedPipelineDeal,
  enrichPipelineDeals,
} from '../utils/pipeline.ts';
import { getRolePermissions } from '../utils/rbac.ts';

interface PipelineViewProps {
  deals: PipelineDeal[];
  nextProspectCode: string;
  projects: RabProject[];
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  currentUser: AuthUser;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  initialSearchQuery?: string;
  searchSyncKey?: number;
  onCreateDeal: (payload: {
    prospectCode?: string;
    clientName: string;
    projectName: string;
    sector: ProjectSector;
    location?: string;
    estimatedValue: number;
    winProbability: number;
    targetClosingDate: string;
    picName: string;
    stage: Exclude<PipelineStage, 'won'>;
    lostReason?: string;
    notes?: string;
    torUpload?: { fileName: string; mimeType: string; base64Content: string; notes?: string };
  }) => Promise<PipelineDeal>;
  onUpdateDeal: (
    id: string,
    patch: Partial<PipelineDeal> & {
      historyNote?: string;
      torUpload?: { fileName: string; mimeType: string; base64Content: string; notes?: string };
    },
  ) => Promise<PipelineDeal>;
  onDeleteDeal: (id: string) => Promise<void>;
  onUploadAttachment: (
    id: string,
    upload: { fileName: string; mimeType: string; base64Content: string; notes?: string },
  ) => Promise<{ deal: PipelineDeal; attachment: PipelineAttachment }>;
  onCreateRabDraft: (id: string) => Promise<{ deal: PipelineDeal; project: RabProject }>;
  onConvertWon: (
    id: string,
    payload: {
      spkUpload: { fileName: string; mimeType: string; base64Content: string };
      contractStartDate?: string;
      contractEndDate?: string;
      conversionNote?: string;
    },
  ) => Promise<{ deal: PipelineDeal; message: string }>;
  onOpenRabProject: (projectId: string, isWonActive?: boolean) => void;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const EDITABLE_STAGES: Exclude<PipelineStage, 'won'>[] = [
  'lead',
  'survey_quotation',
  'negotiation',
  'lost',
];

const STAGE_PROBABILITY_DEFAULT: Record<Exclude<PipelineStage, 'won'>, number> = {
  lead: 25,
  survey_quotation: 50,
  negotiation: 75,
  lost: 0,
};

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

function readFileAsBase64(
  file: File,
  errSizeMsg: string,
  errReadMsg: string,
): Promise<{ fileName: string; mimeType: string; base64Content: string }> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return Promise.reject(new Error(errSizeMsg));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      if (!base64) {
        reject(new Error(errReadMsg));
        return;
      }
      resolve({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Content: base64,
      });
    };
    reader.onerror = () => reject(new Error(errReadMsg));
    reader.readAsDataURL(file);
  });
}

function getDefaultClosingDate(): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + 30);
  return dt.toISOString().slice(0, 10);
}

const STAGE_DOT_COLORS: Record<PipelineStage, string> = {
  lead: 'text-slate-600',
  survey_quotation: 'text-blue-700',
  negotiation: 'text-amber-700',
  won: 'text-emerald-700',
  lost: 'text-rose-700',
};

const STAGE_SURFACE_BORDER: Record<PipelineStage, string> = {
  lead: 'border-slate-200',
  survey_quotation: 'border-blue-200',
  negotiation: 'border-amber-200',
  won: 'border-emerald-200',
  lost: 'border-rose-200',
};

export const PipelineView = memo(function PipelineView({
  deals,
  nextProspectCode,
  projects,
  unitPrices,
  ahspRecipes,
  currentUser,
  apiFetch,
  initialSearchQuery = '',
  searchSyncKey = 0,
  onCreateDeal,
  onUpdateDeal,
  onDeleteDeal,
  onUploadAttachment,
  onCreateRabDraft,
  onConvertWon,
  onOpenRabProject,
}: PipelineViewProps) {
  const { t, language, intlLocale } = useLanguage();
  const nav = useOptionalNavigation();
  const pTxt = t.pipeline;
  const perms = useMemo(() => getRolePermissions(currentUser.role), [currentUser.role]);
  const canManage = perms.canManagePipeline;

  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [stageFilter, setStageFilter] = useState<'all' | PipelineStage>('all');
  const [sectorFilter, setSectorFilter] = useState<'all' | ProjectSector>('all');
  const [picFilter, setPicFilter] = useState<string>('all');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Create / Edit Prospect Modal State
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<PipelineDeal | null>(null);
  const [fCode, setFCode] = useState('');
  const [fClient, setFClient] = useState('');
  const [fProject, setFProject] = useState('');
  const [fSector, setFSector] = useState<ProjectSector>('construction');
  const [fLocation, setFLocation] = useState('');
  const [fEstValue, setFEstValue] = useState<number>(1000000000);
  const [fProb, setFProb] = useState<number>(25);
  const [fTargetDate, setFTargetDate] = useState<string>(getDefaultClosingDate);
  const [fPic, setFPic] = useState<string>(currentUser.fullName || '');
  const [fStage, setFStage] = useState<Exclude<PipelineStage, 'won'>>('lead');
  const [fLostReason, setFLostReason] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fHistoryNote, setFHistoryNote] = useState('');
  const [fTorFile, setFTorFile] = useState<{
    fileName: string;
    mimeType: string;
    base64Content: string;
  } | null>(null);
  const [fTorNotes, setFTorNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  // Convert-to-Won Modal State
  const [convertDeal, setConvertDeal] = useState<EnrichedPipelineDeal | null>(null);
  const [spkFile, setSpkFile] = useState<{
    fileName: string;
    mimeType: string;
    base64Content: string;
  } | null>(null);
  const [contractStart, setContractStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [contractEnd, setContractEnd] = useState(() => {
    const dt = new Date();
    dt.setDate(dt.getDate() + 120);
    return dt.toISOString().slice(0, 10);
  });
  const [conversionNote, setConversionNote] = useState('');
  const [convertError, setConvertError] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);

  // Detail & Attachment Preview Modal State
  const [detailDealId, setDetailDealId] = useState<string | null>(null);
  const [detailTorFile, setDetailTorFile] = useState<{
    fileName: string;
    mimeType: string;
    base64Content: string;
  } | null>(null);
  const [detailTorNotes, setDetailTorNotes] = useState('');
  const [detailUploading, setDetailUploading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<PipelineAttachment | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [previewTextContent, setPreviewTextContent] = useState<string | null>(null);

  useEffect(() => {
    if (searchSyncKey > 0) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery, searchSyncKey]);

  const { fieldMode } = useUiDensity();

  const { enrichedDeals, metrics } = useMemo(
    () => enrichPipelineDeals(deals, projects, unitPrices, ahspRecipes, language),
    [deals, projects, unitPrices, ahspRecipes, language],
  );

  const uniquePics = useMemo(() => {
    const set = new Set<string>();
    for (const d of deals) {
      if (d.picName?.trim()) set.add(d.picName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [deals]);

  const filteredDeals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedDeals.filter(({ deal }) => {
      if (stageFilter !== 'all' && deal.stage !== stageFilter) return false;
      if (sectorFilter !== 'all' && deal.sector !== sectorFilter) return false;
      if (picFilter !== 'all' && deal.picName !== picFilter) return false;
      if (!q) return true;
      const sectorLabel = t.domain.sectors[deal.sector]?.label || deal.sector;
      const haystack = [
        deal.prospectCode,
        deal.clientName,
        deal.projectName,
        deal.location || '',
        deal.picName,
        sectorLabel,
        deal.notes || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedDeals, stageFilter, sectorFilter, picFilter, searchQuery, t.domain.sectors]);

  const dealsByStage = useMemo(() => {
    const grouped: Record<PipelineStage, EnrichedPipelineDeal[]> = {
      lead: [],
      survey_quotation: [],
      negotiation: [],
      won: [],
      lost: [],
    };
    for (const item of filteredDeals) {
      grouped[item.deal.stage].push(item);
    }
    return grouped;
  }, [filteredDeals]);

  const activeDetailItem = useMemo(
    () => (detailDealId ? enrichedDeals.find((d) => d.deal.id === detailDealId) ?? null : null),
    [detailDealId, enrichedDeals],
  );

  // Fetch & render inline document preview with automatic Blob URL revocation
  useEffect(() => {
    let cancelled = false;
    let localUrl: string | null = null;
    setPreviewError(null);
    setPreviewObjectUrl(null);
    setPreviewTextContent(null);

    if (!activeDetailItem || !previewAttachment) {
      setPreviewLoading(false);
      return;
    }

    const kind = detectPreviewKind(previewAttachment.mimeType, previewAttachment.fileName);
    if (kind === 'unsupported') {
      setPreviewLoading(false);
      return;
    }

    setPreviewLoading(true);
    const url = `/api/pipeline/${encodeURIComponent(activeDetailItem.deal.id)}/attachments/${encodeURIComponent(previewAttachment.storedFileName)}?inline=1`;
    void (async () => {
      try {
        const res = await apiFetch(url);
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || pTxt.errLoadPreview);
        }
        const blob = await res.blob();
        if (cancelled) return;
        if (kind === 'text') {
          const text = await blob.text();
          if (!cancelled) setPreviewTextContent(text);
        } else {
          const typed =
            previewAttachment.mimeType && blob.type !== previewAttachment.mimeType
              ? new Blob([blob], { type: previewAttachment.mimeType })
              : blob;
          localUrl = URL.createObjectURL(typed);
          if (!cancelled) {
            setPreviewObjectUrl(localUrl);
          } else {
            URL.revokeObjectURL(localUrl);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(err instanceof Error ? err.message : pTxt.errLoadPreview);
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [activeDetailItem, previewAttachment, apiFetch, pTxt.errLoadPreview]);

  // Escape key closes open modal cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (convertDeal) {
        setConvertDeal(null);
      } else if (formModalOpen) {
        setFormModalOpen(false);
      } else if (detailDealId) {
        setPreviewAttachment(null);
        setDetailDealId(null);
        if (nav?.location.detail?.kind === 'pipeline_deal') {
          nav.closeDetail();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [convertDeal, formModalOpen, detailDealId, nav]);

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'pipeline_deal') {
      setDetailDealId((prev) => (prev === detail.id ? prev : detail.id));
    } else if (!detail) {
      setPreviewAttachment(null);
      setDetailDealId(null);
    }
  }, [nav?.location.detail]);

  const openCreateModal = () => {
    if (!canManage) return;
    setEditingDeal(null);
    setFCode(nextProspectCode || '');
    setFClient('');
    setFProject('');
    setFSector('construction');
    setFLocation('');
    setFEstValue(1000000000);
    setFProb(25);
    setFTargetDate(getDefaultClosingDate());
    setFPic(currentUser.fullName || currentUser.username);
    setFStage('lead');
    setFLostReason('');
    setFNotes('');
    setFHistoryNote('');
    setFTorFile(null);
    setFTorNotes('');
    setFormError(null);
    setFormModalOpen(true);
  };

  const openEditModal = (item: EnrichedPipelineDeal) => {
    if (!canManage) return;
    const d = item.deal;
    setEditingDeal(d);
    setFCode(d.prospectCode);
    setFClient(d.clientName);
    setFProject(d.projectName);
    setFSector(d.sector);
    setFLocation(d.location || '');
    setFEstValue(item.effectiveValue);
    setFProb(d.winProbability);
    setFTargetDate(d.targetClosingDate || getDefaultClosingDate());
    setFPic(d.picName);
    setFStage(d.stage === 'won' ? 'negotiation' : d.stage);
    setFLostReason(d.lostReason || '');
    setFNotes(d.notes || '');
    setFHistoryNote('');
    setFTorFile(null);
    setFTorNotes('');
    setFormError(null);
    setFormModalOpen(true);
  };

  const openConvertModal = (item: EnrichedPipelineDeal) => {
    if (!canManage || item.deal.stage === 'won' || item.deal.approvalStatus === 'pending_approval') {
      return;
    }
    setConvertDeal(item);
    setSpkFile(null);
    setContractStart(new Date().toISOString().slice(0, 10));
    const endDt = new Date();
    endDt.setDate(endDt.getDate() + 120);
    setContractEnd(endDt.toISOString().slice(0, 10));
    setConversionNote('');
    setConvertError(null);
  };

  const openDetailModal = (dealId: string) => {
    setDetailDealId(dealId);
    setDetailTorFile(null);
    setDetailTorNotes('');
    setDetailError(null);
    setPreviewAttachment(null);
    const deal = deals.find((d) => d.id === dealId);
    nav?.openDetail({
      kind: 'pipeline_deal',
      id: dealId,
      label: deal ? `${deal.prospectCode} — ${deal.projectName}` : dealId,
    });
  };

  const closeDetailModal = () => {
    setPreviewAttachment(null);
    setDetailDealId(null);
    if (nav?.location.detail?.kind === 'pipeline_deal') {
      nav.closeDetail();
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSaving(true);
    try {
      if (editingDeal) {
        const updated = await onUpdateDeal(editingDeal.id, {
          clientName: fClient.trim(),
          projectName: fProject.trim(),
          sector: fSector,
          location: fLocation.trim() || undefined,
          estimatedValue: Number(fEstValue) || 0,
          winProbability: Math.min(100, Math.max(0, Number(fProb) || 0)),
          targetClosingDate: fTargetDate,
          picName: fPic.trim(),
          stage: editingDeal.stage === 'won' ? 'won' : fStage,
          lostReason: fStage === 'lost' ? fLostReason.trim() || undefined : undefined,
          notes: fNotes.trim() || undefined,
          historyNote: fHistoryNote.trim() || undefined,
          torUpload: fTorFile
            ? { ...fTorFile, notes: fTorNotes.trim() || undefined }
            : undefined,
        });
        setFeedback({ type: 'ok', text: pTxt.msgUpdated(updated.prospectCode) });
      } else {
        const created = await onCreateDeal({
          prospectCode: fCode.trim() || undefined,
          clientName: fClient.trim(),
          projectName: fProject.trim(),
          sector: fSector,
          location: fLocation.trim() || undefined,
          estimatedValue: Number(fEstValue) || 0,
          winProbability: Math.min(100, Math.max(0, Number(fProb) || 0)),
          targetClosingDate: fTargetDate,
          picName: fPic.trim(),
          stage: fStage,
          lostReason: fStage === 'lost' ? fLostReason.trim() || undefined : undefined,
          notes: fNotes.trim() || undefined,
          torUpload: fTorFile
            ? { ...fTorFile, notes: fTorNotes.trim() || undefined }
            : undefined,
        });
        setFeedback({ type: 'ok', text: pTxt.msgCreated(created.prospectCode) });
      }
      setFormModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.errors.genericLoadError);
    } finally {
      setFormSaving(false);
    }
  };

  const handleQuickStageChange = async (
    item: EnrichedPipelineDeal,
    nextStage: PipelineStage,
  ) => {
    if (!canManage || nextStage === item.deal.stage) return;
    if (nextStage === 'won') {
      openConvertModal(item);
      return;
    }
    setFeedback(null);
    setBusyId(item.deal.id);
    try {
      const nextProb =
        nextStage === 'lost'
          ? 0
          : item.deal.stage === 'lost'
            ? STAGE_PROBABILITY_DEFAULT[nextStage]
            : item.deal.winProbability;
      const updated = await onUpdateDeal(item.deal.id, {
        stage: nextStage,
        winProbability: nextProb,
      });
      setFeedback({ type: 'ok', text: pTxt.msgUpdated(updated.prospectCode) });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.contextErrors.updatePipelineFailed,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRabAction = async (item: EnrichedPipelineDeal) => {
    const wonProjId = item.deal.wonConvertedProjectId;
    if (wonProjId) {
      onOpenRabProject(wonProjId, true);
      return;
    }
    if (item.deal.linkedRabProjectId && item.linkedProject) {
      onOpenRabProject(item.deal.linkedRabProjectId, false);
      return;
    }
    if (!canManage) return;
    setFeedback(null);
    setBusyId(item.deal.id);
    try {
      const result = await onCreateRabDraft(item.deal.id);
      onOpenRabProject(result.project.id, false);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.contextErrors.createPipelineDraftRabFailed,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (deal: PipelineDeal) => {
    if (!canManage) return;
    setFeedback(null);
    setBusyId(deal.id);
    try {
      await onDeleteDeal(deal.id);
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: pTxt.msgDeleted(deal.prospectCode) });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : t.contextErrors.deletePipelineFailed,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitConvertWon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertDeal) return;
    setConvertError(null);
    if (!spkFile) {
      setConvertError(pTxt.errSpkRequired);
      return;
    }
    setConverting(true);
    try {
      const res = await onConvertWon(convertDeal.deal.id, {
        spkUpload: spkFile,
        contractStartDate: contractStart || undefined,
        contractEndDate: contractEnd || undefined,
        conversionNote: conversionNote.trim() || undefined,
      });
      setConvertDeal(null);
      setFeedback({ type: 'ok', text: res.message || pTxt.msgWonSubmitted(res.deal.prospectCode) });
    } catch (err) {
      setConvertError(
        err instanceof Error ? err.message : t.contextErrors.convertPipelineWonFailed,
      );
    } finally {
      setConverting(false);
    }
  };

  const handleUploadMoreTor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDetailItem) return;
    setDetailError(null);
    if (!detailTorFile) {
      setDetailError(pTxt.torFileRequiredErr);
      return;
    }
    setDetailUploading(true);
    try {
      const res = await onUploadAttachment(activeDetailItem.deal.id, {
        ...detailTorFile,
        notes: detailTorNotes.trim() || undefined,
      });
      setDetailTorFile(null);
      setDetailTorNotes('');
      setPreviewAttachment(res.attachment);
      setFeedback({ type: 'ok', text: pTxt.msgTorUploaded(res.attachment.fileName) });
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : t.contextErrors.uploadPipelineAttachmentFailed,
      );
    } finally {
      setDetailUploading(false);
    }
  };

  const handleDownloadAttachment = async (dealId: string, att: PipelineAttachment) => {
    try {
      const res = await apiFetch(
        `/api/pipeline/${encodeURIComponent(dealId)}/attachments/${encodeURIComponent(att.storedFileName)}`,
      );
      if (!res.ok) throw new Error(pTxt.errLoadPreview);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = att.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : pTxt.errLoadPreview);
    }
  };

  const renderDeadlineBadge = (item: EnrichedPipelineDeal) => {
    if (item.deal.stage === 'won' || item.deal.stage === 'lost') {
      return (
        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
          {item.deal.targetClosingDate}
        </span>
      );
    }
    if (item.deadlineUrgency === 'overdue') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 tabular-nums">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          {pTxt.deadlineOverdueBadge(Math.abs(item.daysToDeadline))}
        </span>
      );
    }
    if (item.deadlineUrgency === 'due_soon') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 tabular-nums">
          <Clock className="h-3 w-3 shrink-0" />
          {item.daysToDeadline === 0
            ? pTxt.deadlineDueTodayBadge
            : pTxt.deadlineDueSoonBadge(item.daysToDeadline)}
        </span>
      );
    }
    return (
      <span className="text-[11px] text-slate-500 tabular-nums">
        {pTxt.deadlineNormalText(item.daysToDeadline)}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-blue-700">{pTxt.eyebrow}</div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {pTxt.title}
            </h1>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600">
              {pTxt.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <NavigationControlBar />
            {/* Instant Kanban / Table View Toggle */}
            <div
              role="group"
              aria-label={pTxt.title}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1"
            >
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'kanban'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Columns3 className="h-3.5 w-3.5 shrink-0" />
                {pTxt.viewKanban}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="h-3.5 w-3.5 shrink-0" />
                {pTxt.viewTable}
              </button>
            </div>

            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                {pTxt.addProspectBtn}
              </button>
            )}
          </div>
        </div>

        {!canManage && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>{pTxt.pmReadOnlyBanner}</span>
          </div>
        )}
      </section>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium ${
            feedback.type === 'err'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'err' ? (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={t.common.close}
            className="rounded p-1 hover:bg-black/5 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 4 Sales Forecasting KPI Cards */}
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 bg-white p-4">
          <div className="truncate text-xs font-medium text-slate-500">
            {pTxt.kpiTotalActiveTitle}
          </div>
          <div
            className="mt-1.5 truncate font-mono text-xl font-semibold text-slate-900 tabular-nums"
            title={formatIDR(metrics.totalActivePipelineValue, language)}
          >
            {formatCompactIDR(metrics.totalActivePipelineValue, language)}
          </div>
          <div className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            {pTxt.kpiTotalActiveSub(metrics.activeDealsCount)}
          </div>
        </div>

        <div className="min-w-0 bg-white p-4">
          <div className="truncate text-xs font-medium text-slate-500">
            {pTxt.kpiWeightedForecastTitle}
          </div>
          <div
            className="mt-1.5 truncate font-mono text-xl font-semibold text-blue-700 tabular-nums"
            title={formatIDR(metrics.weightedRevenueForecast, language)}
          >
            {formatCompactIDR(metrics.weightedRevenueForecast, language)}
          </div>
          <div className="mt-1 truncate text-xs text-slate-500">
            {pTxt.kpiWeightedForecastSub}
          </div>
        </div>

        <div className="min-w-0 bg-white p-4">
          <div className="truncate text-xs font-medium text-slate-500">
            {pTxt.kpiWinRateTitle}
          </div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
            {metrics.winRatePercent.toFixed(1)}%
          </div>
          <div className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            {pTxt.kpiWinRateSub(metrics.wonDealsCount, metrics.lostDealsCount)}
          </div>
        </div>

        <div className="min-w-0 bg-white p-4">
          <div className="truncate text-xs font-medium text-slate-500">
            {pTxt.kpiNearDeadlineTitle}
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${
              metrics.overdueCount > 0
                ? 'text-rose-700'
                : metrics.nearDeadlineCount > 0
                  ? 'text-amber-700'
                  : 'text-slate-900'
            }`}
          >
            {metrics.nearDeadlineCount}
          </div>
          <div className="mt-1 truncate text-xs text-slate-500 tabular-nums">
            {pTxt.kpiNearDeadlineSub(metrics.overdueCount)}
          </div>
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={pTxt.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as 'all' | PipelineStage)}
                aria-label={pTxt.allStagesFilter}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">{pTxt.allStagesFilter}</option>
                {PIPELINE_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {pTxt.stages[st].label}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value as 'all' | ProjectSector)}
              aria-label={pTxt.allSectorsFilter}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{pTxt.allSectorsFilter}</option>
              {PROJECT_SECTOR_OPTIONS.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {t.domain.sectors[sec.id].label}
                </option>
              ))}
            </select>

            <select
              value={picFilter}
              onChange={(e) => setPicFilter(e.target.value)}
              aria-label={pTxt.allPicsFilter}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{pTxt.allPicsFilter}</option>
              {uniquePics.map((pic) => (
                <option key={pic} value={pic}>
                  {pic}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Main Content: Kanban Board vs List View Table */}
      {filteredDeals.length === 0 ? (
        <section className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center">
          <Building2 className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-semibold text-slate-900">{pTxt.emptyListTitle}</p>
          <p className="mt-1 text-xs text-slate-500">{pTxt.emptyListDesc}</p>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {pTxt.addProspectBtn}
            </button>
          )}
        </section>
      ) : viewMode === 'kanban' ? (
        <div className="overflow-x-auto pb-2 scroll-thin">
          <div
            className={`grid gap-4 ${
              canManage ? 'min-w-[1380px] grid-cols-5' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
            }`}
          >
            {(canManage ? PIPELINE_STAGES : (['won'] as PipelineStage[])).map((stage) => {
              const colItems = dealsByStage[stage];
              const colSum = colItems.reduce((acc, it) => acc + it.effectiveValue, 0);
              return (
                <section
                  key={stage}
                  className={`flex flex-col rounded-lg border bg-slate-50/70 ${STAGE_SURFACE_BORDER[stage]}`}
                >
                  {/* Column Header */}
                  <div className="border-b border-slate-200 bg-white px-3.5 py-3 rounded-t-lg">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className={`text-xs font-semibold ${STAGE_DOT_COLORS[stage]} truncate`}>
                        {pTxt.stages[stage].shortLabel}
                      </h2>
                      <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums shrink-0">
                        {colItems.length}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="truncate">{pTxt.stages[stage].description}</span>
                      <span className="font-mono font-medium text-slate-700 tabular-nums shrink-0">
                        {formatCompactIDR(colSum, language)}
                      </span>
                    </div>
                  </div>

                  {/* Cards Stack */}
                  <div className="flex-1 space-y-3 p-3">
                    {colItems.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 bg-white/70 px-3 py-6 text-center text-[11px] text-slate-400">
                        {pTxt.emptyKanbanColumn}
                      </div>
                    ) : (
                      colItems.map((item) => {
                        const d = item.deal;
                        const isBusy = busyId === d.id;
                        const isPendingWon = d.approvalStatus === 'pending_approval';
                        const isRejectedWon = d.approvalStatus === 'rejected';
                        const canMutateCard = canManage && d.stage !== 'won' && !isPendingWon;
                        const hasLinkedDraftOrProj = Boolean(
                          d.wonConvertedProjectId || (d.linkedRabProjectId && item.linkedProject),
                        );

                        return (
                          <article
                            key={d.id}
                            className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5 transition-colors hover:border-slate-300"
                          >
                            {/* Quiet Unboxed Typographic Kicker */}
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span className="font-mono font-semibold text-slate-800 truncate">
                                {d.prospectCode}
                              </span>
                              <span className="truncate">
                                {t.domain.sectors[d.sector]?.label || d.sector}
                              </span>
                            </div>

                            {/* Primary Title & Client */}
                            <div className="min-w-0">
                              <h3
                                className="line-clamp-2 text-xs font-semibold leading-snug text-slate-900"
                                title={d.projectName}
                              >
                                {d.projectName}
                              </h3>
                              <p className="mt-0.5 truncate text-[11px] text-slate-600" title={d.clientName}>
                                {d.clientName}
                              </p>
                            </div>

                            {/* Dual Control Status Notice if pending/rejected */}
                            {isPendingWon && (
                              <div className="flex items-center gap-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
                                <Clock className="h-3 w-3 shrink-0" />
                                <span className="truncate">{pTxt.pendingWonApprovalBadge}</span>
                              </div>
                            )}
                            {isRejectedWon && !isPendingWon && d.stage !== 'won' && (
                              <div className="flex items-center gap-1.5 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-800">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span className="truncate">{pTxt.wonRejectedBadge}</span>
                              </div>
                            )}

                            {/* Value, Probability & Forecast */}
                            <div className="grid grid-cols-2 gap-2 border-y border-slate-100 py-2 text-[11px]">
                              <div className="min-w-0">
                                <div className="text-slate-500">{pTxt.cardEstValue}</div>
                                <div
                                  className="mt-0.5 truncate font-mono font-semibold text-slate-900 tabular-nums"
                                  title={formatIDR(item.effectiveValue, language)}
                                >
                                  {formatCompactIDR(item.effectiveValue, language)}
                                </div>
                                <div className="mt-0.5 truncate text-[10px] text-slate-500">
                                  {item.liveRabTotal !== null && item.liveRabTotal > 0
                                    ? pTxt.rabLiveSyncedBadge
                                    : pTxt.estManualBadge}
                                </div>
                              </div>
                              <div className="min-w-0 text-right">
                                <div className="text-slate-500">
                                  {pTxt.cardProb}:{' '}
                                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                                    {d.stage === 'won' ? 100 : d.stage === 'lost' ? 0 : d.winProbability}%
                                  </span>
                                </div>
                                <div
                                  className="mt-0.5 truncate font-mono font-medium text-blue-700 tabular-nums"
                                  title={formatIDR(item.weightedValue, language)}
                                >
                                  {formatCompactIDR(item.weightedValue, language)}
                                </div>
                                <div className="mt-0.5 truncate text-[10px] text-slate-500">
                                  {pTxt.cardWeightedValue}
                                </div>
                              </div>
                            </div>

                            {/* Metadata: Closing Date, PIC, TOR count */}
                            <div className="space-y-1 text-[11px] text-slate-600">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <Calendar className="h-3 w-3 shrink-0" />
                                  <span className="font-mono tabular-nums">{d.targetClosingDate}</span>
                                </span>
                                {renderDeadlineBadge(item)}
                              </div>
                              <div className="flex items-center justify-between gap-2 text-slate-500">
                                <span className="truncate">
                                  {pTxt.cardPic}: <span className="text-slate-800">{d.picName}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 font-mono text-[10px] shrink-0">
                                  <Paperclip className="h-3 w-3" />
                                  {d.torAttachments?.length || 0}
                                  {d.spkAttachment ? ' + SPK' : ''}
                                </span>
                              </div>
                            </div>

                            {/* Quick Stage Transition */}
                            {canMutateCard && (
                              <div>
                                <select
                                  aria-label={`${pTxt.quickMoveStageLabel} ${d.prospectCode}`}
                                  disabled={isBusy}
                                  value={d.stage}
                                  onChange={(e) =>
                                    void handleQuickStageChange(
                                      item,
                                      e.target.value as PipelineStage,
                                    )
                                  }
                                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none disabled:opacity-60"
                                >
                                  {PIPELINE_STAGES.map((st) => (
                                    <option key={st} value={st}>
                                      {pTxt.stages[st].shortLabel}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {/* Action Buttons */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => openDetailModal(d.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                              >
                                <Eye className="h-3 w-3 shrink-0" />
                                {pTxt.btnDetailTor}
                              </button>

                              {(hasLinkedDraftOrProj ||
                                (canManage && d.stage !== 'lost' && d.stage !== 'won')) && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleRabAction(item)}
                                  className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                                >
                                  <FolderKanban className="h-3 w-3 shrink-0" />
                                  {d.wonConvertedProjectId
                                    ? pTxt.btnOpenWonProject
                                    : item.linkedProject
                                      ? pTxt.btnOpenDraftRab
                                      : pTxt.btnCreateDraftRab}
                                </button>
                              )}

                              {canMutateCard && d.stage !== 'lost' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openConvertModal(item)}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                                >
                                  <ShieldCheck className="h-3 w-3 shrink-0" />
                                  {pTxt.btnConvertWon}
                                </button>
                              )}

                              {canMutateCard && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openEditModal(item)}
                                    title={pTxt.btnEdit}
                                    aria-label={`${pTxt.btnEdit} ${d.prospectCode}`}
                                    className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>

                                  {confirmDeleteId === d.id ? (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleDelete(d)}
                                      className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-800 whitespace-nowrap"
                                    >
                                      {pTxt.btnConfirmDelete}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => setConfirmDeleteId(d.id)}
                                      title={pTxt.btnDelete}
                                      aria-label={`${pTxt.btnDelete} ${d.prospectCode}`}
                                      className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : fieldMode ? (
        /* Field Mode High-Contrast Pipeline Cards */
        <section className="space-y-3">
          {filteredDeals.map((item) => {
            const d = item.deal;
            const isBusy = busyId === d.id;
            const isPendingWon = d.approvalStatus === 'pending_approval';
            const canMutateCard = canManage && d.stage !== 'won' && !isPendingWon;
            const hasLinkedDraftOrProj = Boolean(
              d.wonConvertedProjectId || (d.linkedRabProjectId && item.linkedProject),
            );

            return (
              <article
                key={d.id}
                className="rounded-xl border border-slate-300 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-blue-800">
                    {d.prospectCode}
                  </span>
                  {canMutateCard ? (
                    <select
                      aria-label={`${pTxt.quickMoveStageLabel} ${d.prospectCode}`}
                      disabled={isBusy}
                      value={d.stage}
                      onChange={(e) =>
                        void handleQuickStageChange(item, e.target.value as PipelineStage)
                      }
                      className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                    >
                      {PIPELINE_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {pTxt.stages[st].shortLabel}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={`text-xs font-bold ${STAGE_DOT_COLORS[d.stage]}`}>
                      {pTxt.stages[d.stage].shortLabel}
                    </span>
                  )}
                </div>

                <div>
                  <h3 className="text-base font-bold leading-snug text-slate-950">
                    {d.projectName}
                  </h3>
                  <div className="mt-0.5 text-sm font-medium text-slate-700">
                    {d.clientName} · {d.picName}
                  </div>
                  {isPendingWon && (
                    <div className="mt-1 text-xs font-bold text-amber-800">
                      {pTxt.pendingWonApprovalBadge}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                  <div className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                    {formatIDR(item.effectiveValue, language)}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-700 tabular-nums">
                      {d.targetClosingDate}
                    </span>
                    {renderDeadlineBadge(item)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => openDetailModal(d.id)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Eye className="h-4 w-4 shrink-0" />
                    {pTxt.btnDetailTor}
                  </button>

                  {hasLinkedDraftOrProj ? (
                    <button
                      type="button"
                      onClick={() => void handleRabAction(item)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-blue-400 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-900 hover:bg-blue-100 whitespace-nowrap"
                    >
                      <FolderKanban className="h-4 w-4 shrink-0" />
                      {item.linkedProject?.code || pTxt.btnOpenDraftRab}
                    </button>
                  ) : canManage && d.stage !== 'lost' && d.stage !== 'won' ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRabAction(item)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      {pTxt.btnCreateDraftRab}
                    </button>
                  ) : null}

                  {canMutateCard && d.stage !== 'lost' && (
                    <button
                      type="button"
                      onClick={() => openConvertModal(item)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-emerald-400 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      {pTxt.btnConvertWon}
                    </button>
                  )}

                  {canMutateCard && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        aria-label={`${pTxt.btnEdit} ${d.prospectCode}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 hover:bg-slate-50"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      {confirmDeleteId === d.id ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(d)}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-800 whitespace-nowrap"
                        >
                          {pTxt.btnConfirmDelete}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(d.id)}
                          aria-label={`${pTxt.btnDelete} ${d.prospectCode}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-rose-800 hover:bg-rose-100"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      ) : (
        /* Table / List View */
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="max-h-[560px] overflow-auto scroll-thin">
            <table className="w-full min-w-[980px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">{pTxt.colCodeClient}</th>
                  <th className="px-4 py-3">{pTxt.colProjectSector}</th>
                  <th className="px-4 py-3">{pTxt.colStage}</th>
                  <th className="px-4 py-3 text-right">{pTxt.colValueProb}</th>
                  <th className="px-4 py-3">{pTxt.colClosingPic}</th>
                  <th className="px-4 py-3">{pTxt.colRabLink}</th>
                  <th className="px-4 py-3 text-right">{pTxt.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDeals.map((item) => {
                  const d = item.deal;
                  const isBusy = busyId === d.id;
                  const isPendingWon = d.approvalStatus === 'pending_approval';
                  const canMutateCard = canManage && d.stage !== 'won' && !isPendingWon;
                  const hasLinkedDraftOrProj = Boolean(
                    d.wonConvertedProjectId || (d.linkedRabProjectId && item.linkedProject),
                  );

                  return (
                    <tr key={d.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono font-semibold text-slate-900">
                          {d.prospectCode}
                        </div>
                        <div className="mt-0.5 font-medium text-slate-700">{d.clientName}</div>
                        {d.location && (
                          <div className="mt-0.5 text-[11px] text-slate-500">{d.location}</div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top max-w-[260px]">
                        <div className="font-medium text-slate-900">{d.projectName}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {t.domain.sectors[d.sector]?.label || d.sector} ·{' '}
                          {pTxt.cardTorCount(d.torAttachments?.length || 0)}
                          {d.spkAttachment ? ` · ${pTxt.cardSpkVerified}` : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        {canMutateCard ? (
                          <select
                            aria-label={`${pTxt.quickMoveStageLabel} ${d.prospectCode}`}
                            disabled={isBusy}
                            value={d.stage}
                            onChange={(e) =>
                              void handleQuickStageChange(item, e.target.value as PipelineStage)
                            }
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                          >
                            {PIPELINE_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {pTxt.stages[st].shortLabel}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={`font-semibold ${STAGE_DOT_COLORS[d.stage]}`}>
                            {pTxt.stages[d.stage].shortLabel}
                          </span>
                        )}
                        {isPendingWon && (
                          <div className="mt-1 text-[11px] font-medium text-amber-800">
                            {pTxt.pendingWonApprovalBadge}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top text-right tabular-nums">
                        <div className="font-mono font-semibold text-slate-900">
                          {formatIDR(item.effectiveValue, language)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {d.stage === 'won' ? 100 : d.stage === 'lost' ? 0 : d.winProbability}% ·{' '}
                          <span className="font-mono text-blue-700">
                            {formatCompactIDR(item.weightedValue, language)}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-mono text-slate-800 tabular-nums">
                          {d.targetClosingDate}
                        </div>
                        <div className="mt-0.5">{renderDeadlineBadge(item)}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{d.picName}</div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        {hasLinkedDraftOrProj ? (
                          <button
                            type="button"
                            onClick={() => void handleRabAction(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                          >
                            <FolderKanban className="h-3 w-3 shrink-0" />
                            {item.linkedProject?.code || pTxt.btnOpenDraftRab}
                          </button>
                        ) : canManage && d.stage !== 'lost' && d.stage !== 'won' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRabAction(item)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Plus className="h-3 w-3 shrink-0" />
                            {pTxt.btnCreateDraftRab}
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDetailModal(d.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Eye className="h-3 w-3" />
                            {pTxt.btnDetailTor}
                          </button>

                          {canMutateCard && d.stage !== 'lost' && (
                            <button
                              type="button"
                              onClick={() => openConvertModal(item)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              {pTxt.btnConvertWon}
                            </button>
                          )}

                          {canMutateCard && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                aria-label={`${pTxt.btnEdit} ${d.prospectCode}`}
                                className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              {confirmDeleteId === d.id ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDelete(d)}
                                  className="rounded-md bg-rose-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-800 whitespace-nowrap"
                                >
                                  {pTxt.btnConfirmDelete}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(d.id)}
                                  aria-label={`${pTxt.btnDelete} ${d.prospectCode}`}
                                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal 1: Create / Edit Prospect */}
      {formModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingDeal ? pTxt.modalEditTitle : pTxt.modalCreateTitle}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFormModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingDeal ? pTxt.modalEditTitle : pTxt.modalCreateTitle}
              </h2>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                aria-label={t.common.close}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {formError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 font-medium text-rose-800"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldProspectCode}
                  </label>
                  <input
                    type="text"
                    value={fCode}
                    disabled={Boolean(editingDeal)}
                    onChange={(e) => setFCode(e.target.value)}
                    placeholder={nextProspectCode || 'PIP-2026-001'}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  />
                  {!editingDeal && (
                    <p className="mt-1 text-[11px] text-slate-500">{pTxt.fieldProspectCodeAutoHint}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">{pTxt.fieldStage}</label>
                  <select
                    value={fStage}
                    onChange={(e) => {
                      const next = e.target.value as Exclude<PipelineStage, 'won'>;
                      setFStage(next);
                      if (!editingDeal || next === 'lost') {
                        setFProb(STAGE_PROBABILITY_DEFAULT[next]);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {EDITABLE_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {pTxt.stages[st].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldClientName} *
                  </label>
                  <input
                    type="text"
                    required
                    value={fClient}
                    onChange={(e) => setFClient(e.target.value)}
                    placeholder={pTxt.fieldClientPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldSector} *
                  </label>
                  <select
                    value={fSector}
                    onChange={(e) => setFSector(e.target.value as ProjectSector)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {PROJECT_SECTOR_OPTIONS.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {t.domain.sectors[sec.id].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldProjectName} *
                  </label>
                  <input
                    type="text"
                    required
                    value={fProject}
                    onChange={(e) => setFProject(e.target.value)}
                    placeholder={pTxt.fieldProjectPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldLocation}
                  </label>
                  <input
                    type="text"
                    value={fLocation}
                    onChange={(e) => setFLocation(e.target.value)}
                    placeholder={pTxt.fieldLocationPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldPicName} *
                  </label>
                  <input
                    type="text"
                    required
                    value={fPic}
                    onChange={(e) => setFPic(e.target.value)}
                    placeholder={pTxt.fieldPicPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldEstimatedValue} *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step={1000000}
                    value={fEstValue}
                    disabled={Boolean(editingDeal?.linkedRabProjectId)}
                    onChange={(e) => setFEstValue(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      {pTxt.fieldWinProbability} *
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      max={100}
                      value={fProb}
                      onChange={(e) =>
                        setFProb(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">
                      {pTxt.fieldTargetClosingDate} *
                    </label>
                    <input
                      type="date"
                      required
                      value={fTargetDate}
                      onChange={(e) => setFTargetDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                {fStage === 'lost' && (
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-medium text-rose-800">
                      {pTxt.fieldLostReason}
                    </label>
                    <input
                      type="text"
                      value={fLostReason}
                      onChange={(e) => setFLostReason(e.target.value)}
                      placeholder={pTxt.fieldLostReasonPlaceholder}
                      className="w-full rounded-lg border border-rose-200 bg-rose-50/40 px-3 py-2 text-slate-900 focus:border-rose-500 focus:outline-none"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-slate-700">{pTxt.fieldNotes}</label>
                  <textarea
                    rows={2}
                    value={fNotes}
                    onChange={(e) => setFNotes(e.target.value)}
                    placeholder={pTxt.fieldNotesPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {editingDeal && (
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-medium text-slate-700">
                      {pTxt.fieldHistoryNote}
                    </label>
                    <input
                      type="text"
                      value={fHistoryNote}
                      onChange={(e) => setFHistoryNote(e.target.value)}
                      placeholder={pTxt.fieldHistoryNotePlaceholder}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                )}

                <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <label className="block font-medium text-slate-700">{pTxt.fieldTorUpload}</label>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) {
                        setFTorFile(null);
                        return;
                      }
                      try {
                        setFormError(null);
                        const encoded = await readFileAsBase64(
                          file,
                          pTxt.errFileSize,
                          pTxt.errReadFile,
                        );
                        setFTorFile(encoded);
                      } catch (err) {
                        setFormError(err instanceof Error ? err.message : pTxt.errReadFile);
                        e.target.value = '';
                      }
                    }}
                    className="block w-full text-[11px] text-slate-600 file:mr-3 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
                  />
                  <p className="text-[11px] text-slate-500">{pTxt.fieldTorUploadHint}</p>
                  {fTorFile && (
                    <input
                      type="text"
                      value={fTorNotes}
                      onChange={(e) => setFTorNotes(e.target.value)}
                      placeholder={pTxt.fieldTorNotesPlaceholder}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {formSaving
                    ? pTxt.savingBtn
                    : editingDeal
                      ? pTxt.saveUpdateBtn
                      : pTxt.saveCreateBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Convert-to-Won (Mandatory SPK + Dual Control) */}
      {convertDeal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pTxt.convertModalTitle}
          onClick={(e) => {
            if (e.target === e.currentTarget) setConvertDeal(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">{pTxt.convertModalTitle}</h2>
                <p className="mt-0.5 truncate text-xs text-slate-600">
                  {pTxt.convertModalSubtitle(
                    convertDeal.deal.prospectCode,
                    convertDeal.deal.projectName,
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvertDeal(null)}
                aria-label={t.common.close}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitConvertWon}
              className="flex-1 overflow-y-auto p-5 space-y-4 text-xs"
            >
              <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-3 text-blue-950">
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <p className="leading-relaxed">{pTxt.convertDualControlNotice}</p>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] text-slate-500">{pTxt.convertValueLabel}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {formatIDR(convertDeal.effectiveValue, language)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{pTxt.colRabLink}</div>
                  <div className="mt-0.5 font-medium text-slate-800">
                    {convertDeal.linkedProject
                      ? pTxt.convertRabSourceLinked(convertDeal.linkedProject.code)
                      : pTxt.convertRabSourceNew}
                  </div>
                </div>
              </div>

              {convertError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 font-medium text-rose-800"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{convertError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block font-medium text-slate-800">
                  {pTxt.fieldSpkUploadRequired}
                </label>
                <input
                  type="file"
                  required
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) {
                      setSpkFile(null);
                      return;
                    }
                    try {
                      setConvertError(null);
                      const encoded = await readFileAsBase64(
                        file,
                        pTxt.errFileSize,
                        pTxt.errReadFile,
                      );
                      setSpkFile(encoded);
                    } catch (err) {
                      setConvertError(err instanceof Error ? err.message : pTxt.errReadFile);
                      e.target.value = '';
                    }
                  }}
                  className="block w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700 file:mr-3 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
                />
                <p className="mt-1 text-[11px] text-slate-500">{pTxt.fieldSpkUploadHint}</p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldContractStartDate}
                  </label>
                  <input
                    type="date"
                    value={contractStart}
                    onChange={(e) => setContractStart(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {pTxt.fieldContractEndDate}
                  </label>
                  <input
                    type="date"
                    value={contractEnd}
                    onChange={(e) => setContractEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  {pTxt.fieldConversionNote}
                </label>
                <textarea
                  rows={2}
                  value={conversionNote}
                  onChange={(e) => setConversionNote(e.target.value)}
                  placeholder={pTxt.fieldConversionNotePlaceholder}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setConvertDeal(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={converting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {converting ? pTxt.submittingWonBtn : pTxt.submitWonApprovalBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Detail, TOR / SPK Attachment Preview & Audit Timeline */}
      {activeDetailItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pTxt.detailModalTitle}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeDetailModal();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold text-blue-700">
                  <span>{activeDetailItem.deal.prospectCode}</span>
                  <span aria-hidden="true">·</span>
                  <span className={STAGE_DOT_COLORS[activeDetailItem.deal.stage]}>
                    {pTxt.stages[activeDetailItem.deal.stage].label}
                  </span>
                </div>
                <h2 className="mt-1 truncate text-base font-semibold text-slate-900">
                  {activeDetailItem.deal.projectName}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {activeDetailItem.deal.clientName} ·{' '}
                  {t.domain.sectors[activeDetailItem.deal.sector]?.label} · {pTxt.cardPic}:{' '}
                  {activeDetailItem.deal.picName}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <NavigationControlBar compact onBackOverride={closeDetailModal} />
                <button
                  type="button"
                  onClick={closeDetailModal}
                  aria-label={t.common.close}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Summary Strip */}
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-slate-500">{pTxt.cardEstValue}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {formatIDR(activeDetailItem.effectiveValue, language)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{pTxt.cardWeightedValue}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-blue-700 tabular-nums">
                    {formatIDR(activeDetailItem.weightedValue, language)} (
                    {activeDetailItem.deal.stage === 'won'
                      ? 100
                      : activeDetailItem.deal.stage === 'lost'
                        ? 0
                        : activeDetailItem.deal.winProbability}
                    %)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{pTxt.cardTargetClosing}</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {activeDetailItem.deal.targetClosingDate}
                  </div>
                </div>
              </div>

              {activeDetailItem.deal.notes && (
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] font-semibold text-slate-600">{pTxt.fieldNotes}</div>
                  <p className="mt-1 whitespace-pre-wrap leading-relaxed text-slate-800">
                    {activeDetailItem.deal.notes}
                  </p>
                </div>
              )}

              {/* SPK Verified Section */}
              {activeDetailItem.deal.spkAttachment && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-emerald-900">
                        {pTxt.detailSpkSectionTitle}
                      </div>
                      <div className="mt-0.5 text-[11px] text-emerald-800">
                        {activeDetailItem.deal.spkAttachment.fileName} (
                        {formatFileSize(activeDetailItem.deal.spkAttachment.sizeBytes)}) ·{' '}
                        {activeDetailItem.deal.spkAttachment.uploadedByName}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewAttachment(activeDetailItem.deal.spkAttachment!)
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
                      >
                        <Eye className="h-3 w-3" />
                        {pTxt.detailPreviewBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleDownloadAttachment(
                            activeDetailItem.deal.id,
                            activeDetailItem.deal.spkAttachment!,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-emerald-900 hover:bg-emerald-100"
                      >
                        <Download className="h-3 w-3" />
                        {pTxt.detailDownloadBtn}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TOR Attachments List */}
              <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
                <div className="font-semibold text-slate-900">
                  {pTxt.detailTorSectionTitle(activeDetailItem.deal.torAttachments?.length || 0)}
                </div>

                {(activeDetailItem.deal.torAttachments || []).length === 0 ? (
                  <p className="text-slate-500">{pTxt.torEmptyDesc}</p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {(activeDetailItem.deal.torAttachments || []).map((att) => {
                      const kind = detectPreviewKind(att.mimeType, att.fileName);
                      const isActive = previewAttachment?.id === att.id;
                      return (
                        <div
                          key={att.id}
                          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 ${
                            isActive ? 'bg-blue-50/70' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {kind === 'image' ? (
                              <FileImage className="h-4 w-4 shrink-0 text-blue-700" />
                            ) : kind === 'text' ? (
                              <FileCode2 className="h-4 w-4 shrink-0 text-slate-600" />
                            ) : (
                              <FileText className="h-4 w-4 shrink-0 text-rose-700" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-medium text-slate-900">
                                {att.fileName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatFileSize(att.sizeBytes)} · {att.uploadedByName}
                                {att.notes ? ` · ${att.notes}` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewAttachment(att)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3 w-3" />
                              {pTxt.detailPreviewBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleDownloadAttachment(activeDetailItem.deal.id, att)
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Download className="h-3 w-3" />
                              {pTxt.detailDownloadBtn}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Attachment Preview Panel */}
                {previewAttachment && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-900">
                        {previewAttachment.fileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewAttachment(null)}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                      >
                        {pTxt.detailClosePreview}
                      </button>
                    </div>
                    {previewLoading ? (
                      <div className="py-8 text-center text-slate-500">
                        {pTxt.detailPreviewLoading}
                      </div>
                    ) : previewError ? (
                      <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                        {previewError}
                      </div>
                    ) : detectPreviewKind(previewAttachment.mimeType, previewAttachment.fileName) ===
                        'image' && previewObjectUrl ? (
                      <img
                        src={previewObjectUrl}
                        alt={previewAttachment.fileName}
                        className="mx-auto max-h-[380px] rounded border border-slate-200 object-contain bg-white"
                      />
                    ) : detectPreviewKind(previewAttachment.mimeType, previewAttachment.fileName) ===
                        'pdf' && previewObjectUrl ? (
                      <iframe
                        src={previewObjectUrl}
                        title={previewAttachment.fileName}
                        className="h-[400px] w-full rounded border border-slate-200 bg-white"
                      />
                    ) : detectPreviewKind(previewAttachment.mimeType, previewAttachment.fileName) ===
                        'text' && previewTextContent !== null ? (
                      <pre className="max-h-[300px] overflow-auto rounded border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-800">
                        {previewTextContent}
                      </pre>
                    ) : (
                      <div className="py-4 text-center text-slate-600">
                        <p>{pTxt.detailPreviewUnsupported}</p>
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadAttachment(
                              activeDetailItem.deal.id,
                              previewAttachment,
                            )
                          }
                          className="mt-2 inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-blue-800"
                        >
                          <Download className="h-3 w-3" />
                          {pTxt.detailDownloadBtn}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Upload Additional TOR Document */}
                {canManage && activeDetailItem.deal.approvalStatus !== 'pending_approval' && (
                  <form
                    onSubmit={handleUploadMoreTor}
                    className="border-t border-slate-100 pt-3 space-y-2"
                  >
                    <div className="font-medium text-slate-700">{pTxt.detailUploadMoreTorTitle}</div>
                    {detailError && (
                      <div className="text-rose-700 font-medium">{detailError}</div>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) {
                            setDetailTorFile(null);
                            return;
                          }
                          try {
                            setDetailError(null);
                            const encoded = await readFileAsBase64(
                              file,
                              pTxt.errFileSize,
                              pTxt.errReadFile,
                            );
                            setDetailTorFile(encoded);
                          } catch (err) {
                            setDetailError(err instanceof Error ? err.message : pTxt.errReadFile);
                            e.target.value = '';
                          }
                        }}
                        className="flex-1 text-[11px] text-slate-600 file:mr-2.5 file:rounded-md file:border file:border-slate-200 file:bg-slate-50 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-slate-700"
                      />
                      <input
                        type="text"
                        value={detailTorNotes}
                        onChange={(e) => setDetailTorNotes(e.target.value)}
                        placeholder={pTxt.torNotesPlaceholder}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:w-48"
                      />
                      <button
                        type="submit"
                        disabled={detailUploading}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {detailUploading ? pTxt.uploadingTorBtn : pTxt.uploadTorBtn}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Status History Timeline */}
              <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="font-semibold text-slate-900">
                  {pTxt.detailHistoryTitle(activeDetailItem.deal.statusHistory?.length || 0)}
                </div>
                <div className="divide-y divide-slate-100">
                  {(activeDetailItem.deal.statusHistory || []).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900">
                          {entry.fromStage ? (
                            <span className="inline-flex items-center gap-1">
                              <span>{pTxt.stages[entry.fromStage]?.shortLabel || entry.fromStage}</span>
                              <ArrowRight className="h-3 w-3 text-slate-400" />
                              <span>{pTxt.stages[entry.toStage]?.shortLabel || entry.toStage}</span>
                            </span>
                          ) : (
                            pTxt.stages[entry.toStage]?.label || entry.toStage
                          )}
                        </div>
                        {entry.note && <div className="text-[11px] text-slate-600">{entry.note}</div>}
                      </div>
                      <div className="text-[11px] text-slate-500 sm:text-right shrink-0">
                        <span>{entry.actorFullName}</span> ·{' '}
                        <span className="font-mono tabular-nums">
                          {new Date(entry.timestamp).toLocaleString(intlLocale, {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
