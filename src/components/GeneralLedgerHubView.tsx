import { ArrowDownLeft, ArrowUpRight, BookOpen, CalendarRange, Search, X } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  CompanyAccountingState,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  LoanLedgerSyncState,
  RabProject,
} from '../types/rab.ts';
import type { AccountingSummary } from '../utils/accounting.ts';
import { CompanyExpenseView } from './CompanyExpenseView.tsx';
import { CompanyIncomeView } from './CompanyIncomeView.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import { PeriodLedgerView } from './PeriodLedgerView.tsx';

export type GeneralLedgerTab = 'income' | 'expense' | 'periods';

interface GeneralLedgerHubViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  accountingSummary: AccountingSummary;
  loanLedgerState?: LoanLedgerSyncState | null;
  canManage?: boolean;
  initialTab?: GeneralLedgerTab;
  initialSearchQuery?: string;
  searchSyncKey?: number;
  onTabChange?: (tab: GeneralLedgerTab) => void;
  onClearSearchPrefill?: () => void;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onAddIncome: (
    payload: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onUpdateIncome: (
    id: string,
    patch: Partial<Omit<CompanyIncomeEntry, 'id' | 'createdAt'>>,
  ) => Promise<void>;
  onDeleteIncome: (id: string) => Promise<void>;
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

export const GeneralLedgerHubView = memo(function GeneralLedgerHubView({
  accounting,
  projects,
  accountingSummary,
  loanLedgerState,
  canManage = true,
  initialTab = 'income',
  initialSearchQuery,
  searchSyncKey = 0,
  onTabChange,
  onClearSearchPrefill,
  apiFetch,
  onAddIncome,
  onUpdateIncome,
  onDeleteIncome,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
}: GeneralLedgerHubViewProps) {
  const { t } = useLanguage();
  const gl = t.generalLedger;
  const [activeTab, setActiveTab] = useState<GeneralLedgerTab>(initialTab);
  const [activeSearchPrefill, setActiveSearchPrefill] = useState<string>(initialSearchQuery || '');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (searchSyncKey > 0) {
      setActiveSearchPrefill(initialSearchQuery || '');
    }
  }, [initialSearchQuery, searchSyncKey]);

  const handleSelectTab = (tab: GeneralLedgerTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
              <BookOpen className="h-4 w-4 shrink-0" />
              <span>{gl.eyebrow}</span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {gl.headerTitle}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{gl.headerSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <NavigationControlBar />
            <div
              role="tablist"
              aria-label={gl.headerTitle}
              className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0"
            >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'income'}
              onClick={() => handleSelectTab('income')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'income'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
              {gl.tabIncome}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'expense'}
              onClick={() => handleSelectTab('expense')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'expense'
                  ? 'bg-white text-rose-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              {gl.tabExpense}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'periods'}
              onClick={() => handleSelectTab('periods')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'periods'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarRange className="h-3.5 w-3.5 shrink-0" />
              {gl.tabPeriods}
            </button>
            </div>
          </div>
        </div>

        {activeSearchPrefill && activeTab !== 'periods' && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs text-blue-900">
            <div className="flex items-center gap-2 min-w-0">
              <Search className="h-3.5 w-3.5 shrink-0 text-blue-700" />
              <span className="truncate">{gl.searchFilterNotice(activeSearchPrefill)}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveSearchPrefill('');
                onClearSearchPrefill?.();
              }}
              className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <X className="h-3 w-3 shrink-0" />
              {gl.clearSearchFilterBtn}
            </button>
          </div>
        )}
      </section>

      {activeTab === 'income' && (
        <CompanyIncomeView
          embedded
          accounting={accounting}
          projects={projects}
          canManage={canManage}
          initialSearchQuery={activeSearchPrefill}
          searchSyncKey={searchSyncKey}
          onAddIncome={onAddIncome}
          onUpdateIncome={onUpdateIncome}
          onDeleteIncome={onDeleteIncome}
        />
      )}

      {activeTab === 'expense' && (
        <CompanyExpenseView
          embedded
          accounting={accounting}
          projects={projects}
          accountingSummary={accountingSummary}
          canManage={canManage}
          initialSearchQuery={activeSearchPrefill}
          searchSyncKey={searchSyncKey}
          apiFetch={apiFetch}
          onAddExpense={onAddExpense}
          onUpdateExpense={onUpdateExpense}
          onDeleteExpense={onDeleteExpense}
        />
      )}

      {activeTab === 'periods' && (
        <PeriodLedgerView
          embedded
          accounting={accounting}
          loanLedgerState={loanLedgerState}
        />
      )}
    </div>
  );
});
