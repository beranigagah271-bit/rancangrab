import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type {
  CompanyAccountingState,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  InitialCapitalEntry,
  LoanLedgerFacility,
  LoanLedgerSyncState,
  RabDatabaseState,
} from '../types/rab.ts';
import {
  type AccountingSummary,
  type ProjectReconciliationItem,
  computeAccountingSummary,
} from '../utils/accounting.ts';
import {
  type ComputedProjectSummary,
  type ProjectAlert,
  computePortfolioAlerts,
  computeProjectSummary,
  isApprovedRecord,
} from '../utils/calculations.ts';
import { useLanguage } from './LanguageContext.tsx';

export type SyncStatus = 'synced' | 'unsynced' | 'syncing';

export interface FinancialEcosystemValue {
  accountingState: CompanyAccountingState | null;
  loanLedgerState: LoanLedgerSyncState | null;
  loanLedgerSyncing: boolean;
  allModulesSyncing: boolean;

  // Single-source-of-truth derived financial & project state
  portfolioSummaries: ComputedProjectSummary[];
  projectSummaryById: Map<string, ComputedProjectSummary>;
  portfolioAlerts: ProjectAlert[];
  accountingSummary: AccountingSummary | null;
  reconciliationByProjectId: Map<string, ProjectReconciliationItem>;
  headerSyncStatus: SyncStatus;
  dualControlNotice: string | null;
  dualControlRevision: number;

  // State setters & loaders
  emitDualControlNotice: (msg: string | null) => void;
  clearDualControlNotice: () => void;
  bumpDualControlRevision: () => void;
  setAccountingState: (state: CompanyAccountingState | null) => void;
  setLoanLedgerState: (state: LoanLedgerSyncState | null) => void;
  loadAccounting: () => Promise<void>;
  loadLoanLedger: () => Promise<void>;

  // Centralized cross-module sync actions
  syncAllModules: () => Promise<void>;
  syncLoanLedger: (creds?: { email?: string; password?: string }) => Promise<void>;
  pushLoanLedgerJournal: (payload: {
    projectId?: string;
    date: string;
    description: string;
    amount: number;
    debitAccountCode: string;
    creditAccountCode: string;
    asDraft?: boolean;
  }) => Promise<{ voucherNo: string; status: string }>;
  disconnectLoanLedger: () => Promise<void>;
  addLoan: (payload: Omit<LoanLedgerFacility, 'id'>) => Promise<void>;
  updateLoan: (id: string, payload: Partial<Omit<LoanLedgerFacility, 'id'>>) => Promise<void>;
  deleteLoan: (id: string) => Promise<void>;

  // Centralized accounting CRUD actions
  updateCompanyName: (companyName: string) => Promise<void>;
  addCapital: (
    payload: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  updateCapital: (
    id: string,
    patch: Partial<Omit<InitialCapitalEntry, 'id' | 'createdAt'>>,
  ) => Promise<void>;
  deleteCapital: (id: string) => Promise<void>;
  addIncome: (
    payload: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  updateIncome: (
    id: string,
    patch: Partial<Omit<CompanyIncomeEntry, 'id' | 'createdAt'>>,
  ) => Promise<void>;
  deleteIncome: (id: string) => Promise<void>;
  addExpense: (
    payload: Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'> & {
      proofUpload?: { fileName: string; mimeType: string; base64Content: string };
    },
  ) => Promise<void>;
  updateExpense: (
    id: string,
    patch: Partial<Omit<CompanyExpenseEntry, 'id' | 'createdAt'>> & {
      proofUpload?: { fileName: string; mimeType: string; base64Content: string };
    },
  ) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
}

const FinancialEcosystemContext = createContext<FinancialEcosystemValue | null>(null);

interface FinancialEcosystemProviderProps {
  children: ReactNode;
  authenticated: boolean;
  dbState: RabDatabaseState | null;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onApplySyncedDbState: (nextDb: RabDatabaseState) => void;
}

export function FinancialEcosystemProvider({
  children,
  authenticated,
  dbState,
  apiFetch,
  onApplySyncedDbState,
}: FinancialEcosystemProviderProps) {
  const { t, language } = useLanguage();
  const [accountingState, setAccountingState] = useState<CompanyAccountingState | null>(null);
  const [loanLedgerState, setLoanLedgerState] = useState<LoanLedgerSyncState | null>(null);
  const [loanLedgerSyncing, setLoanLedgerSyncing] = useState(false);
  const [allModulesSyncing, setAllModulesSyncing] = useState(false);
  const [dualControlNotice, setDualControlNotice] = useState<string | null>(null);
  const [dualControlRevision, setDualControlRevision] = useState(0);

  const emitDualControlNotice = useCallback((msg: string | null) => {
    setDualControlNotice(msg);
  }, []);

  const clearDualControlNotice = useCallback(() => {
    setDualControlNotice(null);
  }, []);

  const bumpDualControlRevision = useCallback(() => {
    setDualControlRevision((prev) => prev + 1);
  }, []);

  const loadAccounting = useCallback(async () => {
    if (!authenticated) return;
    const res = await apiFetch('/api/accounting');
    if (res.ok) {
      const accData = (await res.json()) as CompanyAccountingState;
      setAccountingState(accData);
    }
  }, [authenticated, apiFetch]);

  const loadLoanLedger = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await apiFetch('/api/integrations/loan-ledger');
      if (res.ok) {
        const data = (await res.json()) as LoanLedgerSyncState;
        setLoanLedgerState(data);
      }
    } catch {
      // Ignore background sync failure on initial mount
    }
  }, [authenticated, apiFetch]);

  // Clear financial cache cleanly on logout
  useEffect(() => {
    if (!authenticated) {
      setAccountingState(null);
      setLoanLedgerState(null);
      setDualControlNotice(null);
      setDualControlRevision(0);
    }
  }, [authenticated]);

  const syncAllModules = useCallback(async () => {
    setAllModulesSyncing(true);
    try {
      const res = await apiFetch('/api/integrations/sync-all', { method: 'POST' });
      const body = (await res.json().catch(() => null)) as {
        dbState?: RabDatabaseState;
        accountingState?: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        error?: string;
      } | null;
      if (!res.ok || !body) {
        throw new Error(body?.error || t.contextErrors.syncFailed);
      }
      if (body.dbState) onApplySyncedDbState(body.dbState);
      if (body.accountingState) setAccountingState(body.accountingState);
      if (body.loanLedgerState) setLoanLedgerState(body.loanLedgerState);
    } finally {
      setAllModulesSyncing(false);
    }
  }, [apiFetch, onApplySyncedDbState, t.contextErrors]);

  const syncLoanLedger = useCallback(
    async (creds?: { email?: string; password?: string }) => {
      setLoanLedgerSyncing(true);
      try {
        const res = await apiFetch('/api/integrations/loan-ledger/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(creds || {}),
        });
        const body = (await res.json().catch(() => null)) as
          | LoanLedgerSyncState
          | { error?: string; state?: LoanLedgerSyncState }
          | null;
        if (!res.ok) {
          if (body && 'state' in body && body.state) {
            setLoanLedgerState(body.state);
          }
          throw new Error(
            (body && 'error' in body && body.error) || t.contextErrors.syncFailed,
          );
        }
        setLoanLedgerState(body as LoanLedgerSyncState);
      } finally {
        setLoanLedgerSyncing(false);
      }
    },
    [apiFetch, t.contextErrors],
  );

  const pushLoanLedgerJournal = useCallback(
    async (payload: {
      projectId?: string;
      date: string;
      description: string;
      amount: number;
      debitAccountCode: string;
      creditAccountCode: string;
      asDraft?: boolean;
    }): Promise<{ voucherNo: string; status: string }> => {
      setLoanLedgerSyncing(true);
      try {
        const res = await apiFetch('/api/integrations/loan-ledger/push-journal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = (await res.json().catch(() => null)) as {
          voucherNo?: string;
          status?: string;
          state?: LoanLedgerSyncState;
          error?: string;
        } | null;
        if (!res.ok || !body?.state || !body.voucherNo) {
          throw new Error(body?.error || t.contextErrors.postJournalFailed);
        }
        setLoanLedgerState(body.state);
        return { voucherNo: body.voucherNo, status: body.status || 'posted' };
      } finally {
        setLoanLedgerSyncing(false);
      }
    },
    [apiFetch, t.contextErrors],
  );

  const disconnectLoanLedger = useCallback(async () => {
    const res = await apiFetch('/api/integrations/loan-ledger/disconnect', {
      method: 'POST',
    });
    if (res.ok) {
      const data = (await res.json()) as LoanLedgerSyncState;
      setLoanLedgerState(data);
    }
  }, [apiFetch]);

  const addLoan = useCallback(
    async (payload: Omit<LoanLedgerFacility, 'id'>) => {
      const res = await apiFetch('/api/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        state?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.state) {
        throw new Error(body?.error || t.contextErrors.createLoanFailed);
      }
      setLoanLedgerState(body.state);
      if (body.pendingApproval) {
        emitDualControlNotice(body.message || t.contextErrors.dcLoanCreate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const updateLoan = useCallback(
    async (id: string, payload: Partial<Omit<LoanLedgerFacility, 'id'>>) => {
      const res = await apiFetch(`/api/loans/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        state?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.state) {
        throw new Error(body?.error || t.contextErrors.updateLoanFailed);
      }
      setLoanLedgerState(body.state);
      if (body.pendingApproval) {
        emitDualControlNotice(body.message || t.contextErrors.dcLoanUpdate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const deleteLoan = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/loans/${id}`, { method: 'DELETE' });
      const body = (await res.json().catch(() => null)) as {
        state?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.state) {
        throw new Error(body?.error || t.contextErrors.deleteLoanFailed);
      }
      setLoanLedgerState(body.state);
      if (body.pendingApproval) {
        emitDualControlNotice(body.message || t.contextErrors.dcLoanDelete);
        bumpDualControlRevision();
      } else {
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const updateCompanyName = useCallback(
    async (companyName: string) => {
      const res = await apiFetch('/api/accounting/company', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyName }),
      });
      if (!res.ok) throw new Error(t.contextErrors.updateCompanyFailed);
      const updated = (await res.json()) as CompanyAccountingState;
      setAccountingState(updated);
    },
    [apiFetch, t.contextErrors],
  );

  const addCapital = useCallback(
    async (payload: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
      const res = await apiFetch('/api/accounting/capitals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.addCapitalFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcCapitalCreate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const updateCapital = useCallback(
    async (id: string, patch: Partial<Omit<InitialCapitalEntry, 'id' | 'createdAt'>>) => {
      const res = await apiFetch(`/api/accounting/capitals/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.updateCapitalFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcCapitalUpdate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const deleteCapital = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/accounting/capitals/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.deleteCapitalFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcCapitalDelete);
        bumpDualControlRevision();
      } else {
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const addIncome = useCallback(
    async (payload: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
      const res = await apiFetch('/api/accounting/incomes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.addIncomeFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcIncomeCreate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const updateIncome = useCallback(
    async (id: string, patch: Partial<Omit<CompanyIncomeEntry, 'id' | 'createdAt'>>) => {
      const res = await apiFetch(`/api/accounting/incomes/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.updateIncomeFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcIncomeUpdate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const deleteIncome = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/accounting/incomes/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.deleteIncomeFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcIncomeDelete);
        bumpDualControlRevision();
      } else {
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const addExpense = useCallback(
    async (
      payload: Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'> & {
        proofUpload?: { fileName: string; mimeType: string; base64Content: string };
      },
    ) => {
      const res = await apiFetch('/api/accounting/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.addExpenseFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcExpenseCreate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const updateExpense = useCallback(
    async (
      id: string,
      patch: Partial<Omit<CompanyExpenseEntry, 'id' | 'createdAt'>> & {
        proofUpload?: { fileName: string; mimeType: string; base64Content: string };
      },
    ) => {
      const res = await apiFetch(`/api/accounting/expenses/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.updateExpenseFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcExpenseUpdate);
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const deleteExpense = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/accounting/expenses/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.deleteExpenseFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pendingApproval?: boolean;
        message?: string;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      if (data.pendingApproval) {
        emitDualControlNotice(data.message || t.contextErrors.dcExpenseDelete);
        bumpDualControlRevision();
      } else {
        bumpDualControlRevision();
      }
    },
    [apiFetch, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  // Centralized, single-pass derived selectors (only approved live projects contaminate portfolio/reports)
  const portfolioSummaries = useMemo<ComputedProjectSummary[]>(() => {
    if (!dbState) return [];
    return dbState.projects
      .filter(isApprovedRecord)
      .map((p) => computeProjectSummary(p, dbState.unitPrices, dbState.ahspRecipes, language));
  }, [dbState, language]);

  const projectSummaryById = useMemo(
    () => new Map(portfolioSummaries.map((s) => [s.project.id, s])),
    [portfolioSummaries],
  );

  const portfolioAlerts = useMemo<ProjectAlert[]>(
    () => computePortfolioAlerts(portfolioSummaries, new Date(), language),
    [portfolioSummaries, language],
  );

  const accountingSummary = useMemo<AccountingSummary | null>(() => {
    if (!accountingState) return null;
    return computeAccountingSummary(
      accountingState,
      dbState?.projects || [],
      dbState?.unitPrices || [],
      dbState?.ahspRecipes || [],
      loanLedgerState,
      portfolioSummaries,
      language,
    );
  }, [accountingState, dbState, loanLedgerState, portfolioSummaries, language]);

  const reconciliationByProjectId = useMemo(
    () =>
      new Map(
        (accountingSummary?.projectReconciliations || []).map((item) => [item.projectId, item]),
      ),
    [accountingSummary],
  );

  const headerSyncStatus = useMemo<SyncStatus>(() => {
    if (allModulesSyncing || loanLedgerSyncing) return 'syncing';
    if (!accountingSummary) return 'synced';
    return accountingSummary.allModulesSynced ? 'synced' : 'unsynced';
  }, [allModulesSyncing, loanLedgerSyncing, accountingSummary]);

  const value = useMemo<FinancialEcosystemValue>(
    () => ({
      accountingState,
      loanLedgerState,
      loanLedgerSyncing,
      allModulesSyncing,
      portfolioSummaries,
      projectSummaryById,
      portfolioAlerts,
      accountingSummary,
      reconciliationByProjectId,
      headerSyncStatus,
      dualControlNotice,
      dualControlRevision,
      emitDualControlNotice,
      clearDualControlNotice,
      bumpDualControlRevision,
      setAccountingState,
      setLoanLedgerState,
      loadAccounting,
      loadLoanLedger,
      syncAllModules,
      syncLoanLedger,
      pushLoanLedgerJournal,
      disconnectLoanLedger,
      addLoan,
      updateLoan,
      deleteLoan,
      updateCompanyName,
      addCapital,
      updateCapital,
      deleteCapital,
      addIncome,
      updateIncome,
      deleteIncome,
      addExpense,
      updateExpense,
      deleteExpense,
    }),
    [
      accountingState,
      loanLedgerState,
      loanLedgerSyncing,
      allModulesSyncing,
      portfolioSummaries,
      projectSummaryById,
      portfolioAlerts,
      accountingSummary,
      reconciliationByProjectId,
      headerSyncStatus,
      dualControlNotice,
      dualControlRevision,
      emitDualControlNotice,
      clearDualControlNotice,
      bumpDualControlRevision,
      loadAccounting,
      loadLoanLedger,
      syncAllModules,
      syncLoanLedger,
      pushLoanLedgerJournal,
      disconnectLoanLedger,
      addLoan,
      updateLoan,
      deleteLoan,
      updateCompanyName,
      addCapital,
      updateCapital,
      deleteCapital,
      addIncome,
      updateIncome,
      deleteIncome,
      addExpense,
      updateExpense,
      deleteExpense,
    ],
  );

  return (
    <FinancialEcosystemContext.Provider value={value}>
      {children}
    </FinancialEcosystemContext.Provider>
  );
}

export function useFinancialEcosystem(): FinancialEcosystemValue | null {
  return useContext(FinancialEcosystemContext);
}
