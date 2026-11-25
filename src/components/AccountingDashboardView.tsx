import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  FileBarChart2,
  FileJson,
  FileSpreadsheet,
  Landmark,
  Layers,
  PiggyBank,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type {
  ActiveView,
  CompanyAccountingState,
  LoanLedgerFacility,
  LoanLedgerSyncState,
  RabProject,
  UserRole,
} from '../types/rab.ts';
import {
  type AccountingSummary,
  CAPITAL_SOURCE_LIST,
  buildPeriodLedger,
} from '../utils/accounting.ts';
import {
  type ComputedProjectSummary,
  formatCompactIDR,
  formatIDR,
  isApprovedRecord,
} from '../utils/calculations.ts';
import { validateCompanyNameInput } from '../utils/validation.ts';
import { ExpenseCategoryChart, IncomeExpenseChart } from './AccountingCharts.tsx';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { LoanLedgerView } from './LoanLedgerView.tsx';

interface AccountingDashboardViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  portfolioSummaries: ComputedProjectSummary[];
  accountingSummary: AccountingSummary;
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

  const chartRows = useMemo(
    () => buildPeriodLedger(accounting, chartPeriodMode, loanLedgerState, language),
    [accounting, chartPeriodMode, loanLedgerState, language],
  );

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
  const expenseRealizedText = formatIDR(summary.totalExpenseRealized, language);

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
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
          <div className="min-w-0">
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
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">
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
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    {t.finance.editCompanyName}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onSyncAllModules && canSyncAll && (
              <button
                type="button"
                disabled={syncingAll}
                onClick={() => void onSyncAllModules()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                {syncingAll ? t.common.syncing : t.common.syncAllModules}
              </button>
            )}
            {isAdmin && onOpenBackupModal && (
              <button
                type="button"
                onClick={onOpenBackupModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
              >
                <FileJson className="h-3.5 w-3.5" />
                {t.common.backupJson}
              </button>
            )}
            {isAdmin && onOpenMigrationModal && (
              <button
                type="button"
                onClick={onOpenMigrationModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {t.finance.multiFormatMigration}
              </button>
            )}
            <button
              type="button"
              onClick={toggleCompactMode}
              aria-pressed={compactMode}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                compactMode
                  ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {compactMode ? (
                <ChevronsUpDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronsDownUp className="h-3.5 w-3.5" />
              )}
              {compactMode ? t.common.compactModeActive : t.common.compactMode}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fin_capital')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
            >
              <PiggyBank className="h-3.5 w-3.5" />
              {t.finance.recordCapital}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fin_income')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              {t.finance.recordIncome}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fin_expense')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              {t.finance.recordExpense}
            </button>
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

      {/* Primary KPI Grid (7 Core Metrics) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Saldo Kas Saat Ini (Highlighted Anchor) */}
        <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-300 bg-slate-900 p-4 sm:p-5 text-white">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-300">
            <span className="truncate" title={t.finance.kpiCashBalance}>
              {t.finance.kpiCashBalance}
            </span>
            <Wallet className="h-4 w-4 shrink-0 text-blue-400" />
          </div>
          <div
            title={cashBalanceText}
            className={`mt-2.5 truncate font-sans font-bold tracking-tight tabular-nums ${getPrimaryKpiFontClass(
              cashBalanceText,
            )}`}
          >
            {cashBalanceText}
          </div>
          <div className="mt-2.5 text-[11px] leading-relaxed text-slate-300 tabular-nums">
            {t.finance.kpiCashFormula}
          </div>
        </div>

        {/* 2. Total Modal Awal (Ekuitas Murni) */}
        <div className="flex min-w-0 flex-col justify-between rounded-lg border border-indigo-200 bg-indigo-50/40 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-indigo-900">
            <span className="truncate" title={t.finance.kpiInitialCapital}>
              {t.finance.kpiInitialCapital}
            </span>
            <Landmark className="h-4 w-4 shrink-0 text-indigo-700" />
          </div>
          <div
            title={initialCapitalText}
            className={`mt-2.5 truncate font-sans font-bold tracking-tight text-indigo-950 tabular-nums ${getPrimaryKpiFontClass(
              initialCapitalText,
            )}`}
          >
            {initialCapitalText}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-indigo-800 tabular-nums">
            <span className="truncate" title={t.finance.kpiRemainingEquity}>
              {t.finance.kpiRemainingEquity}
            </span>
            <span className="shrink-0 font-semibold whitespace-nowrap">
              {formatCompactIDR(summary.remainingUnusedCapital, language)}
            </span>
          </div>
        </div>

        {/* 3. Total Pemasukan */}
        <div className="flex min-w-0 flex-col justify-between rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-emerald-900">
            <span className="truncate" title={t.finance.kpiOperationalIncome}>
              {t.finance.kpiOperationalIncome}
            </span>
            <ArrowDownLeft className="h-4 w-4 shrink-0 text-emerald-700" />
          </div>
          <div
            title={incomeRealizedText}
            className={`mt-2.5 truncate font-sans font-bold tracking-tight text-emerald-950 tabular-nums ${getPrimaryKpiFontClass(
              incomeRealizedText,
            )}`}
          >
            {incomeRealizedText}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-emerald-800 tabular-nums">
            <span className="truncate" title={t.finance.kpiTargetBudget}>
              {t.finance.kpiTargetBudget}
            </span>
            <span className="shrink-0 font-semibold whitespace-nowrap">
              {formatCompactIDR(summary.totalIncomeBudget, language)}
            </span>
          </div>
        </div>

        {/* 4. Total Pengeluaran */}
        <div className="flex min-w-0 flex-col justify-between rounded-lg border border-rose-200 bg-rose-50/40 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-rose-900">
            <span className="truncate" title={t.finance.kpiCompanyExpense}>
              {t.finance.kpiCompanyExpense}
            </span>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-rose-700" />
          </div>
          <div
            title={expenseRealizedText}
            className={`mt-2.5 truncate font-sans font-bold tracking-tight text-rose-950 tabular-nums ${getPrimaryKpiFontClass(
              expenseRealizedText,
            )}`}
          >
            {expenseRealizedText}
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-rose-800 tabular-nums">
            <span className="truncate" title={t.finance.kpiBudgetCeiling}>
              {t.finance.kpiBudgetCeiling}
            </span>
            <span className="shrink-0 font-semibold whitespace-nowrap">
              {formatCompactIDR(summary.totalExpenseBudget, language)}
            </span>
          </div>
        </div>
      </section>

      {/* Secondary Budget vs Realization Row: Total Anggaran, Total Realisasi, Sisa Anggaran, Integrasi RAB */}
      <CollapsibleSection
        title={t.finance.budgetSummaryTitle}
        subtitle={t.finance.budgetSummarySubtitle}
        icon={<Layers className="h-4 w-4 text-blue-700" />}
        defaultOpen={true}
        collapseInCompact={true}
        summaryText={`${formatCompactIDR(summary.totalCombinedBudget, language)} · ${summary.expenseAbsorptionPercent.toFixed(1)}% · RAB ${rabGrandBudgetText}`}
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4">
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
              {t.finance.activeCostItemsCount(accounting.expenses.filter(isApprovedRecord).length)}
            </div>
          </div>

          <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4">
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
              <span className="font-semibold">{summary.expenseAbsorptionPercent.toFixed(1)}%</span>
            </div>
          </div>

          <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4">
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

          <div className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4">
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
                {t.finance.realizedLabel} {formatCompactIDR(summary.rabTotalActualCost, language)}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('fin_reports')}
                className="shrink-0 font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                {t.common.compare}
              </button>
            </div>
          </div>
        </div>
      </CollapsibleSection>

      {/* Matriks Sinkronisasi Terpadu 4 Modul */}
      <CollapsibleSection
        title={t.finance.syncMatrixTitle}
        subtitle={
          summary.allModulesSynced
            ? t.finance.syncMatrixSyncedSub
            : t.finance.syncMatrixUnsyncedSub
        }
        icon={
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${
              summary.allModulesSynced ? 'bg-emerald-600' : 'bg-amber-500'
            }`}
          />
        }
        defaultOpen={false}
        collapseInCompact={true}
        summaryText={
          summary.allModulesSynced
            ? `${t.finance.syncedZeroGap} · ${formatCompactIDR(summary.combinedAvailableLiquidity, language)}`
            : `${t.common.needsSync} · DER ${(summary.debtToEquityRatio * 100).toFixed(1)}%`
        }
        headerExtra={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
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
              onClick={() => onNavigate('rab')}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {t.accountingExtra.dashboard.rabJumpBtn}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pm_financial')}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {t.accountingExtra.dashboard.projectMgmtJumpBtn}
            </button>
          </div>
        }
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4 text-xs">
          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="truncate text-[11px] font-medium text-slate-500" title={t.finance.cashVsLedger}>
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
                  Math.abs(summary.cashVsLedgerGap) < 1000 ? 'text-emerald-700' : 'text-amber-700'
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
            <div className="truncate text-[11px] font-medium text-slate-500" title={t.finance.loanLiabilityInternal}>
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
                {t.loanLedger.colPlafond}: {formatCompactIDR(summary.loanLedgerPlafond, language)}
              </span>
              <span className="shrink-0 font-semibold text-blue-700 whitespace-nowrap">
                DER {(summary.debtToEquityRatio * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="truncate text-[11px] font-medium text-slate-500" title={t.finance.projectExpenseVsWbs}>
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
                      formatCompactIDR(Math.abs(summary.rabVsAccountingExpenseGap), language),
                    )}
              </span>
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="truncate text-[11px] font-medium text-slate-500" title={t.finance.combinedLiquidity}>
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
      </CollapsibleSection>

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
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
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
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                    chartPeriodMode === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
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
    </div>
  );
});
