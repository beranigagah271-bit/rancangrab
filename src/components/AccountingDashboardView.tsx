import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  DollarSign,
  FileBarChart2,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Landmark,
  Layers,
  RefreshCw,
  Settings2,
  ShieldAlert,
  TrendingUp,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type {
  ActiveView,
  AhspRecipe,
  AuthUser,
  CompanyAccountingState,
  LoanLedgerFacility,
  LoanLedgerSyncState,
  PipelineDeal,
  RabProject,
  UnitPriceItem,
  UserRole,
} from '../types/rab.ts';
import {
  type AccountingSummary,
  CAPITAL_SOURCE_LIST,
  buildPeriodLedger,
  computeTaxRecapReport,
} from '../utils/accounting.ts';
import {
  type ComputedProjectSummary,
  formatCompactIDR,
  formatIDR,
  isApprovedRecord,
} from '../utils/calculations.ts';
import { enrichPipelineDeals } from '../utils/pipeline.ts';
import { getRolePermissions } from '../utils/rbac.ts';
import { validateCompanyNameInput } from '../utils/validation.ts';
import { ExpenseCategoryChart, IncomeExpenseChart } from './AccountingCharts.tsx';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { type DualControlAppliedPayload } from './DualControlQueueView.tsx';
import { LoanLedgerView } from './LoanLedgerView.tsx';
import { PendingTaskQueueWidget } from './PendingTaskQueueWidget.tsx';

interface AccountingDashboardViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  portfolioSummaries: ComputedProjectSummary[];
  accountingSummary: AccountingSummary;
  unitPrices?: UnitPriceItem[];
  ahspRecipes?: AhspRecipe[];
  pipelineDeals?: PipelineDeal[];
  activeProjectId?: string;
  userRole?: UserRole;
  loanLedgerState?: LoanLedgerSyncState | null;
  loanLedgerSyncing?: boolean;
  syncingAll?: boolean;
  onSelectProject?: (id: string) => void;
  onAddLoan?: (payload: Omit<LoanLedgerFacility, 'id'>) => Promise<void>;
  onUpdateLoan?: (id: string, payload: Partial<Omit<LoanLedgerFacility, 'id'>>) => Promise<void>;
  onDeleteLoan?: (id: string) => Promise<void>;
  onPushLoanLedgerJournal?: (payload: {
    projectId?: string;
    date: string;
    description: string;
    amount: number;
    debitAccountCode: string;
    creditAccountCode: string;
    asDraft?: boolean;
  }) => Promise<{ voucherNo: string; status: string }>;
  onSyncAllModules?: () => Promise<void>;
  onOpenBackupModal?: () => void;
  onOpenMigrationModal?: () => void;
  onNavigate: (view: ActiveView) => void;
  onUpdateCompanyName: (name: string) => Promise<void>;
  currentUser?: AuthUser;
  apiFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  dualControlRevision?: number;
  onPendingCountChange?: (pendingCount: number) => void;
  onDualControlApplied?: (payload: DualControlAppliedPayload) => void;
}

function getPrimaryKpiFontClass(formatted: string): string {
  const len = formatted.length;
  if (len <= 13) return 'text-lg sm:text-xl';
  if (len <= 16) return 'text-base sm:text-[17px]';
  if (len <= 19) return 'text-sm sm:text-[15px]';
  return 'text-xs sm:text-sm';
}

function getSecondaryKpiFontClass(formatted: string): string {
  const len = formatted.length;
  if (len <= 14) return 'text-base sm:text-[17px]';
  if (len <= 17) return 'text-sm sm:text-[15px]';
  return 'text-xs sm:text-sm';
}

export const AccountingDashboardView = memo(function AccountingDashboardView({
  accounting,
  projects,
  portfolioSummaries,
  accountingSummary: summary,
  unitPrices = [],
  ahspRecipes = [],
  pipelineDeals = [],
  activeProjectId,
  userRole = 'Administrator',
  loanLedgerState,
  loanLedgerSyncing = false,
  syncingAll = false,
  onSelectProject,
  onAddLoan,
  onUpdateLoan,
  onDeleteLoan,
  onPushLoanLedgerJournal,
  onSyncAllModules,
  onOpenBackupModal,
  onOpenMigrationModal,
  onNavigate,
  onUpdateCompanyName,
  currentUser,
  apiFetch,
  dualControlRevision,
  onPendingCountChange,
  onDualControlApplied,
}: AccountingDashboardViewProps) {
  const { t, language } = useLanguage();
  const { compactMode, toggleCompactMode } = useUiDensity();
  const isAdmin = userRole === 'Administrator';
  const canSyncAll = isAdmin;
  const [chartPeriodMode, setChartPeriodMode] = useState<'bulanan' | 'mingguan' | 'harian'>(
    'bulanan',
  );
  const [editingCompany, setEditingCompany] = useState(false);
  const [companyDraft, setCompanyDraft] = useState(accounting.companyName);
  const [companyError, setCompanyError] = useState<string | null>(null);
  const [savingCompany, setSavingCompany] = useState(false);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [showBreakdownModal, setShowBreakdownModal] = useState(false);
  const [isWarningOpen, setIsWarningOpen] = useState(false);
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  const maintenanceRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!maintenanceOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (maintenanceRef.current && !maintenanceRef.current.contains(e.target as Node)) {
        setMaintenanceOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMaintenanceOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [maintenanceOpen]);

  useEffect(() => {
    if (!showBreakdownModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowBreakdownModal(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showBreakdownModal]);

  const chartRows = useMemo(
    () => buildPeriodLedger(accounting, chartPeriodMode, loanLedgerState, language),
    [accounting, chartPeriodMode, loanLedgerState, language],
  );

  interface EarlyWarningItem {
    id: string;
    severity: 'critical' | 'warning' | 'info';
    category: string;
    title: string;
    description: string;
    actionLabel: string;
    onAction: () => void;
  }

  const earlyWarnings = useMemo<EarlyWarningItem[]>(() => {
    const ew = t.earlyWarning;
    const items: EarlyWarningItem[] = [];

    // 1. Company Expense Budget Ceiling Monitoring
    if (summary.totalExpenseBudget > 0) {
      if (summary.expenseAbsorptionPercent >= 100 || summary.remainingExpenseBudget < 0) {
        items.push({
          id: 'ew-budget-overrun',
          severity: 'critical',
          category: ew.catBudget,
          title: ew.budgetOverrunTitle,
          description: ew.budgetOverrunDesc(
            summary.expenseAbsorptionPercent.toFixed(1),
            formatCompactIDR(Math.abs(summary.remainingExpenseBudget), language),
          ),
          actionLabel: ew.actionCheckExpense,
          onAction: () => onNavigate('fin_expense'),
        });
      } else if (summary.expenseAbsorptionPercent >= 90) {
        items.push({
          id: 'ew-budget-near',
          severity: 'warning',
          category: ew.catBudget,
          title: ew.budgetNearLimitTitle,
          description: ew.budgetNearLimitDesc(
            summary.expenseAbsorptionPercent.toFixed(1),
            formatCompactIDR(summary.remainingExpenseBudget, language),
          ),
          actionLabel: ew.actionCheckExpense,
          onAction: () => onNavigate('fin_expense'),
        });
      }
    }

    // 2. Per-Project RAB Overruns
    const overrunProjects = portfolioSummaries.filter(
      (ps) => ps.totalActualCost > ps.grandTotalBudget && ps.grandTotalBudget > 0,
    );
    if (overrunProjects.length > 0) {
      const codes = overrunProjects
        .slice(0, 3)
        .map((ps) => ps.project.code)
        .join(', ');
      items.push({
        id: 'ew-proj-overrun',
        severity: 'critical',
        category: ew.catBudget,
        title: ew.projOverrunTitle(overrunProjects.length),
        description: ew.projOverrunDesc(codes),
        actionLabel: ew.actionOpenReports,
        onAction: () => onNavigate('fin_reports'),
      });
    }

    // 3. Loan Plafond Monitoring
    if (summary.loanLedgerPlafond > 0) {
      const loanUtilPct = (summary.loanLedgerOutstanding / summary.loanLedgerPlafond) * 100;
      if (summary.loanLedgerAvailablePlafond <= 0) {
        items.push({
          id: 'ew-loan-full',
          severity: 'critical',
          category: ew.catLoan,
          title: ew.loanPlafondFullTitle,
          description: ew.loanPlafondFullDesc(
            formatCompactIDR(summary.loanLedgerOutstanding, language),
            formatCompactIDR(summary.loanLedgerPlafond, language),
          ),
          actionLabel: ew.actionManageLoan,
          onAction: () =>
            document
              .getElementById('embedded-loan-ledger')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
        });
      } else if (loanUtilPct >= 80) {
        items.push({
          id: 'ew-loan-high',
          severity: 'warning',
          category: ew.catLoan,
          title: ew.loanHighUtilTitle,
          description: ew.loanHighUtilDesc(
            loanUtilPct.toFixed(1),
            formatCompactIDR(summary.loanLedgerAvailablePlafond, language),
          ),
          actionLabel: ew.actionManageLoan,
          onAction: () =>
            document
              .getElementById('embedded-loan-ledger')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
        });
      }
    }

    // 4. Tax Compliance Monitoring (Missing Tax Invoice, VAT Payable, Fiscal Correction)
    const taxReport = computeTaxRecapReport(accounting, projects, unitPrices, ahspRecipes);
    const missingTaxInvoices = taxReport.transactions.filter(
      (tx) => tx.vatDirection !== 'none' && tx.vatAmount > 0 && !tx.taxInvoiceNo?.trim(),
    );
    if (missingTaxInvoices.length > 0) {
      items.push({
        id: 'ew-tax-missing-efaktur',
        severity: 'warning',
        category: ew.catTax,
        title: ew.taxMissingInvoiceTitle(missingTaxInvoices.length),
        description: ew.taxMissingInvoiceDesc,
        actionLabel: ew.actionOpenTax,
        onAction: () => onNavigate('fin_tax'),
      });
    }
    if (taxReport.netVatPayable > 0) {
      items.push({
        id: 'ew-tax-vat-payable',
        severity: 'info',
        category: ew.catTax,
        title: ew.taxNetPayableTitle,
        description: ew.taxNetPayableDesc(formatCompactIDR(taxReport.netVatPayable, language)),
        actionLabel: ew.actionOpenTax,
        onAction: () => onNavigate('fin_tax'),
      });
    }
    if (taxReport.totalNonDeductibleExpense > 0) {
      items.push({
        id: 'ew-tax-nondeductible',
        severity: 'info',
        category: ew.catTax,
        title: ew.taxNonDeductibleTitle,
        description: ew.taxNonDeductibleDesc(
          formatCompactIDR(taxReport.totalNonDeductibleExpense, language),
        ),
        actionLabel: ew.actionOpenTax,
        onAction: () => onNavigate('fin_tax'),
      });
    }

    // 5. Cross-Module Synchronization Variance
    if (!summary.allModulesSynced) {
      items.push({
        id: 'ew-sync-gap',
        severity: 'warning',
        category: ew.catSync,
        title: ew.syncGapTitle,
        description: ew.syncGapDesc,
        actionLabel: canSyncAll && onSyncAllModules ? ew.actionSyncNow : ew.actionOpenReports,
        onAction: () => {
          if (canSyncAll && onSyncAllModules) {
            void onSyncAllModules();
          } else {
            onNavigate('fin_reports');
          }
        },
      });
    }

    // 6. Pipeline Tender Deadlines (Overdue & <= 14 Days)
    if (pipelineDeals.length > 0) {
      const { urgentDeals } = enrichPipelineDeals(
        pipelineDeals,
        projects,
        unitPrices,
        ahspRecipes,
        language,
      );
      const overdueTenders = urgentDeals.filter((d) => d.deadlineUrgency === 'overdue');
      const dueSoonTenders = urgentDeals.filter((d) => d.deadlineUrgency === 'due_soon');
      if (overdueTenders.length > 0) {
        const codes = overdueTenders
          .slice(0, 3)
          .map((d) => d.deal.prospectCode)
          .join(', ');
        items.push({
          id: 'ew-pipeline-overdue',
          severity: 'critical',
          category: ew.catPipeline,
          title: ew.pipelineOverdueTitle(overdueTenders.length),
          description: ew.pipelineOverdueDesc(codes),
          actionLabel: ew.actionOpenPipeline,
          onAction: () => onNavigate('pipeline'),
        });
      }
      if (dueSoonTenders.length > 0) {
        const codes = dueSoonTenders
          .slice(0, 3)
          .map((d) => d.deal.prospectCode)
          .join(', ');
        items.push({
          id: 'ew-pipeline-due-soon',
          severity: 'warning',
          category: ew.catPipeline,
          title: ew.pipelineDueSoonTitle(dueSoonTenders.length),
          description: ew.pipelineDueSoonDesc(codes),
          actionLabel: ew.actionOpenPipeline,
          onAction: () => onNavigate('pipeline'),
        });
      }
    }

    const rank: Record<EarlyWarningItem['severity'], number> = {
      critical: 0,
      warning: 1,
      info: 2,
    };
    return items.sort((a, b) => rank[a.severity] - rank[b.severity]);
  }, [
    t.earlyWarning,
    summary,
    portfolioSummaries,
    accounting,
    projects,
    unitPrices,
    ahspRecipes,
    pipelineDeals,
    language,
    onNavigate,
    canSyncAll,
    onSyncAllModules,
  ]);

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setCompanyError(null);
    let cleanName: string;
    try {
      cleanName = validateCompanyNameInput(companyDraft, language);
    } catch (err) {
      setCompanyError(err instanceof Error ? err.message : t.finance.invalidCompanyName);
      return;
    }
    setSavingCompany(true);
    try {
      await onUpdateCompanyName(cleanName);
      setEditingCompany(false);
    } catch (err) {
      setCompanyError(err instanceof Error ? err.message : t.finance.failedCompanyUpdate);
    } finally {
      setSavingCompany(false);
    }
  };

  const isHealthy =
    summary.conditionLabel === 'Sehat & Surplus Operasional' ||
    summary.conditionLabel === 'Terkendali (Ditopang Modal)';
  const isOver = summary.conditionLabel === 'Defisit / Overbudget';

  const cashBalanceText = formatIDR(summary.currentCashBalance, language);
  const initialCapitalText = formatIDR(summary.totalInitialCapital, language);
  const incomeRealizedText = formatIDR(summary.totalIncomeRealized, language);

  const totalBudgetText = formatIDR(summary.totalCombinedBudget, language);
  const totalRealizedText = formatIDR(summary.totalCombinedRealized, language);
  const remainingBudgetText = `${summary.remainingExpenseBudget >= 0 ? '' : '-'}${formatIDR(
    Math.abs(summary.remainingExpenseBudget),
    language,
  )}`;
  const rabGrandBudgetText = formatCompactIDR(summary.rabTotalGrandBudget, language);

  return (
    <div className="space-y-6">
      {/* Header Entitas & Ringkasan Kondisi Keuangan */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3.5 border-b border-slate-100 pb-4">
          {/* Baris 1: Sub-judul & Nama Perusahaan (Full Width) */}
          <div className="w-full min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>{t.finance.entityControlHeader}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{t.finance.updatedLabel(accounting.updatedAt)}</span>
            </div>

            {editingCompany && isAdmin ? (
              <div className="mt-1.5 space-y-1.5">
                <form onSubmit={handleSaveCompany} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={companyDraft}
                    onChange={(e) => setCompanyDraft(e.target.value)}
                    maxLength={120}
                    className="w-full max-w-md rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingCompany}
                    className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    {t.common.save}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyDraft(accounting.companyName);
                      setCompanyError(null);
                      setEditingCompany(false);
                    }}
                    className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    {t.common.cancel}
                  </button>
                </form>
                {companyError && (
                  <div className="text-xs font-medium text-rose-700">{companyError}</div>
                )}
              </div>
            ) : (
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-xl font-semibold tracking-tight text-slate-900 break-words">
                  {accounting.companyName}
                </h1>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyDraft(accounting.companyName);
                      setCompanyError(null);
                      setEditingCompany(true);
                    }}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                  >
                    {t.finance.editCompanyName}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Baris 2: Deretan Tombol Aksi Cepat */}
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3.5">
            <button
              type="button"
              onClick={() => onNavigate('fin_income')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
            >
              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
              {t.finance.recordIncome}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fin_expense')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap"
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              {t.finance.recordExpense}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('rab')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
            >
              <FolderKanban className="h-3.5 w-3.5 shrink-0" />
              {t.finance.openRabQuickBtn}
            </button>

            <div className="relative" ref={maintenanceRef}>
              <button
                type="button"
                onClick={() => setMaintenanceOpen((prev) => !prev)}
                aria-expanded={maintenanceOpen}
                aria-haspopup="menu"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  maintenanceOpen
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Settings2
                  className={`h-3.5 w-3.5 shrink-0 ${syncingAll ? 'animate-spin' : ''}`}
                />
                <span>{t.finance.maintenanceMenuBtn}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                    maintenanceOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {maintenanceOpen && (
                <div
                  role="menu"
                  className="absolute left-0 z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white py-1.5 shadow-lg"
                >
                  {onSyncAllModules && canSyncAll && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={syncingAll}
                      onClick={() => {
                        setMaintenanceOpen(false);
                        void onSyncAllModules();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 shrink-0 text-slate-700 ${
                          syncingAll ? 'animate-spin' : ''
                        }`}
                      />
                      <span className="flex-1 truncate">
                        {syncingAll ? t.common.syncing : t.common.syncAllModules}
                      </span>
                    </button>
                  )}

                  {isAdmin && onOpenBackupModal && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMaintenanceOpen(false);
                        onOpenBackupModal();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-blue-50/70"
                    >
                      <FileJson className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                      <span className="flex-1 truncate">{t.common.backupJson}</span>
                    </button>
                  )}

                  {isAdmin && onOpenMigrationModal && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMaintenanceOpen(false);
                        onOpenMigrationModal();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-indigo-50/70"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-indigo-700" />
                      <span className="flex-1 truncate">{t.finance.multiFormatMigration}</span>
                    </button>
                  )}

                  {isAdmin && (onSyncAllModules || onOpenBackupModal || onOpenMigrationModal) && (
                    <div className="my-1 border-t border-slate-100" />
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    aria-pressed={compactMode}
                    onClick={() => {
                      toggleCompactMode();
                      setMaintenanceOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {compactMode ? (
                        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-700" />
                      ) : (
                        <ChevronsDownUp className="h-3.5 w-3.5 shrink-0 text-slate-700" />
                      )}
                      <span className="truncate">{t.common.compactMode}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        compactMode
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {compactMode ? t.finance.compactModeStatusOn : t.finance.compactModeStatusOff}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Ringkasan Kondisi Keuangan Perusahaan */}
        <div
          className={`mt-4 flex flex-col justify-between gap-3 rounded-lg border p-4 sm:flex-row sm:items-center ${
            isOver
              ? 'border-rose-200 bg-rose-50/70'
              : isHealthy
                ? 'border-emerald-200 bg-emerald-50/60'
                : 'border-amber-200 bg-amber-50/70'
          }`}
        >
          <div className="flex items-start gap-3">
            {isOver ? (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
            ) : (
              <CheckCircle2
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  isHealthy ? 'text-emerald-700' : 'text-amber-700'
                }`}
              />
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900">
                {t.finance.companyConditionPrefix}{' '}
                {t.domain.accountingConditions[summary.conditionLabel] || summary.conditionLabel}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                {summary.conditionDescription}
              </p>
            </div>
          </div>
          <div className="text-xs text-slate-700 tabular-nums shrink-0 text-left sm:text-right">
            <div className="whitespace-nowrap">
              {t.finance.operationalCashflow}{' '}
              <strong
                className={
                  summary.operationalSurplusDeficit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }
              >
                {summary.operationalSurplusDeficit >= 0 ? '+' : ''}
                {formatIDR(summary.operationalSurplusDeficit, language)}
              </strong>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
              {t.finance.expenseAbsorption} {summary.expenseAbsorptionPercent.toFixed(1)}%
            </div>
          </div>
        </div>
      </section>

      {/* 1. Bagian Paling Atas: Hero KPI Cards (4 Core Financial Metrics) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Total Anggaran */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="min-w-0 flex-1">
            <p
              title={t.dashboardLayout.kpiTotalBudgetLabel}
              className="truncate text-xs font-medium uppercase tracking-wider text-slate-500"
            >
              {t.dashboardLayout.kpiTotalBudgetLabel}
            </p>
            <h3
              title={totalBudgetText}
              className={`mt-1 truncate font-bold text-slate-900 tabular-nums ${getPrimaryKpiFontClass(
                totalBudgetText,
              )}`}
            >
              {totalBudgetText}
            </h3>
            <span className="mt-1.5 inline-block max-w-full truncate rounded bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 tabular-nums">
              {t.finance.kpiTargetBudget}: {formatCompactIDR(summary.totalIncomeBudget, language)}
            </span>
          </div>
          <div className="shrink-0 rounded-lg bg-blue-50 p-3 text-blue-600">
            <FileText className="h-6 w-6" />
          </div>
        </div>

        {/* Card 2: Realisasi Biaya */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="min-w-0 flex-1">
            <p
              title={t.dashboardLayout.kpiTotalRealizedLabel}
              className="truncate text-xs font-medium uppercase tracking-wider text-slate-500"
            >
              {t.dashboardLayout.kpiTotalRealizedLabel}
            </p>
            <h3
              title={totalRealizedText}
              className={`mt-1 truncate font-bold text-slate-900 tabular-nums ${getPrimaryKpiFontClass(
                totalRealizedText,
              )}`}
            >
              {totalRealizedText}
            </h3>
            <span
              className={`mt-1.5 inline-block max-w-full truncate rounded px-2 py-0.5 text-xs font-medium tabular-nums ${
                summary.expenseAbsorptionPercent >= 100
                  ? 'bg-rose-50 text-rose-700'
                  : 'bg-amber-50 text-amber-600'
              }`}
            >
              {t.dashboardLayout.kpiAbsorbedPct(summary.expenseAbsorptionPercent.toFixed(1))}
            </span>
          </div>
          <div className="shrink-0 rounded-lg bg-amber-50 p-3 text-amber-600">
            <DollarSign className="h-6 w-6" />
          </div>
        </div>

        {/* Card 3: Saldo Kas Aktif */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="min-w-0 flex-1">
            <p
              title={t.finance.kpiCashBalance}
              className="truncate text-xs font-medium uppercase tracking-wider text-slate-500"
            >
              {t.finance.kpiCashBalance}
            </p>
            <h3
              title={cashBalanceText}
              className={`mt-1 truncate font-bold text-slate-900 tabular-nums ${getPrimaryKpiFontClass(
                cashBalanceText,
              )}`}
            >
              {cashBalanceText}
            </h3>
            <span className="mt-1.5 inline-block max-w-full truncate rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
              {t.finance.kpiInitialCapital}: {formatCompactIDR(summary.totalInitialCapital, language)}
            </span>
          </div>
          <div className="shrink-0 rounded-lg bg-emerald-50 p-3 text-emerald-600">
            <TrendingUp className="h-6 w-6" />
          </div>
        </div>

        {/* Card 4: Sisa Dana & Anggaran */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="min-w-0 flex-1">
            <p
              title={t.dashboardLayout.kpiRemainingFundsLabel}
              className="truncate text-xs font-medium uppercase tracking-wider text-slate-500"
            >
              {t.dashboardLayout.kpiRemainingFundsLabel}
            </p>
            <h3
              title={remainingBudgetText}
              className={`mt-1 truncate font-bold tabular-nums ${getPrimaryKpiFontClass(
                remainingBudgetText,
              )} ${summary.remainingExpenseBudget >= 0 ? 'text-slate-900' : 'text-rose-700'}`}
            >
              {remainingBudgetText}
            </h3>
            <span
              className={`mt-1.5 inline-block max-w-full truncate rounded px-2 py-0.5 text-xs font-medium ${
                summary.remainingExpenseBudget >= 0
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {summary.remainingExpenseBudget >= 0
                ? t.dashboardLayout.kpiSafeControlled
                : t.finance.overBudget}
            </span>
          </div>
          <div className="shrink-0 rounded-lg bg-indigo-50 p-3 text-indigo-600">
            <ShieldAlert className="h-6 w-6" />
          </div>
        </div>
      </section>

      {/* Compact Executive Summary Strip (Decluttered) + Drill-Down Modal Trigger */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Layers className="h-4 w-4 shrink-0 text-blue-700" />
            <span>{t.dashboardSummaryRefactor.execStripTitle}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowBreakdownModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
          >
            {t.dashboardSummaryRefactor.drillDownBtn}
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2.5">
            <div className="truncate text-[11px] font-medium text-slate-500">
              {t.finance.kpiOperationalIncome}
            </div>
            <div
              title={incomeRealizedText}
              className="mt-1 truncate font-sans text-sm font-bold text-emerald-800 tabular-nums whitespace-nowrap"
            >
              {formatCompactIDR(summary.totalIncomeRealized, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2.5">
            <div className="truncate text-[11px] font-medium text-slate-500">
              {t.dashboardSummaryRefactor.execNetCashflowLabel}
            </div>
            <div
              title={formatIDR(summary.operationalSurplusDeficit, language)}
              className={`mt-1 truncate font-sans text-sm font-bold tabular-nums whitespace-nowrap ${
                summary.operationalSurplusDeficit >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {summary.operationalSurplusDeficit >= 0 ? '+' : ''}
              {formatCompactIDR(summary.operationalSurplusDeficit, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2.5">
            <div className="truncate text-[11px] font-medium text-slate-500">
              {t.finance.kpiInitialCapital}
            </div>
            <div
              title={initialCapitalText}
              className="mt-1 truncate font-sans text-sm font-bold text-indigo-900 tabular-nums whitespace-nowrap"
            >
              {formatCompactIDR(summary.totalInitialCapital, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2.5">
            <div className="truncate text-[11px] font-medium text-slate-500">
              {t.dashboardSummaryRefactor.execRabPortfolioLabel(summary.rabProjectCount)}
            </div>
            <div
              title={formatIDR(summary.rabTotalGrandBudget, language)}
              className="mt-1 truncate font-sans text-sm font-bold text-blue-800 tabular-nums whitespace-nowrap"
            >
              {rabGrandBudgetText}
            </div>
          </div>

          <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2.5">
            <div className="truncate text-[11px] font-medium text-slate-500">
              {t.dashboardSummaryRefactor.execSyncLabel}
            </div>
            <div className="mt-1 flex items-center gap-1.5 font-sans text-xs font-semibold">
              <span
                className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                  summary.allModulesSynced ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              />
              <span
                className={`truncate ${
                  summary.allModulesSynced ? 'text-emerald-800' : 'text-amber-800'
                }`}
              >
                {summary.allModulesSynced ? t.finance.syncedZeroGap : t.common.needsSync}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Main Split: Chart Pemasukan & Pengeluaran + Komposisi Modal Awal */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <CollapsibleSection
          className="lg:col-span-8"
          title={t.finance.incomeExpenseChartTitle}
          subtitle={t.finance.incomeExpenseChartSub}
          icon={<TrendingUp className="h-4 w-4 text-blue-700" />}
          defaultOpen={true}
          collapseInCompact={true}
          summaryText={`+${formatCompactIDR(summary.totalIncomeRealized, language)} · -${formatCompactIDR(summary.totalExpenseRealized, language)}`}
          headerExtra={
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'harian' as const, label: t.finance.periodDaily },
                  { id: 'mingguan' as const, label: t.finance.periodWeekly },
                  { id: 'bulanan' as const, label: t.finance.periodMonthly },
                ]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChartPeriodMode(m.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    chartPeriodMode === m.id
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          }
          bodyClassName="p-5"
        >
          <IncomeExpenseChart rows={chartRows} />
        </CollapsibleSection>

        <CollapsibleSection
          className="lg:col-span-4"
          title={t.finance.capitalCompositionTitle}
          subtitle={t.finance.capitalCompositionSub}
          icon={<Landmark className="h-4 w-4 text-indigo-700" />}
          defaultOpen={true}
          collapseInCompact={true}
          summaryText={`${formatCompactIDR(summary.totalInitialCapital, language)} · ${t.loanLedger.remainingShort} ${formatCompactIDR(summary.remainingUnusedCapital, language)}`}
          headerExtra={
            <button
              type="button"
              onClick={() => onNavigate('fin_capital')}
              className="text-xs font-medium text-indigo-700 hover:underline whitespace-nowrap"
            >
              {t.common.manage}
            </button>
          }
          bodyClassName="p-5"
        >
          <div className="divide-y divide-slate-100 text-xs">
            {CAPITAL_SOURCE_LIST.map((src) => {
              const amount = summary.capitalBySource[src] || 0;
              const share =
                summary.totalInitialCapital > 0
                  ? (amount / summary.totalInitialCapital) * 100
                  : 0;
              return (
                <div key={src} className="py-3 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="min-w-0 truncate font-medium text-slate-700"
                      title={t.domain.capitalSources[src]}
                    >
                      {t.domain.capitalSources[src]}
                    </span>
                    <span className="shrink-0 font-sans text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(amount, language)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded bg-indigo-100">
                      <div
                        className="h-full rounded bg-indigo-600"
                        style={{ width: `${Math.min(100, share)}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-sans text-[11px] font-medium text-slate-500 tabular-nums whitespace-nowrap">
                      {share.toFixed(0)}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-indigo-900">
              <span className="min-w-0 truncate">{t.finance.capitalUsed}</span>
              <span className="shrink-0 font-sans font-semibold tabular-nums whitespace-nowrap">
                {formatIDR(summary.capitalUsed, language)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 font-semibold text-indigo-950">
              <span className="min-w-0 truncate">{t.finance.capitalUnused}</span>
              <span className="shrink-0 font-sans tabular-nums whitespace-nowrap">
                {formatIDR(summary.remainingUnusedCapital, language)}
              </span>
            </div>
          </div>
        </CollapsibleSection>
      </div>

      {/* Category Budget vs Realization + Quick Navigation */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <CollapsibleSection
          className="lg:col-span-7"
          title={t.finance.expenseCategoryChartTitle}
          subtitle={t.finance.expenseCategoryChartSub}
          icon={<FileBarChart2 className="h-4 w-4 text-blue-700" />}
          defaultOpen={true}
          collapseInCompact={true}
          summaryText={`${summary.expenseAbsorptionPercent.toFixed(1)}% · ${summary.categorySummaries.length}`}
          headerExtra={
            <button
              type="button"
              onClick={() => onNavigate('fin_expense')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              {t.finance.expenseTableLink}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          }
          bodyClassName="p-5"
        >
          <ExpenseCategoryChart categories={summary.categorySummaries} />
        </CollapsibleSection>

        <CollapsibleSection
          className="lg:col-span-5"
          title={t.finance.recentTransactionsTitle}
          subtitle={t.finance.recentTransactionsSub}
          icon={<FileBarChart2 className="h-4 w-4 text-blue-700" />}
          defaultOpen={false}
          collapseInCompact={true}
          summaryText={`${
            accounting.incomes.filter(isApprovedRecord).length +
            accounting.expenses.filter(isApprovedRecord).length
          }`}
          headerExtra={
            <button
              type="button"
              onClick={() => onNavigate('fin_periods')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              {t.finance.periodLedgerLink}
            </button>
          }
          bodyClassName="p-0"
        >
          <div className="max-h-[300px] overflow-y-auto scroll-thin divide-y divide-slate-100 px-5 text-xs">
            {(() => {
              const recentTxs = [
                ...accounting.incomes.filter(isApprovedRecord).map((i) => ({
                  id: i.id,
                  date: i.date,
                  kind: 'income' as const,
                  no: i.transactionNo,
                  title: i.source,
                  desc: i.description,
                  amount: i.realizedAmount,
                })),
                ...accounting.expenses.filter(isApprovedRecord).map((e) => ({
                  id: e.id,
                  date: e.date,
                  kind: 'expense' as const,
                  no: e.receiptNo,
                  title: e.description,
                  desc: t.domain.paymentMethods[e.paymentMethod] || e.paymentMethod,
                  amount: e.realizedAmount,
                })),
              ]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 15);
              if (recentTxs.length === 0) {
                return (
                  <div className="py-8 text-center text-slate-500">
                    {t.accountingExtra.dashboard.emptyTransactions}
                  </div>
                );
              }
              return recentTxs.map((tx) => (
                <div key={tx.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-mono tabular-nums">{tx.date}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-medium text-slate-700">{tx.no}</span>
                    </div>
                    <div className="mt-0.5 truncate font-medium text-slate-900" title={tx.title}>
                      {tx.title}
                    </div>
                    <div className="truncate text-[11px] text-slate-500" title={tx.desc}>
                      {tx.desc}
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-right font-sans text-xs font-semibold tabular-nums whitespace-nowrap ${
                      tx.kind === 'income' ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {tx.kind === 'income' ? '+' : '-'}
                    {formatIDR(tx.amount, language)}
                  </div>
                </div>
              ));
            })()}
          </div>
        </CollapsibleSection>
      </div>

      {/* Embedded Internal Loan Ledger Workspace — Collapsible with live summary header */}
      {onPushLoanLedgerJournal && onSelectProject && (
        <CollapsibleSection
          id="embedded-loan-ledger"
          className="scroll-mt-6"
          title={t.finance.loanLedgerTitle}
          subtitle={t.finance.loanLedgerSub}
          icon={<Landmark className="h-4 w-4 text-blue-700" />}
          defaultOpen={false}
          collapseInCompact={true}
          summaryText={`${t.loanLedger.colPlafond} ${formatCompactIDR(summary.loanLedgerPlafond, language)} · ${t.loanLedger.colOutstanding} ${formatCompactIDR(summary.loanLedgerOutstanding, language)}`}
          bodyClassName="p-4 bg-slate-50/40"
        >
          <LoanLedgerView
            projects={projects}
            portfolioSummaries={portfolioSummaries}
            activeProjectId={activeProjectId || projects[0]?.id || ''}
            userRole={userRole}
            loanLedgerState={loanLedgerState || null}
            syncing={loanLedgerSyncing || syncingAll}
            onSelectProject={onSelectProject}
            onAddLoan={onAddLoan}
            onUpdateLoan={onUpdateLoan}
            onDeleteLoan={onDeleteLoan}
            onPushJournal={onPushLoanLedgerJournal}
          />
        </CollapsibleSection>
      )}

      {/* 3. Bagian Bawah: Action Center 2 Kolom (50:50, Collapsible & Default Collapsed) */}
      <section
        className={`grid grid-cols-1 items-start gap-6 ${
          currentUser && apiFetch && getRolePermissions(currentUser.role).canReviewDualControl
            ? 'lg:grid-cols-2'
            : 'lg:grid-cols-1'
        }`}
      >
        {/* Kolom Kiri: Early Warning (Peringatan Dini) */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div
            onClick={() => setIsWarningOpen((prev) => !prev)}
            role="button"
            tabIndex={0}
            aria-expanded={isWarningOpen}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsWarningOpen((prev) => !prev);
              }
            }}
            className={`flex cursor-pointer items-center justify-between gap-3 bg-slate-50 p-4 transition-colors hover:bg-slate-100 ${
              isWarningOpen ? 'border-b border-slate-200' : ''
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle
                className={`h-5 w-5 shrink-0 ${
                  earlyWarnings.some((w) => w.severity === 'critical')
                    ? 'text-rose-600'
                    : earlyWarnings.length > 0
                      ? 'text-amber-500'
                      : 'text-emerald-600'
                }`}
              />
              <h3 className="truncate text-sm font-bold text-slate-900">
                {t.earlyWarning.panelTitle}
              </h3>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                  earlyWarnings.some((w) => w.severity === 'critical')
                    ? 'bg-rose-100 text-rose-800'
                    : earlyWarnings.length > 0
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {earlyWarnings.length}
              </span>
            </div>
            {isWarningOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
            )}
          </div>

          {isWarningOpen && (
            <div className="space-y-3 p-4">
              {earlyWarnings.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-r-lg border-l-4 border-emerald-500 bg-emerald-50 p-3 text-xs text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  <div className="min-w-0">
                    <p className="font-semibold">{t.earlyWarning.healthyTitle}</p>
                    <p className="mt-0.5 text-emerald-700">{t.earlyWarning.healthyDesc}</p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="max-h-[360px] space-y-3 overflow-y-auto scroll-thin pr-1">
                    {(showAllWarnings ? earlyWarnings : earlyWarnings.slice(0, 3)).map((item) => {
                      const style =
                        item.severity === 'critical'
                          ? {
                              box: 'bg-rose-50 border-l-4 border-rose-500',
                              title: 'text-rose-900',
                              desc: 'text-rose-700',
                              badge: 'bg-rose-100 text-rose-800',
                              label: t.earlyWarning.badgeCritical,
                            }
                          : item.severity === 'warning'
                            ? {
                                box: 'bg-amber-50 border-l-4 border-amber-500',
                                title: 'text-amber-900',
                                desc: 'text-amber-700',
                                badge: 'bg-amber-100 text-amber-800',
                                label: t.earlyWarning.badgeWarning,
                              }
                            : {
                                box: 'bg-blue-50 border-l-4 border-blue-500',
                                title: 'text-blue-900',
                                desc: 'text-blue-700',
                                badge: 'bg-blue-100 text-blue-800',
                                label: t.earlyWarning.badgeInfo,
                              };
                      return (
                        <div
                          key={item.id}
                          className={`flex flex-col justify-between gap-2.5 rounded-r-lg p-3 text-xs sm:flex-row sm:items-center ${style.box}`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase whitespace-nowrap ${style.badge}`}
                              >
                                {style.label}
                              </span>
                              <span className={`font-semibold ${style.title}`}>{item.title}</span>
                            </div>
                            <p className={`mt-0.5 leading-relaxed ${style.desc}`}>
                              {item.description}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={item.onAction}
                            className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 sm:self-center whitespace-nowrap"
                          >
                            {item.actionLabel}
                            <ArrowRight className="h-3 w-3 shrink-0" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {earlyWarnings.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllWarnings((prev) => !prev)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {showAllWarnings
                        ? t.earlyWarning.collapseBtn
                        : t.earlyWarning.showAllBtn(earlyWarnings.length - 3)}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Kolom Kanan: Pending Queue (Antrean Persetujuan) */}
        {currentUser &&
          apiFetch &&
          getRolePermissions(currentUser.role).canReviewDualControl && (
            <PendingTaskQueueWidget
              currentUser={currentUser}
              apiFetch={apiFetch}
              dualControlRevision={dualControlRevision}
              onPendingCountChange={onPendingCountChange}
              onDualControlApplied={onDualControlApplied}
              onOpenFullQueue={() => onNavigate('dual_control_queue')}
              collapsible={true}
              defaultOpen={false}
            />
          )}
      </section>

      {/* Drill-Down Modal for Budget vs Realization & 4-Module Synchronization Matrix */}
      {showBreakdownModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-breakdown-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowBreakdownModal(false);
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <h2
                  id="dashboard-breakdown-modal-title"
                  className="text-base font-semibold text-slate-900"
                >
                  {t.dashboardSummaryRefactor.modalTitle}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t.dashboardSummaryRefactor.modalSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBreakdownModal(false)}
                aria-label={t.dashboardSummaryRefactor.closeModalBtn}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto scroll-thin p-5">
              {/* Section 1: Budget vs Realization */}
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                      {t.dashboardSummaryRefactor.sectionBudgetRealization}
                    </h3>
                    <p className="text-[11px] text-slate-500">{t.finance.budgetSummarySubtitle}</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                    <div className="truncate text-xs font-medium text-slate-500">
                      {t.finance.totalExpenseBudget}
                    </div>
                    <div
                      title={totalBudgetText}
                      className={`mt-2 truncate font-sans font-bold tracking-tight text-slate-900 tabular-nums ${getSecondaryKpiFontClass(
                        totalBudgetText,
                      )}`}
                    >
                      {totalBudgetText}
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500">
                      {t.finance.activeCostItemsCount(
                        accounting.expenses.filter(isApprovedRecord).length,
                      )}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                    <div className="truncate text-xs font-medium text-slate-500">
                      {t.finance.totalExpenseRealized}
                    </div>
                    <div
                      title={totalRealizedText}
                      className={`mt-2 truncate font-sans font-bold tracking-tight text-slate-900 tabular-nums ${getSecondaryKpiFontClass(
                        totalRealizedText,
                      )}`}
                    >
                      {totalRealizedText}
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-600 tabular-nums">
                      {t.finance.absorptionRate}{' '}
                      <span className="font-semibold">
                        {summary.expenseAbsorptionPercent.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                    <div className="truncate text-xs font-medium text-slate-500">
                      {t.finance.remainingExpenseBudget}
                    </div>
                    <div
                      title={remainingBudgetText}
                      className={`mt-2 truncate font-sans font-bold tracking-tight tabular-nums ${getSecondaryKpiFontClass(
                        remainingBudgetText,
                      )} ${summary.remainingExpenseBudget >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}
                    >
                      {remainingBudgetText}
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-600">
                      {summary.remainingExpenseBudget >= 0
                        ? t.finance.withinBudget
                        : t.finance.overBudget}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                      <span className="truncate">
                        {t.finance.rabPortfolioTitle(summary.rabProjectCount)}
                      </span>
                      <Layers className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                    </div>
                    <div
                      title={formatIDR(summary.rabTotalGrandBudget, language)}
                      className={`mt-2 truncate font-sans font-bold tracking-tight text-blue-800 tabular-nums ${getSecondaryKpiFontClass(
                        rabGrandBudgetText,
                      )}`}
                    >
                      {rabGrandBudgetText}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-600 tabular-nums">
                      <span className="truncate">
                        {t.finance.realizedLabel}{' '}
                        {formatCompactIDR(summary.rabTotalActualCost, language)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowBreakdownModal(false);
                          onNavigate('fin_reports');
                        }}
                        className="shrink-0 font-medium text-blue-700 hover:underline whitespace-nowrap"
                      >
                        {t.common.compare}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 2: 4-Module Sync Matrix */}
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block h-2.5 w-2.5 rounded-full ${
                        summary.allModulesSynced ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                    />
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        {t.dashboardSummaryRefactor.sectionSyncMatrix}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {summary.allModulesSynced
                          ? t.finance.syncMatrixSyncedSub
                          : t.finance.syncMatrixUnsyncedSub}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowBreakdownModal(false);
                        document
                          .getElementById('embedded-loan-ledger')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {t.accountingExtra.dashboard.loanLedgerJumpBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBreakdownModal(false);
                        onNavigate('rab');
                      }}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {t.accountingExtra.dashboard.rabJumpBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBreakdownModal(false);
                        onNavigate('pm_financial');
                      }}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      {t.accountingExtra.dashboard.projectMgmtJumpBtn}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div
                      className="truncate text-[11px] font-medium text-slate-500"
                      title={t.finance.cashVsLedger}
                    >
                      {t.finance.cashVsLedger}
                    </div>
                    <div className="mt-1 font-sans text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(summary.currentCashBalance, language)}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span
                        className="truncate text-slate-500"
                        title={`${t.accountingExtra.dashboard.ledgerLabel} ${formatCompactIDR(summary.loanLedgerCashBalance, language)}`}
                      >
                        {t.accountingExtra.dashboard.ledgerLabel}{' '}
                        {formatCompactIDR(summary.loanLedgerCashBalance, language)}
                      </span>
                      <span
                        className={`shrink-0 font-semibold whitespace-nowrap ${
                          Math.abs(summary.cashVsLedgerGap) < 1000
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {Math.abs(summary.cashVsLedgerGap) < 1000
                          ? t.finance.syncedZeroGap
                          : t.finance.gapLabel(
                              formatCompactIDR(Math.abs(summary.cashVsLedgerGap), language),
                            )}
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div
                      className="truncate text-[11px] font-medium text-slate-500"
                      title={t.finance.loanLiabilityInternal}
                    >
                      {t.finance.loanLiabilityInternal}
                    </div>
                    <div className="mt-1 font-sans text-sm font-bold text-indigo-900 tabular-nums whitespace-nowrap">
                      {formatIDR(summary.loanLedgerOutstanding, language)}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span
                        className="truncate text-slate-500"
                        title={`${t.loanLedger.colPlafond}: ${formatCompactIDR(summary.loanLedgerPlafond, language)}`}
                      >
                        {t.loanLedger.colPlafond}:{' '}
                        {formatCompactIDR(summary.loanLedgerPlafond, language)}
                      </span>
                      <span className="shrink-0 font-semibold text-blue-700 whitespace-nowrap">
                        DER {(summary.debtToEquityRatio * 100).toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div
                      className="truncate text-[11px] font-medium text-slate-500"
                      title={t.finance.projectExpenseVsWbs}
                    >
                      {t.finance.projectExpenseVsWbs}
                    </div>
                    <div className="mt-1 font-sans text-sm font-bold text-rose-900 tabular-nums whitespace-nowrap">
                      {formatIDR(summary.accountingProjectExpenseTotal, language)}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span
                        className="truncate text-slate-500"
                        title={`${t.accountingExtra.dashboard.wbsAcLabel} ${formatCompactIDR(summary.rabTotalActualCost, language)}`}
                      >
                        {t.accountingExtra.dashboard.wbsAcLabel}{' '}
                        {formatCompactIDR(summary.rabTotalActualCost, language)}
                      </span>
                      <span
                        className={`shrink-0 font-semibold whitespace-nowrap ${
                          Math.abs(summary.rabVsAccountingExpenseGap) < 1000
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {Math.abs(summary.rabVsAccountingExpenseGap) < 1000
                          ? t.finance.syncedZeroGap
                          : t.finance.gapLabel(
                              formatCompactIDR(
                                Math.abs(summary.rabVsAccountingExpenseGap),
                                language,
                              ),
                            )}
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                    <div
                      className="truncate text-[11px] font-medium text-slate-500"
                      title={t.finance.combinedLiquidity}
                    >
                      {t.finance.combinedLiquidity}
                    </div>
                    <div className="mt-1 font-sans text-sm font-bold text-emerald-800 tabular-nums whitespace-nowrap">
                      {formatIDR(summary.combinedAvailableLiquidity, language)}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span
                        className="truncate text-slate-500"
                        title={`${t.finance.availablePlafond} ${formatCompactIDR(summary.loanLedgerAvailablePlafond, language)}`}
                      >
                        {t.finance.availablePlafond}{' '}
                        {formatCompactIDR(summary.loanLedgerAvailablePlafond, language)}
                      </span>
                      <span className="shrink-0 font-semibold text-blue-700 whitespace-nowrap">
                        {t.finance.projectIncome}{' '}
                        {formatCompactIDR(summary.accountingProjectIncomeTotal, language)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setShowBreakdownModal(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {t.dashboardSummaryRefactor.closeModalBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
