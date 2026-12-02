import {
  ArrowDownLeft,
  Download,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  AccountingPeriodType,
  CompanyAccountingState,
  CompanyIncomeEntry,
  IncomePaymentStatus,
  RabProject,
} from '../types/rab.ts';
import {
  INCOME_PAYMENT_STATUS_LIST,
  PERIOD_TYPE_LIST,
  derivePeriodKeyAndLabel,
  exportCsvRows,
  resolveIncomeTaxBreakdown,
} from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR, isApprovedRecord } from '../utils/calculations.ts';
import { validateCompanyIncomeInput } from '../utils/validation.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { DualControlStatusBadge } from './DualControlBadge.tsx';

interface CompanyIncomeViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  canManage?: boolean;
  embedded?: boolean;
  initialSearchQuery?: string;
  searchSyncKey?: number;
  onAddIncome: (
    payload: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onUpdateIncome: (
    id: string,
    patch: Partial<Omit<CompanyIncomeEntry, 'id' | 'createdAt'>>,
  ) => Promise<void>;
  onDeleteIncome: (id: string) => Promise<void>;
}

export const CompanyIncomeView = memo(function CompanyIncomeView({
  accounting,
  projects,
  canManage = true,
  embedded = false,
  initialSearchQuery,
  searchSyncKey = 0,
  onAddIncome,
  onUpdateIncome,
  onDeleteIncome,
}: CompanyIncomeViewProps) {
  const { t, language } = useLanguage();
  const nav = useOptionalNavigation();
  const incTxt = t.accountingExtra.income;

  const taxTxt = t.accountingExtra.taxForm;

  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');

  useEffect(() => {
    if (searchSyncKey > 0 && initialSearchQuery !== undefined) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery, searchSyncKey]);
  const [statusFilter, setStatusFilter] = useState<'all' | IncomePaymentStatus>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | AccountingPeriodType>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CompanyIncomeEntry | null>(null);
  const [detailEntry, setDetailEntry] = useState<CompanyIncomeEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'income_tx') {
      const found = accounting.incomes.find((i) => i.id === detail.id) || null;
      setDetailEntry(found);
    } else if (!detail) {
      setDetailEntry(null);
    }
  }, [nav?.location.detail, accounting.incomes]);

  const openDetailModal = (item: CompanyIncomeEntry) => {
    setDetailEntry(item);
    nav?.openDetail({
      kind: 'income_tx',
      id: item.id,
      label: `${item.transactionNo} — ${item.source}`,
    });
  };

  const closeDetailModal = () => {
    setDetailEntry(null);
    if (nav?.location.detail?.kind === 'income_tx') {
      nav.closeDetail();
    }
  };

  // Form states
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [transactionNo, setTransactionNo] = useState('');
  const [source, setSource] = useState(incTxt.presets[0] || incTxt.defaultSource);
  const [description, setDescription] = useState('');
  const [periodType, setPeriodType] = useState<AccountingPeriodType>('bulanan');
  const [periodLabel, setPeriodLabel] = useState('');
  const [budgetAmount, setBudgetAmount] = useState(0);
  const [realizedAmount, setRealizedAmount] = useState(0);
  const [paymentStatus, setPaymentStatus] = useState<IncomePaymentStatus>('Lunas');
  const [projectId, setProjectId] = useState('');
  const [notes, setNotes] = useState('');
  const [vatEnabled, setVatEnabled] = useState(true);
  const [vatRate, setVatRate] = useState(11);
  const [pphType, setPphType] = useState<'none' | 'pph_4_2' | 'pph_23'>('none');
  const [pphRate, setPphRate] = useState(2.65);
  const [taxInvoiceNo, setTaxInvoiceNo] = useState('');

  const taxPreview = useMemo(() => {
    const gross = Math.max(0, Math.round(realizedAmount || 0));
    const dpp =
      vatEnabled && vatRate > 0 && gross > 0
        ? Math.round((gross * 100) / (100 + vatRate))
        : gross;
    const vatAmt = vatEnabled && vatRate > 0 ? gross - dpp : 0;
    const pphAmt = pphType !== 'none' && pphRate > 0 ? Math.round((dpp * pphRate) / 100) : 0;
    return { dpp, vatAmt, pphAmt };
  }, [realizedAmount, vatEnabled, vatRate, pphType, pphRate]);

  const filteredIncomes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounting.incomes
      .filter((item) => {
        if (statusFilter !== 'all' && item.paymentStatus !== statusFilter) return false;
        if (periodFilter !== 'all' && item.periodType !== periodFilter) return false;
        if (!q) return true;
        return (
          item.transactionNo.toLowerCase().includes(q) ||
          item.source.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          (item.periodLabel || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [accounting.incomes, searchQuery, statusFilter, periodFilter]);

  const totals = useMemo(() => {
    const approvedRows = filteredIncomes.filter(isApprovedRecord);
    const budget = approvedRows.reduce((a, i) => a + i.budgetAmount, 0);
    const realized = approvedRows.reduce((a, i) => a + i.realizedAmount, 0);
    return {
      approvedCount: approvedRows.length,
      budget,
      realized,
      variance: realized - budget,
    };
  }, [filteredIncomes]);

  const openAddModal = () => {
    const today = new Date().toISOString().slice(0, 10);
    setEditingEntry(null);
    setDate(today);
    setTransactionNo(
      `TRX-IN-${new Date().getFullYear()}-${String(accounting.incomes.length + 1).padStart(3, '0')}`,
    );
    setSource(incTxt.presets[0] || incTxt.defaultSource);
    setDescription('');
    setPeriodType('bulanan');
    setPeriodLabel(derivePeriodKeyAndLabel(today, 'bulanan', language).label);
    setBudgetAmount(0);
    setRealizedAmount(0);
    setPaymentStatus('Lunas');
    setProjectId('');
    setNotes('');
    setVatEnabled(true);
    setVatRate(11);
    setPphType('none');
    setPphRate(2.65);
    setTaxInvoiceNo('');
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: CompanyIncomeEntry) => {
    const resolvedTax = resolveIncomeTaxBreakdown(item);
    setEditingEntry(item);
    setDate(item.date);
    setTransactionNo(item.transactionNo);
    setSource(item.source);
    setDescription(item.description);
    setPeriodType(item.periodType);
    setPeriodLabel(
      item.periodLabel || derivePeriodKeyAndLabel(item.date, item.periodType, language).label,
    );
    setBudgetAmount(item.budgetAmount);
    setRealizedAmount(item.realizedAmount);
    setPaymentStatus(item.paymentStatus);
    setProjectId(item.projectId || '');
    setNotes(item.notes || '');
    setVatEnabled(resolvedTax.vatEnabled);
    setVatRate(resolvedTax.vatRate || 11);
    setPphType(
      resolvedTax.pphType === 'pph_4_2' || resolvedTax.pphType === 'pph_23'
        ? resolvedTax.pphType
        : 'none',
    );
    setPphRate(resolvedTax.pphRate || (resolvedTax.pphType === 'pph_23' ? 2 : 2.65));
    setTaxInvoiceNo(resolvedTax.taxInvoiceNo || '');
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    let payload: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>;
    try {
      payload = validateCompanyIncomeInput(
        {
          date,
          transactionNo,
          source,
          description,
          periodType,
          periodLabel:
            periodLabel.trim() || derivePeriodKeyAndLabel(date, periodType, language).label,
          budgetAmount,
          realizedAmount,
          paymentStatus,
          projectId: projectId || undefined,
          notes,
          vatEnabled,
          vatRate: vatEnabled ? vatRate : 0,
          pphType,
          pphRate: pphType !== 'none' ? pphRate : 0,
          taxInvoiceNo: taxInvoiceNo.trim() || undefined,
        },
        language,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : incTxt.errInvalidInput);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (editingEntry) {
        await onUpdateIncome(editingEntry.id, payload);
      } else {
        await onAddIncome(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : incTxt.errSave);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    exportCsvRows(
      incTxt.csvHeaders,
      filteredIncomes.map((inc) => [
        inc.date,
        inc.transactionNo,
        inc.source,
        inc.description,
        `${t.domain.periodTypes[inc.periodType]} (${inc.periodLabel || derivePeriodKeyAndLabel(inc.date, inc.periodType, language).label})`,
        Math.round(inc.budgetAmount),
        Math.round(inc.realizedAmount),
        Math.round(inc.realizedAmount - inc.budgetAmount),
        t.domain.incomePaymentStatuses[inc.paymentStatus] || inc.paymentStatus,
      ]),
      `${incTxt.csvFilenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner or Embedded Action Strip (Emerald Theme for Pemasukan) */}
      <section className="rounded-lg border border-emerald-200 bg-white p-4 sm:p-5">
        {!embedded ? (
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                <ArrowDownLeft className="h-4 w-4" />
                <span>{incTxt.eyebrow}</span>
              </div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                {incTxt.headerTitle}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{incTxt.headerSubtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!embedded && <NavigationControlBar />}
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {t.common.exportCsv}
              </button>
              {canManage ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {incTxt.addIncomeBtn}
                </button>
              ) : (
                <span className="text-[11px] font-medium text-slate-500">
                  {t.common.readOnlyMode}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                <ArrowDownLeft className="h-4 w-4 shrink-0" />
                <span>{incTxt.headerTitle}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{incTxt.headerSubtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {t.common.exportCsv}
              </button>
              {canManage ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {incTxt.addIncomeBtn}
                </button>
              ) : (
                <span className="text-[11px] font-medium text-slate-500">
                  {t.common.readOnlyMode}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Totals Strip */}
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-600">{incTxt.kpiBudget}</div>
            <div className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
              {formatIDR(totals.budget, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-emerald-200 bg-emerald-50 p-4 sm:p-5">
            <div className="text-xs font-medium text-emerald-900">{incTxt.kpiRealized}</div>
            <div className="mt-2 font-mono text-xl font-semibold text-emerald-950 tabular-nums whitespace-nowrap">
              {formatIDR(totals.realized, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-600">{incTxt.kpiVarianceLabel}</div>
            <div
              className={`mt-2 font-mono text-xl font-semibold tabular-nums whitespace-nowrap ${
                totals.variance >= 0 ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {totals.variance >= 0 ? '+' : ''}
              {formatIDR(totals.variance, language)}
            </div>
          </div>
        </div>
      </section>

      {/* Filter & 9-Column Table */}
      <CollapsibleSection
        title={incTxt.tableTitle}
        defaultOpen={true}
        collapseInCompact={false}
        summaryText={incTxt.tableSummaryCompact(
          filteredIncomes.length,
          formatCompactIDR(totals.realized, language),
        )}
        bodyClassName="p-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={incTxt.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <select
              value={periodFilter}
              onChange={(e) =>
                setPeriodFilter(e.target.value as 'all' | AccountingPeriodType)
              }
              className="w-full sm:w-auto max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">{incTxt.allPeriods}</option>
              {PERIOD_TYPE_LIST.map((p) => (
                <option key={p} value={p}>
                  {incTxt.periodPrefix} {t.domain.periodTypes[p]}
                </option>
              ))}
            </select>

            <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  statusFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {incTxt.allPaymentStatus}
              </button>
              {INCOME_PAYMENT_STATUS_LIST.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.domain.incomePaymentStatuses[st] || st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="max-h-[460px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[1120px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[108px] px-4 py-3 text-left whitespace-nowrap">{incTxt.colDate}</th>
                <th className="min-w-[140px] px-3 py-3 text-left whitespace-nowrap">{incTxt.colTransactionNo}</th>
                <th className="min-w-[190px] px-3 py-3 text-left whitespace-nowrap">{incTxt.colSource}</th>
                <th className="min-w-[210px] px-3 py-3 text-left">{incTxt.colDesc}</th>
                <th className="min-w-[130px] px-3 py-3 text-left whitespace-nowrap">{incTxt.colPeriodIncome}</th>
                <th className="min-w-[128px] px-3 py-3 text-right whitespace-nowrap">{incTxt.colBudget}</th>
                <th className="min-w-[128px] px-3 py-3 text-right whitespace-nowrap">{incTxt.colRealized}</th>
                <th className="min-w-[128px] px-3 py-3 text-right whitespace-nowrap">{incTxt.colVariance}</th>
                <th className="min-w-[104px] px-3 py-3 text-left whitespace-nowrap">{incTxt.colPaymentStatus}</th>
                <th className="min-w-[92px] px-4 py-3 text-right whitespace-nowrap">{incTxt.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredIncomes.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                    {incTxt.emptyFilteredHint}
                  </td>
                </tr>
              ) : (
                filteredIncomes.map((inc) => {
                  const variance = inc.realizedAmount - inc.budgetAmount;
                  const linkedProj = inc.projectId
                    ? projects.find((p) => p.id === inc.projectId)
                    : undefined;
                  return (
                    <tr key={inc.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {inc.date}
                      </td>
                      <td className="px-3 py-3 font-mono font-semibold text-emerald-800 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDetailModal(inc)}
                          title={incTxt.viewDetailTitle}
                          className="text-left hover:text-emerald-950 hover:underline"
                        >
                          {inc.transactionNo}
                        </button>
                      </td>
                      <td className="max-w-[220px] px-3 py-3 font-medium text-slate-900">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="line-clamp-2 leading-relaxed" title={inc.source}>
                            {inc.source}
                          </span>
                          <DualControlStatusBadge status={inc.approvalStatus} />
                        </div>
                        {linkedProj && (
                          <div className="mt-0.5 truncate font-mono text-[11px] text-blue-700" title={linkedProj.code}>
                            {incTxt.projectTag} {linkedProj.code}
                          </div>
                        )}
                      </td>
                      <td className="max-w-xs px-3 py-3 text-slate-700">
                        <div className="line-clamp-2 leading-relaxed" title={inc.description}>
                          {inc.description}
                        </div>
                        {inc.notes && (
                          <div className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500" title={inc.notes}>
                            {inc.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-700 whitespace-nowrap">
                        <div className="font-medium">{t.domain.periodTypes[inc.periodType]}</div>
                        <div className="text-[11px] text-slate-500">
                          {inc.periodLabel ||
                            derivePeriodKeyAndLabel(inc.date, inc.periodType, language).label}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {formatIDR(inc.budgetAmount, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-emerald-800 tabular-nums whitespace-nowrap">
                        {formatIDR(inc.realizedAmount, language)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                          variance >= 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {variance >= 0 ? '+' : ''}
                        {formatIDR(variance, language)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            inc.paymentStatus === 'Lunas'
                              ? 'text-emerald-700'
                              : inc.paymentStatus === 'Sebagian'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {t.domain.incomePaymentStatuses[inc.paymentStatus] || inc.paymentStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {canManage && confirmDeleteId === inc.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteIncome(inc.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                            >
                              {t.common.delete}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openDetailModal(inc)}
                              className="rounded p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                              title={incTxt.viewDetailTitle}
                              aria-label={incTxt.viewDetailTitle}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(inc)}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-emerald-700"
                                  title={incTxt.editIncomeTitle}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(inc.id)}
                                  className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                  title={incTxt.deleteIncomeTitle}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 bg-slate-50">
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={5} className="px-4 py-3 text-right text-slate-700">
                  {incTxt.validatedTotalRow(totals.approvedCount, filteredIncomes.length)}
                </td>
                <td className="px-3 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                  {formatIDR(totals.budget, language)}
                </td>
                <td className="px-3 py-3 text-right font-mono text-emerald-800 tabular-nums whitespace-nowrap">
                  {formatIDR(totals.realized, language)}
                </td>
                <td
                  className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                    totals.variance >= 0 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {totals.variance >= 0 ? '+' : ''}
                  {formatIDR(totals.variance, language)}
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      </CollapsibleSection>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingEntry ? incTxt.modalEditTitle : incTxt.modalAddTitle}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
              {error && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.dateLabel}</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDate(val);
                      setPeriodLabel(derivePeriodKeyAndLabel(val, periodType, language).label);
                    }}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.refLabel}</label>
                  <input
                    type="text"
                    value={transactionNo}
                    onChange={(e) => setTransactionNo(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.sourceLabel}</label>
                  <input
                    type="text"
                    list="income-source-presets"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <datalist id="income-source-presets">
                    {incTxt.presets.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {incTxt.linkedProjectLabel}
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="">{incTxt.noProjectOption}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.descLabel}</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                  placeholder={incTxt.descPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.periodLabel}</label>
                  <select
                    value={periodType}
                    onChange={(e) => {
                      const next = e.target.value as AccountingPeriodType;
                      setPeriodType(next);
                      setPeriodLabel(derivePeriodKeyAndLabel(date, next, language).label);
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    {PERIOD_TYPE_LIST.map((p) => (
                      <option key={p} value={p}>
                        {t.domain.periodTypes[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {incTxt.periodLabelInput}
                  </label>
                  <input
                    type="text"
                    value={periodLabel}
                    onChange={(e) => setPeriodLabel(e.target.value)}
                    placeholder={incTxt.periodLabelPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {incTxt.paymentStatusLabel}
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as IncomePaymentStatus)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-emerald-600 focus:outline-none"
                  >
                    {INCOME_PAYMENT_STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {t.domain.incomePaymentStatuses[st] || st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.budgetLabel}</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={budgetAmount}
                    onChange={(e) => setBudgetAmount(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.realizedLabel}</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={realizedAmount}
                    onChange={(e) => setRealizedAmount(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                <span className="font-sans text-slate-600">{incTxt.autoVarianceLabel}</span>
                <span
                  className={`font-semibold whitespace-nowrap ${
                    realizedAmount - budgetAmount >= 0 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {realizedAmount - budgetAmount >= 0 ? '+' : ''}
                  {formatIDR(realizedAmount - budgetAmount, language)}
                </span>
              </div>

              {/* Tax & Fiscal Details */}
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    {taxTxt.sectionTitle}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={vatEnabled}
                      onChange={(e) => setVatEnabled(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    {taxTxt.vatOutToggle}
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {taxTxt.vatRateLabel}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      disabled={!vatEnabled}
                      value={vatEnabled ? vatRate : 0}
                      onChange={(e) => setVatRate(Number(e.target.value) || 0)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {taxTxt.pphTypeLabel}
                    </label>
                    <select
                      value={pphType}
                      onChange={(e) => {
                        const next = e.target.value as 'none' | 'pph_4_2' | 'pph_23';
                        setPphType(next);
                        setPphRate(next === 'pph_4_2' ? 2.65 : next === 'pph_23' ? 2 : 0);
                      }}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900"
                    >
                      <option value="none">{taxTxt.pphTypes.none}</option>
                      <option value="pph_4_2">{taxTxt.pphTypes.pph_4_2}</option>
                      <option value="pph_23">{taxTxt.pphTypes.pph_23}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {taxTxt.pphRateLabel}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={35}
                      step={0.05}
                      disabled={pphType === 'none'}
                      value={pphType !== 'none' ? pphRate : 0}
                      onChange={(e) => setPphRate(Number(e.target.value) || 0)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 sm:grid-cols-3">
                  <div>
                    <div className="text-[10px] text-slate-500">{taxTxt.dppAutoLabel}</div>
                    <div className="font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {formatIDR(taxPreview.dpp, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">{taxTxt.vatAmountLabel}</div>
                    <div className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                      {formatIDR(taxPreview.vatAmt, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">{taxTxt.pphAmountLabel}</div>
                    <div className="font-mono text-xs font-semibold text-amber-700 tabular-nums">
                      {formatIDR(taxPreview.pphAmt, language)}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    {taxTxt.taxInvoiceNoLabel}
                  </label>
                  <input
                    type="text"
                    value={taxInvoiceNo}
                    onChange={(e) => setTaxInvoiceNo(e.target.value)}
                    placeholder={taxTxt.taxInvoicePlaceholder}
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{incTxt.notesLabel}</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={incTxt.notesPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting
                    ? t.common.saving
                    : editingEntry
                      ? incTxt.saveChangesBtn
                      : incTxt.saveIncomeBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read-only Detail Invoice Modal */}
      {detailEntry && (() => {
        const linkedProj = detailEntry.projectId
          ? projects.find((p) => p.id === detailEntry.projectId)
          : undefined;
        const taxInfo = resolveIncomeTaxBreakdown(detailEntry);
        const variance = detailEntry.realizedAmount - detailEntry.budgetAmount;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={incTxt.detailModalTitle}
            onClick={(e) => {
              if (e.target === e.currentTarget) closeDetailModal();
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          >
            <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold text-emerald-800">
                    <span>{detailEntry.transactionNo}</span>
                    <span aria-hidden="true">·</span>
                    <span>{detailEntry.date}</span>
                    <DualControlStatusBadge status={detailEntry.approvalStatus} />
                  </div>
                  <h2 className="mt-1 truncate text-base font-semibold text-slate-900">
                    {incTxt.detailModalTitle}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-slate-600">{detailEntry.source}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <NavigationControlBar compact onBackOverride={closeDetailModal} />
                  <button
                    type="button"
                    onClick={closeDetailModal}
                    aria-label={t.common.close}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
                  <div>
                    <div className="text-[11px] text-slate-500">{incTxt.colBudget}</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(detailEntry.budgetAmount, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{incTxt.colRealized}</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-800 tabular-nums whitespace-nowrap">
                      {formatIDR(detailEntry.realizedAmount, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{incTxt.colVariance}</div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                        variance >= 0 ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {variance >= 0 ? '+' : ''}
                      {formatIDR(variance, language)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] text-slate-500">{incTxt.colPeriodIncome}</div>
                    <div className="mt-0.5 font-medium text-slate-900">
                      {t.domain.periodTypes[detailEntry.periodType]} ·{' '}
                      {detailEntry.periodLabel ||
                        derivePeriodKeyAndLabel(detailEntry.date, detailEntry.periodType, language).label}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{incTxt.colPaymentStatus}</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {t.domain.incomePaymentStatuses[detailEntry.paymentStatus] ||
                        detailEntry.paymentStatus}
                    </div>
                  </div>
                  {linkedProj && (
                    <div className="sm:col-span-2">
                      <div className="text-[11px] text-slate-500">{incTxt.projectTag}</div>
                      <div className="mt-0.5 font-mono font-medium text-blue-700">
                        {linkedProj.code} — {linkedProj.name}
                      </div>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <div className="text-[11px] text-slate-500">{incTxt.colDesc}</div>
                    <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-slate-800">
                      {detailEntry.description}
                    </p>
                  </div>
                  {detailEntry.notes && (
                    <div className="sm:col-span-2">
                      <div className="text-[11px] text-slate-500">{incTxt.notesLabel}</div>
                      <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-slate-700">
                        {detailEntry.notes}
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    {taxTxt.sectionTitle}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="text-[11px] text-slate-500">{incTxt.detailDppLabel}</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(taxInfo.dppAmount, language)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {incTxt.detailVatLabel} ({taxInfo.vatEnabled ? `${taxInfo.vatRate}%` : taxTxt.noVatBadge})
                      </div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(taxInfo.vatAmount, language)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {incTxt.detailPphLabel} ({taxTxt.pphTypes[taxInfo.pphType] || taxInfo.pphType})
                      </div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(taxInfo.pphAmount, language)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{incTxt.detailTaxInvoiceLabel}</div>
                      <div className="mt-0.5 font-mono font-medium text-slate-900">
                        {taxInfo.taxInvoiceNo || '-'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
});
