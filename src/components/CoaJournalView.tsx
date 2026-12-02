import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Eye,
  Layers,
  Pencil,
  PiggyBank,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  CoaCategory,
  CoaNormalBalance,
  CompanyAccountingState,
  CompanyCoaAccount,
  GeneralJournalEntry,
  GeneralJournalLine,
  GeneralJournalType,
  InitialCapitalEntry,
  JournalVatType,
  LoanLedgerSyncState,
  PphTaxType,
  RabProject,
  TaxDeductibility,
} from '../types/rab.ts';
import { type AccountingSummary, computeCoaLiveBalances } from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR } from '../utils/calculations.ts';
import {
  validateCompanyCoaAccountInput,
  validateGeneralJournalInput,
} from '../utils/validation.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { InitialCapitalView } from './InitialCapitalView.tsx';

type CoaJournalTab = 'coa' | 'equity' | 'journal';

interface CoaJournalViewProps {
  accounting: CompanyAccountingState;
  accountingSummary: AccountingSummary;
  projects: RabProject[];
  loanLedgerState?: LoanLedgerSyncState | null;
  canManage: boolean;
  initialTab?: CoaJournalTab;
  tabSyncKey?: number;
  initialJournalSearch?: string;
  journalSearchSyncKey?: number;
  onTabChange?: (tab: CoaJournalTab) => void;
  onAddCapital: (
    payload: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  onUpdateCapital: (
    id: string,
    patch: Partial<Omit<InitialCapitalEntry, 'id' | 'createdAt'>>,
  ) => Promise<void>;
  onDeleteCapital: (id: string) => Promise<void>;
  onAddCoaAccount: (
    payload: Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'>,
  ) => Promise<CompanyCoaAccount>;
  onUpdateCoaAccount: (
    id: string,
    patch: Partial<Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'>>,
  ) => Promise<CompanyCoaAccount>;
  onDeleteCoaAccount: (id: string) => Promise<void>;
  onAddJournalEntry: (
    payload: Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  ) => Promise<GeneralJournalEntry>;
  onUpdateJournalEntry: (
    id: string,
    patch: Partial<Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>>,
  ) => Promise<GeneralJournalEntry>;
  onDeleteJournalEntry: (id: string) => Promise<void>;
}

const COA_CATEGORIES: CoaCategory[] = [
  'asset',
  'liability',
  'equity',
  'revenue',
  'cogs',
  'expense',
];

const JOURNAL_TYPES: GeneralJournalType[] = [
  'non_cash',
  'payroll',
  'depreciation',
  'accrual',
  'tax',
  'reclassification',
  'adjustment',
];

const CATEGORY_BADGE_CLASS: Record<CoaCategory, string> = {
  asset: 'bg-blue-50 text-blue-700 border-blue-200',
  liability: 'bg-amber-50 text-amber-800 border-amber-200',
  equity: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  revenue: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cogs: 'bg-orange-50 text-orange-800 border-orange-200',
  expense: 'bg-rose-50 text-rose-700 border-rose-200',
};

interface EditableJournalLine {
  key: string;
  accountCode: string;
  memo: string;
  debit: number;
  credit: number;
}

export const CoaJournalView = memo(function CoaJournalView({
  accounting,
  accountingSummary,
  projects,
  loanLedgerState,
  canManage,
  initialTab = 'coa',
  tabSyncKey = 0,
  initialJournalSearch,
  journalSearchSyncKey = 0,
  onTabChange,
  onAddCapital,
  onUpdateCapital,
  onDeleteCapital,
  onAddCoaAccount,
  onUpdateCoaAccount,
  onDeleteCoaAccount,
  onAddJournalEntry,
  onUpdateJournalEntry,
  onDeleteJournalEntry,
}: CoaJournalViewProps) {
  const { t, language } = useLanguage();
  const nav = useOptionalNavigation();
  const cj = t.accountingExtra.coaJournal;
  const taxFormTxt = t.accountingExtra.taxForm;

  const [activeTab, setActiveTab] = useState<CoaJournalTab>(initialTab);
  const [capitalAddSeq, setCapitalAddSeq] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, tabSyncKey]);

  const handleSelectTab = (tab: CoaJournalTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  // COA filters
  const [coaCatFilter, setCoaCatFilter] = useState<'all' | CoaCategory>('all');
  const [coaSearch, setCoaSearch] = useState('');

  // Journal filters
  const [jTypeFilter, setJTypeFilter] = useState<'all' | GeneralJournalType>('all');
  const [jStatusFilter, setJStatusFilter] = useState<'all' | 'posted' | 'draft'>('all');
  const [jSearch, setJSearch] = useState(initialJournalSearch || '');

  useEffect(() => {
    if (journalSearchSyncKey > 0 && initialJournalSearch !== undefined) {
      setActiveTab('journal');
      setJSearch(initialJournalSearch);
    }
  }, [initialJournalSearch, journalSearchSyncKey]);

  // COA Modal state
  const [coaModalOpen, setCoaModalOpen] = useState(false);
  const [editingCoa, setEditingCoa] = useState<CompanyCoaAccount | null>(null);
  const [coaCode, setCoaCode] = useState('');
  const [coaName, setCoaName] = useState('');
  const [coaCategory, setCoaCategory] = useState<CoaCategory>('expense');
  const [coaSubGroup, setCoaSubGroup] = useState('');
  const [coaNormalBalance, setCoaNormalBalance] = useState<CoaNormalBalance>('debit');
  const [coaOpeningBalance, setCoaOpeningBalance] = useState(0);
  const [coaDescription, setCoaDescription] = useState('');
  const [coaIsActive, setCoaIsActive] = useState(true);
  const [coaSubmitting, setCoaSubmitting] = useState(false);
  const [coaModalError, setCoaModalError] = useState<string | null>(null);
  const [confirmDeleteCoaId, setConfirmDeleteCoaId] = useState<string | null>(null);

  // Journal Modal state
  const [jModalOpen, setJModalOpen] = useState(false);
  const [editingJournal, setEditingJournal] = useState<GeneralJournalEntry | null>(null);
  const [jNo, setJNo] = useState('');
  const [jDate, setJDate] = useState(new Date().toISOString().slice(0, 10));
  const [jType, setJType] = useState<GeneralJournalType>('non_cash');
  const [jStatus, setJStatus] = useState<'posted' | 'draft'>('posted');
  const [jProjectId, setJProjectId] = useState('');
  const [jRefNo, setJRefNo] = useState('');
  const [jDescription, setJDescription] = useState('');
  const [jVatType, setJVatType] = useState<JournalVatType>('none');
  const [jVatAmount, setJVatAmount] = useState(0);
  const [jPphType, setJPphType] = useState<PphTaxType>('none');
  const [jPphAmount, setJPphAmount] = useState(0);
  const [jDeductibility, setJDeductibility] = useState<TaxDeductibility>('deductible');
  const [jLines, setJLines] = useState<EditableJournalLine[]>([]);
  const [jSubmitting, setJSubmitting] = useState(false);
  const [jModalError, setJModalError] = useState<string | null>(null);
  const [confirmDeleteJId, setConfirmDeleteJId] = useState<string | null>(null);
  const [detailJournal, setDetailJournal] = useState<GeneralJournalEntry | null>(null);

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'journal_entry') {
      const found = (accounting.journalEntries || []).find((j) => j.id === detail.id) || null;
      if (found) {
        setActiveTab('journal');
      }
      setDetailJournal(found);
    } else if (!detail) {
      setDetailJournal(null);
    }
  }, [nav?.location.detail, accounting.journalEntries]);

  const openDetailJournalModal = (entry: GeneralJournalEntry) => {
    setDetailJournal(entry);
    nav?.openDetail({
      kind: 'journal_entry',
      id: entry.id,
      label: `${entry.journalNo} — ${entry.description}`,
    });
  };

  const closeDetailJournalModal = () => {
    setDetailJournal(null);
    if (nav?.location.detail?.kind === 'journal_entry') {
      nav.closeDetail();
    }
  };

  const coaLiveRows = useMemo(
    () => computeCoaLiveBalances(accounting, loanLedgerState),
    [accounting, loanLedgerState],
  );

  const activeCoaOptions = useMemo(
    () =>
      (accounting.chartOfAccounts || [])
        .filter((a) => a.isActive)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [accounting.chartOfAccounts],
  );

  const coaMapByCode = useMemo(
    () => new Map((accounting.chartOfAccounts || []).map((a) => [a.code, a])),
    [accounting.chartOfAccounts],
  );

  const journals = useMemo(
    () =>
      [...(accounting.journalEntries || [])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.journalNo.localeCompare(a.journalNo),
      ),
    [accounting.journalEntries],
  );

  const kpis = useMemo(() => {
    const totalAccounts = coaLiveRows.length;
    const activeAccounts = coaLiveRows.filter((a) => a.isActive).length;
    const posted = journals.filter((j) => j.status === 'posted');
    const drafts = journals.filter((j) => j.status === 'draft');
    const postedVolume = posted.reduce((s, j) => s + (Number(j.totalDebit) || 0), 0);
    return {
      totalAccounts,
      activeAccounts,
      postedCount: posted.length,
      draftCount: drafts.length,
      postedVolume,
    };
  }, [coaLiveRows, journals]);

  const filteredCoaRows = useMemo(() => {
    const q = coaSearch.trim().toLowerCase();
    return coaLiveRows.filter((acc) => {
      if (coaCatFilter !== 'all' && acc.category !== coaCatFilter) return false;
      if (!q) return true;
      return (
        acc.code.toLowerCase().includes(q) ||
        acc.name.toLowerCase().includes(q) ||
        acc.subGroup.toLowerCase().includes(q) ||
        (acc.description || '').toLowerCase().includes(q)
      );
    });
  }, [coaLiveRows, coaCatFilter, coaSearch]);

  const filteredJournals = useMemo(() => {
    const q = jSearch.trim().toLowerCase();
    return journals.filter((j) => {
      if (jTypeFilter !== 'all' && j.entryType !== jTypeFilter) return false;
      if (jStatusFilter !== 'all' && j.status !== jStatusFilter) return false;
      if (!q) return true;
      return (
        j.journalNo.toLowerCase().includes(q) ||
        j.description.toLowerCase().includes(q) ||
        (j.referenceNo || '').toLowerCase().includes(q) ||
        j.lines.some(
          (l) =>
            l.accountCode.toLowerCase().includes(q) ||
            l.accountName.toLowerCase().includes(q),
        )
      );
    });
  }, [journals, jTypeFilter, jStatusFilter, jSearch]);

  const jTotals = useMemo(() => {
    const totalDebit = jLines.reduce((s, l) => s + Math.max(0, Math.round(Number(l.debit) || 0)), 0);
    const totalCredit = jLines.reduce(
      (s, l) => s + Math.max(0, Math.round(Number(l.credit) || 0)),
      0,
    );
    return {
      totalDebit,
      totalCredit,
      diff: totalDebit - totalCredit,
      balanced: totalDebit > 0 && totalDebit === totalCredit,
    };
  }, [jLines]);

  const openAddCoaModal = () => {
    setEditingCoa(null);
    setCoaCode('6-1099');
    setCoaName('');
    setCoaCategory('expense');
    setCoaSubGroup(cj.categories.expense);
    setCoaNormalBalance('debit');
    setCoaOpeningBalance(0);
    setCoaDescription('');
    setCoaIsActive(true);
    setCoaModalError(null);
    setCoaModalOpen(true);
  };

  const openEditCoaModal = (acc: CompanyCoaAccount) => {
    setEditingCoa(acc);
    setCoaCode(acc.code);
    setCoaName(acc.name);
    setCoaCategory(acc.category);
    setCoaSubGroup(acc.subGroup);
    setCoaNormalBalance(acc.normalBalance);
    setCoaOpeningBalance(acc.openingBalance);
    setCoaDescription(acc.description || '');
    setCoaIsActive(acc.isActive);
    setCoaModalError(null);
    setCoaModalOpen(true);
  };

  const handleSaveCoa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    let payload: Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'>;
    try {
      payload = validateCompanyCoaAccountInput(
        {
          code: coaCode,
          name: coaName,
          category: coaCategory,
          subGroup: coaSubGroup,
          normalBalance: coaNormalBalance,
          openingBalance: coaOpeningBalance,
          description: coaDescription,
          isActive: coaIsActive,
        },
        language,
      );
    } catch (err) {
      setCoaModalError(err instanceof Error ? err.message : t.contextErrors.addCoaFailed);
      return;
    }

    setCoaSubmitting(true);
    setCoaModalError(null);
    try {
      if (editingCoa) {
        await onUpdateCoaAccount(editingCoa.id, payload);
      } else {
        await onAddCoaAccount(payload);
      }
      setCoaModalOpen(false);
      setFeedback({ type: 'success', text: cj.msgCoaSaved });
    } catch (err) {
      setCoaModalError(err instanceof Error ? err.message : t.contextErrors.updateCoaFailed);
    } finally {
      setCoaSubmitting(false);
    }
  };

  const handleDeleteCoa = async (acc: CompanyCoaAccount) => {
    if (!canManage) return;
    if (acc.isSystem) {
      setFeedback({ type: 'error', text: cj.errSystemProtected });
      setConfirmDeleteCoaId(null);
      return;
    }
    try {
      await onDeleteCoaAccount(acc.id);
      setConfirmDeleteCoaId(null);
      setFeedback({ type: 'success', text: cj.msgCoaDeleted });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.contextErrors.deleteCoaFailed,
      });
    }
  };

  const makeBlankLine = (defaultCode?: string): EditableJournalLine => ({
    key: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    accountCode: defaultCode || activeCoaOptions[0]?.code || '6-1002',
    memo: '',
    debit: 0,
    credit: 0,
  });

  const openAddJournalModal = () => {
    const today = new Date().toISOString().slice(0, 10);
    setEditingJournal(null);
    setJNo(`JU-${today.slice(0, 4)}-${String(journals.length + 1).padStart(4, '0')}`);
    setJDate(today);
    setJType('non_cash');
    setJStatus('posted');
    setJProjectId('');
    setJRefNo('');
    setJDescription('');
    setJVatType('none');
    setJVatAmount(0);
    setJPphType('none');
    setJPphAmount(0);
    setJDeductibility('deductible');
    setJLines([
      {
        key: 'l-1',
        accountCode: coaMapByCode.has('5-1004') ? '5-1004' : activeCoaOptions[0]?.code || '5-1004',
        memo: '',
        debit: 0,
        credit: 0,
      },
      {
        key: 'l-2',
        accountCode: coaMapByCode.has('1-2099') ? '1-2099' : activeCoaOptions[1]?.code || '1-2099',
        memo: '',
        debit: 0,
        credit: 0,
      },
    ]);
    setJModalError(null);
    setJModalOpen(true);
  };

  const openEditJournalModal = (entry: GeneralJournalEntry) => {
    setEditingJournal(entry);
    setJNo(entry.journalNo);
    setJDate(entry.date);
    setJType(entry.entryType);
    setJStatus(entry.status);
    setJProjectId(entry.projectId || '');
    setJRefNo(entry.referenceNo || '');
    setJDescription(entry.description);
    setJVatType(entry.vatType || 'none');
    setJVatAmount(entry.vatAmount || 0);
    setJPphType(entry.pphType || 'none');
    setJPphAmount(entry.pphAmount || 0);
    setJDeductibility(entry.taxDeductibility || 'deductible');
    setJLines(
      entry.lines.map((l, i) => ({
        key: l.id || `line-${i}`,
        accountCode: l.accountCode,
        memo: l.memo || '',
        debit: l.debit,
        credit: l.credit,
      })),
    );
    setJModalError(null);
    setJModalOpen(true);
  };

  const applyJournalPreset = (preset: 'depr' | 'accrual' | 'tax' | 'reclass') => {
    if (preset === 'depr') {
      setJType('depreciation');
      setJDescription(cj.presetDepreciation);
      setJVatType('none');
      setJVatAmount(0);
      setJPphType('none');
      setJPphAmount(0);
      setJDeductibility('deductible');
      setJLines([
        { key: 'p1', accountCode: '5-1004', memo: '', debit: 4500000, credit: 0 },
        { key: 'p2', accountCode: '1-2099', memo: '', debit: 0, credit: 4500000 },
      ]);
    } else if (preset === 'accrual') {
      setJType('accrual');
      setJDescription(cj.presetAccrual);
      setJVatType('none');
      setJVatAmount(0);
      setJPphType('none');
      setJPphAmount(0);
      setJDeductibility('deductible');
      setJLines([
        { key: 'p1', accountCode: '6-1002', memo: '', debit: 8500000, credit: 0 },
        { key: 'p2', accountCode: '2-1201', memo: '', debit: 0, credit: 8500000 },
      ]);
    } else if (preset === 'tax') {
      setJType('tax');
      setJDescription(cj.presetTaxProvision);
      setJVatType('none');
      setJVatAmount(0);
      setJPphType('pph_4_2');
      setJPphAmount(5300000);
      setJDeductibility('non_deductible');
      setJLines([
        { key: 'p1', accountCode: '7-1001', memo: '', debit: 5300000, credit: 0 },
        { key: 'p2', accountCode: '2-1102', memo: '', debit: 0, credit: 5300000 },
      ]);
    } else {
      setJType('reclassification');
      setJDescription(cj.presetReclassHpp);
      setJVatType('none');
      setJVatAmount(0);
      setJPphType('none');
      setJPphAmount(0);
      setJDeductibility('deductible');
      setJLines([
        { key: 'p1', accountCode: '5-1001', memo: '', debit: 12000000, credit: 0 },
        { key: 'p2', accountCode: '1-1401', memo: '', debit: 0, credit: 12000000 },
      ]);
    }
    setJModalError(null);
  };

  const handleAutoBalanceLastLine = () => {
    if (jLines.length < 2) return;
    const lastIdx = jLines.length - 1;
    const prevDebit = jLines
      .slice(0, lastIdx)
      .reduce((s, l) => s + Math.max(0, Math.round(Number(l.debit) || 0)), 0);
    const prevCredit = jLines
      .slice(0, lastIdx)
      .reduce((s, l) => s + Math.max(0, Math.round(Number(l.credit) || 0)), 0);
    const diff = prevDebit - prevCredit;
    if (diff === 0) return;
    setJLines((prev) =>
      prev.map((line, idx) => {
        if (idx !== lastIdx) return line;
        return diff > 0
          ? { ...line, debit: 0, credit: diff }
          : { ...line, debit: Math.abs(diff), credit: 0 };
      }),
    );
  };

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (jLines.length < 2) {
      setJModalError(cj.errMinTwoLines);
      return;
    }
    if (!jTotals.balanced) {
      setJModalError(cj.errBalancedRequired);
      return;
    }

    const builtLines: GeneralJournalLine[] = jLines.map((l, idx) => {
      const coa = coaMapByCode.get(l.accountCode);
      return {
        id: l.key.startsWith('gjl-') ? l.key : `gjl-${Date.now()}-${idx + 1}`,
        accountId: coa?.id || `coa-${l.accountCode}`,
        accountCode: l.accountCode,
        accountName: coa?.name || l.accountCode,
        memo: l.memo.trim() || undefined,
        debit: Math.max(0, Math.round(Number(l.debit) || 0)),
        credit: Math.max(0, Math.round(Number(l.credit) || 0)),
      };
    });

    let payload: Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>;
    try {
      payload = validateGeneralJournalInput(
        {
          journalNo: jNo,
          date: jDate,
          description: jDescription,
          referenceNo: jRefNo.trim() || undefined,
          projectId: jProjectId || undefined,
          entryType: jType,
          status: jStatus,
          vatType: jVatType,
          vatAmount: jVatType !== 'none' ? jVatAmount : 0,
          pphType: jPphType,
          pphAmount: jPphType !== 'none' ? jPphAmount : 0,
          taxDeductibility: jDeductibility,
          lines: builtLines,
        },
        language,
      );
    } catch (err) {
      setJModalError(err instanceof Error ? err.message : t.contextErrors.addGeneralJournalFailed);
      return;
    }

    setJSubmitting(true);
    setJModalError(null);
    try {
      if (editingJournal) {
        await onUpdateJournalEntry(editingJournal.id, payload);
      } else {
        await onAddJournalEntry(payload);
      }
      setJModalOpen(false);
      setFeedback({ type: 'success', text: cj.msgJournalSaved });
    } catch (err) {
      setJModalError(
        err instanceof Error ? err.message : t.contextErrors.updateGeneralJournalFailed,
      );
    } finally {
      setJSubmitting(false);
    }
  };

  const handleQuickPostJournal = async (entry: GeneralJournalEntry) => {
    if (!canManage || entry.status === 'posted') return;
    try {
      await onUpdateJournalEntry(entry.id, { status: 'posted' });
      setFeedback({ type: 'success', text: cj.msgJournalSaved });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.contextErrors.updateGeneralJournalFailed,
      });
    }
  };

  const handleDeleteJournal = async (id: string) => {
    if (!canManage) return;
    try {
      await onDeleteJournalEntry(id);
      setConfirmDeleteJId(null);
      setFeedback({ type: 'success', text: cj.msgJournalDeleted });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.contextErrors.deleteGeneralJournalFailed,
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & KPI Strip */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
              <Layers className="h-4 w-4" />
              <span>{cj.eyebrow}</span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {cj.headerTitle}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{cj.headerSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <NavigationControlBar />
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => handleSelectTab('coa')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'coa'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                {cj.tabCoa}
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('equity')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'equity'
                    ? 'bg-white text-indigo-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PiggyBank className="h-3.5 w-3.5" />
                {cj.tabEquity}
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('journal')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'journal'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                {cj.tabJournal}
              </button>
            </div>

            {canManage ? (
              activeTab === 'coa' ? (
                <button
                  type="button"
                  onClick={openAddCoaModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {cj.addCoaBtn}
                </button>
              ) : activeTab === 'equity' ? (
                <button
                  type="button"
                  onClick={() => setCapitalAddSeq((s) => s + 1)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {cj.addCapitalBtn}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openAddJournalModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {cj.addJournalBtn}
                </button>
              )
            ) : (
              <span className="text-[11px] font-medium text-slate-500">
                {t.common.readOnlyMode}
              </span>
            )}
          </div>
        </div>

        {/* 5 KPI Summary Cards */}
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-medium text-slate-600">{cj.kpiTotalAccounts}</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {kpis.totalAccounts}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-600">{cj.kpiActiveAccounts}</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
              {kpis.activeAccounts}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-600">{cj.kpiPostedJournals}</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-blue-700 tabular-nums">
              {kpis.postedCount}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-600">{cj.kpiDraftJournals}</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-amber-700 tabular-nums">
              {kpis.draftCount}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-blue-200 bg-blue-50/70 p-4">
            <div className="text-xs font-medium text-blue-900">{cj.kpiPostedVolume}</div>
            <div
              className="mt-1.5 font-mono text-lg font-semibold text-blue-950 tabular-nums whitespace-nowrap"
              title={formatIDR(kpis.postedVolume, language)}
            >
              {formatCompactIDR(kpis.postedVolume, language)}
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

      {/* TAB 1: CHART OF ACCOUNTS */}
      {activeTab === 'coa' && (
        <CollapsibleSection
          title={cj.tabCoa}
          defaultOpen={true}
          collapseInCompact={false}
          summaryText={`${filteredCoaRows.length} / ${coaLiveRows.length}`}
          bodyClassName="p-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={coaSearch}
                onChange={(e) => setCoaSearch(e.target.value)}
                placeholder={cj.searchCoaPlaceholder}
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCoaCatFilter('all')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                  coaCatFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {cj.allCategories}
              </button>
              {COA_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCoaCatFilter(cat)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                    coaCatFilter === cat
                      ? 'bg-blue-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cj.categories[cat]}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[540px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[1080px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[104px] px-4 py-3 whitespace-nowrap">{cj.colCode}</th>
                  <th className="min-w-[230px] px-3 py-3">{cj.colAccountName}</th>
                  <th className="min-w-[180px] px-3 py-3 whitespace-nowrap">
                    {cj.colCategoryGroup}
                  </th>
                  <th className="min-w-[115px] px-3 py-3 whitespace-nowrap">
                    {cj.colNormalBalance}
                  </th>
                  <th className="min-w-[136px] px-3 py-3 text-right whitespace-nowrap">
                    {cj.colOpeningBalance}
                  </th>
                  <th className="min-w-[144px] px-3 py-3 text-right whitespace-nowrap">
                    {cj.colLiveBalance}
                  </th>
                  <th className="min-w-[130px] px-3 py-3 whitespace-nowrap">{cj.colStatus}</th>
                  <th className="min-w-[104px] px-4 py-3 text-right whitespace-nowrap">
                    {cj.colActions}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCoaRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      {cj.emptyCoa}
                    </td>
                  </tr>
                ) : (
                  filteredCoaRows.map((acc) => (
                    <tr key={acc.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {acc.code}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                          <span>{acc.name}</span>
                          {(acc.code === '1-1001' || acc.code === '3-1001' || acc.code === '3-2001') &&
                            accounting.initialCapitals.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleSelectTab('equity')}
                                className="inline-flex items-center rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-800 hover:bg-indigo-100"
                              >
                                {cj.syncedFromInitialCapitalBadge}
                              </button>
                            )}
                        </div>
                        {acc.description && (
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                            {acc.description}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium ${CATEGORY_BADGE_CLASS[acc.category]}`}
                        >
                          {cj.categories[acc.category]}
                        </span>
                        <div className="mt-0.5 text-[11px] text-slate-500">{acc.subGroup}</div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-medium text-slate-700">
                          {acc.normalBalance === 'debit'
                            ? cj.normalBalanceDebit
                            : cj.normalBalanceCredit}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {formatIDR(acc.openingBalance, language)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          acc.liveBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatIDR(acc.liveBalance, language)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              acc.isActive
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {acc.isActive ? cj.activeBadge : cj.inactiveBadge}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              acc.isSystem
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {acc.isSystem ? cj.systemAccountBadge : cj.customAccountBadge}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {!canManage ? (
                          <span className="text-[11px] text-slate-400">{t.common.readOnly}</span>
                        ) : confirmDeleteCoaId === acc.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDeleteCoa(acc)}
                              className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                            >
                              {t.common.delete}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCoaId(null)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditCoaModal(acc)}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                              title={t.common.edit}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {!acc.isSystem && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCoaId(acc.id)}
                                className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                title={t.common.delete}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CollapsibleSection>
      )}

      {/* TAB 2: INITIAL CAPITAL & OPENING EQUITY */}
      {activeTab === 'equity' && (
        <InitialCapitalView
          embedded
          externalAddSeq={capitalAddSeq}
          accounting={accounting}
          accountingSummary={accountingSummary}
          canManage={canManage}
          onAddCapital={onAddCapital}
          onUpdateCapital={onUpdateCapital}
          onDeleteCapital={onDeleteCapital}
        />
      )}

      {/* TAB 3: GENERAL JOURNAL */}
      {activeTab === 'journal' && (
        <CollapsibleSection
          title={cj.tabJournal}
          defaultOpen={true}
          collapseInCompact={false}
          summaryText={`${filteredJournals.length} / ${journals.length}`}
          bodyClassName="p-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={jSearch}
                onChange={(e) => setJSearch(e.target.value)}
                placeholder={cj.searchJournalPlaceholder}
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={jTypeFilter}
                onChange={(e) => setJTypeFilter(e.target.value as 'all' | GeneralJournalType)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">{cj.filterTypeAll}</option>
                {JOURNAL_TYPES.map((jt) => (
                  <option key={jt} value={jt}>
                    {cj.entryTypes[jt]}
                  </option>
                ))}
              </select>

              <select
                value={jStatusFilter}
                onChange={(e) => setJStatusFilter(e.target.value as 'all' | 'posted' | 'draft')}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">{cj.filterStatusAll}</option>
                <option value="posted">{cj.statusPosted}</option>
                <option value="draft">{cj.statusDraft}</option>
              </select>
            </div>
          </div>

          <div className="max-h-[560px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[1160px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[110px] px-4 py-3 whitespace-nowrap">{cj.fieldJournalDate}</th>
                  <th className="min-w-[138px] px-3 py-3 whitespace-nowrap">{cj.fieldJournalNo}</th>
                  <th className="min-w-[140px] px-3 py-3 whitespace-nowrap">{cj.fieldEntryType}</th>
                  <th className="min-w-[290px] px-3 py-3">{cj.fieldJournalDesc}</th>
                  <th className="min-w-[138px] px-3 py-3 text-right whitespace-nowrap">
                    {cj.totalDebitLabel}
                  </th>
                  <th className="min-w-[138px] px-3 py-3 text-right whitespace-nowrap">
                    {cj.totalCreditLabel}
                  </th>
                  <th className="min-w-[100px] px-3 py-3 whitespace-nowrap">{cj.colStatus}</th>
                  <th className="min-w-[126px] px-4 py-3 text-right whitespace-nowrap">
                    {cj.colActions}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJournals.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      {cj.emptyJournals}
                    </td>
                  </tr>
                ) : (
                  filteredJournals.map((entry) => {
                    const linkedProj = entry.projectId
                      ? projects.find((p) => p.id === entry.projectId)
                      : undefined;
                    return (
                      <tr key={entry.id} className="align-top hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {entry.date}
                        </td>
                        <td className="px-3 py-3 font-mono font-semibold text-blue-800 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openDetailJournalModal(entry)}
                            title={cj.viewJournalTitle}
                            className="text-left hover:text-blue-950 hover:underline"
                          >
                            {entry.journalNo}
                          </button>
                          {entry.referenceNo && (
                            <div className="mt-0.5 text-[10px] font-normal text-slate-500">
                              {entry.referenceNo}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {cj.entryTypes[entry.entryType]}
                          </span>
                          {linkedProj && (
                            <div className="mt-1 font-mono text-[10px] text-blue-700">
                              {linkedProj.code}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-medium text-slate-900">{entry.description}</div>
                          <div className="mt-1.5 space-y-1 rounded border border-slate-100 bg-slate-50/80 p-2">
                            {entry.lines.map((line) => (
                              <div
                                key={line.id}
                                className="flex items-center justify-between gap-2 text-[11px]"
                              >
                                <span
                                  className={`truncate ${line.credit > 0 ? 'pl-3 text-slate-600' : 'font-medium text-slate-800'}`}
                                >
                                  <span className="font-mono text-slate-500">
                                    {line.accountCode}
                                  </span>{' '}
                                  {line.accountName}
                                </span>
                                <span className="shrink-0 font-mono tabular-nums text-slate-700">
                                  {line.debit > 0
                                    ? `D ${formatIDR(line.debit, language)}`
                                    : `K ${formatIDR(line.credit, language)}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatIDR(entry.totalDebit, language)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatIDR(entry.totalCredit, language)}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                              entry.status === 'posted'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {entry.status === 'posted' ? cj.statusPosted : cj.statusDraft}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {canManage && confirmDeleteJId === entry.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeleteJournal(entry.id)}
                                className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                              >
                                {t.common.delete}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteJId(null)}
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                              >
                                {t.common.cancel}
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openDetailJournalModal(entry)}
                                className="rounded p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                                title={cj.viewJournalTitle}
                                aria-label={cj.viewJournalTitle}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              {canManage && entry.status === 'draft' && (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickPostJournal(entry)}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800"
                                  title={cj.postNowBtn}
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  {cj.postNowBtn}
                                </button>
                              )}
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditJournalModal(entry)}
                                    className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                                    title={t.common.edit}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteJId(entry.id)}
                                    className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                    title={t.common.delete}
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
            </table>
          </div>
        </CollapsibleSection>
      )}

      {/* COA ADD / EDIT MODAL */}
      {coaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingCoa ? cj.editCoaTitle : cj.addCoaTitle}
              </h2>
              <button
                type="button"
                onClick={() => setCoaModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveCoa}
              className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs"
            >
              {coaModalError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                  {coaModalError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">{cj.fieldCode}</label>
                  <input
                    type="text"
                    value={coaCode}
                    disabled={Boolean(editingCoa?.isSystem)}
                    onChange={(e) => setCoaCode(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldCategory}
                  </label>
                  <select
                    value={coaCategory}
                    disabled={Boolean(editingCoa?.isSystem)}
                    onChange={(e) => {
                      const next = e.target.value as CoaCategory;
                      setCoaCategory(next);
                      setCoaNormalBalance(
                        next === 'asset' || next === 'cogs' || next === 'expense'
                          ? 'debit'
                          : 'credit',
                      );
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 disabled:bg-slate-100"
                  >
                    {COA_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {cj.categories[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-700">{cj.fieldName}</label>
                <input
                  type="text"
                  value={coaName}
                  onChange={(e) => setCoaName(e.target.value)}
                  required
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldSubGroup}
                  </label>
                  <input
                    type="text"
                    value={coaSubGroup}
                    onChange={(e) => setCoaSubGroup(e.target.value)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldNormalBalance}
                  </label>
                  <select
                    value={coaNormalBalance}
                    onChange={(e) => setCoaNormalBalance(e.target.value as CoaNormalBalance)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900"
                  >
                    <option value="debit">{cj.normalBalanceDebit}</option>
                    <option value="credit">{cj.normalBalanceCredit}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldOpeningBalance}
                  </label>
                  <input
                    type="number"
                    step={1000}
                    value={coaOpeningBalance}
                    onChange={(e) => setCoaOpeningBalance(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-700">
                  {cj.fieldDescription}
                </label>
                <input
                  type="text"
                  value={coaDescription}
                  onChange={(e) => setCoaDescription(e.target.value)}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900"
                />
              </div>

              {(coaCode.trim() === '1-1001' ||
                coaCode.trim() === '3-1001' ||
                coaCode.trim() === '3-2001') &&
                accounting.initialCapitals.length > 0 && (
                  <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span className="leading-relaxed">
                      {cj.openingBalanceDoubleEntryWarning(
                        accounting.initialCapitals.length,
                        formatIDR(accountingSummary.totalInitialCapital, language),
                      )}
                    </span>
                  </div>
                )}

              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={coaIsActive}
                  onChange={(e) => setCoaIsActive(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                {cj.fieldIsActive}
              </label>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setCoaModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={coaSubmitting}
                  className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {coaSubmitting ? t.common.saving : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GENERAL JOURNAL ADD / EDIT MODAL */}
      {jModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingJournal ? cj.editJournalTitle : cj.addJournalTitle}
              </h2>
              <button
                type="button"
                onClick={() => setJModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveJournal}
              className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs"
            >
              {jModalError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">
                  {jModalError}
                </div>
              )}

              {/* Quick Non-Cash Presets */}
              {!editingJournal && (
                <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-blue-800">
                    <Sparkles className="h-3.5 w-3.5" />
                    {cj.presetTitle}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyJournalPreset('depr')}
                      className="rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-50"
                    >
                      {cj.presetDepreciation}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyJournalPreset('accrual')}
                      className="rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-50"
                    >
                      {cj.presetAccrual}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyJournalPreset('tax')}
                      className="rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-50"
                    >
                      {cj.presetTaxProvision}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyJournalPreset('reclass')}
                      className="rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-800 hover:bg-blue-50"
                    >
                      {cj.presetReclassHpp}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldJournalNo}
                  </label>
                  <input
                    type="text"
                    value={jNo}
                    onChange={(e) => setJNo(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldJournalDate}
                  </label>
                  <input
                    type="date"
                    value={jDate}
                    onChange={(e) => setJDate(e.target.value)}
                    required
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldEntryType}
                  </label>
                  <select
                    value={jType}
                    onChange={(e) => setJType(e.target.value as GeneralJournalType)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900"
                  >
                    {JOURNAL_TYPES.map((jt) => (
                      <option key={jt} value={jt}>
                        {cj.entryTypes[jt]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldStatus}
                  </label>
                  <select
                    value={jStatus}
                    onChange={(e) => setJStatus(e.target.value as 'posted' | 'draft')}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900"
                  >
                    <option value="posted">{cj.statusPosted}</option>
                    <option value="draft">{cj.statusDraft}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldProjectOptional}
                  </label>
                  <select
                    value={jProjectId}
                    onChange={(e) => setJProjectId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900"
                  >
                    <option value="">{cj.noProjectOpt}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {cj.fieldReferenceNo}
                  </label>
                  <input
                    type="text"
                    value={jRefNo}
                    onChange={(e) => setJRefNo(e.target.value)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-700">
                  {cj.fieldJournalDesc}
                </label>
                <input
                  type="text"
                  value={jDescription}
                  onChange={(e) => setJDescription(e.target.value)}
                  required
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900"
                />
              </div>

              {/* Double-Entry Lines */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">{cj.linesTitle}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAutoBalanceLastLine}
                      className="rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50"
                    >
                      {cj.autoBalanceBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setJLines((prev) => [...prev, makeBlankLine()])}
                      className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                    >
                      <Plus className="h-3 w-3" />
                      {cj.addLineBtn}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto scroll-thin">
                  <table className="w-full min-w-[660px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                        <th className="min-w-[230px] pb-2 pr-2">{cj.colLineAccount}</th>
                        <th className="min-w-[150px] pb-2 pr-2">{cj.colLineMemo}</th>
                        <th className="min-w-[125px] pb-2 pr-2 text-right">{cj.colLineDebit}</th>
                        <th className="min-w-[125px] pb-2 pr-2 text-right">{cj.colLineCredit}</th>
                        <th className="w-8 pb-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {jLines.map((line, idx) => (
                        <tr key={line.key}>
                          <td className="py-2 pr-2">
                            <select
                              value={line.accountCode}
                              onChange={(e) =>
                                setJLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, accountCode: e.target.value } : row,
                                  ),
                                )
                              }
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-slate-900"
                            >
                              {activeCoaOptions.map((acc) => (
                                <option key={acc.id} value={acc.code}>
                                  {acc.code} — {acc.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 pr-2">
                            <input
                              type="text"
                              value={line.memo}
                              onChange={(e) =>
                                setJLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, memo: e.target.value } : row,
                                  ),
                                )
                              }
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-slate-900"
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              value={line.debit}
                              onChange={(e) => {
                                const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                                setJLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, debit: val, credit: val > 0 ? 0 : row.credit }
                                      : row,
                                  ),
                                );
                              }}
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-slate-900"
                            />
                          </td>
                          <td className="py-2 pr-2">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              value={line.credit}
                              onChange={(e) => {
                                const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                                setJLines((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, credit: val, debit: val > 0 ? 0 : row.debit }
                                      : row,
                                  ),
                                );
                              }}
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-slate-900"
                            />
                          </td>
                          <td className="py-2 text-right">
                            {jLines.length > 2 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setJLines((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                  <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
                    <span>
                      {cj.totalDebitLabel}:{' '}
                      <strong className="text-slate-900">
                        {formatIDR(jTotals.totalDebit, language)}
                      </strong>
                    </span>
                    <span>
                      {cj.totalCreditLabel}:{' '}
                      <strong className="text-slate-900">
                        {formatIDR(jTotals.totalCredit, language)}
                      </strong>
                    </span>
                  </div>
                  <span
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                      jTotals.balanced
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-rose-50 text-rose-700'
                    }`}
                  >
                    {jTotals.balanced
                      ? cj.balancedBadge
                      : cj.unbalancedBadge(formatIDR(Math.abs(jTotals.diff), language))}
                  </span>
                </div>
              </div>

              {/* Optional Tax Tag on Journal */}
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="font-semibold text-slate-800">{cj.taxTagSectionTitle}</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {cj.fieldVatType}
                    </label>
                    <select
                      value={jVatType}
                      onChange={(e) => setJVatType(e.target.value as JournalVatType)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900"
                    >
                      <option value="none">{cj.vatTypes.none}</option>
                      <option value="vat_in">{cj.vatTypes.vat_in}</option>
                      <option value="vat_out">{cj.vatTypes.vat_out}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {cj.fieldVatAmount}
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={jVatType === 'none'}
                      value={jVatType !== 'none' ? jVatAmount : 0}
                      onChange={(e) => setJVatAmount(Number(e.target.value) || 0)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {cj.fieldPphType}
                    </label>
                    <select
                      value={jPphType}
                      onChange={(e) => setJPphType(e.target.value as PphTaxType)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900"
                    >
                      <option value="none">{taxFormTxt.pphTypes.none}</option>
                      <option value="pph_4_2">{taxFormTxt.pphTypes.pph_4_2}</option>
                      <option value="pph_21">{taxFormTxt.pphTypes.pph_21}</option>
                      <option value="pph_23">{taxFormTxt.pphTypes.pph_23}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {cj.fieldPphAmount}
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={jPphType === 'none'}
                      value={jPphType !== 'none' ? jPphAmount : 0}
                      onChange={(e) => setJPphAmount(Number(e.target.value) || 0)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {taxFormTxt.deductibilityLabel}
                    </label>
                    <select
                      value={jDeductibility}
                      onChange={(e) => setJDeductibility(e.target.value as TaxDeductibility)}
                      className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-slate-900"
                    >
                      <option value="deductible">{taxFormTxt.deductibleOpt}</option>
                      <option value="non_deductible">{taxFormTxt.nonDeductibleOpt}</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setJModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={jSubmitting || !jTotals.balanced}
                  className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {jSubmitting ? t.common.saving : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read-only Detail Jurnal Akuntansi Modal */}
      {detailJournal && (() => {
        const linkedProj = detailJournal.projectId
          ? projects.find((p) => p.id === detailJournal.projectId)
          : undefined;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={cj.detailJournalTitle}
            onClick={(e) => {
              if (e.target === e.currentTarget) closeDetailJournalModal();
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          >
            <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold text-blue-800">
                    <span>{detailJournal.journalNo}</span>
                    <span aria-hidden="true">·</span>
                    <span>{detailJournal.date}</span>
                    <span
                      className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold ${
                        detailJournal.status === 'posted'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {detailJournal.status === 'posted' ? cj.statusPosted : cj.statusDraft}
                    </span>
                  </div>
                  <h2 className="mt-1 truncate text-base font-semibold text-slate-900">
                    {cj.detailJournalTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {cj.entryTypes[detailJournal.entryType]}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <NavigationControlBar compact onBackOverride={closeDetailJournalModal} />
                  <button
                    type="button"
                    onClick={closeDetailJournalModal}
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
                    <div className="text-[11px] text-slate-500">{cj.detailRefLabel}</div>
                    <div className="mt-0.5 font-mono font-medium text-slate-900">
                      {detailJournal.referenceNo || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{cj.detailProjectLabel}</div>
                    <div className="mt-0.5 font-mono font-medium text-blue-700">
                      {linkedProj ? `${linkedProj.code} — ${linkedProj.name}` : cj.noProjectOpt}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{cj.detailCreatedByLabel}</div>
                    <div className="mt-0.5 font-medium text-slate-900">
                      {detailJournal.createdBy || '-'}
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <div className="text-[11px] text-slate-500">{cj.fieldJournalDesc}</div>
                    <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-slate-800">
                      {detailJournal.description}
                    </p>
                  </div>
                </div>

                {/* Double-Entry Lines Table */}
                <div className="overflow-x-auto scroll-thin rounded-md border border-slate-200">
                  <table className="w-full min-w-[580px] border-collapse text-left text-xs text-slate-700">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="px-3 py-2.5">{cj.colLineAccount}</th>
                        <th className="px-3 py-2.5">{cj.colLineMemo}</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {cj.colLineDebit}
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {cj.colLineCredit}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailJournal.lines.map((line) => (
                        <tr key={line.id}>
                          <td className="px-3 py-2.5">
                            <span className="font-mono font-semibold text-slate-800">
                              {line.accountCode}
                            </span>{' '}
                            <span className="text-slate-900">{line.accountName}</span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">{line.memo || '-'}</td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {line.debit > 0 ? formatIDR(line.debit, language) : '-'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {line.credit > 0 ? formatIDR(line.credit, language) : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                        <td colSpan={2} className="px-3 py-2.5 text-right">
                          {cj.totalDebitLabel} / {cj.totalCreditLabel}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatIDR(detailJournal.totalDebit, language)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatIDR(detailJournal.totalCredit, language)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Tax Attributes */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    {cj.detailTaxMetaTitle}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <div className="text-[11px] text-slate-500">{cj.fieldVatType}</div>
                      <div className="mt-0.5 font-medium text-slate-900">
                        {cj.vatTypes[detailJournal.vatType || 'none']}
                        {(detailJournal.vatAmount || 0) > 0
                          ? ` (${formatIDR(detailJournal.vatAmount || 0, language)})`
                          : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{cj.fieldPphType}</div>
                      <div className="mt-0.5 font-medium text-slate-900">
                        {taxFormTxt.pphTypes[detailJournal.pphType || 'none']}
                        {(detailJournal.pphAmount || 0) > 0
                          ? ` (${formatIDR(detailJournal.pphAmount || 0, language)})`
                          : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">{taxFormTxt.deductibilityLabel}</div>
                      <div className="mt-0.5 font-medium text-slate-900">
                        {(detailJournal.taxDeductibility || 'deductible') === 'deductible'
                          ? taxFormTxt.deductibleOpt
                          : taxFormTxt.nonDeductibleOpt}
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
