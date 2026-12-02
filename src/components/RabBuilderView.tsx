import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FileUp,
  FolderPlus,
  GitBranch,
  Info,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  AhspRecipe,
  PipelineDeal,
  ProjectSector,
  ProjectStatus,
  RabLineItem,
  RabProject,
  RabSourceType,
  ResourceCategory,
  UnitPriceItem,
  WbsDivision,
} from '../types/rab.ts';
import {
  type ComputedLineItem,
  type ComputedProjectSummary,
  PROJECT_SECTOR_OPTIONS,
  computeAhspUnitPrice,
  evaluateProjectCompileReadiness,
  formatIDR,
  formatNumber,
  isApprovedRecord,
  syncProjectSCurveWithWbs,
} from '../utils/calculations.ts';
import { DualControlStatusBadge } from './DualControlBadge.tsx';
import { getLatestRevisionCode } from '../utils/rabVersioning.ts';
import {
  sanitizeCode,
  sanitizeOptionalPhone,
  sanitizeText,
  validateLineItem,
  validateStrictNumber,
} from '../utils/validation.ts';

interface RabBuilderViewProps {
  summary: ComputedProjectSummary;
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  canEdit?: boolean;
  canApprove?: boolean;
  linkedPipelineDeal?: PipelineDeal;
  onBackToPipeline?: () => void;
  onUpdateProject: (updated: RabProject) => Promise<void>;
  onOpenEditProject: () => void;
  onOpenApproveModal: () => void;
  onOpenImportModal: () => void;
  onOpenVersionHistory?: () => void;
}

export function RabBuilderView({
  summary,
  unitPrices,
  ahspRecipes,
  canEdit = true,
  canApprove = true,
  linkedPipelineDeal,
  onBackToPipeline,
  onUpdateProject,
  onOpenEditProject,
  onOpenApproveModal,
  onOpenImportModal,
  onOpenVersionHistory,
}: RabBuilderViewProps) {
  const { project } = summary;
  const { t, language } = useLanguage();
  const nav = useOptionalNavigation();
  const r = t.costEngineering.rab;
  const revisionCount = Array.isArray(project.revisions) ? project.revisions.length : 0;
  const latestRevisionCode = getLatestRevisionCode(project);
  const { compactMode, compactRevision, fieldMode } = useUiDensity();
  const [collapsedDivs, setCollapsedDivs] = useState<Record<string, boolean>>(() => {
    if (!compactMode) return {};
    const initial: Record<string, boolean> = {};
    for (const d of project.divisions) {
      initial[d.id] = true;
    }
    return initial;
  });

  useEffect(() => {
    if (compactRevision > 0) {
      if (compactMode) {
        const next: Record<string, boolean> = {};
        for (const d of project.divisions) {
          next[d.id] = true;
        }
        setCollapsedDivs(next);
      } else {
        setCollapsedDivs({});
      }
    }
  }, [compactRevision, compactMode, project.divisions]);

  const [searchQuery, setSearchQuery] = useState('');
  const [manualTableMode, setManualTableMode] = useState(false);
  const [showAddDivision, setShowAddDivision] = useState(false);
  const [newDivCode, setNewDivCode] = useState('');
  const [newDivName, setNewDivName] = useState('');
  const [newDivProjectPic, setNewDivProjectPic] = useState('');
  const [newDivFieldPic, setNewDivFieldPic] = useState('');
  const [newDivOfficePhone, setNewDivOfficePhone] = useState('');
  const [newDivMobilePhone, setNewDivMobilePhone] = useState('');
  const [newDivOfficeAddress, setNewDivOfficeAddress] = useState('');
  const [editingDivId, setEditingDivId] = useState<string | null>(null);
  const [editDivCode, setEditDivCode] = useState('');
  const [editDivName, setEditDivName] = useState('');
  const [editDivProjectPic, setEditDivProjectPic] = useState('');
  const [editDivFieldPic, setEditDivFieldPic] = useState('');
  const [editDivOfficePhone, setEditDivOfficePhone] = useState('');
  const [editDivMobilePhone, setEditDivMobilePhone] = useState('');
  const [editDivOfficeAddress, setEditDivOfficeAddress] = useState('');

  // Item modal state
  const [itemModalDivId, setItemModalDivId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<RabLineItem | null>(null);
  const [formCode, setFormCode] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formUnit, setFormUnit] = useState('m3');
  const [formVolume, setFormVolume] = useState<number>(1);
  const [formSourceType, setFormSourceType] = useState<RabSourceType>('ahsp');
  const [formSourceId, setFormSourceId] = useState<string>('');
  const [formCustomPrice, setFormCustomPrice] = useState<number>(0);
  const [formCategoryOverride, setFormCategoryOverride] = useState<ResourceCategory>('jasa');
  const [formOverhead, setFormOverhead] = useState<number>(0);
  const [formNotes, setFormNotes] = useState('');

  // Price breakdown inspector & error feedback
  const [inspectItem, setInspectItem] = useState<ComputedLineItem | null>(null);
  const [confirmDeleteDivId, setConfirmDeleteDivId] = useState<string | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const [itemModalError, setItemModalError] = useState<string | null>(null);

  const approvedUnitPrices = useMemo(
    () => unitPrices.filter(isApprovedRecord),
    [unitPrices],
  );
  const approvedAhspRecipes = useMemo(
    () => ahspRecipes.filter(isApprovedRecord),
    [ahspRecipes],
  );
  const unitPriceMap = useMemo(
    () => new Map(unitPrices.map((u) => [u.id, u])),
    [unitPrices],
  );
  const ahspMap = useMemo(
    () => new Map(ahspRecipes.map((a) => [a.id, a])),
    [ahspRecipes],
  );

  const allComputedLineItems = useMemo(
    () => summary.divisions.flatMap((d) => d.items),
    [summary.divisions],
  );

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'rab_item') {
      const found = allComputedLineItems.find((ci) => ci.item.id === detail.id) || null;
      setInspectItem(found);
    } else if (!detail) {
      setInspectItem(null);
    }
  }, [nav?.location.detail, allComputedLineItems]);

  const openInspectModal = (ci: ComputedLineItem) => {
    setInspectItem(ci);
    nav?.openDetail({
      kind: 'rab_item',
      id: ci.item.id,
      label: `${ci.item.code} ${ci.item.description}`,
    });
  };

  const closeInspectModal = () => {
    setInspectItem(null);
    if (nav?.location.detail?.kind === 'rab_item') {
      nav.closeDetail();
    }
  };

  const toggleDivision = (divId: string) => {
    setCollapsedDivs((prev) => ({ ...prev, [divId]: !prev[divId] }));
  };

  const handleProjectFieldChange = async (patch: Partial<RabProject>) => {
    if (!canEdit) return;
    setViewError(null);
    try {
      if (patch.regionalIndex !== undefined) {
        validateStrictNumber(patch.regionalIndex, {
          label: t.validation.ikwLabel,
          min: 0.5,
          max: 3.0,
          allowZero: false,
          lang: language,
        });
      }
      if (patch.taxPercent !== undefined) {
        validateStrictNumber(patch.taxPercent, {
          label: t.validation.taxLabel,
          min: 0,
          max: 25,
          allowZero: true,
          lang: language,
        });
      }
      await onUpdateProject({
        ...project,
        ...patch,
      });
    } catch (err) {
      setViewError(err instanceof Error ? err.message : r.errParamUpdate);
    }
  };

  const handleAddDivision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setViewError(null);
    try {
      const code = sanitizeCode(
        newDivCode.trim() || `DIV-${project.divisions.length + 1}`,
        r.newDivCodeLabel,
        40,
        language,
      );
      const name = sanitizeText(newDivName, 200, { lang: language });
      if (name.length < 2) {
        throw new Error(r.errDivMinChars);
      }
      const newDiv: WbsDivision = {
        id: `div-${Date.now()}`,
        code,
        name,
        projectPicName: sanitizeText(newDivProjectPic, 120, { lang: language }) || undefined,
        fieldPicName: sanitizeText(newDivFieldPic, 120, { lang: language }) || undefined,
        officePhone: sanitizeOptionalPhone(newDivOfficePhone, r.newDivPhoneLabel, language),
        mobilePhone: sanitizeOptionalPhone(newDivMobilePhone, r.newDivMobileLabel, language),
        officeAddress: sanitizeText(newDivOfficeAddress, 250, { lang: language }) || undefined,
        items: [],
      };
      await onUpdateProject({
        ...project,
        divisions: [...project.divisions, newDiv],
      });
      setNewDivCode('');
      setNewDivName('');
      setNewDivProjectPic('');
      setNewDivFieldPic('');
      setNewDivOfficePhone('');
      setNewDivMobilePhone('');
      setNewDivOfficeAddress('');
      setShowAddDivision(false);
    } catch (err) {
      setViewError(err instanceof Error ? err.message : r.errAddDiv);
    }
  };

  const handleDeleteDivision = async (divId: string) => {
    if (!canEdit) return;
    setViewError(null);
    try {
      await onUpdateProject({
        ...project,
        divisions: project.divisions.filter((d) => d.id !== divId),
      });
      setConfirmDeleteDivId(null);
    } catch (err) {
      setViewError(err instanceof Error ? err.message : r.errDeleteDiv);
    }
  };

  const handleStartEditDivision = (div: WbsDivision) => {
    if (!canEdit) return;
    setEditingDivId(div.id);
    setEditDivCode(div.code);
    setEditDivName(div.name);
    setEditDivProjectPic(div.projectPicName || '');
    setEditDivFieldPic(div.fieldPicName || '');
    setEditDivOfficePhone(div.officePhone || '');
    setEditDivMobilePhone(div.mobilePhone || '');
    setEditDivOfficeAddress(div.officeAddress || '');
  };

  const handleSaveDivisionEdit = async (divId: string) => {
    if (!canEdit) return;
    setViewError(null);
    try {
      const existing = project.divisions.find((d) => d.id === divId);
      const code = sanitizeCode(
        editDivCode.trim() || existing?.code || 'DIV-1',
        r.newDivCodeLabel,
        40,
        language,
      );
      const name = sanitizeText(editDivName, 200, { lang: language });
      if (name.length < 2) {
        throw new Error(r.errDivMinChars);
      }
      await onUpdateProject({
        ...project,
        divisions: project.divisions.map((d) =>
          d.id === divId
            ? {
                ...d,
                code,
                name,
                projectPicName:
                  sanitizeText(editDivProjectPic, 120, { lang: language }) || undefined,
                fieldPicName:
                  sanitizeText(editDivFieldPic, 120, { lang: language }) || undefined,
                officePhone: sanitizeOptionalPhone(editDivOfficePhone, r.newDivPhoneLabel, language),
                mobilePhone: sanitizeOptionalPhone(editDivMobilePhone, r.newDivMobileLabel, language),
                officeAddress:
                  sanitizeText(editDivOfficeAddress, 250, { lang: language }) || undefined,
              }
            : d,
        ),
      });
      setEditingDivId(null);
    } catch (err) {
      setViewError(err instanceof Error ? err.message : r.errUpdateDiv);
    }
  };

  const openAddItemModal = (divId: string) => {
    if (!canEdit) return;
    const div = project.divisions.find((d) => d.id === divId);
    const nextIdx = (div?.items.length || 0) + 1;
    const defaultAhsp =
      approvedAhspRecipes.find((a) => a.sector === project.sector) || approvedAhspRecipes[0];
    setItemModalError(null);
    setItemModalDivId(divId);
    setEditingItem(null);
    setFormCode(`${nextIdx}.1`);
    setFormDesc(defaultAhsp ? defaultAhsp.name : '');
    setFormUnit(defaultAhsp ? defaultAhsp.outputUnit : 'unit');
    setFormVolume(10);
    setFormSourceType(defaultAhsp ? 'ahsp' : 'unit_price');
    setFormSourceId(defaultAhsp ? defaultAhsp.id : approvedUnitPrices[0]?.id || '');
    setFormCustomPrice(0);
    setFormCategoryOverride('jasa');
    setFormOverhead(0);
    setFormNotes('');
  };

  const openEditItemModal = (divId: string, item: RabLineItem) => {
    if (!canEdit) return;
    setItemModalError(null);
    setItemModalDivId(divId);
    setEditingItem(item);
    setFormCode(item.code);
    setFormDesc(item.description);
    setFormUnit(item.unit);
    setFormVolume(item.volume);
    setFormSourceType(item.sourceType);
    setFormSourceId(item.sourceId || '');
    setFormCustomPrice(item.customUnitPrice || 0);
    setFormCategoryOverride(item.categoryOverride || 'jasa');
    setFormOverhead(item.overheadPercent || 0);
    setFormNotes(item.notes || '');
  };

  const handleSelectSourceType = (nextType: RabSourceType) => {
    setFormSourceType(nextType);
    if (nextType === 'ahsp') {
      const first =
        approvedAhspRecipes.find((a) => a.sector === project.sector) || approvedAhspRecipes[0];
      if (first) {
        setFormSourceId(first.id);
        setFormUnit(first.outputUnit);
        if (!editingItem) setFormDesc(first.name);
      }
    } else if (nextType === 'unit_price') {
      const first =
        approvedUnitPrices.find((u) => u.sectorTags.includes(project.sector)) ||
        approvedUnitPrices[0];
      if (first) {
        setFormSourceId(first.id);
        setFormUnit(first.unit);
        if (!editingItem) setFormDesc(first.name);
      }
    }
  };

  const handleSourceIdChange = (nextId: string) => {
    setFormSourceId(nextId);
    if (formSourceType === 'ahsp') {
      const recipe = ahspMap.get(nextId);
      if (recipe) {
        setFormUnit(recipe.outputUnit);
        if (!editingItem) setFormDesc(recipe.name);
      }
    } else if (formSourceType === 'unit_price') {
      const up = unitPriceMap.get(nextId);
      if (up) {
        setFormUnit(up.unit);
        if (!editingItem) setFormDesc(up.name);
      }
    }
  };

  const previewModalUnitPrice = useMemo(() => {
    let base = 0;
    if (formSourceType === 'ahsp') {
      const recipe = ahspMap.get(formSourceId);
      if (recipe) {
        base = computeAhspUnitPrice(recipe, unitPriceMap, project.regionalIndex).totalWithOverhead;
      }
    } else if (formSourceType === 'unit_price') {
      const up = unitPriceMap.get(formSourceId);
      if (up) {
        base = up.basePrice * project.regionalIndex;
      }
    } else {
      base = formCustomPrice;
    }
    return base * (1 + (formOverhead || 0) / 100);
  }, [
    formSourceType,
    formSourceId,
    formCustomPrice,
    formOverhead,
    ahspMap,
    unitPriceMap,
    project.regionalIndex,
  ]);

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !itemModalDivId) return;
    setItemModalError(null);
    try {
      const nextItem = validateLineItem(
        {
          id: editingItem?.id || `item-${Date.now()}`,
          code: formCode.trim() || '1.1',
          description: formDesc,
          unit: formUnit,
          volume: formVolume,
          sourceType: formSourceType,
          sourceId: formSourceType !== 'custom' ? formSourceId : undefined,
          customUnitPrice: formSourceType === 'custom' ? formCustomPrice : undefined,
          categoryOverride: formSourceType === 'custom' ? formCategoryOverride : undefined,
          overheadPercent: formOverhead,
          actualCost: editingItem?.actualCost || 0,
          physicalProgress: editingItem?.physicalProgress || 0,
          notes: formNotes,
        },
        r.colDescription,
        language,
      );

      const nextDivisions = project.divisions.map((div) => {
        if (div.id !== itemModalDivId) return div;
        const exists = div.items.some((i) => i.id === nextItem.id);
        return {
          ...div,
          items: exists
            ? div.items.map((i) => (i.id === nextItem.id ? nextItem : i))
            : [...div.items, nextItem],
        };
      });

      await onUpdateProject(
        syncProjectSCurveWithWbs({ ...project, divisions: nextDivisions }, unitPrices, ahspRecipes),
      );
      setItemModalDivId(null);
    } catch (err) {
      setItemModalError(err instanceof Error ? err.message : r.errSaveItem);
    }
  };

  const handleInlineItemUpdate = async (
    divId: string,
    itemId: string,
    patch: Partial<RabLineItem>,
  ) => {
    if (!canEdit) return;
    setViewError(null);
    try {
      const nextDivisions = project.divisions.map((div) => {
        if (div.id !== divId) return div;
        return {
          ...div,
          items: div.items.map((it) =>
            it.id === itemId
              ? validateLineItem({ ...it, ...patch }, `${r.colCode} ${it.code}`, language)
              : it,
          ),
        };
      });
      await onUpdateProject(
        syncProjectSCurveWithWbs({ ...project, divisions: nextDivisions }, unitPrices, ahspRecipes),
      );
    } catch (err) {
      setViewError(err instanceof Error ? err.message : r.errInlineUpdateItem);
    }
  };

  const handleDeleteItem = async (divId: string, itemId: string) => {
    if (!canEdit) return;
    setViewError(null);
    try {
      const nextDivisions = project.divisions.map((div) => {
        if (div.id !== divId) return div;
        return {
          ...div,
          items: div.items.filter((it) => it.id !== itemId),
        };
      });
      await onUpdateProject(
        syncProjectSCurveWithWbs({ ...project, divisions: nextDivisions }, unitPrices, ahspRecipes),
      );
    } catch (err) {
      setViewError(err instanceof Error ? err.message : r.errDeleteItem);
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const compileCheck = useMemo(
    () => evaluateProjectCompileReadiness(summary, language),
    [summary, language],
  );
  const approval = project.estimatorApproval;

  return (
    <div className="space-y-5">
      {project.isPipelineDraft && (
        <div className="flex flex-col gap-3 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 min-w-0">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
            <div className="min-w-0">
              <div className="font-semibold text-blue-950">{r.pipelineDraftBannerTitle}</div>
              <p className="mt-0.5 text-blue-900">
                {r.pipelineDraftBannerDesc(
                  linkedPipelineDeal?.prospectCode || project.code,
                  linkedPipelineDeal?.clientName || project.client,
                )}
              </p>
            </div>
          </div>
          {onBackToPipeline && (
            <button
              type="button"
              onClick={onBackToPipeline}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 sm:self-center whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {r.backToPipelineBtn}
            </button>
          )}
        </div>
      )}

      {/* Project Configuration & Regional Multiplier Bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs leading-relaxed text-slate-500">
              <span className="font-mono font-semibold text-slate-700">{project.code}</span>
              <span aria-hidden="true">·</span>
              <span>{t.domain.sectors[project.sector].label}</span>
              {project.subType && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{project.subType}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{project.location}</span>
              <span aria-hidden="true">·</span>
              {approval?.status === 'approved' ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {t.rabAndPm.approvedByEstimator(approval.approvedByUsername || 'estimator')}
                </span>
              ) : approval?.status === 'revision_requested' ? (
                <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {t.rabAndPm.revisionNeeded(approval.approvedByUsername || 'estimator')}
                </span>
              ) : (
                <span className="font-medium text-slate-600">{t.rabAndPm.notApprovedByEstimator}</span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">{project.name}</h1>
              <DualControlStatusBadge status={project.approvalStatus} />
              <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                <GitBranch className="h-3 w-3 text-slate-500" />
                {latestRevisionCode}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <NavigationControlBar />
            <div>
              <label
                htmlFor="sector-select"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.rabAndPm.projectSectorLabel}
              </label>
              <select
                id="sector-select"
                disabled={!canEdit}
                value={project.sector}
                onChange={(e) =>
                  handleProjectFieldChange({ sector: e.target.value as ProjectSector })
                }
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
              >
                {PROJECT_SECTOR_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {t.domain.sectors[opt.id].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ikw-input"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.rabAndPm.regionalIndexLabel}
              </label>
              <input
                id="ikw-input"
                type="number"
                disabled={!canEdit}
                min={0.5}
                max={2.5}
                step={0.01}
                value={project.regionalIndex}
                onChange={(e) =>
                  handleProjectFieldChange({
                    regionalIndex: Math.max(0.5, Number(e.target.value) || 1),
                  })
                }
                className="w-24 rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-xs font-medium text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="ppn-input"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.rabAndPm.taxPercentLabel}
              </label>
              <input
                id="ppn-input"
                type="number"
                disabled={!canEdit}
                min={0}
                max={25}
                step={0.5}
                value={project.taxPercent}
                onChange={(e) =>
                  handleProjectFieldChange({
                    taxPercent: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-20 rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-xs font-medium text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="status-select"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {r.statusProjectLabel}
              </label>
              <select
                id="status-select"
                disabled={!canEdit}
                value={project.status}
                onChange={(e) =>
                  handleProjectFieldChange({ status: e.target.value as ProjectStatus })
                }
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
              >
                <option value="Perencanaan">{t.domain.projectStatuses.Perencanaan}</option>
                <option value="Review">{t.domain.projectStatuses.Review}</option>
                <option value="Berjalan">{t.domain.projectStatuses.Berjalan}</option>
                <option value="Selesai">{t.domain.projectStatuses.Selesai}</option>
              </select>
            </div>

            {canEdit && (
              <button
                type="button"
                onClick={onOpenEditProject}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Pencil className="h-3.5 w-3.5" />
                {r.editDetailsBtn}
              </button>
            )}
          </div>
        </div>

        {viewError && (
          <div
            role="alert"
            className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {viewError}
            </span>
            <button
              type="button"
              onClick={() => setViewError(null)}
              className="rounded p-0.5 text-red-500 hover:bg-red-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Toolbar: Search, Manual Edit Mode & Add Division */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={r.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <>
                <button
                  type="button"
                  onClick={() => setManualTableMode((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    manualTableMode
                      ? 'border-blue-700 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {manualTableMode ? r.manualModeActive : r.manualModeInactive}
                </button>

                <button
                  type="button"
                  onClick={onOpenImportModal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  {r.importDocBtn}
                </button>

                <button
                  type="button"
                  onClick={() => setShowAddDivision(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  {r.addDivBtn}
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                <Info className="h-3.5 w-3.5 shrink-0" />
                {r.readOnlyInquiryBadge}
              </span>
            )}

            {onOpenVersionHistory && (
              <button
                type="button"
                onClick={onOpenVersionHistory}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <GitBranch className="h-3.5 w-3.5 text-blue-700" />
                {revisionCount > 0
                  ? t.rabVersioning.openHistoryCountBtn(revisionCount, latestRevisionCode)
                  : t.rabVersioning.openHistoryBtn}
              </button>
            )}

            {canApprove && (
              <button
                type="button"
                onClick={onOpenApproveModal}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  approval?.status === 'approved'
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-blue-700 text-white hover:bg-blue-800'
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                {approval?.status === 'approved' ? r.approvedEstimatorBtn : r.compileAndApproveBtn}
              </button>
            )}
          </div>
        </div>

        {showAddDivision && (
          <form
            onSubmit={handleAddDivision}
            className="mt-4 space-y-3.5 rounded-lg border border-slate-200 bg-slate-50 p-4"
          >
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {r.newDivCodeLabel}
                </label>
                <input
                  type="text"
                  value={newDivCode}
                  onChange={(e) => setNewDivCode(e.target.value)}
                  placeholder={`DIV-${project.divisions.length + 1}`}
                  className="w-28 rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="min-w-0 flex-1 sm:min-w-[240px]">
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {r.newDivNameLabel}
                </label>
                <input
                  type="text"
                  required
                  value={newDivName}
                  onChange={(e) => setNewDivName(e.target.value)}
                  placeholder={r.newDivNamePlaceholder}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {r.newDivPicProjLabel}
                </label>
                <input
                  type="text"
                  value={newDivProjectPic}
                  onChange={(e) => setNewDivProjectPic(e.target.value)}
                  placeholder={r.newDivPicProjPlaceholder}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {r.newDivPicFieldLabel}
                </label>
                <input
                  type="text"
                  value={newDivFieldPic}
                  onChange={(e) => setNewDivFieldPic(e.target.value)}
                  placeholder={r.newDivPicFieldPlaceholder}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {r.newDivPhoneLabel}
                </label>
                <input
                  type="tel"
                  value={newDivOfficePhone}
                  onChange={(e) => setNewDivOfficePhone(e.target.value)}
                  placeholder="(021) xxx-xxxx"
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {r.newDivMobileLabel}
                </label>
                <input
                  type="tel"
                  value={newDivMobilePhone}
                  onChange={(e) => setNewDivMobilePhone(e.target.value)}
                  placeholder="08xx-xxxx-xxxx"
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 sm:min-w-[240px]">
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {r.newDivAddressLabel}
                </label>
                <input
                  type="text"
                  value={newDivOfficeAddress}
                  onChange={(e) => setNewDivOfficeAddress(e.target.value)}
                  placeholder={r.newDivAddressPlaceholder}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                >
                  {r.saveDivBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddDivision(false)}
                  className="rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                >
                  {t.common.cancel}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Hierarchical WBS Divisions & BoQ Table */}
      <div className="space-y-4">
        {summary.divisions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-sm font-medium text-slate-700">{r.emptyWbsTitle}</p>
            <p className="mt-1 text-xs text-slate-500">{r.emptyWbsDesc}</p>
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowAddDivision(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                {r.createFirstDivBtn}
              </button>
            )}
          </div>
        ) : (
          summary.divisions.map((div) => {
            const isCollapsed = !!collapsedDivs[div.division.id];
            const filteredItems = query
              ? div.items.filter(
                  (ci) =>
                    ci.item.description.toLowerCase().includes(query) ||
                    ci.item.code.toLowerCase().includes(query) ||
                    ci.sourceLabel.toLowerCase().includes(query),
                )
              : div.items;

            if (query && filteredItems.length === 0) return null;

            return (
              <section
                key={div.division.id}
                className="overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
                  {editingDivId === div.division.id ? (
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={editDivCode}
                          onChange={(e) => setEditDivCode(e.target.value)}
                          aria-label={r.newDivCodeLabel}
                          className="w-24 rounded-md border border-blue-600 bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-900 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editDivName}
                          onChange={(e) => setEditDivName(e.target.value)}
                          aria-label={r.newDivNameLabel}
                          className="min-w-[220px] flex-1 rounded-md border border-blue-600 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveDivisionEdit(div.division.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-800"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {t.common.save}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDivId(null)}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                        <input
                          type="text"
                          value={editDivProjectPic}
                          onChange={(e) => setEditDivProjectPic(e.target.value)}
                          placeholder={r.newDivPicProjPlaceholder}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:border-blue-600 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editDivFieldPic}
                          onChange={(e) => setEditDivFieldPic(e.target.value)}
                          placeholder={r.newDivPicFieldPlaceholder}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:border-blue-600 focus:outline-none"
                        />
                        <input
                          type="tel"
                          value={editDivOfficePhone}
                          onChange={(e) => setEditDivOfficePhone(e.target.value)}
                          placeholder={r.newDivPhoneLabel}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs focus:border-blue-600 focus:outline-none"
                        />
                        <input
                          type="tel"
                          value={editDivMobilePhone}
                          onChange={(e) => setEditDivMobilePhone(e.target.value)}
                          placeholder={r.newDivMobileLabel}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs focus:border-blue-600 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editDivOfficeAddress}
                          onChange={(e) => setEditDivOfficeAddress(e.target.value)}
                          placeholder={r.newDivAddressLabel}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleDivision(div.division.id)}
                      className="flex min-w-0 flex-1 flex-col items-start text-left"
                    >
                      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                        <span className="font-mono text-xs font-semibold text-blue-700 shrink-0">
                          {div.division.code}
                        </span>
                        <span
                          title={div.division.name}
                          className="max-w-full truncate text-sm font-semibold text-slate-900"
                        >
                          {div.division.name}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums shrink-0">
                          {r.divStats(div.items.length, div.physicalProgressPercent.toFixed(1))}
                        </span>
                      </div>
                      {!fieldMode &&
                        (div.division.projectPicName ||
                          div.division.fieldPicName ||
                          div.division.officePhone ||
                          div.division.mobilePhone ||
                          div.division.officeAddress) && (
                        <div className="mt-1 pl-6 text-[11px] leading-relaxed text-slate-500 break-words">
                          {t.dashboard.printReport.picProjectLabel}{' '}
                          {div.division.projectPicName || '-'} ·{' '}
                          {t.dashboard.printReport.picFieldLabel}{' '}
                          {div.division.fieldPicName || '-'} ·{' '}
                          {t.dashboard.printReport.officePhoneMobileLabel}{' '}
                          <span className="font-mono">{div.division.officePhone || '-'}</span> /{' '}
                          <span className="font-mono">{div.division.mobilePhone || '-'}</span>
                          {div.division.officeAddress ? ` · ${div.division.officeAddress}` : ''}
                        </div>
                      )}
                    </button>
                  )}

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(div.totalBudget, language)}
                    </span>

                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStartEditDivision(div.division)}
                          aria-label={r.editDivAria(div.division.name)}
                          className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          title={r.editDivTitle}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openAddItemModal(div.division.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {r.addItemBtn}
                        </button>

                        {confirmDeleteDivId === div.division.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteDivision(div.division.id)}
                              className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700"
                            >
                              {t.common.delete}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDivId(null)}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDivId(div.division.id)}
                            aria-label={r.deleteDivAria(div.division.name)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {!isCollapsed && (
                  <div className={fieldMode ? 'p-3 sm:p-4' : 'max-h-[420px] overflow-x-auto overflow-y-auto scroll-thin'}>
                    {filteredItems.length === 0 ? (
                      <div className="px-5 py-6 text-center text-xs text-slate-500">
                        {r.divEmptyItems}
                      </div>
                    ) : fieldMode ? (
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {filteredItems.map((ci) => {
                          const statusColor =
                            ci.budgetStatus === 'Sesuai Anggaran'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : ci.budgetStatus === 'Waspada Deviasi'
                                ? 'border-amber-300 bg-amber-50 text-amber-950'
                                : 'border-rose-300 bg-rose-50 text-rose-900';

                          return (
                            <article
                              key={ci.item.id}
                              className="rounded-xl border border-slate-300 bg-white p-4 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-xs font-bold text-blue-800">
                                  {ci.item.code} · {ci.item.unit}
                                </span>
                                <span className={`rounded border px-2 py-0.5 text-xs font-semibold ${statusColor}`}>
                                  {t.domain.budgetStatuses[ci.budgetStatus] || ci.budgetStatus}
                                </span>
                              </div>

                              <div>
                                {canEdit ? (
                                  <button
                                    type="button"
                                    onClick={() => openEditItemModal(div.division.id, ci.item)}
                                    className="text-left text-base font-bold leading-snug text-slate-950 hover:text-blue-700"
                                  >
                                    {ci.item.description}
                                  </button>
                                ) : (
                                  <h4 className="text-base font-bold leading-snug text-slate-950">
                                    {ci.item.description}
                                  </h4>
                                )}
                                <div className="mt-0.5 truncate font-mono text-xs font-medium text-slate-600">
                                  {ci.sourceLabel}
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
                                <div>
                                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                                    {r.colVolume} ({ci.item.unit})
                                  </label>
                                  {canEdit ? (
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      aria-label={`${r.colVolume} ${ci.item.description}`}
                                      value={ci.item.volume}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          volume: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm font-bold text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none"
                                    />
                                  ) : (
                                    <div className="font-mono text-base font-bold text-slate-950 tabular-nums">
                                      {formatNumber(ci.item.volume, 2, language)}
                                    </div>
                                  )}
                                </div>

                                <div>
                                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                                    {r.colPhysicalPct}
                                  </label>
                                  {canEdit ? (
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      step={1}
                                      aria-label={`${r.colPhysicalPct} ${ci.item.description}`}
                                      value={ci.item.physicalProgress}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          physicalProgress: Math.min(
                                            100,
                                            Math.max(0, Number(e.target.value) || 0),
                                          ),
                                        })
                                      }
                                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm font-bold text-blue-800 tabular-nums focus:border-blue-600 focus:outline-none"
                                    />
                                  ) : (
                                    <div className="font-mono text-base font-bold text-blue-800 tabular-nums">
                                      {ci.item.physicalProgress}%
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
                                <div className="font-mono tabular-nums">
                                  <div className="font-sans text-[11px] font-medium text-slate-600">
                                    {r.colIkwPrice}: {formatIDR(ci.resolvedUnitPrice, language)}
                                  </div>
                                  <div className="text-sm font-bold text-slate-950">
                                    {formatIDR(ci.totalBudget, language)}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2">
                                  {canEdit ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => openEditItemModal(div.division.id, ci.item)}
                                        className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                                      >
                                        {t.common.edit}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteItem(div.division.id, ci.item.id)}
                                        aria-label={r.deleteItemAria(ci.item.description)}
                                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setInspectItem(ci)}
                                      className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                                    >
                                      {r.detailsBtn}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <table className="w-full min-w-[1080px] border-collapse text-left text-xs text-slate-700">
                        <thead className="sticky top-0 z-10 bg-slate-50">
                          <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                            <th className="min-w-[76px] py-2.5 pl-4 pr-3">{r.colCode}</th>
                            <th className="min-w-[240px] px-3 py-2.5">{r.colDescription}</th>
                            <th className="min-w-[68px] px-3 py-2.5 text-center">{r.colUnit}</th>
                            <th className="min-w-[96px] px-3 py-2.5 text-right">{r.colVolume}</th>
                            <th className="min-w-[136px] px-3 py-2.5 text-right">{r.colIkwPrice}</th>
                            <th className="min-w-[140px] px-3 py-2.5 text-right">{r.colTotalPrice}</th>
                            <th className="min-w-[84px] px-3 py-2.5 text-right">{r.colPhysicalPct}</th>
                            <th className="min-w-[136px] px-3 py-2.5 text-right">{r.colRealization}</th>
                            <th className="min-w-[120px] px-3 py-2.5">{r.colStatus}</th>
                            <th className="min-w-[96px] py-2.5 pl-3 pr-4 text-right">{r.colAction}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredItems.map((ci) => {
                            const statusColor =
                              ci.budgetStatus === 'Sesuai Anggaran'
                                ? 'text-emerald-700'
                                : ci.budgetStatus === 'Waspada Deviasi'
                                  ? 'text-amber-700'
                                  : 'text-red-700';

                            return (
                              <tr key={ci.item.id} className="hover:bg-slate-50/80">
                                <td className="py-2.5 pl-4 pr-2 font-mono font-medium text-slate-600 whitespace-nowrap">
                                  {manualTableMode ? (
                                    <input
                                      type="text"
                                      aria-label={`${r.colCode} ${ci.item.code}`}
                                      value={ci.item.code}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          code: e.target.value,
                                        })
                                      }
                                      className="w-16 rounded border border-slate-200 bg-white px-1.5 py-1 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  ) : (
                                    ci.item.code
                                  )}
                                </td>
                                <td className="px-3 py-2.5 max-w-md">
                                  {canEdit && manualTableMode ? (
                                    <input
                                      type="text"
                                      aria-label={`${r.colDescription} ${ci.item.description}`}
                                      value={ci.item.description}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          description: e.target.value,
                                        })
                                      }
                                      className="w-full min-w-[200px] rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  ) : canEdit ? (
                                    <button
                                      type="button"
                                      title={ci.item.description}
                                      onClick={() => openEditItemModal(div.division.id, ci.item)}
                                      className="line-clamp-2 text-left font-medium leading-relaxed text-slate-900 hover:text-blue-700"
                                    >
                                      {ci.item.description}
                                    </button>
                                  ) : (
                                    <span
                                      title={ci.item.description}
                                      className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                                    >
                                      {ci.item.description}
                                    </span>
                                  )}
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] leading-relaxed text-slate-500">
                                    <span
                                      title={ci.sourceLabel}
                                      className="max-w-[200px] truncate font-mono text-slate-600"
                                    >
                                      {ci.sourceLabel}
                                    </span>
                                    {ci.item.overheadPercent > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="tabular-nums">
                                        {r.markupLabel(ci.item.overheadPercent)}
                                      </span>
                                      </>
                                    )}
                                    {ci.item.notes && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span
                                          title={ci.item.notes}
                                          className="truncate max-w-[220px]"
                                        >
                                          {ci.item.notes}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2 py-2.5 text-center font-mono text-slate-600 whitespace-nowrap">
                                  {canEdit && manualTableMode ? (
                                    <input
                                      type="text"
                                      aria-label={`${r.colUnit} ${ci.item.description}`}
                                      value={ci.item.unit}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          unit: e.target.value,
                                        })
                                      }
                                      className="w-16 rounded border border-slate-200 bg-white px-1.5 py-1 text-center font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                                    />
                                  ) : (
                                    ci.item.unit
                                  )}
                                </td>
                                <td className="px-2 py-2.5 text-right">
                                  {canEdit ? (
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      aria-label={`${r.colVolume} ${ci.item.description}`}
                                      value={ci.item.volume}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          volume: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className={`w-20 rounded border px-1.5 py-1 text-right font-mono text-slate-900 tabular-nums focus:border-blue-600 focus:bg-white focus:outline-none ${
                                        manualTableMode
                                          ? 'border-slate-200 bg-white'
                                          : 'border-transparent bg-transparent hover:border-slate-200'
                                      }`}
                                    />
                                  ) : (
                                    <span className="font-mono tabular-nums text-slate-900">
                                      {formatNumber(ci.item.volume, 2, language)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                                  {canEdit && (manualTableMode || ci.item.sourceType === 'custom') ? (
                                    <input
                                      type="number"
                                      min={0}
                                      step={1000}
                                      aria-label={`${r.colIkwPrice} ${ci.item.description}`}
                                      value={Math.round(ci.resolvedUnitPrice)}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          sourceType: 'custom',
                                          customUnitPrice: Math.max(0, Number(e.target.value) || 0),
                                          overheadPercent: 0,
                                        })
                                      }
                                      title={r.manualPriceTooltip}
                                      className={`w-32 rounded border px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:bg-white focus:outline-none ${
                                        manualTableMode
                                          ? 'border-slate-200 bg-white'
                                          : 'border-transparent bg-transparent hover:border-slate-200'
                                      }`}
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openInspectModal(ci)}
                                      title={r.inspectPriceTooltip}
                                      className="inline-flex items-center gap-1 whitespace-nowrap hover:text-blue-700"
                                    >
                                      <span>{formatIDR(ci.resolvedUnitPrice, language)}</span>
                                      <Info className="h-3 w-3 text-slate-400" />
                                    </button>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                  {formatIDR(ci.totalBudget, language)}
                                </td>
                                <td className="px-2 py-2.5 text-right">
                                  {canEdit ? (
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      step={1}
                                      aria-label={`${r.colPhysicalPct} ${ci.item.description}`}
                                      value={ci.item.physicalProgress}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          physicalProgress: Math.min(
                                            100,
                                            Math.max(0, Number(e.target.value) || 0),
                                          ),
                                        })
                                      }
                                      className="w-16 rounded border border-transparent bg-transparent px-1.5 py-1 text-right font-mono text-blue-700 font-medium tabular-nums hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                    />
                                  ) : (
                                    <span className="font-mono font-medium text-blue-700 tabular-nums">
                                      {ci.item.physicalProgress}%
                                    </span>
                                  )}
                                </td>
                                <td className="px-2 py-2.5 text-right">
                                  {canEdit ? (
                                    <input
                                      type="number"
                                      min={0}
                                      step={100000}
                                      aria-label={`${r.colRealization} ${ci.item.description}`}
                                      value={ci.item.actualCost}
                                      onChange={(e) =>
                                        handleInlineItemUpdate(div.division.id, ci.item.id, {
                                          actualCost: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-32 rounded border border-transparent bg-transparent px-1.5 py-1 text-right font-mono text-slate-800 tabular-nums hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                    />
                                  ) : (
                                    <span className="font-mono text-slate-800 tabular-nums whitespace-nowrap">
                                      {formatIDR(ci.item.actualCost, language)}
                                    </span>
                                  )}
                                </td>
                                <td
                                  className={`px-3 py-2.5 font-medium whitespace-nowrap ${statusColor}`}
                                >
                                  {t.domain.budgetStatuses[ci.budgetStatus] || ci.budgetStatus}
                                </td>
                                <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                                  {canEdit ? (
                                    <div className="inline-flex items-center justify-end gap-2.5">
                                      <button
                                        type="button"
                                        onClick={() => openEditItemModal(div.division.id, ci.item)}
                                        className="text-blue-700 hover:underline"
                                      >
                                        {t.common.edit}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteItem(div.division.id, ci.item.id)}
                                        aria-label={r.deleteItemAria(ci.item.description)}
                                        className="text-slate-400 hover:text-red-600"
                                      >
                                        <Trash2 className="inline h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setInspectItem(ci)}
                                      className="text-slate-600 hover:text-blue-700"
                                    >
                                      {r.detailsBtn}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>

      {/* Grand Total Summary Recapitulation */}
      <CollapsibleSection
        title={r.recapTitle}
        icon={<ClipboardCheck className="h-4 w-4" />}
        summaryText={r.recapSummary(formatIDR(summary.grandTotalBudget, language), project.taxPercent)}
        defaultOpen={true}
        collapseInCompact={false}
        bodyClassName="p-5"
      >
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="space-y-2 text-xs text-slate-500">
            <p>{r.recapNote(project.regionalIndex.toFixed(2))}</p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span
                className={`font-medium ${
                  compileCheck.isCompiledReady ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {compileCheck.isCompiledReady
                  ? r.readyToApprove(compileCheck.totalDivisions, compileCheck.totalItems)
                  : r.notReadyToApprove(compileCheck.invalidItemCodes.length)}
              </span>
              {canApprove && (
                <button
                  type="button"
                  onClick={onOpenApproveModal}
                  className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  {approval?.status === 'approved' ? r.viewApprovalBtn : r.openApprovalToolsBtn}
                </button>
              )}
            </div>
          </div>

          <div className="w-full max-w-md space-y-2 text-sm">
            <div className="flex items-center justify-between text-slate-600">
              <span>{r.subtotalPreTaxLabel}</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                {formatIDR(summary.subtotalBudget, language)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>{r.vatLabel(project.taxPercent)}</span>
              <span className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                {formatIDR(summary.taxAmount, language)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 text-base font-semibold text-slate-900">
              <span>{r.grandTotalRabLabel}</span>
              <span className="font-mono text-lg text-blue-700 tabular-nums whitespace-nowrap">
                {formatIDR(summary.grandTotalBudget, language)}
              </span>
            </div>
          </div>
        </div>
      </CollapsibleSection>

      {/* Modal Add / Edit BoQ Item */}
      {itemModalDivId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {editingItem ? r.itemModalEditTitle : r.itemModalAddTitle}
              </h3>
              <button
                type="button"
                onClick={() => setItemModalDivId(null)}
                aria-label={t.common.close}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
              {itemModalError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{itemModalError}</span>
                </div>
              )}
              <div>
                <span className="block font-medium text-slate-700 mb-1.5">
                  {r.unitPriceMethodLabel}
                </span>
                <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-200 bg-slate-100 p-1 sm:grid-cols-3">
                  {(
                    [
                      { id: 'ahsp', label: r.methodAhsp },
                      { id: 'unit_price', label: r.methodUnitPrice },
                      { id: 'custom', label: r.methodCustom },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectSourceType(opt.id)}
                      className={`rounded-md px-2.5 py-2 font-medium transition-colors ${
                        formSourceType === opt.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {formSourceType === 'ahsp' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {r.selectAhspLabel}
                  </label>
                  <select
                    value={formSourceId}
                    onChange={(e) => handleSourceIdChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {approvedAhspRecipes.map((rec) => {
                      const val = computeAhspUnitPrice(
                        rec,
                        unitPriceMap,
                        project.regionalIndex,
                      ).totalWithOverhead;
                      return (
                        <option key={rec.id} value={rec.id}>
                          [{rec.code}] {rec.name} — {formatIDR(val, language)} / {rec.outputUnit}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {formSourceType === 'unit_price' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {r.selectUnitPriceLabel}
                  </label>
                  <select
                    value={formSourceId}
                    onChange={(e) => handleSourceIdChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {approvedUnitPrices.map((up) => (
                      <option key={up.id} value={up.id}>
                        [{up.code}] {up.name} —{' '}
                        {formatIDR(up.basePrice * project.regionalIndex, language)} / {up.unit}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {formSourceType === 'custom' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {r.customPriceLabel}
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={formCustomPrice}
                      onChange={(e) => setFormCustomPrice(Number(e.target.value) || 0)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {r.costCategoryLabel}
                    </label>
                    <select
                      value={formCategoryOverride}
                      onChange={(e) => setFormCategoryOverride(e.target.value as ResourceCategory)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                    >
                      {Object.entries(t.domain.categories).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {r.itemCodeLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {r.itemDescLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={formDesc}
                    onChange={(e) => setFormDesc(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {r.itemUnitLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {r.itemVolumeLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={formVolume}
                    onChange={(e) => setFormVolume(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {r.extraOverheadLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={formOverhead}
                    onChange={(e) => setFormOverhead(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">{r.techNotesLabel}</label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder={r.techNotesPlaceholder}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>

              {/* Live Price Preview */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <div className="text-[11px] text-slate-500">
                    {r.effectivePricePreview(project.regionalIndex.toFixed(2))}
                  </div>
                  <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(previewModalUnitPrice, language)} / {formUnit}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-500">{r.estItemBudgetPreview}</div>
                  <div className="font-mono text-sm font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                    {formatIDR(previewModalUnitPrice * formVolume, language)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setItemModalDivId(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800"
                >
                  {editingItem ? r.saveChangesBtn : r.addToRabBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Breakdown Inspector Modal */}
      {inspectItem && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeInspectModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 pr-2">
                <h3 className="text-sm font-semibold text-slate-900">{r.inspectorTitle}</h3>
                <p className="truncate text-xs text-slate-500">
                  {inspectItem.item.code} · {inspectItem.item.description}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <NavigationControlBar compact onBackOverride={closeInspectModal} />
                <button
                  type="button"
                  onClick={closeInspectModal}
                  aria-label={t.common.close}
                  className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <div className="text-slate-500">{r.inspectorSourceLabel}</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900">
                    {inspectItem.sourceLabel}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{r.inspectorIkwLabel}</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                    {project.regionalIndex.toFixed(2)}x
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{r.inspectorEffectivePriceLabel}</div>
                  <div className="mt-0.5 font-mono font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                    {formatIDR(inspectItem.resolvedUnitPrice, language)} / {inspectItem.item.unit}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{r.inspectorFormulaLabel}</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatNumber(inspectItem.item.volume, 2, language)} ×{' '}
                    {formatIDR(inspectItem.resolvedUnitPrice, language)}
                  </div>
                </div>
              </div>

              {inspectItem.item.sourceType === 'ahsp' &&
                inspectItem.item.sourceId &&
                ahspMap.get(inspectItem.item.sourceId) && (
                  <div>
                    <div className="mb-2 font-semibold text-slate-800">
                      {r.inspectorAhspCompTitle}
                    </div>
                    <div className="overflow-x-auto scroll-thin rounded-md border border-slate-200">
                      <table className="w-full min-w-[480px] border-collapse text-left text-xs text-slate-700">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                            <th className="min-w-[180px] px-3 py-2.5 text-left">{r.colResource}</th>
                            <th className="min-w-[84px] px-3 py-2.5 text-right">{r.colCoef}</th>
                            <th className="min-w-[108px] px-3 py-2.5 text-right">{r.colBaseIkw}</th>
                            <th className="min-w-[108px] px-3 py-2.5 text-right">{r.colSubtotal}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {ahspMap.get(inspectItem.item.sourceId)!.components.map((comp) => {
                            const up = unitPriceMap.get(comp.unitPriceId);
                            if (!up) return null;
                            const adjPrice = up.basePrice * project.regionalIndex;
                            return (
                              <tr key={comp.unitPriceId}>
                                <td className="max-w-[220px] px-3 py-2.5 text-slate-700">
                                  <span
                                    title={up.name}
                                    className="line-clamp-2 leading-relaxed"
                                  >
                                    {up.name}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  {comp.coefficient} {up.unit}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  {formatIDR(adjPrice, language)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                                  {formatIDR(comp.coefficient * adjPrice, language)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

              <div className="flex justify-end border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setInspectItem(null)}
                  className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-800"
                >
                  {t.common.close}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
