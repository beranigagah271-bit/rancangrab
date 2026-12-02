import { CalendarRange, ChevronRight, Download, Layers } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  AccountingPeriodType,
  CompanyAccountingState,
  LoanLedgerSyncState,
} from '../types/rab.ts';
import {
  PERIOD_TYPE_LIST,
  buildPeriodLedger,
  exportCsvRows,
} from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR } from '../utils/calculations.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';

interface PeriodLedgerViewProps {
  accounting: CompanyAccountingState;
  loanLedgerState?: LoanLedgerSyncState | null;
  embedded?: boolean;
}

export const PeriodLedgerView = memo(function PeriodLedgerView({
  accounting,
  loanLedgerState,
  embedded = false,
}: PeriodLedgerViewProps) {
  const { t, language } = useLanguage();
  const p = t.accountingExtra.periods;

  const [periodMode, setPeriodMode] = useState<AccountingPeriodType>('bulanan');
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [activeDetailTab, setActiveDetailTab] = useState<'income' | 'expense'>('income');

  const periodRows = useMemo(
    () => buildPeriodLedger(accounting, periodMode, loanLedgerState, language),
    [accounting, periodMode, loanLedgerState, language],
  );

  const activePeriod = useMemo(() => {
    if (periodRows.length === 0) return null;
    return periodRows.find((r) => r.periodKey === selectedKey) || periodRows[periodRows.length - 1];
  }, [periodRows, selectedKey]);

  const handleExportPeriodCsv = () => {
    exportCsvRows(
      p.csvHeaders7,
      periodRows.map((r) => [
        r.periodLabel,
        Math.round(r.openingCapitalAndCash),
        Math.round(r.capitalAddedInPeriod),
        Math.round(r.incomeRealized),
        Math.round(r.expenseRealized),
        Math.round(r.netOperationalCashflow),
        Math.round(r.endingBalance),
      ]),
      `${p.csvFilenamePrefix(periodMode)}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const modeLabel = t.domain.periodTypes[periodMode];

  return (
    <div className="space-y-6">
      {/* Header & Period Granularity Switcher */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
        {!embedded ? (
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
                <CalendarRange className="h-4 w-4" />
                <span>{p.eyebrow}</span>
              </div>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                {p.headerTitle}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{p.headerSubtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {PERIOD_TYPE_LIST.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setPeriodMode(m);
                      setSelectedKey('');
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      periodMode === m
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-700 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {t.domain.periodTypes[m]}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportPeriodCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {t.common.exportCsv}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-3.5 lg:flex-row lg:items-center">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
                <CalendarRange className="h-4 w-4 shrink-0" />
                <span>{p.headerTitle}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{p.headerSubtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {PERIOD_TYPE_LIST.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setPeriodMode(m);
                      setSelectedKey('');
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      periodMode === m
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-700 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {t.domain.periodTypes[m]}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportPeriodCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {t.common.exportCsv}
              </button>
            </div>
          </div>
        )}

        {/* Summary of Selected Period */}
        {activePeriod && (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
            <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-medium text-slate-500">{p.selectedPeriodCard}</div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">
                {activePeriod.periodLabel}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500">
                {p.modeLabelPrefix} {modeLabel}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-indigo-200 bg-indigo-50/60 p-4">
              <div className="text-[11px] font-medium text-indigo-900">
                {p.openingPlusModalCard}
              </div>
              <div className="mt-1.5 font-mono text-base font-semibold text-indigo-950 tabular-nums whitespace-nowrap">
                {formatIDR(
                  activePeriod.openingCapitalAndCash + activePeriod.capitalAddedInPeriod,
                  language,
                )}
              </div>
              <div className="mt-1 font-mono text-[11px] text-indigo-700 tabular-nums whitespace-nowrap">
                {p.capitalInPeriodNote(formatIDR(activePeriod.capitalAddedInPeriod, language))}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="text-[11px] font-medium text-emerald-900">{p.incomePeriodCard}</div>
              <div className="mt-1.5 font-mono text-base font-semibold text-emerald-950 tabular-nums whitespace-nowrap">
                {formatIDR(activePeriod.incomeRealized, language)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-emerald-800 tabular-nums whitespace-nowrap">
                {p.incomeCountNote(activePeriod.incomes.length)}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-rose-200 bg-rose-50/70 p-4">
              <div className="text-[11px] font-medium text-rose-900">{p.expensePeriodCard}</div>
              <div className="mt-1.5 font-mono text-base font-semibold text-rose-950 tabular-nums whitespace-nowrap">
                {formatIDR(activePeriod.expenseRealized, language)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-rose-800 tabular-nums whitespace-nowrap">
                {p.expenseCountNote(activePeriod.expenses.length)}
              </div>
            </div>

            <div className="min-w-0 rounded-lg border border-slate-300 bg-slate-900 p-4 text-white">
              <div className="text-[11px] font-medium text-slate-300">{p.endingBalanceCard}</div>
              <div className="mt-1.5 font-mono text-base font-semibold tabular-nums whitespace-nowrap">
                {formatIDR(activePeriod.endingBalance, language)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap">
                {p.netOpPrefix} {activePeriod.netOperationalCashflow >= 0 ? '+' : ''}
                {formatIDR(activePeriod.netOperationalCashflow, language)}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Period Summary Ledger Table */}
      <CollapsibleSection
        title={p.ledgerTitle(modeLabel)}
        subtitle={p.ledgerSubtitle}
        icon={<CalendarRange className="h-4 w-4 text-blue-700" />}
        defaultOpen={true}
        collapseInCompact={true}
        summaryText={p.ledgerSummary(
          periodRows.length,
          activePeriod
            ? formatCompactIDR(activePeriod.endingBalance, language)
            : formatCompactIDR(0, language),
        )}
        bodyClassName="p-0"
      >
        <div className="max-h-[340px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[170px] px-4 py-3 text-left">{p.colPeriodMode(modeLabel)}</th>
                <th className="min-w-[125px] px-3 py-3 text-right whitespace-nowrap">{p.colOpening}</th>
                <th className="min-w-[122px] px-3 py-3 text-right whitespace-nowrap">{p.colCapitalIn}</th>
                <th className="min-w-[125px] px-3 py-3 text-right whitespace-nowrap">{p.colIncomeReal}</th>
                <th className="min-w-[125px] px-3 py-3 text-right whitespace-nowrap">{p.colExpenseReal}</th>
                <th className="min-w-[125px] px-3 py-3 text-right whitespace-nowrap">{p.colSurplusDeficit}</th>
                <th className="min-w-[128px] px-4 py-3 text-right whitespace-nowrap">{p.colEndingPeriod}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {periodRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    {p.emptyLedger}
                  </td>
                </tr>
              ) : (
                periodRows.map((row) => {
                  const selected = activePeriod?.periodKey === row.periodKey;
                  return (
                    <tr
                      key={row.periodKey}
                      onClick={() => setSelectedKey(row.periodKey)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="max-w-[200px] px-4 py-3 font-medium text-slate-900">
                        <div className="flex items-center gap-1.5" title={row.periodLabel}>
                          <ChevronRight
                            className={`h-3.5 w-3.5 shrink-0 ${
                              selected ? 'text-blue-700' : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate">{row.periodLabel}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {formatIDR(row.openingCapitalAndCash, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-indigo-700 tabular-nums whitespace-nowrap">
                        {formatIDR(row.capitalAddedInPeriod, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatIDR(row.incomeRealized, language)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                        {formatIDR(row.expenseRealized, language)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                          row.netOperationalCashflow >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {row.netOperationalCashflow >= 0 ? '+' : ''}
                        {formatIDR(row.netOperationalCashflow, language)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(row.endingBalance, language)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Drill-down Details for Active Period (Horizontal Tab Switcher + Bounded List) */}
      {activePeriod && (
        <CollapsibleSection
          title={p.drillTitle(activePeriod.periodLabel)}
          subtitle={p.drillSubtitle}
          defaultOpen={false}
          collapseInCompact={true}
          summaryText={p.drillSummary(
            activePeriod.incomes.length,
            formatCompactIDR(activePeriod.incomeRealized, language),
            activePeriod.expenses.length,
            formatCompactIDR(activePeriod.expenseRealized, language),
          )}
          headerExtra={
            <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveDetailTab('income')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeDetailTab === 'income'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.tabIncome(activePeriod.incomes.length)}
              </button>
              <button
                type="button"
                onClick={() => setActiveDetailTab('expense')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeDetailTab === 'expense'
                    ? 'bg-white text-rose-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.tabExpense(activePeriod.expenses.length)}
              </button>
            </div>
          }
          bodyClassName="p-0"
        >
          {activeDetailTab === 'income' ? (
            activePeriod.incomes.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">{p.emptyIncomePeriod}</div>
            ) : (
              <div className="max-h-[320px] overflow-y-auto scroll-thin divide-y divide-slate-100 text-xs">
                {activePeriod.incomes.map((inc) => (
                  <div key={inc.id} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {inc.date} · <span className="text-emerald-800">{inc.transactionNo}</span> ·{' '}
                        {t.domain.incomePaymentStatuses[inc.paymentStatus] || inc.paymentStatus}
                      </div>
                      <div className="mt-0.5 truncate font-medium text-slate-900" title={inc.source}>
                        {inc.source}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600" title={inc.description}>
                        {inc.description}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatIDR(inc.realizedAmount, language)}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : activePeriod.expenses.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">{p.emptyExpensePeriod}</div>
          ) : (
            <div className="max-h-[320px] overflow-y-auto scroll-thin divide-y divide-slate-100 text-xs">
              {activePeriod.expenses.map((exp) => (
                <div key={exp.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {exp.date} · <span className="text-rose-800">{exp.receiptNo}</span> ·{' '}
                      {t.domain.expenseCategories[exp.category]}
                    </div>
                    <div className="mt-0.5 line-clamp-2 font-medium leading-relaxed text-slate-900" title={exp.description}>
                      {exp.description}
                    </div>
                    <div
                      className="mt-0.5 truncate text-[11px] text-slate-600"
                      title={`${t.domain.paymentMethods[exp.paymentMethod] || exp.paymentMethod} · ${exp.proofNote}`}
                    >
                      {t.domain.paymentMethods[exp.paymentMethod] || exp.paymentMethod} ·{' '}
                      {exp.proofNote}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono font-semibold text-rose-700 tabular-nums whitespace-nowrap">
                    {formatIDR(exp.realizedAmount, language)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CollapsibleSection>
      )}

      {periodRows.length > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
          <Layers className="h-4 w-4 shrink-0 text-blue-700" />
          <span>{p.footerNoticeFull}</span>
        </div>
      )}
    </div>
  );
});
