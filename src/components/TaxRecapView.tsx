import {
  Download,
  FileSpreadsheet,
  Pencil,
  Receipt,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  AhspRecipe,
  CompanyAccountingState,
  PphTaxType,
  RabProject,
  TaxDeductibility,
  UnitPriceItem,
} from '../types/rab.ts';
import {
  type TaxTransactionRow,
  computeTaxRecapReport,
  exportCsvRows,
  exportExcelWorkbook,
} from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR } from '../utils/calculations.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';

interface TaxRecapViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  canManage: boolean;
  onUpdateTransactionTaxTag: (payload: {
    sourceType: 'income' | 'expense';
    id: string;
    vatEnabled: boolean;
    vatRate: number;
    pphType: PphTaxType;
    pphRate: number;
    taxDeductibility?: TaxDeductibility;
    taxInvoiceNo?: string;
  }) => Promise<void>;
}

export const TaxRecapView = memo(function TaxRecapView({
  accounting,
  projects,
  unitPrices,
  ahspRecipes,
  canManage,
  onUpdateTransactionTaxTag,
}: TaxRecapViewProps) {
  const { t, language } = useLanguage();
  const tx = t.accountingExtra.taxModule;
  const taxForm = t.accountingExtra.taxForm;

  const [projectFilter, setProjectFilter] = useState('all');
  const [taxTypeFilter, setTaxTypeFilter] = useState<'all' | 'vat_out' | 'vat_in' | 'pph'>('all');
  const [deductFilter, setDeductFilter] = useState<'all' | TaxDeductibility>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Edit tax tag modal
  const [editingRow, setEditingRow] = useState<TaxTransactionRow | null>(null);
  const [editVatEnabled, setEditVatEnabled] = useState(true);
  const [editVatRate, setEditVatRate] = useState(11);
  const [editPphType, setEditPphType] = useState<PphTaxType>('none');
  const [editPphRate, setEditPphRate] = useState(0);
  const [editDeductibility, setEditDeductibility] = useState<TaxDeductibility>('deductible');
  const [editTaxInvoiceNo, setEditTaxInvoiceNo] = useState('');
  const [savingTag, setSavingTag] = useState(false);

  const report = useMemo(
    () =>
      computeTaxRecapReport(accounting, projects, unitPrices, ahspRecipes, {
        projectId: projectFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }),
    [accounting, projects, unitPrices, ahspRecipes, projectFilter, dateFrom, dateTo],
  );

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.transactions.filter((row) => {
      if (taxTypeFilter === 'vat_out' && row.vatDirection !== 'out') return false;
      if (taxTypeFilter === 'vat_in' && row.vatDirection !== 'in') return false;
      if (taxTypeFilter === 'pph' && row.pphType === 'none') return false;
      if (deductFilter !== 'all' && row.taxDeductibility !== deductFilter) return false;
      if (!q) return true;
      return (
        row.refNo.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        (row.taxInvoiceNo || '').toLowerCase().includes(q) ||
        (row.projectCode || '').toLowerCase().includes(q)
      );
    });
  }, [report.transactions, taxTypeFilter, deductFilter, searchQuery]);

  const openEditTagModal = (row: TaxTransactionRow) => {
    if (!row.editable || row.sourceType === 'journal') return;
    setEditingRow(row);
    setEditVatEnabled(row.vatDirection !== 'none');
    setEditVatRate(row.vatRate || 11);
    setEditPphType(row.pphType);
    setEditPphRate(
      row.pphRate ||
        (row.pphType === 'pph_4_2'
          ? 2.65
          : row.pphType === 'pph_23'
            ? 2
            : row.pphType === 'pph_21'
              ? 5
              : 0),
    );
    setEditDeductibility(row.taxDeductibility);
    setEditTaxInvoiceNo(row.taxInvoiceNo || '');
  };

  const handleSaveTaxTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !editingRow || editingRow.sourceType === 'journal') return;
    setSavingTag(true);
    try {
      await onUpdateTransactionTaxTag({
        sourceType: editingRow.sourceType,
        id: editingRow.id,
        vatEnabled: editVatEnabled,
        vatRate: editVatEnabled ? editVatRate : 0,
        pphType: editingRow.sourceType === 'income' && editPphType === 'pph_21' ? 'none' : editPphType,
        pphRate: editPphType !== 'none' ? editPphRate : 0,
        taxDeductibility: editingRow.sourceType === 'expense' ? editDeductibility : undefined,
        taxInvoiceNo: editTaxInvoiceNo.trim() || undefined,
      });
      setEditingRow(null);
      setFeedback({ type: 'success', text: tx.msgTaxTagUpdated });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.contextErrors.updateTaxTagFailed,
      });
    } finally {
      setSavingTag(false);
    }
  };

  const buildTransactionRows = () =>
    filteredTransactions.map((r) => [
      r.date,
      r.refNo,
      r.sourceType === 'income'
        ? tx.sourceIncome
        : r.sourceType === 'expense'
          ? tx.sourceExpense
          : tx.sourceJournal,
      r.projectCode || '-',
      r.description,
      r.taxInvoiceNo || '-',
      r.dppAmount,
      r.vatDirection === 'out'
        ? `${taxForm.vatOutToggle} (${r.vatRate}%)`
        : r.vatDirection === 'in'
          ? `${taxForm.vatInToggle} (${r.vatRate}%)`
          : taxForm.noVatBadge,
      r.vatAmount,
      taxForm.pphTypes[r.pphType],
      r.pphAmount,
      r.taxDeductibility === 'deductible' ? taxForm.deductibleOpt : taxForm.nonDeductibleOpt,
    ]);

  const txCsvHeaders = [
    t.common.date,
    tx.colDateRef,
    tx.colSourceType,
    tx.colProjCode,
    tx.colCounterpartyDesc,
    tx.colTaxInvoice,
    tx.colDppAmount,
    tx.colVat11,
    taxForm.vatAmountLabel,
    tx.colPphTax,
    taxForm.pphAmountLabel,
    tx.colDeductibility,
  ];

  const handleExportCsv = () => {
    exportCsvRows(
      txCsvHeaders,
      buildTransactionRows(),
      `Rekap_Pajak_PPN_PPh_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const handleExportExcel = () => {
    const today = new Date().toISOString().slice(0, 10);
    const vatSummaryRows: (string | number)[][] = [
      [tx.kpiVatOut, report.totalVatOut],
      [tx.kpiVatIn, report.totalVatIn],
      [
        report.netVatPayable >= 0 ? tx.kpiVatNetPayable : tx.kpiVatNetCredit,
        Math.abs(report.netVatPayable),
      ],
    ];
    const pphSummaryRows: (string | number)[][] = [
      [tx.kpiPphFinal42, report.totalPphFinal42],
      [taxForm.pphTypes.pph_21, report.totalPph21],
      [taxForm.pphTypes.pph_23, report.totalPph23],
      [tx.kpiPph21And23, report.totalPph21 + report.totalPph23],
    ];
    const fiscalRows: (string | number)[][] = [
      [tx.kpiDeductibleExpense, report.totalDeductibleExpense],
      [tx.kpiNonDeductibleExpense, report.totalNonDeductibleExpense],
      [tx.commercialNetProfit, report.commercialPreTaxProfit],
      [tx.positiveFiscalCorrection, report.totalNonDeductibleExpense],
      [tx.fiscalNetProfit, report.fiscalProfitEstimate],
    ];

    exportExcelWorkbook(
      [
        { sheetName: tx.vatSummarySheetName, headers: [tx.colCounterpartyDesc, taxForm.vatAmountLabel], rows: vatSummaryRows },
        { sheetName: tx.pphSummarySheetName, headers: [tx.colPphTax, taxForm.pphAmountLabel], rows: pphSummaryRows },
        { sheetName: tx.fiscalSheetName, headers: [tx.fiscalRecapTitle, tx.colDppAmount], rows: fiscalRows },
        { sheetName: tx.ledgerTitle, headers: txCsvHeaders, rows: buildTransactionRows() },
      ],
      `RancangRAB_Rekap_Pajak_${today}.xlsx`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & KPI Strip */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-700">
              <Receipt className="h-4 w-4" />
              <span>{tx.eyebrow}</span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {tx.headerTitle}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{tx.headerSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {tx.exportExcelBtn}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              {tx.exportCsvBtn}
            </button>
          </div>
        </div>

        {/* 7 Tax KPI Cards */}
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4">
            <div className="text-xs font-medium text-blue-900">{tx.kpiVatOut}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-blue-950 tabular-nums">
              {formatIDR(report.totalVatOut, language)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-medium text-slate-600">{tx.kpiVatIn}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {formatIDR(report.totalVatIn, language)}
            </div>
          </div>
          <div
            className={`rounded-lg border p-4 ${
              report.netVatPayable >= 0
                ? 'border-amber-200 bg-amber-50/70'
                : 'border-emerald-200 bg-emerald-50/70'
            }`}
          >
            <div className="text-xs font-medium text-slate-700">
              {report.netVatPayable >= 0 ? tx.kpiVatNetPayable : tx.kpiVatNetCredit}
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {formatIDR(Math.abs(report.netVatPayable), language)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-600">{tx.kpiPphFinal42}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-amber-800 tabular-nums">
              {formatIDR(report.totalPphFinal42, language)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-600">{tx.kpiPph21And23}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {formatIDR(report.totalPph21 + report.totalPph23, language)}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="text-xs font-medium text-emerald-900">{tx.kpiDeductibleExpense}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-emerald-950 tabular-nums">
              {formatIDR(report.totalDeductibleExpense, language)}
            </div>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-4 sm:col-span-2">
            <div className="text-xs font-medium text-rose-900">{tx.kpiNonDeductibleExpense}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-rose-950 tabular-nums">
              {formatIDR(report.totalNonDeductibleExpense, language)}
            </div>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Fiscal Profit Reconciliation + RAB Tax Projection */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">{tx.fiscalRecapTitle}</h2>
          <p className="mt-1 text-xs text-slate-500">{tx.fiscalRecapSubtitle}</p>
          <div className="mt-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-700">{tx.commercialNetProfit}</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                {formatIDR(report.commercialPreTaxProfit, language)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50/50 px-3.5 py-2.5">
              <span className="text-rose-900">{tx.positiveFiscalCorrection}</span>
              <span className="font-mono font-semibold text-rose-800 tabular-nums whitespace-nowrap">
                +{formatIDR(report.totalNonDeductibleExpense, language)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-3.5 py-3">
              <span className="font-semibold text-indigo-950">{tx.fiscalNetProfit}</span>
              <span className="font-mono text-sm font-bold text-indigo-950 tabular-nums whitespace-nowrap">
                {formatIDR(report.fiscalProfitEstimate, language)}
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-2">
          <h2 className="text-sm font-semibold text-slate-900">{tx.rabProjectionTitle}</h2>
          <p className="mt-1 text-xs text-slate-500">{tx.rabProjectionSubtitle}</p>
          <div className="mt-3 max-h-[260px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 bg-slate-50">
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[140px] px-3 py-2.5">{tx.colProjCode}</th>
                  <th className="min-w-[130px] px-3 py-2.5 text-right">{tx.colProjRabSubtotal}</th>
                  <th className="min-w-[125px] px-3 py-2.5 text-right">{tx.colProjEstimatedVat}</th>
                  <th className="min-w-[125px] px-3 py-2.5 text-right">{tx.colProjRealizedVatOut}</th>
                  <th className="min-w-[125px] px-3 py-2.5 text-right">{tx.colProjRealizedVatIn}</th>
                  <th className="min-w-[125px] px-3 py-2.5 text-right">{tx.colProjPphFinal}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.projectProjections.map((p) => (
                  <tr key={p.projectId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-semibold text-blue-800">{p.projectCode}</div>
                      <div className="line-clamp-1 text-[11px] text-slate-500">{p.projectName}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCompactIDR(p.rabSubtotal, language)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {formatCompactIDR(p.rabEstimatedVat, language)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-medium text-blue-700 tabular-nums whitespace-nowrap">
                      {formatCompactIDR(p.realizedVatOut, language)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatCompactIDR(p.realizedVatIn, language)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-medium text-amber-800 tabular-nums whitespace-nowrap">
                      {formatCompactIDR(p.realizedPphFinal, language)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Interactive Tax & Deductibility Ledger */}
      <CollapsibleSection
        title={tx.ledgerTitle}
        subtitle={tx.ledgerSubtitle(filteredTransactions.length)}
        defaultOpen={true}
        collapseInCompact={false}
        summaryText={`${filteredTransactions.length}`}
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tx.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-medium text-slate-700"
            >
              <option value="all">{tx.allProjectsOpt}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>

            <select
              value={taxTypeFilter}
              onChange={(e) =>
                setTaxTypeFilter(e.target.value as 'all' | 'vat_out' | 'vat_in' | 'pph')
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-medium text-slate-700"
            >
              <option value="all">{tx.allTypesOpt}</option>
              <option value="vat_out">{taxForm.vatOutToggle}</option>
              <option value="vat_in">{taxForm.vatInToggle}</option>
              <option value="pph">PPh (4(2) / 21 / 23)</option>
            </select>

            <select
              value={deductFilter}
              onChange={(e) => setDeductFilter(e.target.value as 'all' | TaxDeductibility)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-medium text-slate-700"
            >
              <option value="all">{tx.allDeductibilityOpt}</option>
              <option value="deductible">{taxForm.deductibleOpt}</option>
              <option value="non_deductible">{taxForm.nonDeductibleOpt}</option>
            </select>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-slate-700"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-slate-700"
            />

            {(projectFilter !== 'all' ||
              taxTypeFilter !== 'all' ||
              deductFilter !== 'all' ||
              dateFrom ||
              dateTo ||
              searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setProjectFilter('all');
                  setTaxTypeFilter('all');
                  setDeductFilter('all');
                  setDateFrom('');
                  setDateTo('');
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="max-h-[520px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[1220px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[140px] px-4 py-3 whitespace-nowrap">{tx.colDateRef}</th>
                <th className="min-w-[110px] px-3 py-3 whitespace-nowrap">{tx.colSourceType}</th>
                <th className="min-w-[240px] px-3 py-3">{tx.colCounterpartyDesc}</th>
                <th className="min-w-[145px] px-3 py-3 whitespace-nowrap">{tx.colTaxInvoice}</th>
                <th className="min-w-[130px] px-3 py-3 text-right whitespace-nowrap">
                  {tx.colDppAmount}
                </th>
                <th className="min-w-[135px] px-3 py-3 text-right whitespace-nowrap">
                  {tx.colVat11}
                </th>
                <th className="min-w-[140px] px-3 py-3 text-right whitespace-nowrap">
                  {tx.colPphTax}
                </th>
                <th className="min-w-[130px] px-3 py-3 whitespace-nowrap">
                  {tx.colDeductibility}
                </th>
                <th className="min-w-[85px] px-4 py-3 text-right whitespace-nowrap">
                  {tx.colQuickEdit}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    {tx.emptyTransactions}
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((row) => (
                  <tr key={`${row.sourceType}-${row.id}`} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{row.refNo}</div>
                      <div className="text-[11px] text-slate-500">{row.date}</div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          row.sourceType === 'income'
                            ? 'bg-emerald-50 text-emerald-700'
                            : row.sourceType === 'expense'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {row.sourceType === 'income'
                          ? tx.sourceIncome
                          : row.sourceType === 'expense'
                            ? tx.sourceExpense
                            : tx.sourceJournal}
                      </span>
                    </td>
                    <td className="max-w-xs px-3 py-3">
                      <div className="line-clamp-2 font-medium text-slate-900" title={row.description}>
                        {row.description}
                      </div>
                      {row.projectCode && (
                        <div className="mt-0.5 font-mono text-[11px] text-blue-700">
                          {row.projectCode}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {row.taxInvoiceNo || '-'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(row.dppAmount, language)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.vatAmount > 0 ? (
                        <div>
                          <div
                            className={`font-semibold ${
                              row.vatDirection === 'out' ? 'text-blue-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatIDR(row.vatAmount, language)}
                          </div>
                          <div className="font-sans text-[10px] text-slate-500">
                            {row.vatDirection === 'out'
                              ? taxForm.vatOutToggle
                              : taxForm.vatInToggle}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">{taxForm.noVatBadge}</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.pphType !== 'none' ? (
                        <div>
                          <div className="font-semibold text-amber-800">
                            {formatIDR(row.pphAmount, language)}
                          </div>
                          <div className="font-sans text-[10px] text-slate-500">
                            {taxForm.pphTypes[row.pphType]}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          row.taxDeductibility === 'deductible'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {row.taxDeductibility === 'deductible'
                          ? taxForm.deductibleOpt
                          : taxForm.nonDeductibleOpt}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {canManage && row.editable ? (
                        <button
                          type="button"
                          onClick={() => openEditTagModal(row)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-amber-700"
                          title={tx.editTaxModalTitle}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Edit Tax Tag Modal */}
      {editingRow && editingRow.sourceType !== 'journal' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">{tx.editTaxModalTitle}</h2>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveTaxTag}
              className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs"
            >
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                <div className="font-mono font-semibold text-slate-900">{editingRow.refNo}</div>
                <div className="mt-0.5 text-slate-600">{editingRow.description}</div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={editVatEnabled}
                  onChange={(e) => setEditVatEnabled(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-amber-700"
                />
                {editingRow.sourceType === 'income' ? taxForm.vatOutToggle : taxForm.vatInToggle}
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {taxForm.vatRateLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    disabled={!editVatEnabled}
                    value={editVatEnabled ? editVatRate : 0}
                    onChange={(e) => setEditVatRate(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {taxForm.pphTypeLabel}
                  </label>
                  <select
                    value={editPphType}
                    onChange={(e) => {
                      const next = e.target.value as PphTaxType;
                      setEditPphType(next);
                      setEditPphRate(
                        next === 'pph_4_2'
                          ? 2.65
                          : next === 'pph_23'
                            ? 2
                            : next === 'pph_21'
                              ? 5
                              : 0,
                      );
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="none">{taxForm.pphTypes.none}</option>
                    <option value="pph_4_2">{taxForm.pphTypes.pph_4_2}</option>
                    {editingRow.sourceType === 'expense' && (
                      <option value="pph_21">{taxForm.pphTypes.pph_21}</option>
                    )}
                    <option value="pph_23">{taxForm.pphTypes.pph_23}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {taxForm.pphRateLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={35}
                    step={0.05}
                    disabled={editPphType === 'none'}
                    value={editPphType !== 'none' ? editPphRate : 0}
                    onChange={(e) => setEditPphRate(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>

              {editingRow.sourceType === 'expense' && (
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {taxForm.deductibilityLabel}
                  </label>
                  <select
                    value={editDeductibility}
                    onChange={(e) => setEditDeductibility(e.target.value as TaxDeductibility)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="deductible">{taxForm.deductibleOpt}</option>
                    <option value="non_deductible">{taxForm.nonDeductibleOpt}</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  {taxForm.taxInvoiceNoLabel}
                </label>
                <input
                  type="text"
                  value={editTaxInvoiceNo}
                  onChange={(e) => setEditTaxInvoiceNo(e.target.value)}
                  placeholder={taxForm.taxInvoicePlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono"
                />
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={savingTag}
                  className="rounded-lg bg-amber-700 px-4 py-2 font-medium text-white hover:bg-amber-800 disabled:opacity-60"
                >
                  {savingTag ? t.common.saving : tx.saveTaxTagBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
