import {
  Download,
  FileSpreadsheet,
  Filter,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  AccountingPeriodType,
  AuthUser,
  CompanyAccountingState,
  ExpenseCategory,
  RabProject,
} from '../types/rab.ts';
import {
  type AccountingSummary,
  EXPENSE_CATEGORY_LIST,
  PERIOD_TYPE_LIST,
  derivePeriodKeyAndLabel,
  exportCsvRows,
  exportExcelWorkbook,
  generateCorporateDocRef,
  resolveExpenseBudgetStatus,
} from '../utils/accounting.ts';
import {
  type ComputedProjectSummary,
  formatCompactIDR,
  formatIDR,
  isApprovedRecord,
} from '../utils/calculations.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { CorporateLetterhead, CorporateSignatureBlock } from './CorporateReportHeader.tsx';

interface AccountingReportsViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  portfolioSummaries: ComputedProjectSummary[];
  accountingSummary: AccountingSummary;
  currentUser?: AuthUser;
}

export const AccountingReportsView = memo(function AccountingReportsView({
  accounting,
  projects,
  portfolioSummaries,
  accountingSummary: balanceSummary,
  currentUser,
}: AccountingReportsViewProps) {
  const { t, language, intlLocale } = useLanguage();
  const rep = t.accountingExtra.reports;
  const cr = t.corporateReport;

  const monthOptions = useMemo(
    () => [
      { value: 'all', label: rep.months.all },
      { value: '01', label: rep.months.m01 },
      { value: '02', label: rep.months.m02 },
      { value: '03', label: rep.months.m03 },
      { value: '04', label: rep.months.m04 },
      { value: '05', label: rep.months.m05 },
      { value: '06', label: rep.months.m06 },
      { value: '07', label: rep.months.m07 },
      { value: '08', label: rep.months.m08 },
      { value: '09', label: rep.months.m09 },
      { value: '10', label: rep.months.m10 },
      { value: '11', label: rep.months.m11 },
      { value: '12', label: rep.months.m12 },
    ],
    [rep.months],
  );

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | AccountingPeriodType>('all');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'modal' | 'pemasukan' | ExpenseCategory
  >('all');
  const [activeReportTab, setActiveReportTab] = useState<'all' | 'categories' | 'projects'>('all');

  const pureEquityCapitals = useMemo(
    () =>
      accounting.initialCapitals.filter(
        (c) => (c.sourceType as string) !== 'pinjaman' && isApprovedRecord(c),
      ),
    [accounting.initialCapitals],
  );

  const approvedIncomes = useMemo(
    () => accounting.incomes.filter(isApprovedRecord),
    [accounting.incomes],
  );

  const approvedExpenses = useMemo(
    () => accounting.expenses.filter(isApprovedRecord),
    [accounting.expenses],
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const c of pureEquityCapitals) years.add(c.date.slice(0, 4));
    for (const i of approvedIncomes) years.add(i.date.slice(0, 4));
    for (const e of approvedExpenses) years.add(e.date.slice(0, 4));
    return Array.from(years).filter(Boolean).sort().reverse();
  }, [pureEquityCapitals, approvedIncomes, approvedExpenses]);

  const matchesDateFilters = (dateStr: string) => {
    if (dateFrom && dateStr < dateFrom) return false;
    if (dateTo && dateStr > dateTo) return false;
    if (yearFilter !== 'all' && dateStr.slice(0, 4) !== yearFilter) return false;
    if (monthFilter !== 'all' && dateStr.slice(5, 7) !== monthFilter) return false;
    return true;
  };

  const filteredCapitals = useMemo(() => {
    if (categoryFilter !== 'all' && categoryFilter !== 'modal') return [];
    if (periodFilter !== 'all') return [];
    return pureEquityCapitals.filter((c) => matchesDateFilters(c.date));
  }, [pureEquityCapitals, categoryFilter, periodFilter, dateFrom, dateTo, monthFilter, yearFilter]);

  const filteredIncomes = useMemo(() => {
    if (categoryFilter !== 'all' && categoryFilter !== 'pemasukan') return [];
    return approvedIncomes.filter((i) => {
      if (!matchesDateFilters(i.date)) return false;
      if (periodFilter !== 'all' && i.periodType !== periodFilter) return false;
      return true;
    });
  }, [approvedIncomes, categoryFilter, periodFilter, dateFrom, dateTo, monthFilter, yearFilter]);

  const filteredExpenses = useMemo(() => {
    if (categoryFilter === 'modal' || categoryFilter === 'pemasukan') return [];
    return approvedExpenses.filter((e) => {
      if (!matchesDateFilters(e.date)) return false;
      if (periodFilter !== 'all' && e.periodType !== periodFilter) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      return true;
    });
  }, [approvedExpenses, categoryFilter, periodFilter, dateFrom, dateTo, monthFilter, yearFilter]);

  // RAB vs Realisasi comparison by all 9 expense categories (respecting filters)
  const categoryComparison = useMemo(() => {
    return EXPENSE_CATEGORY_LIST.map((cat) => {
      const rows = filteredExpenses.filter((e) => e.category === cat);
      const budget = rows.reduce((a, r) => a + r.budgetAmount, 0);
      const realized = rows.reduce((a, r) => a + r.realizedAmount, 0);
      const variance = budget - realized;
      const pct = budget > 0 ? (realized / budget) * 100 : realized > 0 ? 100 : 0;
      return {
        category: cat,
        label: t.domain.expenseCategories[cat],
        count: rows.length,
        budget,
        realized,
        variance,
        pct,
        status: resolveExpenseBudgetStatus(budget, realized),
      };
    });
  }, [filteredExpenses, t.domain.expenseCategories]);

  // Integrated Project RAB vs Actual Comparison (derived from centralized balanceSummary)
  const projectRabComparison = useMemo(() => {
    const precomputedMap = new Map(portfolioSummaries.map((s) => [s.project.id, s]));
    const recMap = new Map(balanceSummary.projectReconciliations.map((r) => [r.projectId, r]));

    return projects.filter(isApprovedRecord).map((proj) => {
      const rec = recMap.get(proj.id);
      const s = precomputedMap.get(proj.id);
      const rabBudget = rec?.rabBudget ?? s?.grandTotalBudget ?? 0;
      const rabRecordedActual = rec?.rabActualCost ?? s?.totalActualCost ?? 0;
      const accountingExpenseActual = rec?.accountingExpenseActual ?? 0;
      const accountingIncomeRealized = rec?.accountingIncomeRealized ?? 0;
      const effectiveActual = rabRecordedActual;
      const syncGap = rec?.expenseGapVsRab ?? Math.round(rabRecordedActual - accountingExpenseActual);
      const variance = rabBudget - effectiveActual;
      const pct = rabBudget > 0 ? (effectiveActual / rabBudget) * 100 : 0;
      return {
        id: proj.id,
        code: proj.code,
        name: proj.name,
        rabBudget,
        rabRecordedActual,
        accountingExpenseActual,
        accountingIncomeRealized,
        effectiveActual,
        syncGap,
        variance,
        pct,
        status: resolveExpenseBudgetStatus(rabBudget, effectiveActual),
      };
    });
  }, [balanceSummary.projectReconciliations, portfolioSummaries, projects]);

  const totals = useMemo(() => {
    const cap = filteredCapitals.reduce((a, c) => a + c.amount, 0);
    const incBudget = filteredIncomes.reduce((a, i) => a + i.budgetAmount, 0);
    const incRealized = filteredIncomes.reduce((a, i) => a + i.realizedAmount, 0);
    const expBudget = filteredExpenses.reduce((a, e) => a + e.budgetAmount, 0);
    const expRealized = filteredExpenses.reduce((a, e) => a + e.realizedAmount, 0);
    return {
      cap,
      incBudget,
      incRealized,
      expBudget,
      expRealized,
      expVariance: expBudget - expRealized,
      netBalance: cap + incRealized - expRealized,
    };
  }, [filteredCapitals, filteredIncomes, filteredExpenses]);

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setMonthFilter('all');
    setYearFilter('all');
    setPeriodFilter('all');
    setCategoryFilter('all');
  };

  const handleExportReportCsv = () => {
    const rows: (string | number)[][] = [];
    for (const c of filteredCapitals) {
      rows.push([
        c.date,
        rep.bookCapital,
        c.referenceNo,
        t.domain.capitalSources[c.sourceType] || c.sourceType,
        `${c.contributorName} — ${c.description}`,
        '-',
        0,
        Math.round(c.amount),
        Math.round(c.amount),
        rep.statusRecorded,
      ]);
    }
    for (const i of filteredIncomes) {
      rows.push([
        i.date,
        rep.bookIncome,
        i.transactionNo,
        i.source,
        i.description,
        `${t.domain.periodTypes[i.periodType]} (${i.periodLabel || derivePeriodKeyAndLabel(i.date, i.periodType, language).label})`,
        Math.round(i.budgetAmount),
        Math.round(i.realizedAmount),
        Math.round(i.realizedAmount - i.budgetAmount),
        t.domain.incomePaymentStatuses[i.paymentStatus] || i.paymentStatus,
      ]);
    }
    for (const e of filteredExpenses) {
      const st = resolveExpenseBudgetStatus(e.budgetAmount, e.realizedAmount);
      rows.push([
        e.date,
        rep.bookExpense,
        e.receiptNo,
        t.domain.expenseCategories[e.category],
        e.description,
        `${t.domain.periodTypes[e.periodType]} (${e.periodLabel || derivePeriodKeyAndLabel(e.date, e.periodType, language).label})`,
        Math.round(e.budgetAmount),
        Math.round(e.realizedAmount),
        Math.round(e.budgetAmount - e.realizedAmount),
        t.domain.expenseBudgetStatuses[st] || st,
      ]);
    }
    rows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
    exportCsvRows(
      rep.csvHeaders10,
      rows,
      `${rep.csvFilenamePrefixReports}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const overallBudgetStatus = resolveExpenseBudgetStatus(totals.expBudget, totals.expRealized);

  const periodScopeText = useMemo(() => {
    const parts: string[] = [];
    if (dateFrom || dateTo) {
      parts.push(`${dateFrom || '...'} → ${dateTo || '...'}`);
    } else if (yearFilter !== 'all' || monthFilter !== 'all') {
      parts.push(`${yearFilter === 'all' ? '*' : yearFilter}-${monthFilter === 'all' ? '*' : monthFilter}`);
    }
    if (periodFilter !== 'all') {
      parts.push(t.domain.periodTypes[periodFilter]);
    }
    if (categoryFilter !== 'all') {
      parts.push(
        categoryFilter === 'modal'
          ? rep.onlyInitialCapital
          : categoryFilter === 'pemasukan'
            ? rep.onlyIncome
            : t.domain.expenseCategories[categoryFilter],
      );
    }
    return parts.length > 0 ? parts.join(' · ') : rep.allBooksAndCategories;
  }, [categoryFilter, dateFrom, dateTo, monthFilter, periodFilter, rep, t.domain, yearFilter]);

  const documentRef = useMemo(
    () =>
      generateCorporateDocRef(
        'RPT',
        yearFilter !== 'all' ? yearFilter : 'ALL',
        activeReportTab.toUpperCase(),
      ),
    [yearFilter, activeReportTab],
  );
  const printedAt = new Date().toLocaleString(intlLocale);
  const makerName = currentUser?.fullName || 'Tim Keuangan & Proyek';
  const makerUsername = currentUser?.username;
  const makerRole = currentUser
    ? t.domain.userRoles[currentUser.role] || currentUser.role
    : 'Finance / Maker';

  const handleExportOfficialExcel = () => {
    const today = new Date().toISOString().slice(0, 10);

    const catHeaders = [
      rep.colCategory9,
      rep.colTrx,
      rep.colBudgetAllocated,
      rep.colActualRealized,
      rep.colRemainingOver,
      rep.colAbsorptionPct,
      rep.colBudgetStatus,
    ];
    const catRows: (string | number)[][] = [
      ...categoryComparison.map((row) => [
        row.label,
        row.count,
        Math.round(row.budget),
        Math.round(row.realized),
        Math.round(row.variance),
        `${row.pct.toFixed(1)}%`,
        t.domain.expenseBudgetStatuses[row.status] || row.status,
      ]),
      [
        rep.totalAllCategories,
        filteredExpenses.length,
        Math.round(totals.expBudget),
        Math.round(totals.expRealized),
        Math.round(totals.expVariance),
        totals.expBudget > 0 ? `${((totals.expRealized / totals.expBudget) * 100).toFixed(1)}%` : '0.0%',
        t.domain.expenseBudgetStatuses[overallBudgetStatus] || overallBudgetStatus,
      ],
    ];

    const projHeaders = [
      rep.colRabCode,
      rep.colProjectName,
      rep.colRabBudgetPpn,
      rep.colWbsActual,
      rep.colLedgerExpenseShort,
      rep.colLedgerIncomeShort,
      rep.colGapShort,
      rep.colAbsorptionPct,
      rep.colStatus,
    ];
    const projRows: (string | number)[][] = projectRabComparison.map((p) => [
      p.code,
      p.name,
      Math.round(p.rabBudget),
      Math.round(p.rabRecordedActual),
      Math.round(p.accountingExpenseActual),
      Math.round(p.accountingIncomeRealized),
      Math.round(p.syncGap),
      `${p.pct.toFixed(1)}%`,
      t.domain.expenseBudgetStatuses[p.status] || p.status,
    ]);

    const ledgerRows: (string | number)[][] = [];
    for (const c of filteredCapitals) {
      ledgerRows.push([
        c.date,
        rep.bookCapital,
        c.referenceNo,
        t.domain.capitalSources[c.sourceType] || c.sourceType,
        `${c.contributorName} — ${c.description}`,
        '-',
        0,
        Math.round(c.amount),
        Math.round(c.amount),
        rep.statusRecorded,
      ]);
    }
    for (const i of filteredIncomes) {
      ledgerRows.push([
        i.date,
        rep.bookIncome,
        i.transactionNo,
        i.source,
        i.description,
        `${t.domain.periodTypes[i.periodType]} (${i.periodLabel || derivePeriodKeyAndLabel(i.date, i.periodType, language).label})`,
        Math.round(i.budgetAmount),
        Math.round(i.realizedAmount),
        Math.round(i.realizedAmount - i.budgetAmount),
        t.domain.incomePaymentStatuses[i.paymentStatus] || i.paymentStatus,
      ]);
    }
    for (const e of filteredExpenses) {
      const expStatus = resolveExpenseBudgetStatus(e.budgetAmount, e.realizedAmount);
      ledgerRows.push([
        e.date,
        rep.bookExpense,
        e.receiptNo,
        t.domain.expenseCategories[e.category],
        e.description,
        `${t.domain.periodTypes[e.periodType]} (${e.periodLabel || derivePeriodKeyAndLabel(e.date, e.periodType, language).label})`,
        Math.round(e.budgetAmount),
        Math.round(e.realizedAmount),
        Math.round(e.budgetAmount - e.realizedAmount),
        t.domain.expenseBudgetStatuses[expStatus] || expStatus,
      ]);
    }
    ledgerRows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));

    exportExcelWorkbook(
      [
        { sheetName: cr.reportsSheetCategories, headers: catHeaders, rows: catRows },
        { sheetName: cr.reportsSheetProjects, headers: projHeaders, rows: projRows },
        { sheetName: cr.reportsSheetLedger, headers: rep.csvHeaders10, rows: ledgerRows },
      ],
      `RancangRAB_Rekap_Korporasi_${today}.xlsx`,
      {
        companyName: accounting.companyName || 'PT RancangRAB Konstruksi Enterprise',
        reportTitle: cr.reportsDocTitle,
        documentRef,
        periodOrScope: periodScopeText,
        printedAt,
        makerLabel: `${makerName}${makerUsername ? ` (@${makerUsername})` : ''} · ${makerRole}`,
        checkerLabel: `${cr.directorRoleLabel} / Checker`,
        approvalStatusLabel: cr.verificationBadgeApproved,
        labels: {
          docRef: cr.docRefLabel,
          scope: cr.scopePeriodLabel,
          printedAt: cr.printedAtLabel,
          makerCheckerHeader: cr.makerCheckerSectionTitle,
          makerBy: cr.makerBoxTitle,
          checkerBy: cr.checkerBoxTitle,
          auditNote: cr.auditNotePrefix,
          signatureLine: cr.digitalParafPlaceholder,
        },
      },
    );
  };

  return (
    <div className="space-y-6">
      <CorporateLetterhead
        printOnly
        companyName={accounting.companyName || 'PT RancangRAB Konstruksi Enterprise'}
        docTitle={cr.reportsDocTitle}
        documentRef={documentRef}
        scopeOrPeriod={periodScopeText}
        revisionOrRef={activeReportTab.toUpperCase()}
        printedAt={printedAt}
        verificationStatus="approved"
      />

      {/* Header & Multi-Criteria Filter Panel */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center no-print">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
              <Filter className="h-4 w-4" />
              <span>{rep.eyebrow}</span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {rep.headerTitle}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{rep.headerSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {rep.resetFilterBtn}
            </button>
            <button
              type="button"
              onClick={handleExportOfficialExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {cr.exportOfficialExcelBtn}
            </button>
            <button
              type="button"
              onClick={handleExportReportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {t.common.exportCsv}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              {rep.printReportBtn}
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 no-print">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              {rep.dateFromLabel}
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              {rep.dateToLabel}
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">{rep.monthLabel}</label>
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              {monthOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">{rep.yearLabel}</label>
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{rep.filterAllYears}</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              {rep.periodFilterLabel}
            </label>
            <select
              value={periodFilter}
              onChange={(e) =>
                setPeriodFilter(e.target.value as 'all' | AccountingPeriodType)
              }
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{rep.allPeriodTypes}</option>
              {PERIOD_TYPE_LIST.map((p) => (
                <option key={p} value={p}>
                  {t.domain.periodTypes[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              {rep.categoryFilterLabel}
            </label>
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(
                  e.target.value as 'all' | 'modal' | 'pemasukan' | ExpenseCategory,
                )
              }
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{rep.allBooksAndCategories}</option>
              <option value="modal">{rep.onlyInitialCapital}</option>
              <option value="pemasukan">{rep.onlyIncome}</option>
              {EXPENSE_CATEGORY_LIST.map((cat) => (
                <option key={cat} value={cat}>
                  {t.domain.expenseCategories[cat]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0 rounded-lg border border-indigo-200 bg-indigo-50/50 p-4">
            <div className="truncate text-xs font-medium text-indigo-900" title={rep.kpiCapitalTitle}>
              {rep.kpiCapitalTitle}
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-indigo-950 tabular-nums whitespace-nowrap">
              {formatIDR(totals.cap, language)}
            </div>
            <div className="mt-1 leading-relaxed font-mono text-[11px] text-indigo-800">
              {rep.kpiCapSourcesBreakdown}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="truncate text-xs font-medium text-emerald-900" title={rep.kpiIncomeTitle}>
              {rep.kpiIncomeTitle}
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-emerald-950 tabular-nums whitespace-nowrap">
              {formatIDR(totals.incRealized, language)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-emerald-800 tabular-nums whitespace-nowrap">
              {rep.kpiBudgetPrefix2} {formatIDR(totals.incBudget, language)}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-rose-200 bg-rose-50/60 p-4">
            <div className="truncate text-xs font-medium text-rose-900" title={rep.kpiExpenseTitle}>
              {rep.kpiExpenseTitle}
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-rose-950 tabular-nums whitespace-nowrap">
              {formatIDR(totals.expRealized, language)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-rose-800 tabular-nums whitespace-nowrap">
              {rep.kpiBudgetPrefix2} {formatIDR(totals.expBudget, language)}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="truncate text-xs font-medium text-slate-600" title={rep.kpiExpVarianceTitle}>
              {rep.kpiExpVarianceTitle}
            </div>
            <div
              className={`mt-1.5 font-mono text-lg font-semibold tabular-nums whitespace-nowrap ${
                totals.expVariance >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {totals.expVariance >= 0 ? `${rep.remainingPrefix} ` : `${rep.overPrefix} `}
              {formatIDR(Math.abs(totals.expVariance), language)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
              {rep.netBalancePrefix} {formatIDR(totals.netBalance, language)}
            </div>
          </div>
        </div>
      </section>

      {/* Balance Sheet & Liquidity Ratio Strip (Pure Equity vs Internal Bank Liabilities) */}
      <CollapsibleSection
        title={rep.balanceSheetTitle}
        subtitle={rep.balanceSheetSub}
        defaultOpen={true}
        collapseInCompact={true}
        summaryText={rep.balanceSheetSummary(
          formatCompactIDR(balanceSummary.totalInitialCapital, language),
          formatCompactIDR(balanceSummary.loanLedgerOutstanding, language),
          balanceSummary.debtToEquityRatio.toFixed(2),
        )}
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="truncate text-xs font-medium text-slate-600">{rep.balanceEquityTitle}</div>
            <div className="mt-1.5 font-mono text-base font-semibold text-indigo-950 tabular-nums whitespace-nowrap">
              {formatIDR(balanceSummary.totalInitialCapital, language)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">{rep.kpiCapEquitiesFormula}</div>
          </div>

          <div className="min-w-0 rounded-lg border border-blue-200 bg-blue-50/50 p-4">
            <div className="truncate text-xs font-medium text-blue-900">{rep.balanceLoanTitle}</div>
            <div className="mt-1.5 font-mono text-base font-semibold text-blue-950 tabular-nums whitespace-nowrap">
              {formatIDR(balanceSummary.loanLedgerOutstanding, language)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-blue-800 tabular-nums whitespace-nowrap">
              {rep.remainingPlafondPrefix}{' '}
              {formatIDR(balanceSummary.loanLedgerAvailablePlafond, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="truncate text-xs font-medium text-slate-600">{rep.derRatioLabel}</div>
            <div className="mt-1.5 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap">
              {balanceSummary.debtToEquityRatio.toFixed(2)}x (
              {(balanceSummary.debtToEquityRatio * 100).toFixed(1)}%)
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
              {rep.totalFundingPrefix} {formatIDR(balanceSummary.totalFundingEquityAndDebt, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="truncate text-xs font-medium text-emerald-900">{rep.combinedCashTitle}</div>
            <div className="mt-1.5 font-mono text-base font-semibold text-emerald-950 tabular-nums whitespace-nowrap">
              {formatIDR(balanceSummary.currentCashBalance, language)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-emerald-800 tabular-nums whitespace-nowrap">
              {rep.plusPlafondPrefix}{' '}
              {formatIDR(balanceSummary.combinedAvailableLiquidity, language)}
            </div>
          </div>
        </div>
      </CollapsibleSection>

      {/* Horizontal Tab Navigation for Report Tables */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 no-print">
        <span className="text-xs font-medium text-slate-600">{rep.tableSelectorLabel}</span>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { id: 'all' as const, label: rep.tabAllTables },
            { id: 'categories' as const, label: rep.tabCat9 },
            {
              id: 'projects' as const,
              label: rep.tabReconCount(projectRabComparison.length),
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveReportTab(tab.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                activeReportTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table 1: Perbandingan Anggaran RAB vs Realisasi Aktual per 9 Kategori Pengeluaran */}
      {(activeReportTab === 'all' || activeReportTab === 'categories') && (
        <CollapsibleSection
          title={rep.catTableTitle}
          subtitle={rep.catSectionSubtitle}
          defaultOpen={true}
          collapseInCompact={true}
          summaryText={rep.catSectionSummary(
            formatCompactIDR(totals.expBudget, language),
            formatCompactIDR(totals.expRealized, language),
          )}
          bodyClassName="p-0"
        >
          <div className="max-h-[380px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[880px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[190px] px-4 py-3 text-left">{rep.colCategory9}</th>
                  <th className="min-w-[72px] px-3 py-3 text-right whitespace-nowrap">{rep.colTrx}</th>
                  <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">
                    {rep.colBudgetAllocated}
                  </th>
                  <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">
                    {rep.colActualRealized}
                  </th>
                  <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">
                    {rep.colRemainingOver}
                  </th>
                  <th className="min-w-[92px] px-3 py-3 text-right whitespace-nowrap">{rep.colAbsorptionPct}</th>
                  <th className="min-w-[130px] px-4 py-3 text-left whitespace-nowrap">{rep.colBudgetStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categoryComparison.map((row) => {
                  const isOver = row.status === 'Melebihi Anggaran';
                  const isWarn = row.status === 'Waspada (>=90%)';
                  return (
                    <tr key={row.category} className="hover:bg-slate-50/70">
                      <td className="max-w-xs px-4 py-3 font-medium text-slate-900">
                        <div className="line-clamp-2 leading-relaxed" title={row.label}>
                          {row.label}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {row.count}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {formatIDR(row.budget, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.realized, language)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                          row.variance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {row.variance >= 0 ? '' : '-'}
                        {formatIDR(Math.abs(row.variance), language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        {row.pct.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            isOver
                              ? 'text-rose-700'
                              : isWarn
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {t.domain.expenseBudgetStatuses[row.status] || row.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 z-10 bg-slate-50">
                <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <td className="px-4 py-3 text-slate-900">{rep.totalAllCategories}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {filteredExpenses.length}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatIDR(totals.expBudget, language)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-rose-800 tabular-nums whitespace-nowrap">
                    {formatIDR(totals.expRealized, language)}
                  </td>
                  <td
                    className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      totals.expVariance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {totals.expVariance >= 0 ? '' : '-'}
                    {formatIDR(Math.abs(totals.expVariance), language)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {totals.expBudget > 0
                      ? `${((totals.expRealized / totals.expBudget) * 100).toFixed(1)}%`
                      : '0.0%'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`font-semibold ${
                        totals.expVariance < 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {t.domain.expenseBudgetStatuses[overallBudgetStatus] || overallBudgetStatus}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </CollapsibleSection>
      )}

      {/* Table 2: Integrated Comparison with Project RAB Budgets */}
      {(activeReportTab === 'all' || activeReportTab === 'projects') && (
        <CollapsibleSection
          title={rep.reconTableTitle}
          subtitle={rep.reconSectionSubtitle}
          defaultOpen={activeReportTab === 'projects'}
          collapseInCompact={true}
          summaryText={rep.reconTableSummary(projectRabComparison.length)}
          bodyClassName="p-0"
        >
          <div className="max-h-[380px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[1080px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[120px] px-4 py-3 text-left whitespace-nowrap">{rep.colRabCode}</th>
                  <th className="min-w-[200px] px-3 py-3 text-left">{rep.colProjectName}</th>
                  <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">
                    {rep.colRabBudgetPpn}
                  </th>
                  <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">{rep.colWbsActual}</th>
                  <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">
                    {rep.colLedgerExpenseShort}
                  </th>
                  <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">
                    {rep.colLedgerIncomeShort}
                  </th>
                  <th className="min-w-[120px] px-3 py-3 text-right whitespace-nowrap">{rep.colGapShort}</th>
                  <th className="min-w-[84px] px-3 py-3 text-right whitespace-nowrap">{rep.colAbsorptionPct}</th>
                  <th className="min-w-[130px] px-4 py-3 text-left whitespace-nowrap">{rep.colStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projectRabComparison.map((p) => {
                  const isOver = p.status === 'Melebihi Anggaran';
                  const isWarn = p.status === 'Waspada (>=90%)';
                  const isGapOk = Math.abs(p.syncGap) < 1000;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-semibold text-blue-800 whitespace-nowrap">
                        {p.code}
                      </td>
                      <td className="max-w-xs px-3 py-3 font-medium text-slate-900">
                        <div className="line-clamp-2 leading-relaxed" title={p.name}>
                          {p.name}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        {formatIDR(p.rabBudget, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(p.rabRecordedActual, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-rose-800 tabular-nums whitespace-nowrap">
                        {formatIDR(p.accountingExpenseActual, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-emerald-800 tabular-nums whitespace-nowrap">
                        {formatIDR(p.accountingIncomeRealized, language)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                          isGapOk ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {isGapOk ? rep.syncedRp0Badge : formatIDR(p.syncGap, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {p.pct.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            isOver
                              ? 'text-rose-700'
                              : isWarn
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {t.domain.expenseBudgetStatuses[p.status] || p.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 z-10 bg-slate-50">
                <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={2} className="px-4 py-3 text-right text-slate-700">
                    {rep.totalPortfolioCount(projectRabComparison.length)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(
                      projectRabComparison.reduce((a, p) => a + p.rabBudget, 0),
                      language,
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(
                      projectRabComparison.reduce((a, p) => a + p.rabRecordedActual, 0),
                      language,
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-rose-800 tabular-nums whitespace-nowrap">
                    {formatIDR(
                      projectRabComparison.reduce((a, p) => a + p.accountingExpenseActual, 0),
                      language,
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-emerald-800 tabular-nums whitespace-nowrap">
                    {formatIDR(
                      projectRabComparison.reduce((a, p) => a + p.accountingIncomeRealized, 0),
                      language,
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                    {formatIDR(
                      projectRabComparison.reduce((a, p) => a + p.syncGap, 0),
                      language,
                    )}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </CollapsibleSection>
      )}

      <CorporateSignatureBlock
        printOnly
        makerName={makerName}
        makerUsername={makerUsername}
        makerRole={makerRole}
        makerTimestamp={printedAt}
        checkerRole="Finance Controller / Checker"
      />
    </div>
  );
});
