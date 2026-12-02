import {
  ArrowUpRight,
  Download,
  Eye,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  AccountingPeriodType,
  CompanyAccountingState,
  CompanyExpenseEntry,
  ExpenseCategory,
  ExpensePaymentMethod,
  PphTaxType,
  RabProject,
  TaxDeductibility,
} from '../types/rab.ts';
import {
  type AccountingSummary,
  EXPENSE_CATEGORY_LIST,
  PAYMENT_METHOD_LIST,
  PERIOD_TYPE_LIST,
  derivePeriodKeyAndLabel,
  exportCsvRows,
  resolveExpenseTaxBreakdown,
} from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR, isApprovedRecord } from '../utils/calculations.ts';
import { validateCompanyExpenseInput } from '../utils/validation.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { DualControlStatusBadge } from './DualControlBadge.tsx';

interface CompanyExpenseViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  accountingSummary: AccountingSummary;
  canManage?: boolean;
  embedded?: boolean;
  initialSearchQuery?: string;
  searchSyncKey?: number;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onAddExpense: (
    payload: Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'> & {
      proofUpload?: { fileName: string; mimeType: string; base64Content: string };
    },
  ) => Promise<void>;
  onUpdateExpense: (
    id: string,
    patch: Partial<Omit<CompanyExpenseEntry, 'id' | 'createdAt'>> & {
      proofUpload?: { fileName: string; mimeType: string; base64Content: string };
    },
  ) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
}

function readFileAsBase64(file: File, errMsg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res.includes(',') ? res.split(',')[1] || '' : res);
    };
    reader.onerror = () => reject(new Error(errMsg));
    reader.readAsDataURL(file);
  });
}

export const CompanyExpenseView = memo(function CompanyExpenseView({
  accounting,
  projects,
  accountingSummary: summary,
  canManage = true,
  embedded = false,
  initialSearchQuery,
  searchSyncKey = 0,
  apiFetch,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
}: CompanyExpenseViewProps) {
  const { t, language } = useLanguage();
  const nav = useOptionalNavigation();
  const expTxt = t.accountingExtra.expense;
  const taxTxt = t.accountingExtra.taxForm;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | AccountingPeriodType>('all');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');

  useEffect(() => {
    if (searchSyncKey > 0 && initialSearchQuery !== undefined) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery, searchSyncKey]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<CompanyExpenseEntry | null>(null);
  const [detailEntry, setDetailEntry] = useState<CompanyExpenseEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'expense_tx') {
      const found = accounting.expenses.find((e) => e.id === detail.id) || null;
      setDetailEntry(found);
    } else if (!detail) {
      setDetailEntry(null);
    }
  }, [nav?.location.detail, accounting.expenses]);

  const openDetailModal = (item: CompanyExpenseEntry) => {
    setDetailEntry(item);
    nav?.openDetail({
      kind: 'expense_tx',
      id: item.id,
      label: `${item.receiptNo} — ${item.description}`,
    });
  };

  const closeDetailModal = () => {
    setDetailEntry(null);
    if (nav?.location.detail?.kind === 'expense_tx') {
      nav.closeDetail();
    }
  };

  // Form states
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [receiptNo, setReceiptNo] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('operasional');
  const [description, setDescription] = useState('');
  const [periodType, setPeriodType] = useState<AccountingPeriodType>('bulanan');
  const [periodLabel, setPeriodLabel] = useState('');
  const [budgetAmount, setBudgetAmount] = useState(0);
  const [realizedAmount, setRealizedAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('Transfer Bank');
  const [proofNote, setProofNote] = useState('');
  const [proofUpload, setProofUpload] = useState<{
    fileName: string;
    mimeType: string;
    base64Content: string;
  } | null>(null);
  const [projectId, setProjectId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [notes, setNotes] = useState('');
  const [vatEnabled, setVatEnabled] = useState(false);
  const [vatRate, setVatRate] = useState(11);
  const [pphType, setPphType] = useState<PphTaxType>('none');
  const [pphRate, setPphRate] = useState(0);
  const [taxDeductibility, setTaxDeductibility] = useState<TaxDeductibility>('deductible');
  const [taxInvoiceNo, setTaxInvoiceNo] = useState('');

  const vendors = useMemo(() => accounting.vendors || [], [accounting.vendors]);
  const selectedModalVendor = useMemo(
    () => (vendorId ? vendors.find((v) => v.id === vendorId) : undefined),
    [vendors, vendorId],
  );
  const selectedVendorRemaining = useMemo(() => {
    if (!selectedModalVendor) return null;
    const spent = accounting.expenses
      .filter((e) => isApprovedRecord(e) && e.vendorId === selectedModalVendor.id)
      .reduce((acc, e) => acc + e.realizedAmount, 0);
    return selectedModalVendor.contractValue - spent;
  }, [accounting.expenses, selectedModalVendor]);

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

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounting.expenses
      .filter((item) => {
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        if (periodFilter !== 'all' && item.periodType !== periodFilter) return false;
        if (vendorFilter !== 'all' && item.vendorId !== vendorFilter) return false;
        if (!q) return true;
        return (
          item.receiptNo.toLowerCase().includes(q) ||
          (t.domain.expenseCategories[item.category] || '').toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          (item.vendorName || '').toLowerCase().includes(q) ||
          item.proofNote.toLowerCase().includes(q) ||
          item.paymentMethod.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [accounting.expenses, categoryFilter, periodFilter, vendorFilter, searchQuery, t.domain.expenseCategories]);

  const totals = useMemo(() => {
    const approvedRows = filteredExpenses.filter(isApprovedRecord);
    const budget = approvedRows.reduce((a, e) => a + e.budgetAmount, 0);
    const realized = approvedRows.reduce((a, e) => a + e.realizedAmount, 0);
    return {
      approvedCount: approvedRows.length,
      budget,
      realized,
      variance: budget - realized,
    };
  }, [filteredExpenses]);

  const openAddModal = () => {
    const today = new Date().toISOString().slice(0, 10);
    setEditingEntry(null);
    setDate(today);
    setReceiptNo(
      `BKK-${new Date().getFullYear()}-${String(accounting.expenses.length + 1).padStart(4, '0')}`,
    );
    setCategory('operasional');
    setDescription('');
    setPeriodType('bulanan');
    setPeriodLabel(derivePeriodKeyAndLabel(today, 'bulanan', language).label);
    setBudgetAmount(0);
    setRealizedAmount(0);
    setPaymentMethod('Transfer Bank');
    setProofNote('');
    setProofUpload(null);
    setProjectId('');
    setVendorId('');
    setNotes('');
    setVatEnabled(false);
    setVatRate(11);
    setPphType('none');
    setPphRate(0);
    setTaxDeductibility('deductible');
    setTaxInvoiceNo('');
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: CompanyExpenseEntry) => {
    const resolvedTax = resolveExpenseTaxBreakdown(item);
    setEditingEntry(item);
    setDate(item.date);
    setReceiptNo(item.receiptNo);
    setCategory(item.category);
    setDescription(item.description);
    setPeriodType(item.periodType);
    setPeriodLabel(
      item.periodLabel || derivePeriodKeyAndLabel(item.date, item.periodType, language).label,
    );
    setBudgetAmount(item.budgetAmount);
    setRealizedAmount(item.realizedAmount);
    setPaymentMethod(item.paymentMethod);
    setProofNote(item.proofNote);
    setProofUpload(null);
    setProjectId(item.projectId || '');
    setVendorId(item.vendorId || '');
    setNotes(item.notes || '');
    setVatEnabled(resolvedTax.vatEnabled);
    setVatRate(resolvedTax.vatRate || 11);
    setPphType(resolvedTax.pphType);
    setPphRate(resolvedTax.pphRate || (resolvedTax.pphType === 'pph_21' ? 5 : resolvedTax.pphType === 'pph_23' ? 2 : resolvedTax.pphType === 'pph_4_2' ? 2.65 : 0));
    setTaxDeductibility(resolvedTax.taxDeductibility);
    setTaxInvoiceNo(resolvedTax.taxInvoiceNo || '');
    setError(null);
    setModalOpen(true);
  };

  const handleProofFilePicked = async (file: File | null) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError(expTxt.errFileSize);
      return;
    }
    try {
      const base64Content = await readFileAsBase64(file, expTxt.errReadFile);
      setProofUpload({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Content,
      });
      if (!proofNote.trim()) {
        setProofNote(`${expTxt.attachmentPrefix} ${file.name}`);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : expTxt.errReadFile);
    }
  };

  const handleDownloadProof = async (storedFileName: string, fileName: string) => {
    try {
      const res = await apiFetch(`/api/accounting/proofs/${encodeURIComponent(storedFileName)}`);
      if (!res.ok) throw new Error(expTxt.errDownloadFile);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : expTxt.errDownloadFile);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    let validated: Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'>;
    try {
      validated = validateCompanyExpenseInput(
        {
          date,
          receiptNo,
          category,
          description,
          periodType,
          periodLabel:
            periodLabel.trim() || derivePeriodKeyAndLabel(date, periodType, language).label,
          budgetAmount,
          realizedAmount,
          paymentMethod,
          proofNote:
            proofNote.trim() || (proofUpload ? proofUpload.fileName : expTxt.verifiedProofFallback),
          projectId: projectId || undefined,
          vendorId: selectedModalVendor ? selectedModalVendor.id : undefined,
          vendorName: selectedModalVendor ? selectedModalVendor.name : undefined,
          notes,
          vatEnabled,
          vatRate: vatEnabled ? vatRate : 0,
          pphType,
          pphRate: pphType !== 'none' ? pphRate : 0,
          taxDeductibility,
          taxInvoiceNo: taxInvoiceNo.trim() || undefined,
        },
        language,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : expTxt.errInvalidInput);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        ...validated,
        ...(proofUpload ? { proofUpload } : {}),
      };
      if (editingEntry) {
        await onUpdateExpense(editingEntry.id, payload);
      } else {
        await onAddExpense(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : expTxt.errSave);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    exportCsvRows(
      expTxt.csvHeaders,
      filteredExpenses.map((e) => [
        e.date,
        e.receiptNo,
        t.domain.expenseCategories[e.category],
        e.description,
        `${t.domain.periodTypes[e.periodType]} (${e.periodLabel || derivePeriodKeyAndLabel(e.date, e.periodType, language).label})`,
        Math.round(e.budgetAmount),
        Math.round(e.realizedAmount),
        Math.round(e.budgetAmount - e.realizedAmount),
        t.domain.paymentMethods[e.paymentMethod] || e.paymentMethod,
        e.proofFile ? `${e.proofNote} [${expTxt.csvProofFileTag}: ${e.proofFile.fileName}]` : e.proofNote,
      ]),
      `${expTxt.csvFilenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner or Embedded Action Strip (Rose Theme for Pengeluaran) */}
      <section className="rounded-lg border border-rose-200 bg-white p-4 sm:p-5">
        {!embedded ? (
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-700">
                <ArrowUpRight className="h-4 w-4" />
                <span>{expTxt.eyebrow}</span>
              </div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                {expTxt.headerTitle}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{expTxt.headerSubtitle}</p>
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {expTxt.addExpenseBtn}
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
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-700">
                <ArrowUpRight className="h-4 w-4 shrink-0" />
                <span>{expTxt.headerTitle}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{expTxt.headerSubtitle}</p>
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {expTxt.addExpenseBtn}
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
            <div className="text-xs font-medium text-slate-600">{expTxt.totalBudgetLabel}</div>
            <div className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
              {formatIDR(totals.budget, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-rose-200 bg-rose-50 p-4 sm:p-5">
            <div className="text-xs font-medium text-rose-900">{expTxt.totalRealizedLabel}</div>
            <div className="mt-2 font-mono text-xl font-semibold text-rose-950 tabular-nums whitespace-nowrap">
              {formatIDR(totals.realized, language)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-600">{expTxt.varianceCardLabel}</div>
            <div
              className={`mt-2 font-mono text-xl font-semibold tabular-nums whitespace-nowrap ${
                totals.variance >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {totals.variance >= 0 ? '' : '-'}
              {formatIDR(Math.abs(totals.variance), language)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {totals.variance >= 0 ? expTxt.varianceSafeHint : expTxt.varianceOverHint}
            </div>
          </div>
        </div>
      </section>

      {/* 9 Categories Quick Filter Cards (Collapsible) */}
      <CollapsibleSection
        title={expTxt.categoriesCollapsibleTitle}
        subtitle={expTxt.categoriesCollapsibleSub}
        defaultOpen={true}
        collapseInCompact={true}
        summaryText={expTxt.catSectionSummary(formatCompactIDR(totals.realized, language))}
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
          {summary.categorySummaries.map((cat) => {
            const active = categoryFilter === cat.category;
            const catLabel = t.domain.expenseCategories[cat.category] || cat.label;
            return (
              <button
                key={cat.category}
                type="button"
                onClick={() =>
                  setCategoryFilter((prev) => (prev === cat.category ? 'all' : cat.category))
                }
                className={`rounded-lg border p-3 text-left transition-colors ${
                  active
                    ? 'border-rose-600 bg-rose-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="truncate text-[11px] font-medium text-slate-600" title={catLabel}>
                  {catLabel}
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatIDR(cat.realized, language)}
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                  <span>
                    {cat.count} {expTxt.trxSuffix}
                  </span>
                  <span
                    className={
                      cat.status === 'Melebihi Anggaran'
                        ? 'font-semibold text-rose-700'
                        : cat.status === 'Waspada (>=90%)'
                          ? 'font-semibold text-amber-700'
                          : 'text-emerald-700'
                    }
                  >
                    {cat.utilizationPercent.toFixed(0)}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </CollapsibleSection>

      {/* Filter & 10-Column Detail Table */}
      <CollapsibleSection
        title={expTxt.tableTitle}
        defaultOpen={true}
        collapseInCompact={false}
        summaryText={expTxt.tableSummaryCompact(
          filteredExpenses.length,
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
              placeholder={expTxt.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | ExpenseCategory)
              }
              className="w-full sm:w-auto max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-rose-600 focus:outline-none"
            >
              <option value="all">{expTxt.allCategories}</option>
              {EXPENSE_CATEGORY_LIST.map((cat) => (
                <option key={cat} value={cat}>
                  {t.domain.expenseCategories[cat]}
                </option>
              ))}
            </select>

            <select
              value={periodFilter}
              onChange={(e) =>
                setPeriodFilter(e.target.value as 'all' | AccountingPeriodType)
              }
              className="w-full sm:w-auto max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-rose-600 focus:outline-none"
            >
              <option value="all">{t.accountingExtra.income.allPeriods}</option>
              {PERIOD_TYPE_LIST.map((p) => (
                <option key={p} value={p}>
                  {t.accountingExtra.income.periodPrefix} {t.domain.periodTypes[p]}
                </option>
              ))}
            </select>

            {vendors.length > 0 && (
              <select
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
                className="w-full sm:w-auto max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-rose-600 focus:outline-none"
              >
                <option value="all">{expTxt.allVendorsFilter}</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.code} — {v.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="max-h-[460px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[1260px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[108px] px-4 py-3 text-left whitespace-nowrap">{expTxt.colDate}</th>
                <th className="min-w-[140px] px-3 py-3 text-left whitespace-nowrap">{expTxt.colReceiptNo}</th>
                <th className="min-w-[150px] px-3 py-3 text-left whitespace-nowrap">{expTxt.colCategory}</th>
                <th className="min-w-[210px] px-3 py-3 text-left">{expTxt.colDesc}</th>
                <th className="min-w-[130px] px-3 py-3 text-left whitespace-nowrap">{expTxt.colPeriod}</th>
                <th className="min-w-[128px] px-3 py-3 text-right whitespace-nowrap">{expTxt.colBudget}</th>
                <th className="min-w-[128px] px-3 py-3 text-right whitespace-nowrap">{expTxt.colRealized}</th>
                <th className="min-w-[128px] px-3 py-3 text-right whitespace-nowrap">{expTxt.colVariance}</th>
                <th className="min-w-[120px] px-3 py-3 text-left whitespace-nowrap">{expTxt.colMethod}</th>
                <th className="min-w-[180px] px-3 py-3 text-left">{expTxt.colProof}</th>
                <th className="min-w-[92px] px-4 py-3 text-right whitespace-nowrap">{expTxt.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500">
                    {expTxt.emptyFilteredHint}
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const variance = exp.budgetAmount - exp.realizedAmount;
                  const isOver = variance < 0;
                  const linkedProj = exp.projectId
                    ? projects.find((p) => p.id === exp.projectId)
                    : undefined;
                  return (
                    <tr key={exp.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {exp.date}
                      </td>
                      <td className="px-3 py-3 font-mono font-semibold text-rose-800 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDetailModal(exp)}
                          title={expTxt.viewDetailTitle}
                          className="text-left hover:text-rose-950 hover:underline"
                        >
                          {exp.receiptNo}
                        </button>
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {t.domain.expenseCategories[exp.category]}
                      </td>
                      <td className="max-w-xs px-3 py-3 text-slate-700">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                            title={exp.description}
                          >
                            {exp.description}
                          </span>
                          <DualControlStatusBadge status={exp.approvalStatus} />
                        </div>
                        {linkedProj && (
                          <div className="mt-0.5 truncate font-mono text-[11px] text-blue-700" title={linkedProj.code}>
                            {expTxt.rabProjectTag} {linkedProj.code}
                          </div>
                        )}
                        {exp.vendorName && (
                          <div
                            className="mt-0.5 truncate text-[11px] font-medium text-sky-700"
                            title={exp.vendorName}
                          >
                            {expTxt.vendorTag} {exp.vendorName}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-700 whitespace-nowrap">
                        <div className="font-medium">{t.domain.periodTypes[exp.periodType]}</div>
                        <div className="text-[11px] text-slate-500">
                          {exp.periodLabel ||
                            derivePeriodKeyAndLabel(exp.date, exp.periodType, language).label}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {formatIDR(exp.budgetAmount, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-rose-800 tabular-nums whitespace-nowrap">
                        {formatIDR(exp.realizedAmount, language)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                          isOver ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {isOver ? '-' : ''}
                        {formatIDR(Math.abs(variance), language)}
                      </td>
                      <td className="px-3 py-3 text-slate-700 whitespace-nowrap">
                        {t.domain.paymentMethods[exp.paymentMethod] || exp.paymentMethod}
                      </td>
                      <td className="max-w-[220px] px-3 py-3 text-slate-700">
                        <div className="line-clamp-2 text-[11px] leading-relaxed" title={exp.proofNote}>
                          {exp.proofNote}
                        </div>
                        {exp.proofFile && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleDownloadProof(
                                exp.proofFile!.storedFileName,
                                exp.proofFile!.fileName,
                              )
                            }
                            title={exp.proofFile.fileName}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                          >
                            <FileText className="h-3 w-3 shrink-0" />
                            <span className="max-w-[140px] truncate">{exp.proofFile.fileName}</span>
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {canManage && confirmDeleteId === exp.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteExpense(exp.id);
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
                              onClick={() => openDetailModal(exp)}
                              className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                              title={expTxt.viewDetailTitle}
                              aria-label={expTxt.viewDetailTitle}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(exp)}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-700"
                                  title={expTxt.editExpenseTitle}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(exp.id)}
                                  className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                  title={expTxt.deleteExpenseTitle}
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
                  {expTxt.validatedTotalRow(totals.approvedCount, filteredExpenses.length)}
                </td>
                <td className="px-3 py-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                  {formatIDR(totals.budget, language)}
                </td>
                <td className="px-3 py-3 text-right font-mono text-rose-800 tabular-nums whitespace-nowrap">
                  {formatIDR(totals.realized, language)}
                </td>
                <td
                  className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                    totals.variance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {totals.variance >= 0 ? '' : '-'}
                  {formatIDR(Math.abs(totals.variance), language)}
                </td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      </CollapsibleSection>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingEntry ? expTxt.modalEditTitle : expTxt.modalAddTitle}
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{expTxt.dateLabel}</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDate(val);
                      setPeriodLabel(derivePeriodKeyAndLabel(val, periodType, language).label);
                    }}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-rose-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{expTxt.vendorLabel}</label>
                  <input
                    type="text"
                    value={receiptNo}
                    onChange={(e) => setReceiptNo(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-rose-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {expTxt.paymentMethodLabel}
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
                  >
                    {PAYMENT_METHOD_LIST.map((m) => (
                      <option key={m} value={m}>
                        {t.domain.paymentMethods[m] || m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{expTxt.categoryLabel}</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
                  >
                    {EXPENSE_CATEGORY_LIST.map((cat) => (
                      <option key={cat} value={cat}>
                        {t.domain.expenseCategories[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {expTxt.linkedProjectLabel}
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
                  >
                    <option value="">{expTxt.noProjectOption}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {expTxt.linkedVendorLabel}
                </label>
                <select
                  value={vendorId}
                  onChange={(e) => setVendorId(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
                >
                  <option value="">{expTxt.noVendorOption}</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.code} — {v.name} ({t.vendors.types[v.vendorType]})
                    </option>
                  ))}
                </select>
                {selectedVendorRemaining !== null && (
                  <p
                    className={`mt-1 font-mono text-[11px] tabular-nums ${
                      selectedVendorRemaining < 0 ? 'font-semibold text-rose-700' : 'text-sky-700'
                    }`}
                  >
                    {expTxt.vendorContractRemaining(formatIDR(selectedVendorRemaining, language))}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{expTxt.descLabel}</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                  placeholder={expTxt.descPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{expTxt.periodLabel}</label>
                  <select
                    value={periodType}
                    onChange={(e) => {
                      const next = e.target.value as AccountingPeriodType;
                      setPeriodType(next);
                      setPeriodLabel(derivePeriodKeyAndLabel(date, next, language).label);
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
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
                    {expTxt.periodLabelInput}
                  </label>
                  <input
                    type="text"
                    value={periodLabel}
                    onChange={(e) => setPeriodLabel(e.target.value)}
                    placeholder={t.accountingExtra.income.periodLabelPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {expTxt.budgetCeilingLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={budgetAmount}
                    onChange={(e) => setBudgetAmount(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-rose-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {expTxt.realizedAmountLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={realizedAmount}
                    onChange={(e) => setRealizedAmount(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-rose-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                <span className="font-sans text-slate-600">{expTxt.autoVarianceLabel}</span>
                <span
                  className={`font-semibold whitespace-nowrap ${
                    budgetAmount - realizedAmount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {budgetAmount - realizedAmount >= 0
                    ? `${expTxt.savedPrefix} `
                    : `${expTxt.overPrefix} `}
                  {formatIDR(Math.abs(budgetAmount - realizedAmount), language)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {expTxt.proofNoteLabel}
                  </label>
                  <input
                    type="text"
                    value={proofNote}
                    onChange={(e) => setProofNote(e.target.value)}
                    placeholder={expTxt.proofNotePlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {expTxt.attachmentLabel}
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".png,.jpg,.jpeg,.pdf,.xlsx,.xls,.docx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void handleProofFilePicked(f);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                      {proofUpload ? expTxt.changeFileBtn : expTxt.uploadProofBtn}
                    </button>
                    <span className="truncate text-[11px] text-slate-500">
                      {proofUpload?.fileName || editingEntry?.proofFile?.fileName || expTxt.noFileYet}
                    </span>
                  </div>
                </div>
              </div>

              {/* Tax & Fiscal Deductibility Section */}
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
                      className="h-3.5 w-3.5 rounded border-slate-300 text-rose-700 focus:ring-rose-600"
                    />
                    {taxTxt.vatInToggle}
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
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
                        const next = e.target.value as PphTaxType;
                        setPphType(next);
                        setPphRate(
                          next === 'pph_4_2'
                            ? 2.65
                            : next === 'pph_23'
                              ? 2
                              : next === 'pph_21'
                                ? 5
                                : 0,
                        );
                      }}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900"
                    >
                      <option value="none">{taxTxt.pphTypes.none}</option>
                      <option value="pph_4_2">{taxTxt.pphTypes.pph_4_2}</option>
                      <option value="pph_21">{taxTxt.pphTypes.pph_21}</option>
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
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {taxTxt.deductibilityLabel}
                    </label>
                    <select
                      value={taxDeductibility}
                      onChange={(e) => setTaxDeductibility(e.target.value as TaxDeductibility)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900"
                    >
                      <option value="deductible">{taxTxt.deductibleOpt}</option>
                      <option value="non_deductible">{taxTxt.nonDeductibleOpt}</option>
                    </select>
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
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{expTxt.notesLabel}</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={expTxt.notesPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-rose-600 focus:outline-none"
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
                  className="rounded-lg bg-rose-700 px-4 py-2 font-medium text-white hover:bg-rose-800 disabled:opacity-60"
                >
                  {submitting
                    ? t.common.saving
                    : editingEntry
                      ? expTxt.saveChangesBtn
                      : expTxt.saveExpenseBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read-only Detail Bukti Pengeluaran Modal */}
      {detailEntry && (() => {
        const linkedProj = detailEntry.projectId
          ? projects.find((p) => p.id === detailEntry.projectId)
          : undefined;
        const taxInfo = resolveExpenseTaxBreakdown(detailEntry);
        const variance = detailEntry.budgetAmount - detailEntry.realizedAmount;
        const isOver = variance < 0;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={expTxt.detailModalTitle}
            onClick={(e) => {
              if (e.target === e.currentTarget) closeDetailModal();
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          >
            <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold text-rose-800">
                    <span>{detailEntry.receiptNo}</span>
                    <span aria-hidden="true">·</span>
                    <span>{detailEntry.date}</span>
                    <DualControlStatusBadge status={detailEntry.approvalStatus} />
                  </div>
                  <h2 className="mt-1 truncate text-base font-semibold text-slate-900">
                    {expTxt.detailModalTitle}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-slate-600">
                    {t.domain.expenseCategories[detailEntry.category]}
                    {detailEntry.vendorName ? ` · ${detailEntry.vendorName}` : ''}
                  </p>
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
                    <div className="text-[11px] text-slate-500">{expTxt.colBudget}</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatIDR(detailEntry.budgetAmount, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{expTxt.colRealized}</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-rose-800 tabular-nums whitespace-nowrap">
                      {formatIDR(detailEntry.realizedAmount, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{expTxt.colVariance}</div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                        isOver ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {isOver ? '-' : ''}
                      {formatIDR(Math.abs(variance), language)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] text-slate-500">{expTxt.colPeriod}</div>
                    <div className="mt-0.5 font-medium text-slate-900">
                      {t.domain.periodTypes[detailEntry.periodType]} ·{' '}
                      {detailEntry.periodLabel ||
                        derivePeriodKeyAndLabel(detailEntry.date, detailEntry.periodType, language).label}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{expTxt.colMethod}</div>
                    <div className="mt-0.5 font-medium text-slate-900">
                      {t.domain.paymentMethods[detailEntry.paymentMethod] || detailEntry.paymentMethod}
                    </div>
                  </div>
                  {detailEntry.vendorName && (
                    <div>
                      <div className="text-[11px] text-slate-500">{expTxt.vendorLabel}</div>
                      <div className="mt-0.5 font-medium text-sky-800">{detailEntry.vendorName}</div>
                    </div>
                  )}
                  {linkedProj && (
                    <div>
                      <div className="text-[11px] text-slate-500">{expTxt.rabProjectTag}</div>
                      <div className="mt-0.5 font-mono font-medium text-blue-700">
                        {linkedProj.code} — {linkedProj.name}
                      </div>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <div className="text-[11px] text-slate-500">{expTxt.colDesc}</div>
                    <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-slate-800">
                      {detailEntry.description}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <div className="text-[11px] text-slate-500">{expTxt.colProof}</div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
                      <span className="text-slate-800">{detailEntry.proofNote}</span>
                      {detailEntry.proofFile && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadProof(
                              detailEntry.proofFile!.storedFileName,
                              detailEntry.proofFile!.fileName,
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                        >
                          <Download className="h-3 w-3" />
                          {expTxt.downloadProofBtn} ({detailEntry.proofFile.fileName})
                        </button>
                      )}
                    </div>
                  </div>
                  {detailEntry.notes && (
                    <div className="sm:col-span-2">
                      <div className="text-[11px] text-slate-500">{expTxt.notesLabel}</div>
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
                      <div className="text-[11px] text-slate-500">{expTxt.detailDppLabel}</div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(taxInfo.dppAmount, language)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {expTxt.detailVatLabel} ({taxInfo.vatEnabled ? `${taxInfo.vatRate}%` : taxTxt.noVatBadge})
                      </div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(taxInfo.vatAmount, language)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {expTxt.detailPphLabel} ({taxTxt.pphTypes[taxInfo.pphType] || taxInfo.pphType})
                      </div>
                      <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(taxInfo.pphAmount, language)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{expTxt.detailTaxDeductLabel}</div>
                      <div className="mt-0.5 font-medium text-slate-900">
                        {taxInfo.taxDeductibility === 'deductible'
                          ? taxTxt.deductibleOpt
                          : taxTxt.nonDeductibleOpt}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="text-[11px] text-slate-500">{expTxt.detailTaxInvoiceLabel}</div>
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
