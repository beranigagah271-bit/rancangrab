import {
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Scale,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  AhspRecipe,
  AuthUser,
  CompanyAccountingState,
  LoanLedgerSyncState,
  RabProject,
  UnitPriceItem,
} from '../types/rab.ts';
import {
  computeBalanceSheet,
  computeCashFlowStatement,
  computeEquityChangeStatement,
  computeIncomeStatement,
  exportCsvRows,
  exportExcelWorkbook,
  generateCorporateDocRef,
} from '../utils/accounting.ts';
import type { ComputedProjectSummary } from '../utils/calculations.ts';
import { formatIDR } from '../utils/calculations.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { CorporateLetterhead, CorporateSignatureBlock } from './CorporateReportHeader.tsx';

interface FinancialStatementsViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  portfolioSummaries: ComputedProjectSummary[];
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  loanLedgerState?: LoanLedgerSyncState | null;
  currentUser?: AuthUser;
}

type StatementTab = 'pnl' | 'balance_sheet' | 'cash_flow' | 'equity_change';

export const FinancialStatementsView = memo(function FinancialStatementsView({
  accounting,
  projects,
  unitPrices,
  ahspRecipes,
  loanLedgerState,
  currentUser,
}: FinancialStatementsViewProps) {
  const { t, language, intlLocale } = useLanguage();
  const st = t.accountingExtra.statements;
  const cr = t.corporateReport;

  const [activeTab, setActiveTab] = useState<StatementTab>('pnl');
  const [projectScope, setProjectScope] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const pnl = useMemo(
    () =>
      computeIncomeStatement(accounting, projects, unitPrices, ahspRecipes, {
        projectId: projectScope,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }),
    [accounting, projects, unitPrices, ahspRecipes, projectScope, dateFrom, dateTo],
  );

  const balanceSheet = useMemo(
    () =>
      computeBalanceSheet(
        accounting,
        projects,
        unitPrices,
        ahspRecipes,
        loanLedgerState,
        dateTo || undefined,
      ),
    [accounting, projects, unitPrices, ahspRecipes, loanLedgerState, dateTo],
  );

  const cashFlow = useMemo(
    () =>
      computeCashFlowStatement(
        accounting,
        loanLedgerState,
        dateFrom || undefined,
        dateTo || undefined,
      ),
    [accounting, loanLedgerState, dateFrom, dateTo],
  );

  const equityChange = useMemo(
    () =>
      computeEquityChangeStatement(
        accounting,
        projects,
        unitPrices,
        ahspRecipes,
        dateFrom || undefined,
        dateTo || undefined,
      ),
    [accounting, projects, unitPrices, ahspRecipes, dateFrom, dateTo],
  );

  const scopeLabelText = useMemo(() => {
    if (projectScope === 'all') return st.scopeConsolidated;
    const p = projects.find((proj) => proj.id === projectScope);
    return p ? `${st.scopePerProjectPrefix} ${p.code} — ${p.name}` : st.scopeConsolidated;
  }, [projectScope, projects, st]);

  const activeStatementTitle = useMemo(() => {
    if (activeTab === 'balance_sheet') return st.tabBalanceSheet;
    if (activeTab === 'cash_flow') return st.tabCashFlow;
    if (activeTab === 'equity_change') return st.tabEquityChange;
    return st.tabIncomeStatement;
  }, [activeTab, st]);

  const selectedProjectCode = useMemo(() => {
    if (activeTab !== 'pnl' || projectScope === 'all') return 'CONSOL';
    return projects.find((p) => p.id === projectScope)?.code || 'PROJ';
  }, [activeTab, projectScope, projects]);

  const periodRangeText = useMemo(() => {
    if (activeTab === 'balance_sheet') {
      return dateTo ? `${st.dateToLabel}: ${dateTo}` : scopeLabelText;
    }
    if (dateFrom || dateTo) {
      return `${scopeLabelText} (${dateFrom || '...'} → ${dateTo || '...'})`;
    }
    return scopeLabelText;
  }, [activeTab, dateFrom, dateTo, scopeLabelText, st.dateToLabel]);

  const documentRef = useMemo(
    () =>
      generateCorporateDocRef(
        'FIN',
        selectedProjectCode,
        activeTab.toUpperCase().replace(/_/g, '-'),
      ),
    [selectedProjectCode, activeTab],
  );

  const printedAt = new Date().toLocaleString(intlLocale);
  const makerName = currentUser?.fullName || 'Tim Keuangan & Akuntansi';
  const makerUsername = currentUser?.username;
  const makerRole = currentUser
    ? t.domain.userRoles[currentUser.role] || currentUser.role
    : 'Finance / Maker';

  const handleExportExcel = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [st.colAccountCode, st.colLineItem, st.colSourceBasis, st.colAmountIdr];

    const pnlRows: (string | number)[][] = [
      ['', st.pnlRevenueSection, scopeLabelText, ''],
      ...pnl.revenueLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.pnlRevenueSection, 'TOTAL', pnl.totalRevenue],
      ['', st.pnlCogsSection, scopeLabelText, ''],
      ...pnl.cogsLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.pnlGrossProfit, `${pnl.grossMarginPct.toFixed(1)}%`, pnl.grossProfit],
      ['', st.pnlOpExSection, scopeLabelText, ''],
      ...pnl.opexLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.pnlOperatingIncome, '', pnl.operatingIncome],
      ...pnl.otherLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.pnlPreTaxProfit, '', pnl.preTaxProfit],
      ...pnl.taxLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.pnlNetProfit, `${pnl.netMarginPct.toFixed(1)}%`, pnl.netProfit],
    ];

    const bsRows: (string | number)[][] = [
      ['', st.bsCurrentAssets, '', ''],
      ...balanceSheet.currentAssets.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.bsNonCurrentAssets, '', ''],
      ...balanceSheet.nonCurrentAssets.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.bsTotalAssets, '', balanceSheet.totalAssets],
      ['', st.bsCurrentLiabilities, '', ''],
      ...balanceSheet.currentLiabilities.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.bsLongTermLiabilities, '', ''],
      ...balanceSheet.longTermLiabilities.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.bsTotalLiabilities, '', balanceSheet.totalLiabilities],
      ['', st.bsEquityTitle, '', ''],
      ...balanceSheet.equityLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.bsTotalEquity, '', balanceSheet.totalEquity],
      ['', st.bsTotalLiabAndEquity, '', balanceSheet.totalLiabilitiesAndEquity],
    ];

    const cfRows: (string | number)[][] = [
      ['', st.cfOperatingTitle, '', ''],
      ...cashFlow.operatingLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.cfOperatingTitle, 'NET', cashFlow.netOperatingCash],
      ['', st.cfInvestingTitle, '', ''],
      ...cashFlow.investingLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.cfInvestingTitle, 'NET', cashFlow.netInvestingCash],
      ['', st.cfFinancingTitle, '', ''],
      ...cashFlow.financingLines.map((r) => [r.code, r.name, r.source, r.amount]),
      ['', st.cfFinancingTitle, 'NET', cashFlow.netFinancingCash],
      ['', st.cfNetCashChange, '', cashFlow.netCashChange],
      ['', st.cfEndingCash, '', cashFlow.endingCashBalance],
    ];

    const eqRows: (string | number)[][] = [
      ['3-1000', st.eqOpeningCapital, '', equityChange.openingRetainedAndCapital],
      ['3-1001', st.eqOwnerContributions, '', equityChange.ownerCapitalAdditions],
      ['3-3001', st.eqCurrentNetProfit, '', equityChange.currentNetProfit],
      ['3-4001', st.eqDrawingsAdjustments, '', equityChange.drawingsAndAdjustments],
      ['', st.eqEndingEquity, '', equityChange.endingEquity],
    ];

    exportExcelWorkbook(
      [
        { sheetName: st.tabIncomeStatement, headers, rows: pnlRows },
        { sheetName: st.tabBalanceSheet, headers, rows: bsRows },
        { sheetName: st.tabCashFlow, headers, rows: cfRows },
        { sheetName: st.tabEquityChange, headers, rows: eqRows },
      ],
      `RancangRAB_Laporan_Keuangan_${today}.xlsx`,
      {
        companyName: accounting.companyName || 'PT RancangRAB Konstruksi Enterprise',
        reportTitle: `${cr.statementsDocTitle} — ${activeStatementTitle}`,
        documentRef,
        periodOrScope: periodRangeText,
        printedAt,
        makerLabel: `${makerName}${makerUsername ? ` (@${makerUsername})` : ''} · ${makerRole}`,
        checkerLabel: `${cr.directorRoleLabel} / Checker`,
        approvalStatusLabel:
          Math.abs(balanceSheet.equationGap) < 1
            ? cr.verificationBadgeApproved
            : cr.verificationBadgePending,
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

  const handleExportActiveCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [st.colAccountCode, st.colLineItem, st.colSourceBasis, st.colAmountIdr];

    if (activeTab === 'pnl') {
      const rows: (string | number)[][] = [
        ...pnl.revenueLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.pnlRevenueSection, scopeLabelText, pnl.totalRevenue],
        ...pnl.cogsLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.pnlGrossProfit, '', pnl.grossProfit],
        ...pnl.opexLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.pnlOperatingIncome, '', pnl.operatingIncome],
        ...pnl.otherLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.pnlPreTaxProfit, '', pnl.preTaxProfit],
        ...pnl.taxLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.pnlNetProfit, '', pnl.netProfit],
      ];
      exportCsvRows(headers, rows, `Laba_Rugi_${today}.csv`);
    } else if (activeTab === 'balance_sheet') {
      const rows: (string | number)[][] = [
        ...balanceSheet.currentAssets.map((r) => [r.code, r.name, r.source, r.amount]),
        ...balanceSheet.nonCurrentAssets.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.bsTotalAssets, '', balanceSheet.totalAssets],
        ...balanceSheet.currentLiabilities.map((r) => [r.code, r.name, r.source, r.amount]),
        ...balanceSheet.longTermLiabilities.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.bsTotalLiabilities, '', balanceSheet.totalLiabilities],
        ...balanceSheet.equityLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['TOTAL', st.bsTotalEquity, '', balanceSheet.totalEquity],
      ];
      exportCsvRows(headers, rows, `Neraca_Keuangan_${today}.csv`);
    } else if (activeTab === 'cash_flow') {
      const rows: (string | number)[][] = [
        ...cashFlow.operatingLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['NET', st.cfOperatingTitle, '', cashFlow.netOperatingCash],
        ...cashFlow.investingLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['NET', st.cfInvestingTitle, '', cashFlow.netInvestingCash],
        ...cashFlow.financingLines.map((r) => [r.code, r.name, r.source, r.amount]),
        ['NET', st.cfFinancingTitle, '', cashFlow.netFinancingCash],
        ['TOTAL', st.cfEndingCash, '', cashFlow.endingCashBalance],
      ];
      exportCsvRows(headers, rows, `Arus_Kas_${today}.csv`);
    } else {
      const rows: (string | number)[][] = [
        ['3-1000', st.eqOpeningCapital, '', equityChange.openingRetainedAndCapital],
        ['3-1001', st.eqOwnerContributions, '', equityChange.ownerCapitalAdditions],
        ['3-3001', st.eqCurrentNetProfit, '', equityChange.currentNetProfit],
        ['3-4001', st.eqDrawingsAdjustments, '', equityChange.drawingsAndAdjustments],
        ['TOTAL', st.eqEndingEquity, '', equityChange.endingEquity],
      ];
      exportCsvRows(headers, rows, `Perubahan_Ekuitas_${today}.csv`);
    }
  };

  return (
    <div className="space-y-6">
      <CorporateLetterhead
        printOnly
        companyName={accounting.companyName || 'PT RancangRAB Konstruksi Enterprise'}
        docTitle={`${cr.statementsDocTitle} — ${activeStatementTitle}`}
        documentRef={documentRef}
        scopeOrPeriod={periodRangeText}
        revisionOrRef={selectedProjectCode}
        printedAt={printedAt}
        verificationStatus={Math.abs(balanceSheet.equationGap) < 1 ? 'approved' : 'pending'}
      />

      {/* Header & Controls */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 no-print">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
              <Scale className="h-4 w-4" />
              <span>{st.eyebrow}</span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {st.headerTitle}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{st.headerSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {st.exportExcelBtn}
            </button>
            <button
              type="button"
              onClick={handleExportActiveCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              {st.exportCsvBtn}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              {st.printBtn}
            </button>
          </div>
        </div>

        {/* Sub-Tabs & Scope/Date Filters */}
        <div className="mt-4 flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { key: 'pnl', label: st.tabIncomeStatement, icon: TrendingUp },
                { key: 'balance_sheet', label: st.tabBalanceSheet, icon: Scale },
                { key: 'cash_flow', label: st.tabCashFlow, icon: Wallet },
                { key: 'equity_change', label: st.tabEquityChange, icon: ArrowRightLeft },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {activeTab === 'pnl' && (
              <div className="flex max-w-full flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500">{st.scopeLabel}:</span>
                <select
                  value={projectScope}
                  onChange={(e) => setProjectScope(e.target.value)}
                  className="w-full sm:w-auto max-w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none"
                >
                  <option value="all">{st.scopeConsolidated}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {st.scopePerProjectPrefix} {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeTab !== 'balance_sheet' && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500">{st.dateFromLabel}:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800"
                />
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">{st.dateToLabel}:</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800"
              />
            </div>

            {(dateFrom || dateTo || projectScope !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setProjectScope('all');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3 w-3" />
                {st.resetFilterBtn}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* STATEMENT 1: INCOME STATEMENT (LABA RUGI) */}
      {activeTab === 'pnl' && (
        <div className="space-y-6">
          <CollapsibleSection
            title={st.pnlTitle}
            subtitle={st.pnlSubtitle(scopeLabelText)}
            defaultOpen={true}
            collapseInCompact={false}
            summaryText={formatIDR(pnl.netProfit, language)}
            bodyClassName="p-0"
          >
            <div className="overflow-x-auto scroll-thin">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs text-slate-700">
                <thead className="bg-slate-50">
                  <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="min-w-[104px] px-4 py-3 whitespace-nowrap">{st.colAccountCode}</th>
                    <th className="min-w-[260px] px-3 py-3">{st.colLineItem}</th>
                    <th className="min-w-[190px] px-3 py-3">{st.colSourceBasis}</th>
                    <th className="min-w-[150px] px-3 py-3 text-right whitespace-nowrap">
                      {st.colAmountIdr}
                    </th>
                    <th className="min-w-[96px] px-4 py-3 text-right whitespace-nowrap">
                      {st.colSharePct}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {/* Revenue */}
                  <tr className="bg-emerald-50/50 font-semibold text-emerald-900">
                    <td colSpan={5} className="px-4 py-2.5">
                      {st.pnlRevenueSection}
                    </td>
                  </tr>
                  {pnl.revenueLines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-3 text-slate-400">
                        {st.noDataPeriod}
                      </td>
                    </tr>
                  ) : (
                    pnl.revenueLines.map((r) => (
                      <tr key={r.code} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-slate-600">{r.code}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">{r.name}</td>
                        <td className="px-3 py-2.5 text-slate-500">{r.source}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                          {formatIDR(r.amount, language)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-500 tabular-nums">
                          {pnl.totalRevenue > 0
                            ? `${((r.amount / pnl.totalRevenue) * 100).toFixed(1)}%`
                            : '0.0%'}
                        </td>
                      </tr>
                    ))
                  )}

                  {/* COGS / HPP Proyek */}
                  <tr className="bg-orange-50/50 font-semibold text-orange-900">
                    <td colSpan={5} className="px-4 py-2.5">
                      {st.pnlCogsSection}
                    </td>
                  </tr>
                  {pnl.cogsLines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-3 text-slate-400">
                        {st.noDataPeriod}
                      </td>
                    </tr>
                  ) : (
                    pnl.cogsLines.map((r) => (
                      <tr key={r.code} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-slate-600">{r.code}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">{r.name}</td>
                        <td className="px-3 py-2.5 text-slate-500">{r.source}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-rose-800 tabular-nums whitespace-nowrap">
                          ({formatIDR(r.amount, language)})
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-500 tabular-nums">
                          {pnl.totalRevenue > 0
                            ? `${((r.amount / pnl.totalRevenue) * 100).toFixed(1)}%`
                            : '0.0%'}
                        </td>
                      </tr>
                    ))
                  )}

                  {/* Gross Profit */}
                  <tr className="border-y border-slate-200 bg-slate-50 font-semibold text-slate-900">
                    <td colSpan={2} className="px-4 py-3">
                      {st.pnlGrossProfit}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600">
                      {st.pnlGrossMargin(pnl.grossMarginPct.toFixed(1))}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                        pnl.grossProfit >= 0 ? 'text-emerald-800' : 'text-rose-700'
                      }`}
                    >
                      {formatIDR(pnl.grossProfit, language)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {pnl.grossMarginPct.toFixed(1)}%
                    </td>
                  </tr>

                  {/* OpEx */}
                  <tr className="bg-rose-50/40 font-semibold text-rose-900">
                    <td colSpan={5} className="px-4 py-2.5">
                      {st.pnlOpExSection}
                    </td>
                  </tr>
                  {pnl.opexLines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-3 text-slate-400">
                        {st.noDataPeriod}
                      </td>
                    </tr>
                  ) : (
                    pnl.opexLines.map((r) => (
                      <tr key={r.code} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-slate-600">{r.code}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">{r.name}</td>
                        <td className="px-3 py-2.5 text-slate-500">{r.source}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-rose-800 tabular-nums whitespace-nowrap">
                          ({formatIDR(r.amount, language)})
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-500 tabular-nums">
                          {pnl.totalRevenue > 0
                            ? `${((r.amount / pnl.totalRevenue) * 100).toFixed(1)}%`
                            : '0.0%'}
                        </td>
                      </tr>
                    ))
                  )}

                  {/* Operating Income */}
                  <tr className="border-y border-slate-200 bg-slate-50 font-semibold text-slate-900">
                    <td colSpan={3} className="px-4 py-3">
                      {st.pnlOperatingIncome}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(pnl.operatingIncome, language)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {pnl.totalRevenue > 0
                        ? `${((pnl.operatingIncome / pnl.totalRevenue) * 100).toFixed(1)}%`
                        : '0.0%'}
                    </td>
                  </tr>

                  {/* Other Income / Finance Cost */}
                  {pnl.otherLines.length > 0 && (
                    <>
                      <tr className="bg-slate-50/70 font-semibold text-slate-800">
                        <td colSpan={5} className="px-4 py-2.5">
                          {st.pnlOtherSection}
                        </td>
                      </tr>
                      {pnl.otherLines.map((r) => (
                        <tr key={r.code}>
                          <td className="px-4 py-2.5 font-mono text-slate-600">{r.code}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">{r.name}</td>
                          <td className="px-3 py-2.5 text-slate-500">{r.source}</td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                              r.amount >= 0 ? 'text-emerald-700' : 'text-rose-800'
                            }`}
                          >
                            {formatIDR(r.amount, language)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500 tabular-nums">
                            -
                          </td>
                        </tr>
                      ))}
                    </>
                  )}

                  {/* Pre-Tax Profit */}
                  <tr className="border-t border-slate-200 bg-slate-50/70 font-semibold text-slate-900">
                    <td colSpan={3} className="px-4 py-2.5">
                      {st.pnlPreTaxProfit}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(pnl.preTaxProfit, language)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">-</td>
                  </tr>

                  {/* Tax Provision Lines */}
                  {pnl.taxLines.length > 0 && (
                    <>
                      <tr className="bg-amber-50/40 font-semibold text-amber-900">
                        <td colSpan={5} className="px-4 py-2">
                          {st.pnlTaxSection}
                        </td>
                      </tr>
                      {pnl.taxLines.map((r) => (
                        <tr key={r.code}>
                          <td className="px-4 py-2 font-mono text-slate-600">{r.code}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                          <td className="px-3 py-2 text-slate-500">{r.source}</td>
                          <td className="px-3 py-2 text-right font-mono text-rose-800 tabular-nums whitespace-nowrap">
                            ({formatIDR(r.amount, language)})
                          </td>
                          <td className="px-4 py-2 text-right font-mono text-slate-500 tabular-nums">
                            -
                          </td>
                        </tr>
                      ))}
                    </>
                  )}

                  {/* Net Profit */}
                  <tr className="border-t-2 border-slate-300 bg-indigo-50/70 text-sm font-bold text-slate-900">
                    <td colSpan={2} className="px-4 py-3.5">
                      {st.pnlNetProfit}
                    </td>
                    <td className="px-3 py-3.5 text-xs font-medium text-indigo-900">
                      {st.pnlNetMargin(pnl.netMarginPct.toFixed(1))}
                    </td>
                    <td
                      className={`px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        pnl.netProfit >= 0 ? 'text-emerald-800' : 'text-rose-700'
                      }`}
                    >
                      {formatIDR(pnl.netProfit, language)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-indigo-900 tabular-nums">
                      {pnl.netMarginPct.toFixed(1)}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CollapsibleSection>

          {/* RAB Budget vs Realized Benchmark */}
          {pnl.rabBenchmark && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">{st.pnlRabBenchmarkTitle}</h2>
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-medium text-slate-600">{st.pnlRabContractTotal}</div>
                  <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {formatIDR(pnl.rabBenchmark.rabSubtotal, language)}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                  <div className="text-xs font-medium text-emerald-900">
                    {st.pnlRealizedProgressPct}
                  </div>
                  <div className="mt-1.5 font-mono text-lg font-semibold text-emerald-950 tabular-nums">
                    {pnl.rabBenchmark.billingProgressPct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-4">
                  <div className="text-xs font-medium text-blue-900">{st.pnlCostVsBudgetTitle}</div>
                  <div className="mt-1.5 font-mono text-lg font-semibold text-blue-950 tabular-nums">
                    {pnl.rabBenchmark.cogsAbsorptionPct.toFixed(1)}%
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* STATEMENT 2: BALANCE SHEET (NERACA KEUANGAN) */}
      {activeTab === 'balance_sheet' && (
        <CollapsibleSection
          title={st.bsTitle}
          subtitle={st.bsSubtitle(balanceSheet.asOfDate)}
          defaultOpen={true}
          collapseInCompact={false}
          summaryText={formatIDR(balanceSheet.totalAssets, language)}
          bodyClassName="p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <CheckCircle2
                className={`h-4 w-4 ${
                  balanceSheet.equationGap === 0 ? 'text-emerald-600' : 'text-rose-600'
                }`}
              />
              <span
                className={
                  balanceSheet.equationGap === 0 ? 'text-emerald-800' : 'text-rose-800'
                }
              >
                {balanceSheet.equationGap === 0
                  ? st.balancedStatusBadge
                  : st.imbalanceWarningBadge(formatIDR(balanceSheet.equationGap, language))}
              </span>
            </div>
            <div className="font-mono text-xs text-slate-600 tabular-nums">
              {st.bsEquationGap}: <strong>{formatIDR(balanceSheet.equationGap, language)}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Assets Column */}
            <div className="overflow-x-auto rounded-lg border border-slate-200 scroll-thin">
              <div className="border-b border-slate-200 bg-blue-50/60 px-4 py-3 text-sm font-semibold text-blue-950">
                {st.bsAssetsTitle}
              </div>
              <table className="w-full min-w-[420px] border-collapse text-xs">
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50 font-semibold text-slate-700">
                    <td colSpan={3} className="px-4 py-2">
                      {st.bsCurrentAssets}
                    </td>
                  </tr>
                  {balanceSheet.currentAssets.map((row) => (
                    <tr key={row.code} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                      <td className="px-3 py-2.5 text-slate-900">{row.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.amount, language)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold text-slate-700">
                    <td colSpan={3} className="px-4 py-2">
                      {st.bsNonCurrentAssets}
                    </td>
                  </tr>
                  {balanceSheet.nonCurrentAssets.map((row) => (
                    <tr key={row.code} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                      <td className="px-3 py-2.5 text-slate-900">{row.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.amount, language)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-blue-50/70 text-sm font-bold text-blue-950">
                    <td colSpan={2} className="px-4 py-3">
                      {st.bsTotalAssets}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(balanceSheet.totalAssets, language)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Liabilities & Equity Column */}
            <div className="overflow-x-auto rounded-lg border border-slate-200 scroll-thin">
              <div className="border-b border-slate-200 bg-indigo-50/60 px-4 py-3 text-sm font-semibold text-indigo-950">
                {st.bsLiabilitiesTitle} &amp; {st.bsEquityTitle}
              </div>
              <table className="w-full min-w-[420px] border-collapse text-xs">
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50 font-semibold text-slate-700">
                    <td colSpan={3} className="px-4 py-2">
                      {st.bsCurrentLiabilities}
                    </td>
                  </tr>
                  {balanceSheet.currentLiabilities.map((row) => (
                    <tr key={row.code} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                      <td className="px-3 py-2.5 text-slate-900">{row.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.amount, language)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold text-slate-700">
                    <td colSpan={3} className="px-4 py-2">
                      {st.bsLongTermLiabilities}
                    </td>
                  </tr>
                  {balanceSheet.longTermLiabilities.map((row) => (
                    <tr key={row.code} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                      <td className="px-3 py-2.5 text-slate-900">{row.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.amount, language)}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-y border-slate-200 bg-amber-50/40 font-semibold text-amber-950">
                    <td colSpan={2} className="px-4 py-2.5">
                      {st.bsTotalLiabilities}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(balanceSheet.totalLiabilities, language)}
                    </td>
                  </tr>

                  <tr className="bg-slate-50 font-semibold text-slate-700">
                    <td colSpan={3} className="px-4 py-2">
                      {st.bsEquityTitle}
                    </td>
                  </tr>
                  {balanceSheet.equityLines.map((row) => (
                    <tr key={row.code} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                      <td className="px-3 py-2.5 text-slate-900">{row.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.amount, language)}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-slate-200 bg-emerald-50/40 font-semibold text-emerald-950">
                    <td colSpan={2} className="px-4 py-2.5">
                      {st.bsTotalEquity}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(balanceSheet.totalEquity, language)}
                    </td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-indigo-50/70 text-sm font-bold text-indigo-950">
                    <td colSpan={2} className="px-4 py-3">
                      {st.bsTotalLiabAndEquity}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(balanceSheet.totalLiabilitiesAndEquity, language)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </CollapsibleSection>
      )}

      {/* STATEMENT 3: CASH FLOW (ARUS KAS) */}
      {activeTab === 'cash_flow' && (
        <CollapsibleSection
          title={st.cfTitle}
          subtitle={st.cfSubtitle}
          defaultOpen={true}
          collapseInCompact={false}
          summaryText={formatIDR(cashFlow.endingCashBalance, language)}
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs text-slate-700">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[110px] px-4 py-3 whitespace-nowrap">{st.colAccountCode}</th>
                  <th className="min-w-[280px] px-3 py-3">{st.colLineItem}</th>
                  <th className="min-w-[200px] px-3 py-3">{st.colSourceBasis}</th>
                  <th className="min-w-[155px] px-4 py-3 text-right whitespace-nowrap">
                    {st.colAmountIdr}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-blue-50/50 font-semibold text-blue-900">
                  <td colSpan={4} className="px-4 py-2.5">
                    {st.cfOperatingTitle}
                  </td>
                </tr>
                {cashFlow.operatingLines.map((row) => (
                  <tr key={row.code}>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{row.name}</td>
                    <td className="px-3 py-2.5 text-slate-500">{row.source}</td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        row.amount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatIDR(row.amount, language)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold text-slate-900">
                  <td colSpan={3} className="px-4 py-2.5 text-right">
                    {st.cfOperatingTitle}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatIDR(cashFlow.netOperatingCash, language)}
                  </td>
                </tr>

                <tr className="bg-indigo-50/50 font-semibold text-indigo-900">
                  <td colSpan={4} className="px-4 py-2.5">
                    {st.cfInvestingTitle}
                  </td>
                </tr>
                {cashFlow.investingLines.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-3 text-slate-400">
                      {st.noDataPeriod}
                    </td>
                  </tr>
                ) : (
                  cashFlow.investingLines.map((row) => (
                    <tr key={row.code}>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">{row.name}</td>
                      <td className="px-3 py-2.5 text-slate-500">{row.source}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.amount, language)}
                      </td>
                    </tr>
                  ))
                )}

                <tr className="bg-emerald-50/50 font-semibold text-emerald-900">
                  <td colSpan={4} className="px-4 py-2.5">
                    {st.cfFinancingTitle}
                  </td>
                </tr>
                {cashFlow.financingLines.map((row) => (
                  <tr key={row.code}>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{row.code}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{row.name}</td>
                    <td className="px-3 py-2.5 text-slate-500">{row.source}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-800 tabular-nums whitespace-nowrap">
                      {formatIDR(row.amount, language)}
                    </td>
                  </tr>
                ))}

                <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                  <td colSpan={3} className="px-4 py-3">
                    {st.cfNetCashChange}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatIDR(cashFlow.netCashChange, language)}
                  </td>
                </tr>
                <tr className="border-t-2 border-slate-300 bg-blue-50/70 text-sm font-bold text-blue-950">
                  <td colSpan={3} className="px-4 py-3.5">
                    {st.cfEndingCash}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatIDR(cashFlow.endingCashBalance, language)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </CollapsibleSection>
      )}

      {/* STATEMENT 4: STATEMENT OF CHANGES IN EQUITY (PERUBAHAN EKUITAS) */}
      {activeTab === 'equity_change' && (
        <CollapsibleSection
          title={st.eqTitle}
          subtitle={st.eqSubtitle}
          defaultOpen={true}
          collapseInCompact={false}
          summaryText={formatIDR(equityChange.endingEquity, language)}
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs text-slate-700">
              <thead className="bg-slate-50">
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[120px] px-4 py-3">{st.colAccountCode}</th>
                  <th className="min-w-[320px] px-3 py-3">{st.colLineItem}</th>
                  <th className="min-w-[180px] px-4 py-3 text-right">{st.colAmountIdr}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="px-4 py-3 font-mono text-slate-500">3-1000</td>
                  <td className="px-3 py-3 font-medium text-slate-900">{st.eqOpeningCapital}</td>
                  <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(equityChange.openingRetainedAndCapital, language)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-slate-500">3-1001</td>
                  <td className="px-3 py-3 font-medium text-slate-900">
                    {st.eqOwnerContributions}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                    +{formatIDR(equityChange.ownerCapitalAdditions, language)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-slate-500">3-3001</td>
                  <td className="px-3 py-3 font-medium text-slate-900">{st.eqCurrentNetProfit}</td>
                  <td
                    className={`px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                      equityChange.currentNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {formatIDR(equityChange.currentNetProfit, language)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-mono text-slate-500">3-4001</td>
                  <td className="px-3 py-3 font-medium text-slate-900">
                    {st.eqDrawingsAdjustments}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(equityChange.drawingsAndAdjustments, language)}
                  </td>
                </tr>
                <tr className="border-t-2 border-slate-300 bg-indigo-50/70 text-sm font-bold text-indigo-950">
                  <td className="px-4 py-3.5 font-mono">TOTAL</td>
                  <td className="px-3 py-3.5">{st.eqEndingEquity}</td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatIDR(equityChange.endingEquity, language)}
                  </td>
                </tr>
              </tbody>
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
