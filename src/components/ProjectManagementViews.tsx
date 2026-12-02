import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderKanban,
  IdCard,
  MapPin,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type {
  ActiveView,
  AhspRecipe,
  AuthUser,
  DocumentCategory,
  ProgressPeriod,
  ProjectStatus,
  RabProject,
  UnitPriceItem,
  WbsDivision,
} from '../types/rab.ts';
import { type ProjectReconciliationItem } from '../utils/accounting.ts';
import {
  type ComputedProjectSummary,
  type ProjectAlert,
  evaluateProjectCompileReadiness,
  formatCompactIDR,
  formatIDR,
  formatNumber,
  syncProjectSCurveWithWbs,
} from '../utils/calculations.ts';
import {
  sanitizeOptionalPhone,
  sanitizeText,
  validateIsoDate,
  validateStrictNumber,
} from '../utils/validation.ts';
import { canAccessView, getRolePermissions, sanitizeViewForRole } from '../utils/rbac.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { OneTapDailyLogCard } from './OneTapDailyLogCard.tsx';
import { ProjectAlertsPanel } from './ProjectAlertsPanel.tsx';
import { ProjectDocumentsControl } from './ProjectDocumentsControl.tsx';
import { SCurveChart } from './SCurveChart.tsx';

export type ProjectManagementSubView =
  | 'pm_overview'
  | 'pm_planning'
  | 'pm_progress'
  | 'pm_financial'
  | 'pm_reports';

interface ProjectManagementViewProps {
  mode: ProjectManagementSubView;
  summary: ComputedProjectSummary;
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  portfolioSummaries: ComputedProjectSummary[];
  portfolioAlerts: ProjectAlert[];
  currentUser: AuthUser;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  reconciliationByProjectId: Map<string, ProjectReconciliationItem>;
  onSelectProject: (id: string) => void;
  onNavigate: (view: ActiveView) => void;
  onUpdateProject: (updated: RabProject) => Promise<void>;
  onProjectSaved: (updated: RabProject) => void;
  onOpenNewProject: () => void;
  onOpenEditProject: () => void;
  onOpenApproveModal: () => void;
  onOpenPrintReport: () => void;
  onOpenImportModal?: () => void;
  onExportCsv: () => void;
}

const SUB_MENU_IDS: ProjectManagementSubView[] = [
  'pm_overview',
  'pm_planning',
  'pm_progress',
  'pm_financial',
  'pm_reports',
];

function computeDurationDays(startDate: string, endDate: string): number {
  const start = new Date(startDate).getTime();
  const end = new Date(endDate).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)));
}

export const ProjectManagementView = memo(function ProjectManagementView({
  mode,
  summary,
  unitPrices,
  ahspRecipes,
  portfolioSummaries,
  portfolioAlerts,
  currentUser,
  apiFetch,
  reconciliationByProjectId,
  onSelectProject,
  onNavigate,
  onUpdateProject,
  onProjectSaved,
  onOpenNewProject,
  onOpenEditProject,
  onOpenApproveModal,
  onOpenPrintReport,
  onOpenImportModal,
  onExportCsv,
}: ProjectManagementViewProps) {
  const { t, language, intlLocale } = useLanguage();
  const { fieldMode } = useUiDensity();
  const pm = t.projectManagement;
  const { project } = summary;
  const compileCheck = useMemo(() => evaluateProjectCompileReadiness(summary, language), [summary, language]);
  const localizedStages = useMemo(
    () => [
      { id: 'Perencanaan' as ProjectStatus, code: '01', ...t.rabAndPm.pmStages.planning },
      { id: 'Review' as ProjectStatus, code: '02', ...t.rabAndPm.pmStages.review },
      { id: 'Berjalan' as ProjectStatus, code: '03', ...t.rabAndPm.pmStages.running },
      { id: 'Selesai' as ProjectStatus, code: '04', ...t.rabAndPm.pmStages.done },
    ],
    [t],
  );

  const activeReconciliation = useMemo(
    () => reconciliationByProjectId.get(project.id) || null,
    [reconciliationByProjectId, project.id],
  );

  // Local state for Overview filtering
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [sectorFilter, setSectorFilter] = useState<string>('all');

  // Local state for Progress Tracking quick updates & per-division BAST / Identity doc modal
  const [saving, setSaving] = useState(false);
  const [newPeriodLabel, setNewPeriodLabel] = useState('');
  const [newPeriodPlanned, setNewPeriodPlanned] = useState(100);
  const [newPeriodEarned, setNewPeriodEarned] = useState(0);
  const [newPeriodActual, setNewPeriodActual] = useState(0);
  const [docModalContext, setDocModalContext] = useState<{
    division?: WbsDivision;
    category: DocumentCategory;
    heading: string;
  } | null>(null);

  // Draft state for Project-level & Division-level PIC / Contact / Office Address
  const [projContactDraft, setProjContactDraft] = useState({
    projectPicName: project.projectPicName || '',
    fieldPicName: project.fieldPicName || '',
    officePhone: project.officePhone || '',
    mobilePhone: project.mobilePhone || '',
    officeAddress: project.officeAddress || '',
  });
  const [divContactDrafts, setDivContactDrafts] = useState<
    Record<
      string,
      {
        projectPicName: string;
        fieldPicName: string;
        officePhone: string;
        mobilePhone: string;
        officeAddress: string;
      }
    >
  >({});
  const [savedContactNotice, setSavedContactNotice] = useState<string | null>(null);
  const [pmError, setPmError] = useState<string | null>(null);
  const perms = getRolePermissions(currentUser.role);
  const canManageRabAndImport = perms.canManageRabStructure;
  const canCreateProject = perms.canCreateOrDeleteProject;
  const canApproveRab = perms.canApproveRabAndDocuments;
  const canTrackExecution = perms.canTrackPmExecution;
  const canJumpToRab = canAccessView(currentUser.role, 'rab');
  const canJumpToDashboard = canAccessView(currentUser.role, 'dashboard');
  const canJumpToFinance = canAccessView(currentUser.role, 'fin_dashboard');

  useEffect(() => {
    setProjContactDraft({
      projectPicName: project.projectPicName || '',
      fieldPicName: project.fieldPicName || '',
      officePhone: project.officePhone || '',
      mobilePhone: project.mobilePhone || '',
      officeAddress: project.officeAddress || '',
    });
    const nextMap: Record<
      string,
      {
        projectPicName: string;
        fieldPicName: string;
        officePhone: string;
        mobilePhone: string;
        officeAddress: string;
      }
    > = {};
    for (const d of project.divisions) {
      nextMap[d.id] = {
        projectPicName: d.projectPicName || '',
        fieldPicName: d.fieldPicName || '',
        officePhone: d.officePhone || '',
        mobilePhone: d.mobilePhone || '',
        officeAddress: d.officeAddress || '',
      };
    }
    setDivContactDrafts(nextMap);
    setSavedContactNotice(null);
  }, [
    project.id,
    project.updatedAt,
    project.projectPicName,
    project.fieldPicName,
    project.officePhone,
    project.mobilePhone,
    project.officeAddress,
    project.divisions,
  ]);

  const filteredPortfolio = useMemo(() => {
    return portfolioSummaries.filter((ps) => {
      if (statusFilter !== 'all' && ps.project.status !== statusFilter) return false;
      if (sectorFilter !== 'all' && ps.project.sector !== sectorFilter) return false;
      return true;
    });
  }, [portfolioSummaries, statusFilter, sectorFilter]);

  const portfolioTotals = useMemo(() => {
    const totalBudget = portfolioSummaries.reduce((acc, s) => acc + s.grandTotalBudget, 0);
    const totalActual = portfolioSummaries.reduce((acc, s) => acc + s.totalActualCost, 0);
    const totalEarned = portfolioSummaries.reduce((acc, s) => acc + s.totalEarnedValue, 0);
    const avgProgress =
      portfolioSummaries.length > 0
        ? portfolioSummaries.reduce((acc, s) => acc + s.physicalProgressPercent, 0) /
          portfolioSummaries.length
        : 0;
    const approvedCount = portfolioSummaries.filter(
      (s) => s.project.estimatorApproval?.status === 'approved',
    ).length;
    const activeCount = portfolioSummaries.filter((s) => s.project.status === 'Berjalan').length;
    const completedCount = portfolioSummaries.filter((s) => s.project.status === 'Selesai').length;
    return {
      totalBudget,
      totalActual,
      totalEarned,
      avgProgress,
      approvedCount,
      activeCount,
      completedCount,
    };
  }, [portfolioSummaries]);

  const handleSetStage = async (nextStatus: ProjectStatus) => {
    if (!canTrackExecution) return;
    setSaving(true);
    try {
      if (nextStatus === 'Selesai') {
        const completedDivisions = project.divisions.map((div) => ({
          ...div,
          items: div.items.map((item) => {
            const compItem = summary.divisions
              .find((d) => d.division.id === div.id)
              ?.items.find((ci) => ci.item.id === item.id);
            const fallbackActual =
              item.actualCost > 0 ? item.actualCost : Math.round(compItem?.totalBudget || 0);
            return {
              ...item,
              physicalProgress: 100,
              actualCost: fallbackActual,
            };
          }),
        }));
        await onUpdateProject(
          syncProjectSCurveWithWbs(
            {
              ...project,
              status: 'Selesai',
              divisions: completedDivisions,
            },
            unitPrices,
            ahspRecipes,
          ),
        );
      } else {
        await onUpdateProject({
          ...project,
          status: nextStatus,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePeriod = async (periodId: string, patch: Partial<ProgressPeriod>) => {
    if (!canTrackExecution) return;
    setSaving(true);
    try {
      const nextSCurve = project.sCurve.map((p) => (p.id === periodId ? { ...p, ...patch } : p));
      await onUpdateProject({
        ...project,
        sCurve: nextSCurve,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTrackExecution) return;
    setPmError(null);
    setSaving(true);
    try {
      const label =
        sanitizeText(newPeriodLabel, 60, { lang: language }) || `P${project.sCurve.length + 1}`;
      const nextPeriod: ProgressPeriod = {
        id: `sc-${Date.now()}`,
        periodLabel: label,
        plannedPercent: validateStrictNumber(newPeriodPlanned, {
          label: pm.progress.sCurvePlanLabel,
          min: 0,
          max: 100,
          allowZero: true,
          lang: language,
        }),
        earnedPercent: validateStrictNumber(newPeriodEarned, {
          label: pm.progress.sCurveRealLabel,
          min: 0,
          max: 100,
          allowZero: true,
          lang: language,
        }),
        actualCost: validateStrictNumber(newPeriodActual, {
          label: pm.progress.sCurvePeriodCostLabel,
          min: 0,
          allowZero: true,
          integer: true,
          lang: language,
        }),
      };
      await onUpdateProject({
        ...project,
        sCurve: [...project.sCurve, nextPeriod],
      });
      setNewPeriodLabel('');
    } catch (err) {
      setPmError(err instanceof Error ? err.message : pm.progress.errAddPeriod);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateItemProgress = async (
    divId: string,
    itemId: string,
    physicalProgress: number,
    actualCost: number,
  ) => {
    if (!canTrackExecution) return;
    setPmError(null);
    setSaving(true);
    try {
      const validProg = validateStrictNumber(physicalProgress, {
        label: t.validation.lineProgressLabel,
        min: 0,
        max: 100,
        allowZero: true,
        lang: language,
      });
      const validActual = validateStrictNumber(actualCost, {
        label: t.validation.lineActualCostLabel,
        min: 0,
        allowZero: true,
        integer: true,
        lang: language,
      });
      const nextDivisions = project.divisions.map((div) => {
        if (div.id !== divId) return div;
        return {
          ...div,
          items: div.items.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  physicalProgress: validProg,
                  actualCost: validActual,
                }
              : it,
          ),
        };
      });
      await onUpdateProject(
        syncProjectSCurveWithWbs(
          {
            ...project,
            divisions: nextDivisions,
          },
          unitPrices,
          ahspRecipes,
        ),
      );
    } catch (err) {
      setPmError(err instanceof Error ? err.message : pm.progress.errUpdateItem);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateDivisionSchedule = async (
    divId: string,
    patch: {
      terminLabel?: string;
      estimatedDays?: number;
      plannedStartDate?: string;
      plannedEndDate?: string;
    },
  ) => {
    if (!canTrackExecution) return;
    setPmError(null);
    setSaving(true);
    try {
      const nextDivisions = project.divisions.map((div) => {
        if (div.id !== divId) return div;
        const cleanPatch = { ...patch };
        if (cleanPatch.terminLabel !== undefined) {
          cleanPatch.terminLabel = sanitizeText(cleanPatch.terminLabel, 80, { lang: language });
        }
        if (cleanPatch.plannedStartDate) {
          cleanPatch.plannedStartDate = validateIsoDate(
            cleanPatch.plannedStartDate,
            pm.planning.divStartLabel(div.code),
            language,
          );
        }
        if (cleanPatch.plannedEndDate) {
          cleanPatch.plannedEndDate = validateIsoDate(
            cleanPatch.plannedEndDate,
            pm.planning.divEndLabel(div.code),
            language,
          );
        }
        if (cleanPatch.estimatedDays !== undefined) {
          cleanPatch.estimatedDays = validateStrictNumber(cleanPatch.estimatedDays, {
            label: pm.planning.divEstDaysLabel(div.code),
            min: 0,
            max: 3650,
            allowZero: true,
            integer: true,
            lang: language,
          });
        }
        const merged = { ...div, ...cleanPatch };
        if (merged.plannedStartDate && merged.plannedEndDate && merged.plannedEndDate < merged.plannedStartDate) {
          throw new Error(pm.planning.errDivEndBeforeStart(div.code));
        }
        if (
          (patch.plannedStartDate !== undefined || patch.plannedEndDate !== undefined) &&
          merged.plannedStartDate &&
          merged.plannedEndDate
        ) {
          const calc = computeDurationDays(merged.plannedStartDate, merged.plannedEndDate);
          if (calc > 0) {
            merged.estimatedDays = calc;
          }
        }
        return merged;
      });
      await onUpdateProject({
        ...project,
        divisions: nextDivisions,
      });
    } catch (err) {
      setPmError(err instanceof Error ? err.message : pm.planning.errUpdateDivSchedule);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProjectContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTrackExecution) return;
    setSaving(true);
    setPmError(null);
    setSavedContactNotice(null);
    try {
      await onUpdateProject({
        ...project,
        projectPicName:
          sanitizeText(projContactDraft.projectPicName, 120, { lang: language }) || undefined,
        fieldPicName:
          sanitizeText(projContactDraft.fieldPicName, 120, { lang: language }) || undefined,
        officePhone: sanitizeOptionalPhone(projContactDraft.officePhone, pm.planning.officePhoneLabel, language),
        mobilePhone: sanitizeOptionalPhone(projContactDraft.mobilePhone, pm.planning.mobilePhoneLabel, language),
        officeAddress:
          sanitizeText(projContactDraft.officeAddress, 250, { lang: language }) || undefined,
      });
      setSavedContactNotice(pm.planning.savedProjContactNotice);
    } catch (err) {
      setPmError(err instanceof Error ? err.message : pm.planning.errSaveProjContact);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDivisionContact = async (divId: string) => {
    if (!canTrackExecution) return;
    const draft = divContactDrafts[divId];
    if (!draft) return;
    setSaving(true);
    setPmError(null);
    setSavedContactNotice(null);
    try {
      const nextDivisions = project.divisions.map((div) =>
        div.id === divId
          ? {
              ...div,
              projectPicName:
                sanitizeText(draft.projectPicName, 120, { lang: language }) || undefined,
              fieldPicName:
                sanitizeText(draft.fieldPicName, 120, { lang: language }) || undefined,
              officePhone: sanitizeOptionalPhone(draft.officePhone, pm.planning.divOfficePhoneLabel(div.code), language),
              mobilePhone: sanitizeOptionalPhone(draft.mobilePhone, pm.planning.divMobilePhoneLabel(div.code), language),
              officeAddress:
                sanitizeText(draft.officeAddress, 250, { lang: language }) || undefined,
            }
          : div,
      );
      await onUpdateProject({
        ...project,
        divisions: nextDivisions,
      });
      const divCode = project.divisions.find((d) => d.id === divId)?.code || '-';
      setSavedContactNotice(pm.planning.savedDivContactNotice(divCode));
    } catch (err) {
      setPmError(err instanceof Error ? err.message : pm.planning.errSaveDivContact);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAllDivisionContacts = async () => {
    if (!canTrackExecution) return;
    setSaving(true);
    setPmError(null);
    setSavedContactNotice(null);
    try {
      const nextDivisions = project.divisions.map((div) => {
        const draft = divContactDrafts[div.id];
        if (!draft) return div;
        return {
          ...div,
          projectPicName:
            sanitizeText(draft.projectPicName, 120, { lang: language }) || undefined,
          fieldPicName:
            sanitizeText(draft.fieldPicName, 120, { lang: language }) || undefined,
          officePhone: sanitizeOptionalPhone(draft.officePhone, pm.planning.divOfficePhoneLabel(div.code), language),
          mobilePhone: sanitizeOptionalPhone(draft.mobilePhone, pm.planning.divMobilePhoneLabel(div.code), language),
          officeAddress:
            sanitizeText(draft.officeAddress, 250, { lang: language }) || undefined,
        };
      });
      await onUpdateProject({
        ...project,
        divisions: nextDivisions,
      });
      setSavedContactNotice(pm.planning.savedAllDivContactsNotice);
    } catch (err) {
      setPmError(err instanceof Error ? err.message : pm.planning.errSaveDivContact);
    } finally {
      setSaving(false);
    }
  };

  const handleExportPortfolioCsv = () => {
    const header = pm.reports.portfolioCsvHeaders;
    const rows = portfolioSummaries.map((ps) => [
      ps.project.code,
      ps.project.name,
      t.domain.sectors[ps.project.sector].label,
      ps.project.client,
      ps.project.location,
      t.domain.projectStatuses[ps.project.status],
      ps.project.estimatorApproval?.status === 'approved'
        ? `${pm.overview.approvedPrefix} (@${ps.project.estimatorApproval.approvedByUsername})`
        : ps.project.estimatorApproval?.status === 'revision_requested'
          ? pm.overview.revisionPrefix
          : pm.overview.pendingApprove,
      ps.physicalProgressPercent.toFixed(1),
      String(Math.round(ps.grandTotalBudget)),
      String(Math.round(ps.totalActualCost)),
      String(Math.round(ps.costVariance)),
      ps.cpi.toFixed(2),
      ps.spi.toFixed(2),
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row
          .map((cell) => {
            const s = String(cell ?? '');
            return s.includes(',') || s.includes('"') || s.includes('\n')
              ? `"${s.replace(/"/g, '""')}"`
              : s;
          })
          .join(','),
      )
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${pm.reports.portfolioCsvFilenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const durationDays = computeDurationDays(project.startDate, project.endDate);
  const activeStageIndex = localizedStages.findIndex((s) => s.id === project.status);
  const approval = project.estimatorApproval;

  return (
    <div className="space-y-6">
      {/* Sub-Menu Header & Context Bar */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-end">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
              {pm.workspaceEyebrow}
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {pm.tabs[mode]}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {pm.activeProjectPrefix}{' '}
              <span className="font-mono font-semibold text-slate-700">{project.code}</span> ·{' '}
              <span className="font-medium text-slate-800">{project.name}</span> ·{' '}
              {t.domain.sectors[project.sector].label}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canManageRabAndImport && onOpenImportModal && (
              <button
                type="button"
                onClick={onOpenImportModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
              >
                <FileUp className="h-3.5 w-3.5" />
                {pm.importDocBtn}
              </button>
            )}
            {canCreateProject && (
              <button
                type="button"
                onClick={onOpenNewProject}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.common.newProject}
              </button>
            )}
            {canApproveRab && (
              <button
                type="button"
                onClick={onOpenApproveModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                {pm.toolsApproveBtn}
              </button>
            )}
            {canJumpToRab && (
              <button
                type="button"
                onClick={() => onNavigate('rab')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
              >
                {t.rabAndPm.openRabEditor}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Sub-menu Quick Switcher Tabs */}
        <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label={pm.tabsAria}>
          {SUB_MENU_IDS.map((tabId) => {
            const active = mode === tabId;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onNavigate(tabId)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {pm.tabs[tabId]}
              </button>
            );
          })}
        </div>

        {pmError && (
          <div
            role="alert"
            className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {pmError}
            </span>
            <button
              type="button"
              onClick={() => setPmError(null)}
              className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-red-600 hover:bg-red-100"
            >
              {t.common.close}
            </button>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* 1. PROJECT OVERVIEW */}
      {/* =================================================================== */}
      {mode === 'pm_overview' && (
        <div className="space-y-6">
          {fieldMode && (
            <OneTapDailyLogCard
              project={project}
              summary={summary}
              currentUser={currentUser}
              apiFetch={apiFetch}
              canTrackExecution={canTrackExecution}
              onProjectSaved={onProjectSaved}
              defaultOpen={true}
            />
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">{pm.overview.kpiPortfolioTitle}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                {pm.overview.kpiProjectsCount(portfolioSummaries.length)}
              </div>
              <div className="mt-2 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
                {pm.overview.kpiPortfolioCountsSub(portfolioTotals.activeCount, portfolioTotals.completedCount)}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">{pm.overview.kpiContractValueTitle}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                {formatCompactIDR(portfolioTotals.totalBudget, language)}
              </div>
              <div className="mt-2 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
                {pm.overview.kpiRealizationPrefix} {formatCompactIDR(portfolioTotals.totalActual, language)}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">{pm.overview.kpiAvgProgressTitle}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                {portfolioTotals.avgProgress.toFixed(1)}%
              </div>
              <div className="mt-2 text-xs text-slate-600">
                {pm.overview.kpiAvgProgressSub}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">{pm.overview.kpiEstimatorApprovalTitle}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                {portfolioTotals.approvedCount} / {portfolioSummaries.length}
              </div>
              <div className="mt-2 text-xs text-slate-600">
                {pm.overview.kpiEstimatorApprovalSub}
              </div>
            </div>
          </div>

          {!fieldMode && (
            <OneTapDailyLogCard
              project={project}
              summary={summary}
              currentUser={currentUser}
              apiFetch={apiFetch}
              canTrackExecution={canTrackExecution}
              onProjectSaved={onProjectSaved}
              defaultOpen={true}
            />
          )}

          <ProjectAlertsPanel
            alerts={portfolioAlerts}
            activeProjectId={project.id}
            showScopeToggle
            defaultScope={
              portfolioAlerts.some((a) => a.projectId === project.id) ? 'active' : 'all'
            }
            onSelectAlertTarget={(pid, view) => {
              onSelectProject(pid);
              onNavigate(sanitizeViewForRole(currentUser.role, view));
            }}
          />

          {/* Active Project Quick Snapshot */}
          <CollapsibleSection
            title={pm.overview.selectedSnapshotTitle(project.name)}
            subtitle={pm.overview.selectedSnapshotSubtitle(
              project.client,
              project.location,
              project.startDate,
              project.endDate,
              durationDays,
            )}
            icon={<FolderKanban className="h-4 w-4 text-blue-700" />}
            summaryText={pm.overview.selectedSnapshotSummary(
              project.code,
              summary.physicalProgressPercent.toFixed(1),
              formatCompactIDR(summary.grandTotalBudget, language),
            )}
            defaultOpen={true}
            collapseInCompact={true}
            bodyClassName="p-5"
            headerExtra={
              <div className="flex flex-wrap items-center gap-2">
                {canManageRabAndImport && (
                  <button
                    type="button"
                    onClick={onOpenEditProject}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {pm.overview.editDetailsBtn}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('pm_planning')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                >
                  {pm.overview.goToPlanningBtn}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            }
          >
            {!fieldMode &&
              (project.projectPicName ||
                project.fieldPicName ||
                project.officePhone ||
                project.mobilePhone ||
                project.officeAddress) && (
              <p className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {t.dashboard.printReport.picProjectLabel}{' '}
                <span className="font-medium text-slate-800">{project.projectPicName || '-'}</span>{' '}
                · {t.dashboard.printReport.picFieldLabel}{' '}
                <span className="font-medium text-slate-800">{project.fieldPicName || '-'}</span>{' '}
                · {pm.planning.officePhoneLabel}:{' '}
                <span className="font-mono text-slate-800">{project.officePhone || '-'}</span>{' '}
                · {pm.planning.mobilePhoneLabel}:{' '}
                <span className="font-mono text-slate-800">{project.mobilePhone || '-'}</span>
                {project.officeAddress ? ` · ${pm.overview.officeLabel} ${project.officeAddress}` : ''}
              </p>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-slate-500">{pm.overview.execStageLabel}</div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {t.domain.projectStatuses[project.status]}
                </div>
                <div className="mt-1 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                  {t.dashboard.kpiPhysical} {summary.physicalProgressPercent.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-slate-500">{pm.overview.wbsCompileLabel}</div>
                <div className="mt-1 text-sm font-semibold text-slate-900 font-mono tabular-nums">
                  {pm.overview.divsAndItems(compileCheck.totalDivisions, compileCheck.totalItems)}
                </div>
                <div
                  className={`mt-1 font-medium ${
                    compileCheck.isCompiledReady ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {compileCheck.isCompiledReady ? pm.overview.compileValid : pm.overview.compileIncomplete}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-slate-500">{pm.overview.rabValueLabel(project.taxPercent)}</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatIDR(summary.grandTotalBudget, language)}
                </div>
                <div className="mt-1 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                  IKW {project.regionalIndex.toFixed(2)}x
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-slate-500">{pm.overview.approvalAndSoftcopyLabel}</div>
                <div
                  className={`mt-1 text-sm font-semibold ${
                    approval?.status === 'approved'
                      ? 'text-emerald-700'
                      : approval?.status === 'revision_requested'
                        ? 'text-amber-700'
                        : 'text-slate-800'
                  }`}
                >
                  {approval?.status === 'approved'
                    ? pm.overview.approvedFinal
                    : approval?.status === 'revision_requested'
                      ? pm.overview.needsRevision
                      : pm.overview.pendingApprove}
                </div>
                <div className="mt-1 font-mono text-slate-600 tabular-nums">
                  {pm.overview.softcopyCount((project.documents || []).length)}
                </div>
              </div>
            </div>
          </CollapsibleSection>

          <ProjectDocumentsControl
            project={project}
            currentUser={currentUser}
            apiFetch={apiFetch}
            onProjectUpdated={onProjectSaved}
          />

          {/* Portfolio Directory Table (Single Canonical Portfolio Overview across App) */}
          <CollapsibleSection
            title={pm.overview.directoryTitle}
            subtitle={pm.overview.directorySubtitle}
            icon={<Building2 className="h-4 w-4 text-slate-600" />}
            summaryText={pm.overview.directorySummary(filteredPortfolio.length)}
            defaultOpen={true}
            collapseInCompact={false}
            headerExtra={
              <div className="flex flex-wrap items-center gap-2 max-w-full">
                <select
                  aria-label={pm.overview.filterSectorAria}
                  value={sectorFilter}
                  onChange={(e) => setSectorFilter(e.target.value)}
                  className="w-full sm:w-auto max-w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="all">{pm.overview.allSectors}</option>
                  {Object.entries(t.domain.sectors).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={pm.overview.filterStageAria}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | ProjectStatus)}
                  className="w-full sm:w-auto max-w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="all">{pm.overview.allStages}</option>
                  <option value="Perencanaan">{t.domain.projectStatuses.Perencanaan}</option>
                  <option value="Review">{t.domain.projectStatuses.Review}</option>
                  <option value="Berjalan">{t.domain.projectStatuses.Berjalan}</option>
                  <option value="Selesai">{t.domain.projectStatuses.Selesai}</option>
                </select>
              </div>
            }
          >
            {fieldMode ? (
              <div className="space-y-3 p-3 sm:p-4">
                {filteredPortfolio.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm font-medium text-slate-600">
                    {pm.overview.emptyDirectory}
                  </div>
                ) : (
                  filteredPortfolio.map((ps) => {
                    const isCurrent = ps.project.id === project.id;
                    const appStatus = ps.project.estimatorApproval?.status;
                    return (
                      <article
                        key={ps.project.id}
                        className={`rounded-xl border p-4 space-y-3 ${
                          isCurrent
                            ? 'border-blue-500 bg-blue-50/40'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-blue-800">
                            {ps.project.code}
                          </span>
                          <span className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-900">
                            {t.domain.projectStatuses[ps.project.status]}
                          </span>
                        </div>

                        <div>
                          <h3 className="text-base font-bold leading-snug text-slate-950">
                            {ps.project.name}
                          </h3>
                          <p className="mt-0.5 text-xs font-medium text-slate-700">
                            {ps.project.client} · {ps.project.location}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                ps.project.status === 'Selesai' ? 'bg-emerald-600' : 'bg-blue-700'
                              }`}
                              style={{ width: `${Math.min(100, ps.physicalProgressPercent)}%` }}
                            />
                          </div>
                          <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                            {ps.physicalProgressPercent.toFixed(0)}%
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                          <div>
                            <div className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                              {formatCompactIDR(ps.grandTotalBudget, language)}
                            </div>
                            <div className="text-xs font-medium">
                              {appStatus === 'approved' ? (
                                <span className="text-emerald-800">
                                  {pm.overview.approvedPrefix} (@{ps.project.estimatorApproval?.approvedByUsername})
                                </span>
                              ) : appStatus === 'revision_requested' ? (
                                <span className="text-amber-800">{pm.overview.needsRevision}</span>
                              ) : (
                                <span className="text-slate-600">{pm.overview.pendingApprove}</span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectProject(ps.project.id)}
                            className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-bold whitespace-nowrap ${
                              isCurrent
                                ? 'border border-slate-300 bg-slate-100 text-slate-700 cursor-default'
                                : 'bg-blue-700 text-white hover:bg-blue-800'
                            }`}
                          >
                            {isCurrent ? pm.overview.activeProjectBtn : pm.overview.focusBtn}
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="max-h-[420px] overflow-x-auto overflow-y-auto scroll-thin">
                <table className="w-full min-w-[960px] border-collapse text-left text-xs text-slate-700">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[230px] py-3 pl-5 pr-3">{pm.overview.colCodeName}</th>
                      <th className="min-w-[130px] px-3 py-3">{pm.overview.colSector}</th>
                      <th className="min-w-[140px] px-3 py-3">{pm.overview.colStageApproval}</th>
                      <th className="min-w-[156px] w-40 px-3 py-3 text-right">{pm.overview.colPhysicalProgress}</th>
                      <th className="min-w-[110px] px-3 py-3 text-right">{pm.overview.colTotalRab}</th>
                      <th className="min-w-[110px] px-3 py-3 text-right">{pm.overview.colActualAc}</th>
                      <th className="min-w-[100px] px-3 py-3 text-right">{pm.overview.colVariance}</th>
                      <th className="min-w-[84px] py-3 pl-3 pr-5 text-right">{pm.overview.colAction}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPortfolio.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-5 py-8 text-center text-xs text-slate-500">
                          {pm.overview.emptyDirectory}
                        </td>
                      </tr>
                    ) : (
                      filteredPortfolio.map((ps) => {
                        const isCurrent = ps.project.id === project.id;
                        const appStatus = ps.project.estimatorApproval?.status;
                        return (
                          <tr
                            key={ps.project.id}
                            className={isCurrent ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'}
                          >
                            <td className="py-3 pl-5 pr-3 max-w-xs">
                              <div className="font-mono text-[11px] font-semibold text-slate-600">
                                {ps.project.code}
                              </div>
                              <div
                                title={ps.project.name}
                                className="mt-0.5 line-clamp-2 font-medium leading-relaxed text-slate-900"
                              >
                                {ps.project.name}
                              </div>
                              <div
                                title={`${ps.project.client} · ${ps.project.location}`}
                                className="mt-0.5 truncate text-[11px] text-slate-500"
                              >
                                {ps.project.client} · {ps.project.location}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-slate-700 whitespace-nowrap">
                              {t.domain.sectors[ps.project.sector].label}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <div className="font-medium text-slate-800">
                                {t.domain.projectStatuses[ps.project.status]}
                              </div>
                              <div className="mt-0.5 text-[11px]">
                                {appStatus === 'approved' ? (
                                  <span className="font-medium text-emerald-700">
                                    {pm.overview.approvedPrefix} (@{ps.project.estimatorApproval?.approvedByUsername})
                                  </span>
                                ) : appStatus === 'revision_requested' ? (
                                  <span className="font-medium text-amber-700">{pm.overview.needsRevision}</span>
                                ) : (
                                  <span className="text-slate-500">{pm.overview.pendingApprove}</span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-2">
                                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className={`h-full rounded-full ${
                                      ps.project.status === 'Selesai'
                                        ? 'bg-emerald-600'
                                        : 'bg-blue-700'
                                    }`}
                                    style={{ width: `${Math.min(100, ps.physicalProgressPercent)}%` }}
                                  />
                                </div>
                                <span className="w-10 text-right font-mono font-medium tabular-nums whitespace-nowrap">
                                  {ps.physicalProgressPercent.toFixed(0)}%
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatCompactIDR(ps.grandTotalBudget, language)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                              {formatCompactIDR(ps.totalActualCost, language)}
                            </td>
                            <td
                              className={`px-3 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                                ps.costVariance >= 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {ps.costVariance >= 0 ? '+' : ''}
                              {formatCompactIDR(ps.costVariance, language)}
                            </td>
                            <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onSelectProject(ps.project.id)}
                                className={`font-medium ${
                                  isCurrent
                                    ? 'text-slate-500 cursor-default'
                                    : 'text-blue-700 hover:underline'
                                }`}
                              >
                                {isCurrent ? pm.overview.activeProjectBtn : pm.overview.focusBtn}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleSection>
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. PROJECT PLANNING */}
      {/* =================================================================== */}
      {mode === 'pm_planning' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Project Charter & Parameters */}
            <CollapsibleSection
              title={pm.planning.charterTitle}
              icon={<Calendar className="h-4 w-4 text-blue-700" />}
              summaryText={`${project.code} · IKW ${project.regionalIndex.toFixed(2)}x · ${t.dashboard.kpiTax(project.taxPercent)}`}
              defaultOpen={true}
              collapseInCompact={true}
              className="lg:col-span-5"
              bodyClassName="p-5"
              headerExtra={
                canManageRabAndImport ? (
                  <button
                    type="button"
                    onClick={onOpenEditProject}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                  >
                    {pm.planning.editCharterBtn}
                  </button>
                ) : undefined
              }
            >
              <div className="divide-y divide-slate-100 text-xs">
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-500">{pm.planning.codeLabel}</span>
                  <span className="font-mono font-semibold text-slate-900">{project.code}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-500">{pm.planning.sectorSubTypeLabel}</span>
                  <span className="font-medium text-slate-900 text-right">
                    {t.domain.sectors[project.sector].label}
                    {project.subType ? ` (${project.subType})` : ''}
                  </span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-500">{pm.planning.clientLabel}</span>
                  <span className="font-medium text-slate-900 text-right">{project.client}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-500">{pm.planning.locationLabel}</span>
                  <span className="font-medium text-slate-900 text-right">{project.location}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-500">{pm.planning.scheduleLabel}</span>
                  <span className="font-mono font-medium text-slate-900">
                    {pm.planning.scheduleRange(project.startDate, project.endDate, durationDays)}
                  </span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-500">{pm.planning.ikwLabel}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {project.regionalIndex.toFixed(2)}x
                  </span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-500">{pm.planning.overheadTaxTitle}</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {pm.planning.overheadTaxLabel(project.defaultOverheadPercent, project.taxPercent)}
                  </span>
                </div>
              </div>
            </CollapsibleSection>

            {/* Compile Readiness & Pre-Execution Checklist */}
            <CollapsibleSection
              title={pm.planning.baselineTitle}
              subtitle={pm.planning.baselineSubtitle}
              icon={<ClipboardCheck className="h-4 w-4 text-blue-700" />}
              summaryText={compileCheck.isCompiledReady ? pm.planning.baselineValid : pm.planning.baselineIncomplete}
              defaultOpen={true}
              collapseInCompact={true}
              className="lg:col-span-7"
              bodyClassName="p-5"
              headerExtra={
                <div className="flex flex-wrap items-center gap-2">
                  {canManageRabAndImport && onOpenImportModal && (
                    <button
                      type="button"
                      onClick={onOpenImportModal}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      {pm.importDocBtn}
                    </button>
                  )}
                  {canJumpToRab && (
                    <button
                      type="button"
                      onClick={() => onNavigate('rab')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FolderKanban className="h-3.5 w-3.5" />
                      {pm.planning.manageWbsRabBtn}
                    </button>
                  )}
                </div>
              }
            >
              <div className="divide-y divide-slate-100 text-xs">
                {compileCheck.checks.map((chk) => (
                  <div key={chk.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                    {chk.passed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">{chk.label}</div>
                      <div className="mt-0.5 font-mono text-slate-600 tabular-nums">
                        {chk.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CollapsibleSection>
          </div>

          {/* WBS Work Package Weighting & Division Termin / Time Estimation Table */}
          <CollapsibleSection
            title={pm.planning.wbsScheduleTitle}
            subtitle={pm.planning.wbsScheduleSubtitle}
            icon={<Clock className="h-4 w-4 text-slate-600" />}
            summaryText={pm.planning.wbsSummaryText(
              summary.divisions.length,
              formatCompactIDR(summary.subtotalBudget, language),
            )}
            defaultOpen={true}
            collapseInCompact={false}
            headerExtra={
              <div className="text-left sm:text-right font-mono text-xs tabular-nums">
                <div className="font-semibold text-slate-900">
                  {pm.planning.baselinePaguPrefix} {formatIDR(summary.subtotalBudget, language)}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  {pm.planning.totalDivDurationSub(
                    summary.divisions.reduce((acc, d) => acc + (d.division.estimatedDays || 0), 0),
                    durationDays,
                  )}
                </div>
              </div>
            }
          >
            {fieldMode ? (
              <div className="space-y-3 p-3 sm:p-4">
                {summary.divisions.map((div, idx) => {
                  const divData = div.division;
                  return (
                    <article
                      key={divData.id}
                      className="rounded-xl border border-slate-300 bg-white p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-blue-800">
                          {divData.code} · {pm.planning.itemsCountShort(div.items.length)}
                        </span>
                        <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                          {formatIDR(div.totalBudget, language)}
                        </span>
                      </div>
                      <h3 className="text-base font-bold leading-snug text-slate-950">
                        {divData.name}
                      </h3>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">
                            {pm.planning.colTermin}
                          </label>
                          <input
                            type="text"
                            disabled={!canTrackExecution}
                            aria-label={pm.planning.terminAria(divData.name)}
                            value={divData.terminLabel ?? ''}
                            placeholder={pm.planning.terminPlaceholder(idx + 1)}
                            onChange={(e) =>
                              handleUpdateDivisionSchedule(divData.id, {
                                terminLabel: e.target.value,
                              })
                            }
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-950 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">
                            {pm.planning.colEstDays}
                          </label>
                          <input
                            type="number"
                            disabled={!canTrackExecution}
                            min={0}
                            step={1}
                            aria-label={pm.planning.estDaysAria(divData.name)}
                            value={divData.estimatedDays ?? ''}
                            placeholder={pm.planning.daysPlaceholder}
                            onChange={(e) =>
                              handleUpdateDivisionSchedule(divData.id, {
                                estimatedDays: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">
                            {pm.planning.colStartDate}
                          </label>
                          <input
                            type="date"
                            disabled={!canTrackExecution}
                            aria-label={pm.planning.startDateAria(divData.name)}
                            value={divData.plannedStartDate ?? ''}
                            onChange={(e) =>
                              handleUpdateDivisionSchedule(divData.id, {
                                plannedStartDate: e.target.value,
                              })
                            }
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-950 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">
                            {pm.planning.colEndDate}
                          </label>
                          <input
                            type="date"
                            disabled={!canTrackExecution}
                            aria-label={pm.planning.endDateAria(divData.name)}
                            value={divData.plannedEndDate ?? ''}
                            onChange={(e) =>
                              handleUpdateDivisionSchedule(divData.id, {
                                plannedEndDate: e.target.value,
                              })
                            }
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-950 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="max-h-[380px] overflow-x-auto overflow-y-auto scroll-thin">
                <table className="w-full min-w-[980px] border-collapse text-left text-xs text-slate-700">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[88px] py-3 pl-5 pr-3">{pm.planning.colWbsCode}</th>
                      <th className="min-w-[200px] px-3 py-3">{pm.planning.colDivision}</th>
                      <th className="min-w-[140px] w-36 px-2 py-3">{pm.planning.colTermin}</th>
                      <th className="min-w-[136px] w-36 px-2 py-3">{pm.planning.colStartDate}</th>
                      <th className="min-w-[136px] w-36 px-2 py-3">{pm.planning.colEndDate}</th>
                      <th className="min-w-[96px] w-28 px-2 py-3 text-right">{pm.planning.colEstDays}</th>
                      <th className="min-w-[88px] px-3 py-3 text-right">{pm.planning.colWeightPct}</th>
                      <th className="min-w-[136px] py-3 pl-3 pr-5 text-right">{pm.planning.colPlannedBudget}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.divisions.map((div, idx) => {
                      const weightPct =
                        summary.subtotalBudget > 0
                          ? (div.totalBudget / summary.subtotalBudget) * 100
                          : 0;
                      const divData = div.division;
                      return (
                        <tr key={divData.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pl-5 pr-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                            <div>{divData.code}</div>
                            <div className="mt-0.5 text-[10px] font-normal text-slate-500">
                              {pm.planning.itemsCountShort(div.items.length)}
                            </div>
                          </td>
                          <td className="px-3 py-3 max-w-xs font-medium text-slate-900">
                            <span
                              title={divData.name}
                              className="line-clamp-2 leading-relaxed"
                            >
                              {divData.name}
                            </span>
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="text"
                              disabled={!canTrackExecution}
                              aria-label={pm.planning.terminAria(divData.name)}
                              value={divData.terminLabel ?? ''}
                              placeholder={pm.planning.terminPlaceholder(idx + 1)}
                              onChange={(e) =>
                                handleUpdateDivisionSchedule(divData.id, {
                                  terminLabel: e.target.value,
                                })
                              }
                              className="w-32 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="date"
                              disabled={!canTrackExecution}
                              aria-label={pm.planning.startDateAria(divData.name)}
                              value={divData.plannedStartDate ?? ''}
                              onChange={(e) =>
                                handleUpdateDivisionSchedule(divData.id, {
                                  plannedStartDate: e.target.value,
                                })
                              }
                              className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="date"
                              disabled={!canTrackExecution}
                              aria-label={pm.planning.endDateAria(divData.name)}
                              value={divData.plannedEndDate ?? ''}
                              onChange={(e) =>
                                handleUpdateDivisionSchedule(divData.id, {
                                  plannedEndDate: e.target.value,
                                })
                              }
                              className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-2 py-2.5 text-right">
                            <input
                              type="number"
                              disabled={!canTrackExecution}
                              min={0}
                              step={1}
                              aria-label={pm.planning.estDaysAria(divData.name)}
                              value={divData.estimatedDays ?? ''}
                              placeholder={pm.planning.daysPlaceholder}
                              onChange={(e) =>
                                handleUpdateDivisionSchedule(divData.id, {
                                  estimatedDays: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-20 rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs font-medium text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-medium text-slate-800 tabular-nums whitespace-nowrap">
                            {weightPct.toFixed(2)}%
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatIDR(div.totalBudget, language)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleSection>

          {/* Project-Level PIC, Contact & Identity Document Card */}
          <CollapsibleSection
            title={pm.planning.picSectionTitle}
            subtitle={pm.planning.picSectionSubtitle}
            icon={<UserCheck className="h-4 w-4 text-blue-700" />}
            summaryText={
              projContactDraft.projectPicName
                ? pm.planning.picSummaryAssigned(projContactDraft.projectPicName)
                : pm.planning.picSummaryEmpty
            }
            defaultOpen={false}
            collapseInCompact={true}
            collapseInField={true}
            bodyClassName="p-5"
            headerExtra={
              <button
                type="button"
                onClick={() =>
                  setDocModalContext({
                    category: 'dokumen_identitas',
                    heading: pm.planning.attachProjIdHeading(project.code, project.name),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
              >
                <IdCard className="h-3.5 w-3.5" />
                {pm.planning.attachProjIdBtn(
                  (project.documents || []).filter(
                    (doc) => !doc.divisionId && doc.category === 'dokumen_identitas',
                  ).length,
                )}
              </button>
            }
          >
            <form onSubmit={handleSaveProjectContact} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {pm.planning.picProjLabel}
                  </label>
                  <input
                    type="text"
                    disabled={!canTrackExecution}
                    value={projContactDraft.projectPicName}
                    onChange={(e) =>
                      setProjContactDraft((prev) => ({ ...prev, projectPicName: e.target.value }))
                    }
                    placeholder={pm.planning.picProjPlaceholder}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {pm.planning.picFieldLabel}
                  </label>
                  <input
                    type="text"
                    disabled={!canTrackExecution}
                    value={projContactDraft.fieldPicName}
                    onChange={(e) =>
                      setProjContactDraft((prev) => ({ ...prev, fieldPicName: e.target.value }))
                    }
                    placeholder={pm.planning.picFieldPlaceholder}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">{pm.planning.officePhoneLabel}</label>
                  <input
                    type="tel"
                    disabled={!canTrackExecution}
                    value={projContactDraft.officePhone}
                    onChange={(e) =>
                      setProjContactDraft((prev) => ({ ...prev, officePhone: e.target.value }))
                    }
                    placeholder="(021) 555-0192"
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">{pm.planning.mobilePhoneLabel}</label>
                  <input
                    type="tel"
                    disabled={!canTrackExecution}
                    value={projContactDraft.mobilePhone}
                    onChange={(e) =>
                      setProjContactDraft((prev) => ({ ...prev, mobilePhone: e.target.value }))
                    }
                    placeholder="0812-3456-7890"
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label className="mb-1 block font-medium text-slate-700">{pm.planning.officeAddressLabel}</label>
                  <input
                    type="text"
                    disabled={!canTrackExecution}
                    value={projContactDraft.officeAddress}
                    onChange={(e) =>
                      setProjContactDraft((prev) => ({ ...prev, officeAddress: e.target.value }))
                    }
                    placeholder={pm.planning.officeAddressPlaceholder}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
                {canTrackExecution && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {pm.planning.saveProjContactBtn}
                  </button>
                )}
              </div>
            </form>

            {savedContactNotice && (
              <div className="mt-3 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{savedContactNotice}</span>
              </div>
            )}
          </CollapsibleSection>

          {/* Per-Division PIC, Contact, Office Address & Identity Attachment Cards */}
          <CollapsibleSection
            title={pm.planning.divContactsTitle}
            subtitle={pm.planning.divContactsSubtitle}
            icon={<IdCard className="h-4 w-4 text-slate-600" />}
            summaryText={pm.planning.divSummaryCount(summary.divisions.length)}
            defaultOpen={false}
            collapseInCompact={true}
            collapseInField={true}
            headerExtra={
              canTrackExecution ? (
                <button
                  type="button"
                  disabled={saving || summary.divisions.length === 0}
                  onClick={handleSaveAllDivisionContacts}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  {pm.planning.saveAllDivContactsBtn}
                </button>
              ) : undefined
            }
          >
            <div className="max-h-[420px] divide-y divide-slate-200 overflow-y-auto scroll-thin">
              {summary.divisions.map((div) => {
                const divData = div.division;
                const draft = divContactDrafts[divData.id] || {
                  projectPicName: divData.projectPicName || '',
                  fieldPicName: divData.fieldPicName || '',
                  officePhone: divData.officePhone || '',
                  mobilePhone: divData.mobilePhone || '',
                  officeAddress: divData.officeAddress || '',
                };
                const divIdentityDocs = (project.documents || []).filter(
                  (doc) => doc.divisionId === divData.id && doc.category === 'dokumen_identitas',
                );

                return (
                  <div key={`pic-${divData.id}`} className="p-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-blue-700">
                          {divData.code}
                        </span>{' '}
                        <span className="font-semibold text-slate-900 text-sm">
                          {divData.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setDocModalContext({
                              division: divData,
                              category: 'dokumen_identitas',
                              heading: pm.planning.attachDivIdHeading(divData.code, divData.name),
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            divIdentityDocs.length > 0
                              ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                          }`}
                        >
                          <IdCard className="h-3.5 w-3.5" />
                          {pm.planning.docIdBtn(divIdentityDocs.length)}
                        </button>
                        {canTrackExecution && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSaveDivisionContact(divData.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Save className="h-3.5 w-3.5" />
                            {pm.planning.saveDivBtn}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          {pm.planning.divPicProjLabel}
                        </label>
                        <input
                          type="text"
                          disabled={!canTrackExecution}
                          value={draft.projectPicName}
                          onChange={(e) =>
                            setDivContactDrafts((prev) => ({
                              ...prev,
                              [divData.id]: { ...draft, projectPicName: e.target.value },
                            }))
                          }
                          placeholder={pm.planning.divPicProjPlaceholder}
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          {pm.planning.divPicFieldLabel}
                        </label>
                        <input
                          type="text"
                          disabled={!canTrackExecution}
                          value={draft.fieldPicName}
                          onChange={(e) =>
                            setDivContactDrafts((prev) => ({
                              ...prev,
                              [divData.id]: { ...draft, fieldPicName: e.target.value },
                            }))
                          }
                          placeholder={pm.planning.divPicFieldPlaceholder}
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          {pm.planning.officePhoneLabel}
                        </label>
                        <input
                          type="tel"
                          disabled={!canTrackExecution}
                          value={draft.officePhone}
                          onChange={(e) =>
                            setDivContactDrafts((prev) => ({
                              ...prev,
                              [divData.id]: { ...draft, officePhone: e.target.value },
                            }))
                          }
                          placeholder="(021) xxx-xxxx"
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">
                          {pm.planning.mobilePhoneLabel}
                        </label>
                        <input
                          type="tel"
                          disabled={!canTrackExecution}
                          value={draft.mobilePhone}
                          onChange={(e) =>
                            setDivContactDrafts((prev) => ({
                              ...prev,
                              [divData.id]: { ...draft, mobilePhone: e.target.value },
                            }))
                          }
                          placeholder="08xx-xxxx-xxxx"
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {pm.planning.divOfficeAddressLabel}
                      </label>
                      <input
                        type="text"
                        disabled={!canTrackExecution}
                        value={draft.officeAddress}
                        onChange={(e) =>
                          setDivContactDrafts((prev) => ({
                            ...prev,
                            [divData.id]: { ...draft, officeAddress: e.target.value },
                          }))
                        }
                        placeholder={pm.planning.divOfficeAddressPlaceholder}
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CollapsibleSection>

          <ProjectDocumentsControl
            project={project}
            currentUser={currentUser}
            apiFetch={apiFetch}
            onProjectUpdated={onProjectSaved}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. PROJECT PROGRESS TRACKING */}
      {/* =================================================================== */}
      {mode === 'pm_progress' && (
        <div className="space-y-6">
          {/* Overall Completion Percentage Banner */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  {pm.progress.overallLabel}
                </div>
                <div className="mt-1 flex items-baseline gap-3">
                  <span
                    className={`font-mono text-3xl font-bold tracking-tight tabular-nums whitespace-nowrap ${
                      project.status === 'Selesai' || summary.physicalProgressPercent >= 100
                        ? 'text-emerald-700'
                        : 'text-blue-700'
                    }`}
                  >
                    {summary.physicalProgressPercent.toFixed(1)}%
                  </span>
                  <span className="text-xs font-medium text-slate-600">
                    {pm.progress.completedPrefix}{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {Math.max(0, 100 - summary.physicalProgressPercent).toFixed(1)}%
                    </span>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 text-left sm:grid-cols-3 sm:gap-4 sm:text-right text-xs font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-slate-500">{pm.progress.divsDoneTitle}</div>
                  <div className="mt-0.5 font-semibold text-slate-900 whitespace-nowrap">
                    {summary.divisions.filter((d) => d.physicalProgressPercent >= 99.95).length} /{' '}
                    {summary.divisions.length}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500">{pm.progress.itemsDoneTitle}</div>
                  <div className="mt-0.5 font-semibold text-slate-900 whitespace-nowrap">
                    {summary.divisions
                      .flatMap((d) => d.items)
                      .filter((ci) => ci.item.physicalProgress >= 100).length}{' '}
                    / {summary.divisions.reduce((acc, d) => acc + d.items.length, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500">{pm.progress.earnedValueTitle}</div>
                  <div className="mt-0.5 font-semibold text-blue-700 whitespace-nowrap">
                    {formatCompactIDR(summary.totalEarnedValue, language)}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all ${
                  project.status === 'Selesai' || summary.physicalProgressPercent >= 100
                    ? 'bg-emerald-600'
                    : 'bg-blue-700'
                }`}
                style={{ width: `${Math.min(100, summary.physicalProgressPercent)}%` }}
              />
            </div>
          </section>

          <OneTapDailyLogCard
            project={project}
            summary={summary}
            currentUser={currentUser}
            apiFetch={apiFetch}
            canTrackExecution={canTrackExecution}
            onProjectSaved={onProjectSaved}
            defaultOpen={true}
          />

          <ProjectAlertsPanel
            alerts={portfolioAlerts}
            activeProjectId={project.id}
            defaultScope="active"
            defaultCategoryFilter="schedule"
            title={pm.progress.alertTitle}
            subtitle={pm.progress.alertSubtitle}
            onSelectAlertTarget={(pid, view) => {
              onSelectProject(pid);
              onNavigate(sanitizeViewForRole(currentUser.role, view));
            }}
          />

          {/* Lifecycle Stage Controller */}
          <CollapsibleSection
            title={pm.progress.stageCtrlTitle}
            subtitle={pm.progress.stageCtrlSubtitle}
            icon={<CheckCircle2 className="h-4 w-4 text-blue-700" />}
            summaryText={pm.progress.stageCtrlSummary(t.domain.projectStatuses[project.status])}
            defaultOpen={true}
            collapseInCompact={true}
            bodyClassName="p-5"
            headerExtra={
              canTrackExecution ? (
                <div className="flex items-center gap-2">
                  {project.status !== 'Selesai' ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSetStage('Selesai')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {pm.progress.markDoneBtn}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSetStage('Berjalan')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {pm.progress.revertToProgressBtn}
                    </button>
                  )}
                </div>
              ) : undefined
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {localizedStages.map((stage, idx) => {
                const isPast = idx < activeStageIndex;
                const isCurrent = idx === activeStageIndex;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    disabled={saving || !canTrackExecution}
                    onClick={() => handleSetStage(stage.id)}
                    className={`rounded-lg border p-3.5 text-left transition-colors disabled:cursor-default ${
                      isCurrent
                        ? stage.id === 'Selesai'
                          ? 'border-emerald-600 bg-emerald-50/60'
                          : 'border-blue-700 bg-blue-50/50'
                        : isPast
                          ? 'border-slate-200 bg-slate-50'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-600">
                        {stage.code}. {stage.label}
                      </span>
                      {isCurrent && (
                        <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                          <Clock className="h-3.5 w-3.5" />
                          {t.common.active}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">{stage.desc}</div>
                  </button>
                );
              })}
            </div>
          </CollapsibleSection>

          {/* Division Progress % & Termin Tracking Table */}
          <CollapsibleSection
            title={pm.progress.divTableTitle}
            subtitle={pm.progress.divTableSubtitle}
            icon={<TrendingUp className="h-4 w-4 text-blue-700" />}
            summaryText={pm.progress.divTableSummary(summary.physicalProgressPercent.toFixed(1))}
            defaultOpen={true}
            collapseInCompact={false}
          >
            {fieldMode ? (
              <div className="space-y-3 p-3 sm:p-4">
                {summary.divisions.map((div, idx) => {
                  const divDone = div.physicalProgressPercent >= 99.95;
                  const d = div.division;
                  const divDocs = (project.documents || []).filter((doc) => doc.divisionId === d.id);
                  const divBastDocs = divDocs.filter(
                    (doc) => doc.category !== 'dokumen_identitas',
                  );
                  const divIdDocs = divDocs.filter((doc) => doc.category === 'dokumen_identitas');

                  return (
                    <article
                      key={d.id}
                      className="rounded-xl border border-slate-300 bg-white p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-blue-800">{d.code}</span>
                        <span className="text-xs font-semibold text-slate-700">
                          {d.terminLabel || pm.planning.terminPlaceholder(idx + 1)}
                          {d.estimatedDays ? ` · ${d.estimatedDays} ${pm.planning.daysSuffix}` : ''}
                        </span>
                      </div>

                      <h3 className="text-base font-bold leading-snug text-slate-950">{d.name}</h3>

                      <div className="flex items-center gap-3">
                        <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full ${
                              divDone ? 'bg-emerald-600' : 'bg-blue-700'
                            }`}
                            style={{ width: `${Math.min(100, div.physicalProgressPercent)}%` }}
                          />
                        </div>
                        <span
                          className={`font-mono text-sm font-bold tabular-nums ${
                            divDone ? 'text-emerald-800' : 'text-blue-800'
                          }`}
                        >
                          {div.physicalProgressPercent.toFixed(1)}%
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setDocModalContext({
                              division: d,
                              category: 'dokumen_identitas',
                              heading: pm.planning.attachDivIdHeading(d.code, d.name),
                            })
                          }
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                            divIdDocs.length > 0
                              ? 'border border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                              : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <IdCard className="h-4 w-4 shrink-0" />
                          {pm.progress.identityBtn(divIdDocs.length)}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDocModalContext({
                              division: d,
                              category: 'bast_berita_acara',
                              heading: pm.progress.bastModalHeading(d.code, d.name),
                            })
                          }
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                            divBastDocs.length > 0
                              ? 'border border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                              : divDone
                                ? 'bg-blue-700 text-white hover:bg-blue-800'
                                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <Paperclip className="h-4 w-4 shrink-0" />
                          {divBastDocs.length > 0 ? pm.progress.manageBastBtn : pm.progress.attachBastBtn}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="max-h-[380px] overflow-x-auto overflow-y-auto scroll-thin">
                <table className="w-full min-w-[920px] border-collapse text-left text-xs text-slate-700">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[80px] py-3 pl-5 pr-3">{pm.progress.colCode}</th>
                      <th className="min-w-[220px] px-3 py-3">{pm.progress.colDivAndPic}</th>
                      <th className="min-w-[160px] px-3 py-3">{pm.progress.colTerminEst}</th>
                      <th className="min-w-[78px] px-3 py-3 text-right">{pm.progress.colWeight}</th>
                      <th className="min-w-[175px] w-48 px-3 py-3 text-right">{pm.progress.colCompletedPct}</th>
                      <th className="min-w-[84px] px-3 py-3 text-right">{pm.progress.colRemainingPct}</th>
                      <th className="min-w-[175px] py-3 pl-3 pr-5 text-right">{pm.progress.colBastDocs}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.divisions.map((div, idx) => {
                      const weightPct =
                        summary.subtotalBudget > 0
                          ? (div.totalBudget / summary.subtotalBudget) * 100
                          : 0;
                      const divDone = div.physicalProgressPercent >= 99.95;
                      const remPct = Math.max(0, 100 - div.physicalProgressPercent);
                      const d = div.division;
                      const divDocs = (project.documents || []).filter((doc) => doc.divisionId === d.id);
                      const divBastDocs = divDocs.filter(
                        (doc) => doc.category !== 'dokumen_identitas',
                      );
                      const divIdDocs = divDocs.filter((doc) => doc.category === 'dokumen_identitas');
                      const verifiedDivDocs = divDocs.filter(
                        (doc) =>
                          doc.securityStatus === 'verified_compiled' ||
                          doc.securityStatus === 'locked',
                      ).length;

                      return (
                        <tr key={d.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pl-5 pr-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {d.code}
                          </td>
                          <td className="px-3 py-3 max-w-xs">
                            <div
                              title={d.name}
                              className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                            >
                              {d.name}
                            </div>
                            {(d.projectPicName || d.fieldPicName || d.mobilePhone || d.officePhone) && (
                              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                                {d.projectPicName && (
                                  <span>
                                    {t.dashboard.printReport.picProjectLabel}{' '}
                                    <strong className="font-medium text-slate-700">
                                      {d.projectPicName}
                                    </strong>
                                  </span>
                                )}
                                {d.fieldPicName && (
                                  <span>
                                    {t.dashboard.printReport.picFieldLabel}{' '}
                                    <strong className="font-medium text-slate-700">
                                      {d.fieldPicName}
                                    </strong>
                                  </span>
                                )}
                                {d.mobilePhone && (
                                  <span className="inline-flex items-center gap-0.5 font-mono">
                                    <Smartphone className="h-3 w-3" />
                                    {d.mobilePhone}
                                  </span>
                                )}
                                {d.officePhone && (
                                  <span className="inline-flex items-center gap-0.5 font-mono">
                                    <Phone className="h-3 w-3" />
                                    {d.officePhone}
                                  </span>
                                )}
                              </div>
                            )}
                            {d.officeAddress && (
                              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                                <Building2 className="h-3 w-3 shrink-0" />
                                <span title={d.officeAddress} className="truncate max-w-xs">
                                  {d.officeAddress}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                            <span className="font-medium text-slate-800">
                              {d.terminLabel || pm.planning.terminPlaceholder(idx + 1)}
                            </span>
                            {d.estimatedDays ? (
                              <span className="font-mono text-slate-500 tabular-nums">
                                {' '}
                                · {d.estimatedDays} {pm.planning.daysSuffix}
                              </span>
                            ) : null}
                            {d.plannedStartDate && d.plannedEndDate && (
                              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                                {d.plannedStartDate} {t.rabAndPm.periodTo} {d.plannedEndDate}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {weightPct.toFixed(1)}%
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${
                                    divDone ? 'bg-emerald-600' : 'bg-blue-700'
                                  }`}
                                  style={{ width: `${Math.min(100, div.physicalProgressPercent)}%` }}
                                />
                              </div>
                              <span
                                className={`w-12 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                                  divDone ? 'text-emerald-700' : 'text-blue-700'
                                }`}
                              >
                                {div.physicalProgressPercent.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                            {remPct.toFixed(1)}%
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {divDocs.length > 0 && (
                                <span
                                  className={`font-mono text-[11px] font-medium tabular-nums ${
                                    verifiedDivDocs > 0 ? 'text-emerald-700' : 'text-slate-600'
                                  }`}
                                >
                                  {pm.progress.filesSecureSummary(divDocs.length, verifiedDivDocs)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setDocModalContext({
                                    division: d,
                                    category: 'dokumen_identitas',
                                    heading: pm.planning.attachDivIdHeading(d.code, d.name),
                                  })
                                }
                                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  divIdDocs.length > 0
                                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <IdCard className="h-3 w-3" />
                                {pm.progress.identityBtn(divIdDocs.length)}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDocModalContext({
                                    division: d,
                                    category: 'bast_berita_acara',
                                    heading: pm.progress.bastModalHeading(d.code, d.name),
                                  })
                                }
                                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                  divBastDocs.length > 0
                                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : divDone
                                      ? 'bg-blue-700 text-white hover:bg-blue-800'
                                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <Paperclip className="h-3 w-3" />
                                {divBastDocs.length > 0 ? pm.progress.manageBastBtn : pm.progress.attachBastBtn}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleSection>

          {/* S-Curve + Period Progress Table */}
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
            <CollapsibleSection
              title={pm.progress.sCurveChartTitle}
              subtitle={pm.progress.sCurveChartSubtitle}
              icon={<TrendingUp className="h-4 w-4 text-blue-700" />}
              summaryText={pm.progress.sCurveChartSummary(project.sCurve.length, summary.spi.toFixed(2))}
              defaultOpen={true}
              collapseInCompact={true}
              collapseInField={true}
              className="xl:col-span-7"
              bodyClassName="p-5"
            >
              <SCurveChart periods={project.sCurve} subtotalBudget={summary.subtotalBudget} />
            </CollapsibleSection>

            <CollapsibleSection
              title={pm.progress.sCurveInputTitle}
              subtitle={pm.progress.sCurveInputSubtitle}
              icon={<Clock className="h-4 w-4 text-slate-600" />}
              summaryText={pm.progress.sCurveInputSummary(project.sCurve.length)}
              defaultOpen={true}
              collapseInCompact={true}
              collapseInField={true}
              className="xl:col-span-5"
              bodyClassName="p-5"
            >
              <div className="max-h-64 overflow-x-auto overflow-y-auto scroll-thin border border-slate-200 rounded-lg">
                <table className="w-full min-w-[440px] border-collapse text-left text-xs text-slate-700">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[96px] px-3 py-2 text-left whitespace-nowrap">{pm.progress.colPeriod}</th>
                      <th className="min-w-[80px] px-2 py-2 text-right whitespace-nowrap">{pm.progress.colPlanPct}</th>
                      <th className="min-w-[84px] px-2 py-2 text-right whitespace-nowrap">{pm.progress.colRealPct}</th>
                      <th className="min-w-[128px] px-3 py-2 text-right whitespace-nowrap">{pm.progress.colActualCost}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {project.sCurve.map((period) => (
                      <tr key={period.id}>
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {period.periodLabel}
                        </td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap text-slate-600">
                          {period.plannedPercent}%
                        </td>
                        <td className="px-2 py-2 text-right">
                          <input
                            type="number"
                            disabled={!canTrackExecution}
                            min={0}
                            max={100}
                            step={0.5}
                            aria-label={pm.progress.sCurveRealAria(period.periodLabel)}
                            value={period.earnedPercent}
                            onChange={(e) =>
                              handleUpdatePeriod(period.id, {
                                earnedPercent: Math.min(
                                  100,
                                  Math.max(0, Number(e.target.value) || 0),
                                ),
                              })
                            }
                            className="w-16 rounded border border-slate-200 px-1.5 py-1 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            disabled={!canTrackExecution}
                            min={0}
                            step={1000000}
                            aria-label={pm.progress.sCurveActualAria(period.periodLabel)}
                            value={period.actualCost}
                            onChange={(e) =>
                              handleUpdatePeriod(period.id, {
                                actualCost: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-28 rounded border border-slate-200 px-1.5 py-1 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {canTrackExecution && (
                <form onSubmit={handleAddPeriod} className="mt-4 grid grid-cols-1 gap-2 text-xs sm:grid-cols-4">
                  <input
                    type="text"
                    value={newPeriodLabel}
                    onChange={(e) => setNewPeriodLabel(e.target.value)}
                    placeholder={`P${project.sCurve.length + 1}`}
                    className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newPeriodPlanned}
                    onChange={(e) => setNewPeriodPlanned(Number(e.target.value))}
                    placeholder={pm.progress.sCurvePlanPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newPeriodEarned}
                    onChange={(e) => setNewPeriodEarned(Number(e.target.value))}
                    placeholder={pm.progress.sCurveRealPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full rounded-md bg-blue-700 px-2.5 py-1.5 font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    {pm.progress.addPeriodBtn}
                  </button>
                </form>
              )}
            </CollapsibleSection>
          </div>

          {/* Item-Level Physical Progress Tracker */}
          <CollapsibleSection
            title={pm.progress.itemTrackerTitle}
            subtitle={pm.progress.itemTrackerSubtitle}
            icon={<ClipboardCheck className="h-4 w-4 text-slate-600" />}
            summaryText={pm.progress.itemTrackerSummary(
              summary.divisions.reduce((acc, d) => acc + d.items.length, 0),
            )}
            defaultOpen={true}
            collapseInCompact={false}
          >
            {fieldMode ? (
              <div className="space-y-3 p-3 sm:p-4">
                {summary.divisions.flatMap((div) =>
                  div.items.map((ci) => (
                    <article
                      key={ci.item.id}
                      className="rounded-xl border border-slate-300 bg-white p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-blue-800">
                          {div.division.code} · {ci.item.code}
                        </span>
                        <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                          {formatIDR(ci.totalBudget, language)}
                        </span>
                      </div>

                      <h3 className="text-base font-bold leading-snug text-slate-950">
                        {ci.item.description}
                      </h3>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">
                            {pm.progress.colItemDonePct}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              disabled={!canTrackExecution}
                              min={0}
                              max={100}
                              step={1}
                              aria-label={pm.progress.itemProgAria(ci.item.description)}
                              value={ci.item.physicalProgress}
                              onChange={(e) =>
                                handleUpdateItemProgress(
                                  div.division.id,
                                  ci.item.id,
                                  Number(e.target.value) || 0,
                                  ci.item.actualCost,
                                )
                              }
                              className="w-full min-h-[46px] rounded-lg border-2 border-slate-300 bg-white px-3 py-2 text-right font-mono text-base font-bold text-blue-800 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                            />
                            {canTrackExecution && (
                              <div className="flex shrink-0 items-center gap-1">
                                {[0, 50, 100].map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() =>
                                      handleUpdateItemProgress(
                                        div.division.id,
                                        ci.item.id,
                                        preset,
                                        ci.item.actualCost,
                                      )
                                    }
                                    className={`min-h-[46px] rounded-lg border px-2.5 py-2 font-mono text-xs font-bold tabular-nums transition-colors ${
                                      Math.round(ci.item.physicalProgress) === preset
                                        ? 'border-blue-700 bg-blue-700 text-white'
                                        : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                                    }`}
                                  >
                                    {preset}%
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">
                            {pm.progress.colItemActualCost}
                          </label>
                          <input
                            type="number"
                            disabled={!canTrackExecution}
                            min={0}
                            step={100000}
                            aria-label={pm.progress.itemActualAria(ci.item.description)}
                            value={ci.item.actualCost}
                            onChange={(e) =>
                              handleUpdateItemProgress(
                                div.division.id,
                                ci.item.id,
                                ci.item.physicalProgress,
                                Number(e.target.value) || 0,
                              )
                            }
                            className="w-full min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm font-semibold text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />
                        </div>
                      </div>
                    </article>
                  )),
                )}
              </div>
            ) : (
              <div className="max-h-[420px] overflow-x-auto overflow-y-auto scroll-thin">
                <table className="w-full min-w-[740px] border-collapse text-left text-xs text-slate-700">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[110px] py-2.5 pl-5 pr-2">{pm.progress.colDivCode}</th>
                      <th className="min-w-[230px] px-3 py-2.5">{pm.progress.colItemDesc}</th>
                      <th className="min-w-[130px] px-3 py-2.5 text-right">{pm.progress.colBudget}</th>
                      <th className="min-w-[116px] w-36 px-3 py-2.5 text-right">{pm.progress.colItemDonePct}</th>
                      <th className="min-w-[160px] w-40 py-2.5 pl-3 pr-5 text-right">{pm.progress.colItemActualCost}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.divisions.flatMap((div) =>
                      div.items.map((ci) => (
                        <tr key={ci.item.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pl-5 pr-2 font-mono text-slate-600 whitespace-nowrap">
                            {div.division.code} · {ci.item.code}
                          </td>
                          <td className="px-3 py-2.5 max-w-md font-medium text-slate-900">
                            <span
                              title={ci.item.description}
                              className="line-clamp-2 leading-relaxed"
                            >
                              {ci.item.description}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                            {formatIDR(ci.totalBudget, language)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <input
                              type="number"
                              disabled={!canTrackExecution}
                              min={0}
                              max={100}
                              step={1}
                              aria-label={pm.progress.itemProgAria(ci.item.description)}
                              value={ci.item.physicalProgress}
                              onChange={(e) =>
                                handleUpdateItemProgress(
                                  div.division.id,
                                  ci.item.id,
                                  Number(e.target.value) || 0,
                                  ci.item.actualCost,
                                )
                              }
                              className="w-20 rounded border border-slate-200 px-2 py-1 text-right font-mono text-blue-700 font-semibold tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                            />
                          </td>
                          <td className="py-2.5 pl-3 pr-5 text-right">
                            <input
                              type="number"
                              disabled={!canTrackExecution}
                              min={0}
                              step={100000}
                              aria-label={pm.progress.itemActualAria(ci.item.description)}
                              value={ci.item.actualCost}
                              onChange={(e) =>
                                handleUpdateItemProgress(
                                  div.division.id,
                                  ci.item.id,
                                  ci.item.physicalProgress,
                                  Number(e.target.value) || 0,
                                )
                              }
                              className="w-36 rounded border border-slate-200 px-2 py-1 text-right font-mono text-slate-800 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                            />
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleSection>

          <ProjectDocumentsControl
            project={project}
            currentUser={currentUser}
            apiFetch={apiFetch}
            onProjectUpdated={onProjectSaved}
            defaultCategory="bast_berita_acara"
            headingOverride={pm.progress.bastArchiveHeading}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* 4. PROJECT FINANCIAL CONTROL */}
      {/* =================================================================== */}
      {mode === 'pm_financial' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{pm.financial.bacTitle}</span>
                <Wallet className="h-4 w-4 text-slate-400" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                {formatCompactIDR(summary.subtotalBudget, language)}
              </div>
              <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                {pm.financial.grandTotalTaxPrefix} {formatCompactIDR(summary.grandTotalBudget, language)}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">{pm.financial.evVsAcTitle}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                {formatCompactIDR(summary.totalEarnedValue, language)}
              </div>
              <div className="mt-2 text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
                {pm.financial.actualAcPrefix} {formatCompactIDR(summary.totalActualCost, language)}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">{pm.financial.costScheduleIndexTitle}</div>
              <div className="mt-2 flex items-baseline gap-4 font-mono text-2xl font-semibold tabular-nums whitespace-nowrap">
                <span className={summary.cpi >= 1 ? 'text-emerald-700' : 'text-red-700'}>
                  CPI {summary.cpi.toFixed(2)}
                </span>
                <span className={summary.spi >= 0.98 ? 'text-emerald-700' : 'text-amber-700'}>
                  SPI {summary.spi.toFixed(2)}
                </span>
              </div>
              <div className="mt-2 text-xs text-slate-600">
                {pm.financial.absorptionText(summary.financialAbsorptionPercent.toFixed(1))}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">{pm.financial.eacTitle}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                {formatCompactIDR(summary.eac, language)}
              </div>
              <div
                className={`mt-2 flex items-center gap-1 text-xs font-mono font-medium tabular-nums whitespace-nowrap ${
                  summary.vac >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {summary.vac >= 0 ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {summary.vac >= 0 ? pm.financial.estSavingPrefix : pm.financial.estOverrunPrefix}{' '}
                {formatCompactIDR(Math.abs(summary.vac), language)}
              </div>
            </div>
          </div>

          <ProjectAlertsPanel
            alerts={portfolioAlerts}
            activeProjectId={project.id}
            defaultScope="active"
            defaultCategoryFilter="budget"
            title={pm.financial.alertTitle}
            subtitle={pm.financial.alertSubtitle}
            onSelectAlertTarget={(pid, view) => {
              onSelectProject(pid);
              onNavigate(sanitizeViewForRole(currentUser.role, view));
            }}
          />

          {/* Cross-module pointer to WBS Division Cost Analysis (avoiding duplicate WBS EVM table) */}
          {(canJumpToDashboard || canApproveRab) && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">
                  {pm.financial.wbsDevPointerTitle}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {pm.financial.wbsDevPointerDesc}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canJumpToDashboard && (
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {pm.financial.openWbsDevTableBtn}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {canApproveRab && (
                  <button
                    type="button"
                    onClick={onOpenApproveModal}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {pm.financial.verifyApproveFinBtn}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Rekap Softcopy Persetujuan Anggaran & Bukti Pengkreditan */}
          {(() => {
            const allDocs = project.documents || [];
            const budgetApprovalDocs = allDocs.filter((d) => d.category === 'persetujuan_anggaran');
            const creditProofDocs = allDocs.filter((d) => d.category === 'bukti_pengkreditan');
            const totalCreditedAmount = creditProofDocs.reduce(
              (acc, d) => acc + (typeof d.creditAmount === 'number' ? d.creditAmount : 0),
              0,
            );
            const totalApprovedBudgetDocsAmount = budgetApprovalDocs.reduce(
              (acc, d) => acc + (typeof d.creditAmount === 'number' ? d.creditAmount : 0),
              0,
            );
            const latestCreditDoc = allDocs.find(
              (d) =>
                (d.category === 'bukti_pengkreditan' || d.category === 'persetujuan_anggaran') &&
                (d.creditTime || d.creditLocation),
            );

            return (
              <CollapsibleSection
                title={pm.financial.creditRecapTitle}
                subtitle={pm.financial.creditRecapSubtitle}
                icon={<Wallet className="h-4 w-4 text-blue-700" />}
                summaryText={pm.financial.creditRecapSummary(
                  creditProofDocs.length,
                  totalCreditedAmount > 0 ? formatCompactIDR(totalCreditedAmount, language) : formatIDR(0, language),
                )}
                defaultOpen={true}
                collapseInCompact={true}
                bodyClassName="p-5 space-y-4"
              >

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="text-slate-500">{pm.financial.budgetApprovalDocsLabel}</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {budgetApprovalDocs.length} {pm.financial.filesSuffix}
                    </div>
                    {totalApprovedBudgetDocsAmount > 0 && (
                      <div className="mt-1 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                        {pm.financial.valuePrefix} {formatIDR(totalApprovedBudgetDocsAmount, language)}
                      </div>
                    )}
                  </div>

                  <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="text-slate-500">{pm.financial.creditProofDocsLabel}</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                      {creditProofDocs.length} {pm.financial.filesSuffix}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                      {creditProofDocs.filter((d) => d.securityStatus !== 'draft').length} {pm.financial.verifiedSuffix}
                    </div>
                  </div>

                  <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="text-slate-500">{pm.financial.totalCreditedLabel}</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                      {totalCreditedAmount > 0 ? formatCompactIDR(totalCreditedAmount, language) : formatIDR(0, language)}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {formatIDR(totalCreditedAmount, language)}
                    </div>
                  </div>

                  <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                    <div className="text-slate-500">{pm.financial.latestCreditLabel}</div>
                    {latestCreditDoc ? (
                      <div className="mt-1 space-y-1">
                        <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-900">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                          <span>
                            {latestCreditDoc.creditTime
                              ? Number.isNaN(new Date(latestCreditDoc.creditTime).getTime())
                                ? latestCreditDoc.creditTime
                                : new Date(latestCreditDoc.creditTime).toLocaleString(intlLocale)
                              : pm.financial.timeNotRecorded}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          <span className="truncate">
                            {latestCreditDoc.creditLocation || pm.financial.locNotRecorded}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-slate-400">
                        {pm.financial.noCreditRecords}
                      </div>
                    )}
                  </div>
                </div>

                {/* Project-level Accounting Reconciliation (without global sync duplication) */}
                {activeReconciliation && (
                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 text-xs">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-slate-600">
                      <span>
                        {pm.financial.reconBookIncomePrefix(project.code)}{' '}
                        <strong className="font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatIDR(activeReconciliation.accountingIncomeRealized, language)}
                        </strong>
                      </span>
                      <span>
                        {pm.financial.reconBookExpensePrefix}{' '}
                        <strong className="font-mono text-slate-900 tabular-nums whitespace-nowrap">
                          {formatIDR(activeReconciliation.accountingExpenseActual, language)}
                        </strong>
                      </span>
                      <span>
                        {pm.financial.reconWbsGapPrefix}{' '}
                        <strong
                          className={`font-mono tabular-nums whitespace-nowrap ${
                            activeReconciliation.isSynced ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {formatIDR(Math.abs(activeReconciliation.expenseGapVsRab), language)}
                        </strong>
                      </span>
                    </div>

                    {canJumpToFinance && (
                      <button
                        type="button"
                        onClick={() => onNavigate('fin_dashboard')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
                      >
                        {pm.financial.finDashboardBtn}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </CollapsibleSection>
            );
          })()}

          <ProjectDocumentsControl
            project={project}
            currentUser={currentUser}
            apiFetch={apiFetch}
            onProjectUpdated={onProjectSaved}
            financialMode={true}
            defaultCategory="bukti_pengkreditan"
            headingOverride={pm.financial.creditDocsHeading}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* 5. PROJECT REPORTS */}
      {/* =================================================================== */}
      {mode === 'pm_reports' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Printer className="h-4 w-4 text-blue-700" />
                  {pm.reports.cardPrintTitle}
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  {pm.reports.cardPrintDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenPrintReport}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                <Printer className="h-3.5 w-3.5" />
                {pm.reports.cardPrintBtn}
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                  {pm.reports.cardCsvTitle}
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  {pm.reports.cardCsvDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={onExportCsv}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                {pm.reports.cardCsvBtn(project.code)}
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <FileText className="h-4 w-4 text-slate-700" />
                  {pm.reports.cardPortfolioTitle}
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  {pm.reports.cardPortfolioDesc(portfolioSummaries.length)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportPortfolioCsv}
                className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                {pm.reports.cardPortfolioBtn}
              </button>
            </div>
          </div>

          {/* Executive Report Summary Preview */}
          <CollapsibleSection
            title={pm.reports.execSummaryTitle(project.name)}
            subtitle={pm.reports.execSummaryMeta(
              project.code,
              t.domain.sectors[project.sector].label,
              project.client,
              project.location,
            )}
            icon={<FileText className="h-4 w-4 text-blue-700" />}
            summaryText={pm.reports.execSummaryText(
              formatCompactIDR(summary.grandTotalBudget, language),
              summary.cpi.toFixed(2),
              summary.spi.toFixed(2),
            )}
            defaultOpen={false}
            collapseInCompact={true}
            bodyClassName="p-6"
            headerExtra={
              <span
                className={`text-xs font-semibold ${
                  approval?.status === 'approved'
                    ? 'text-emerald-700'
                    : approval?.status === 'revision_requested'
                      ? 'text-amber-700'
                      : 'text-slate-600'
                }`}
              >
                {approval?.status === 'approved'
                  ? `${pm.overview.approvedPrefix} (@${approval.approvedByUsername})`
                  : approval?.status === 'revision_requested'
                    ? `${pm.overview.revisionPrefix} (@${approval.approvedByUsername})`
                    : pm.overview.pendingApprove}
              </span>
            }
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div>
                <div className="text-slate-500">{pm.reports.subtotalLabel}</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatIDR(summary.subtotalBudget, language)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{pm.reports.grandTotalLabel(project.taxPercent)}</div>
                <div className="mt-1 font-mono text-sm font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                  {formatIDR(summary.grandTotalBudget, language)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{pm.reports.actualCostAndProgressLabel}</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatIDR(summary.totalActualCost, language)} ({summary.physicalProgressPercent.toFixed(1)}
                  %)
                </div>
              </div>
              <div>
                <div className="text-slate-500">{pm.reports.perfIndexLabel}</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {summary.cpi.toFixed(2)} / {summary.spi.toFixed(2)}
                </div>
              </div>
            </div>

            <div className="mt-6 max-h-[340px] overflow-x-auto overflow-y-auto scroll-thin rounded-md border border-slate-200">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs text-slate-700">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="min-w-[84px] px-3 py-2.5">{pm.reports.colCode}</th>
                    <th className="min-w-[200px] px-3 py-2.5">{pm.reports.colDiv}</th>
                    <th className="min-w-[70px] px-3 py-2.5 text-right">{pm.reports.colItem}</th>
                    <th className="min-w-[90px] px-3 py-2.5 text-right">{pm.reports.colPhysicalPct}</th>
                    <th className="min-w-[125px] px-3 py-2.5 text-right">{pm.reports.colRabBudget}</th>
                    <th className="min-w-[125px] px-3 py-2.5 text-right">{pm.reports.colRealization}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.divisions.map((div) => (
                    <tr key={div.division.id}>
                      <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">
                        {div.division.code}
                      </td>
                      <td className="px-3 py-2 max-w-xs font-medium text-slate-900">
                        <span
                          title={div.division.name}
                          className="line-clamp-2 leading-relaxed"
                        >
                          {div.division.name}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatNumber(div.items.length, 0, language)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {div.physicalProgressPercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatIDR(div.totalBudget, language)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatIDR(div.totalActualCost, language)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CollapsibleSection>

          <ProjectDocumentsControl
            project={project}
            currentUser={currentUser}
            apiFetch={apiFetch}
            onProjectUpdated={onProjectSaved}
          />
        </div>
      )}

      {/* Project / Per-Division BAST & Identity Document Attachment Modal */}
      {docModalContext && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto scroll-thin rounded-lg shadow-2xl">
            <ProjectDocumentsControl
              project={project}
              currentUser={currentUser}
              apiFetch={apiFetch}
              onProjectUpdated={onProjectSaved}
              defaultDivisionId={docModalContext.division?.id}
              defaultCategory={docModalContext.category}
              headingOverride={docModalContext.heading}
              onClose={() => setDocModalContext(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
});
