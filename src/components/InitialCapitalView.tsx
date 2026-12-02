import {
  Download,
  Info,
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  CapitalSourceType,
  CompanyAccountingState,
  InitialCapitalEntry,
} from '../types/rab.ts';
import {
  type AccountingSummary,
  CAPITAL_SOURCE_LIST,
  exportCsvRows,
} from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR, isApprovedRecord } from '../utils/calculations.ts';
import { validateInitialCapitalInput } from '../utils/validation.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { DualControlStatusBadge } from './DualControlBadge.tsx';

interface InitialCapitalViewProps {
  accounting: CompanyAccountingState;
  accountingSummary: AccountingSummary;
  canManage?: boolean;
  embedded?: boolean;
  externalAddSeq?: number;
  onAddCapital: (
    payload: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onUpdateCapital: (
    id: string,
    patch: Partial<Omit<InitialCapitalEntry, 'id' | 'createdAt'>>,
  ) => Promise<void>;
  onDeleteCapital: (id: string) => Promise<void>;
}

export const InitialCapitalView = memo(function InitialCapitalView({
  accounting,
  accountingSummary: summary,
  canManage = true,
  embedded = false,
  externalAddSeq = 0,
  onAddCapital,
  onUpdateCapital,
  onDeleteCapital,
}: InitialCapitalViewProps) {
  const { t, language } = useLanguage();
  const c = t.accountingExtra.capital;
  const cj = t.accountingExtra.coaJournal;

  const [sourceFilter, setSourceFilter] = useState<'all' | CapitalSourceType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<InitialCapitalEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState('');
  const [sourceType, setSourceType] = useState<CapitalSourceType>('pemilik');
  const [contributorName, setContributorName] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState(0);
  const [notes, setNotes] = useState('');

  const pureEquityCapitals = useMemo(
    () => accounting.initialCapitals.filter((cap) => (cap.sourceType as string) !== 'pinjaman'),
    [accounting.initialCapitals],
  );

  const filteredCapitals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pureEquityCapitals
      .filter((cap) => {
        if (sourceFilter !== 'all' && cap.sourceType !== sourceFilter) return false;
        if (!q) return true;
        return (
          cap.referenceNo.toLowerCase().includes(q) ||
          cap.contributorName.toLowerCase().includes(q) ||
          cap.description.toLowerCase().includes(q) ||
          (cap.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [pureEquityCapitals, sourceFilter, searchQuery]);

  const openAddModal = useCallback(() => {
    setEditingEntry(null);
    setDate(new Date().toISOString().slice(0, 10));
    setReferenceNo(
      `MOD-${new Date().getFullYear()}-${String(accounting.initialCapitals.length + 1).padStart(3, '0')}`,
    );
    setSourceType('pemilik');
    setContributorName('');
    setDescription('');
    setAmount(0);
    setNotes('');
    setError(null);
    setModalOpen(true);
  }, [accounting.initialCapitals.length]);

  useEffect(() => {
    if (externalAddSeq > 0 && canManage) {
      openAddModal();
    }
  }, [externalAddSeq, canManage, openAddModal]);

  const openEditModal = (item: InitialCapitalEntry) => {
    setEditingEntry(item);
    setDate(item.date);
    setReferenceNo(item.referenceNo);
    setSourceType(item.sourceType);
    setContributorName(item.contributorName);
    setDescription(item.description);
    setAmount(item.amount);
    setNotes(item.notes || '');
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    let payload: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>;
    try {
      payload = validateInitialCapitalInput(
        {
          date,
          referenceNo,
          sourceType,
          contributorName,
          description,
          amount,
          notes,
        },
        language,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : c.errInvalidInput);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (editingEntry) {
        await onUpdateCapital(editingEntry.id, payload);
      } else {
        await onAddCapital(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : c.errSave);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    exportCsvRows(
      c.csvHeadersFull,
      filteredCapitals.map((cap) => [
        cap.date,
        cap.referenceNo,
        t.domain.capitalSources[cap.sourceType],
        cap.contributorName,
        cap.description,
        cap.notes || '',
        Math.round(cap.amount),
      ]),
      `${c.csvFilenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner or Embedded Single-Flow Banner */}
      <section className="rounded-lg border border-indigo-200 bg-white p-5">
        {!embedded ? (
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
                <Landmark className="h-4 w-4" />
                <span>{c.eyebrow}</span>
              </div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                {c.headerTitle}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{c.headerSubtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                {t.common.exportCsv}
              </button>
              {canManage ? (
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {c.addButtonLabel}
                </button>
              ) : (
                <span className="text-[11px] font-medium text-slate-500">
                  {t.common.readOnlyMode}
                </span>
              )}
            </div>
          </div>
        ) : null}

        {/* Unified Anti-Double-Counting Notice */}
        <div
          className={`${embedded ? '' : 'mt-4 '}flex flex-col justify-between gap-3 rounded-lg border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950 sm:flex-row sm:items-center`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" />
            <div className="min-w-0">
              <div className="font-semibold text-indigo-950">
                {cj.equitySingleFlowNoticeTitle}
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-indigo-900">
                {cj.equitySingleFlowNoticeBody}
              </p>
            </div>
          </div>
          {embedded && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-medium text-indigo-900 hover:bg-indigo-100/70 sm:self-center whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {t.common.exportCsv}
            </button>
          )}
        </div>

        {/* Summary Cards */}
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="min-w-0 rounded-lg border border-indigo-200 bg-indigo-50 p-4 sm:p-5">
            <div className="text-xs font-medium text-indigo-900">{c.totalEquityCardTitle}</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-indigo-950 tabular-nums whitespace-nowrap">
              {formatIDR(summary.totalInitialCapital, language)}
            </div>
            <div className="mt-1.5 text-[11px] text-indigo-800 tabular-nums">
              {c.totalEquityCardSub(pureEquityCapitals.filter(isApprovedRecord).length)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-600">{c.usedEquityCardTitle}</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
              {formatIDR(summary.capitalUsed, language)}
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
              {summary.capitalUsed === 0
                ? c.usedEquityZeroSub
                : c.usedEquityPctSub(summary.capitalUtilizationPercent.toFixed(1))}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-emerald-900">
              <span>{c.remainingEquityCardTitle}</span>
              <PiggyBank className="h-4 w-4 text-emerald-700" />
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold text-emerald-950 tabular-nums whitespace-nowrap">
              {formatIDR(summary.remainingUnusedCapital, language)}
            </div>
            <div className="mt-1.5 text-[11px] text-emerald-800">{c.remainingEquitySub}</div>
          </div>
        </div>

        {/* Accounting Standard Separation Notice (Equity vs Loan Liability) */}
        {summary.loanLedgerConnected && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-slate-700">
              <span className="font-semibold text-slate-900">{c.separationNoticeTitle}</span>
              <span className="tabular-nums">
                {c.separationLoanLabel}{' '}
                <strong className="font-sans text-blue-800 whitespace-nowrap">
                  {formatIDR(summary.loanLedgerOutstanding, language)}
                </strong>
              </span>
              <span className="tabular-nums">
                {c.separationDerLabel}{' '}
                <strong className="font-sans text-slate-900 whitespace-nowrap">
                  {(summary.debtToEquityRatio * 100).toFixed(1)}%
                </strong>
              </span>
              <span className="text-emerald-700 font-medium">{c.separationPureBadge}</span>
            </div>
          </div>
        )}
      </section>

      {/* Source Breakdown Strip (Collapsible Pure Equity: 3 Components) */}
      <CollapsibleSection
        title={c.breakdownSectionTitle}
        subtitle={c.breakdownSectionSub}
        defaultOpen={true}
        collapseInCompact={true}
        summaryText={c.breakdownSummary(formatCompactIDR(summary.totalInitialCapital, language))}
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {CAPITAL_SOURCE_LIST.map((src) => {
            const val = summary.capitalBySource[src] || 0;
            const active = sourceFilter === src;
            return (
              <button
                key={src}
                type="button"
                onClick={() => setSourceFilter((prev) => (prev === src ? 'all' : src))}
                className={`rounded-lg border p-3.5 text-left transition-colors ${
                  active
                    ? 'border-indigo-600 bg-indigo-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="text-[11px] font-medium text-slate-500">
                  {t.domain.capitalSources[src]}
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatIDR(val, language)}
                </div>
              </button>
            );
          })}
        </div>
      </CollapsibleSection>

      {/* Filter & Table */}
      <CollapsibleSection
        title={c.listSectionTitle}
        defaultOpen={true}
        collapseInCompact={false}
        summaryText={c.listSectionSummary(
          filteredCapitals.length,
          formatCompactIDR(
            filteredCapitals.filter(isApprovedRecord).reduce((a, b) => a + b.amount, 0),
            language,
          ),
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
              placeholder={c.listSearchPlaceholder}
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSourceFilter('all')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                sourceFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {c.allEquityTab}
            </button>
            {CAPITAL_SOURCE_LIST.map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setSourceFilter(src)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  sourceFilter === src
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.domain.capitalSources[src]}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[440px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[900px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[108px] px-4 py-3 text-left whitespace-nowrap">{c.colDepositDate}</th>
                <th className="min-w-[130px] px-3 py-3 text-left whitespace-nowrap">{c.colReceiptNo}</th>
                <th className="min-w-[130px] px-3 py-3 text-left whitespace-nowrap">{c.colSourceModal}</th>
                <th className="min-w-[190px] px-3 py-3 text-left">{c.colContributor}</th>
                <th className="min-w-[210px] px-3 py-3 text-left">{c.colDescription}</th>
                <th className="min-w-[140px] px-3 py-3 text-right whitespace-nowrap">{c.colNominalModal}</th>
                <th className="min-w-[92px] px-4 py-3 text-right whitespace-nowrap">{c.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCapitals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    {c.emptyListMessage}
                  </td>
                </tr>
              ) : (
                filteredCapitals.map((cap) => (
                  <tr key={cap.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {cap.date}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold text-indigo-800 whitespace-nowrap">
                      {cap.referenceNo}
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-800 whitespace-nowrap">
                      {t.domain.capitalSources[cap.sourceType]}
                    </td>
                    <td className="max-w-[220px] px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                        <span className="line-clamp-2 leading-relaxed" title={cap.contributorName}>
                          {cap.contributorName}
                        </span>
                        <DualControlStatusBadge status={cap.approvalStatus} />
                      </div>
                      {cap.notes && (
                        <div className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500" title={cap.notes}>
                          {cap.notes}
                        </div>
                      )}
                    </td>
                    <td className="max-w-xs px-3 py-3 text-slate-700">
                      <div className="line-clamp-2 leading-relaxed" title={cap.description}>
                        {cap.description}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-indigo-900 tabular-nums whitespace-nowrap">
                      {formatIDR(cap.amount, language)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {!canManage ? (
                        <span className="text-[11px] text-slate-400">{t.common.readOnly}</span>
                      ) : confirmDeleteId === cap.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteCapital(cap.id);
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
                            onClick={() => openEditModal(cap)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                            title={c.editTooltip}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(cap.id)}
                            className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                            title={c.deleteTooltip}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 bg-slate-50">
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={5} className="px-4 py-3 text-right text-slate-700">
                  {c.totalApprovedFooter(
                    filteredCapitals.filter(isApprovedRecord).length,
                    filteredCapitals.length,
                  )}
                </td>
                <td className="px-3 py-3 text-right font-mono text-indigo-900 tabular-nums whitespace-nowrap">
                  {formatIDR(
                    filteredCapitals
                      .filter(isApprovedRecord)
                      .reduce((a, b) => a + b.amount, 0),
                    language,
                  )}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </CollapsibleSection>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingEntry ? c.modalEditHeading : c.modalAddHeading}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={t.common.close}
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
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{c.depositDateLabel} *</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{c.receiptNoLabel} *</label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    required
                    placeholder={c.receiptNoPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {c.capitalSourceLabel} *
                  </label>
                  <select
                    value={sourceType}
                    onChange={(e) => setSourceType(e.target.value as CapitalSourceType)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-indigo-600 focus:outline-none"
                  >
                    {CAPITAL_SOURCE_LIST.map((src) => (
                      <option key={src} value={src}>
                        {t.domain.capitalSources[src]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">{c.nominalIdrLabel} *</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value) || 0)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{c.contributorLabel} *</label>
                <input
                  type="text"
                  value={contributorName}
                  onChange={(e) => setContributorName(e.target.value)}
                  required
                  placeholder={c.contributorPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{c.descriptionLabel} *</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                  placeholder={c.descriptionPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{c.notesLabel}</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={c.notesPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-indigo-600 focus:outline-none"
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
                  className="rounded-lg bg-indigo-700 px-4 py-2 font-medium text-white hover:bg-indigo-800 disabled:opacity-60"
                >
                  {submitting
                    ? t.common.saving
                    : editingEntry
                      ? c.saveChangesBtn
                      : c.submitSaveBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
