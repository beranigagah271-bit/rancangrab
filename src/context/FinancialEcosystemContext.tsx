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
  CompanyCoaAccount,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  EmploymentStatus,
  GeneralJournalEntry,
  HrCvAttachment,
  HrEmployee,
  HrJobDescription,
  HrPayrollItem,
  HrPayrollRun,
  HrSalaryStructure,
  InitialCapitalEntry,
  LoanLedgerFacility,
  LoanLedgerSyncState,
  PipelineAttachment,
  PipelineDeal,
  PipelineStage,
  PphTaxType,
  RabDatabaseState,
  RabProject,
  TaxDeductibility,
  VendorProfile,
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
import { isSupabaseConfigured, supabase } from '../../supabaseClient.ts';
import {
  isLikelyNetworkError,
  loadCachedAccountingState,
  loadCachedHrEmployees,
  saveCachedAccountingState,
  saveCachedHrEmployees,
} from '../utils/offlineStore.ts';
import { useLanguage } from './LanguageContext.tsx';

export type SyncStatus = 'synced' | 'unsynced' | 'syncing';

export type SupabaseRealtimeState = 'idle' | 'connecting' | 'subscribed' | 'error';

export interface SupabaseSyncStatus {
  configured: boolean;
  urlHost: string | null;
  tableReady: boolean;
  pendingWriteCount: number;
  lastHydratedAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  trackedStores: string[];
  syncedStoreKeys: string[];
}

export interface HrCoaPreview {
  debitOffice: { code: string; name: string };
  debitProject: { code: string; name: string };
  creditCash: { code: string; name: string };
  creditTax: { code: string; name: string };
  creditAccrued: { code: string; name: string };
}

export interface HrEmployeePayload {
  employeeCode?: string;
  fullName: string;
  nik: string;
  position: string;
  department: string;
  employmentStatus: EmploymentStatus;
  joinDate: string;
  contractEndDate?: string;
  email?: string;
  phone?: string;
  isActive: boolean;
  assignedProjectIds: string[];
  jobDescription: HrJobDescription;
  salary?: HrSalaryStructure;
}

export interface HrPayrollRunPayload {
  payrollNo?: string;
  periodKey: string;
  periodLabel?: string;
  payDate: string;
  notes?: string;
  coaDebitOfficeAccountCode?: string;
  coaDebitProjectAccountCode?: string;
  coaCreditCashAccountCode?: string;
  coaCreditTaxAccountCode?: string;
  coaCreditAccruedAccountCode?: string;
  items: HrPayrollItem[];
}

export interface FinancialEcosystemValue {
  accountingState: CompanyAccountingState | null;
  loanLedgerState: LoanLedgerSyncState | null;
  pipelineDeals: PipelineDeal[];
  pipelineNextCode: string;
  hrEmployees: HrEmployee[];
  hrNextEmployeeCode: string;
  hrPayrollRuns: HrPayrollRun[];
  hrCoaPreview: HrCoaPreview | null;
  hrCanManage: boolean;
  hrCanViewSalary: boolean;
  hrLoading: boolean;
  loanLedgerSyncing: boolean;
  allModulesSyncing: boolean;

  // Single-source-of-truth derived financial & project state
  portfolioSummaries: ComputedProjectSummary[];
  projectSummaryById: Map<string, ComputedProjectSummary>;
  portfolioAlerts: ProjectAlert[];
  accountingSummary: AccountingSummary | null;
  reconciliationByProjectId: Map<string, ProjectReconciliationItem>;
  headerSyncStatus: SyncStatus;
  supabaseStatus: SupabaseSyncStatus | null;
  supabaseRealtimeStatus: SupabaseRealtimeState;
  browserOnline: boolean;
  serverReachable: boolean;
  supabaseSyncing: boolean;
  dualControlNotice: string | null;
  dualControlRevision: number;

  // State setters & loaders
  emitDualControlNotice: (msg: string | null) => void;
  clearDualControlNotice: () => void;
  bumpDualControlRevision: () => void;
  setAccountingState: (state: CompanyAccountingState | null) => void;
  setLoanLedgerState: (state: LoanLedgerSyncState | null) => void;
  setPipelineDeals: React.Dispatch<React.SetStateAction<PipelineDeal[]>>;
  upsertPipelineDeal: (deal: PipelineDeal) => void;
  loadAccounting: () => Promise<void>;
  loadLoanLedger: () => Promise<void>;
  loadPipeline: () => Promise<void>;
  loadHrPersonnel: () => Promise<void>;
  loadSupabaseStatus: () => Promise<void>;
  syncSupabaseNow: () => Promise<SupabaseSyncStatus | null>;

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

  // Full accounting (COA & General Journal) + Tax tagging
  addCoaAccount: (
    payload: Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'>,
  ) => Promise<CompanyCoaAccount>;
  updateCoaAccount: (
    id: string,
    patch: Partial<Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'>>,
  ) => Promise<CompanyCoaAccount>;
  deleteCoaAccount: (id: string) => Promise<void>;
  addJournalEntry: (
    payload: Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  ) => Promise<GeneralJournalEntry>;
  updateJournalEntry: (
    id: string,
    patch: Partial<Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>>,
  ) => Promise<GeneralJournalEntry>;
  deleteJournalEntry: (id: string) => Promise<void>;
  updateTransactionTaxTag: (payload: {
    sourceType: 'income' | 'expense';
    id: string;
    vatEnabled: boolean;
    vatRate: number;
    pphType: PphTaxType;
    pphRate: number;
    taxDeductibility?: TaxDeductibility;
    taxInvoiceNo?: string;
  }) => Promise<void>;

  // Vendor / Subcontractor Directory CRUD
  addVendor: (
    payload: Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<VendorProfile>;
  updateVendor: (
    id: string,
    patch: Partial<Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'>>,
  ) => Promise<VendorProfile>;
  deleteVendor: (id: string) => Promise<void>;

  // Sales & Tender Pipeline CRUD & Dual Control Won conversion
  createPipelineDeal: (payload: {
    prospectCode?: string;
    clientName: string;
    projectName: string;
    sector: RabProject['sector'];
    location?: string;
    estimatedValue: number;
    winProbability: number;
    targetClosingDate: string;
    picName: string;
    stage: Exclude<PipelineStage, 'won'>;
    lostReason?: string;
    notes?: string;
    torUpload?: { fileName: string; mimeType: string; base64Content: string; notes?: string };
  }) => Promise<PipelineDeal>;
  updatePipelineDeal: (
    id: string,
    patch: Partial<PipelineDeal> & {
      historyNote?: string;
      torUpload?: { fileName: string; mimeType: string; base64Content: string; notes?: string };
    },
  ) => Promise<PipelineDeal>;
  deletePipelineDeal: (id: string) => Promise<void>;
  uploadPipelineAttachment: (
    id: string,
    upload: { fileName: string; mimeType: string; base64Content: string; notes?: string },
  ) => Promise<{ deal: PipelineDeal; attachment: PipelineAttachment }>;
  createPipelineRabDraft: (id: string) => Promise<{ deal: PipelineDeal; project: RabProject }>;
  convertPipelineWon: (
    id: string,
    payload: {
      spkUpload: { fileName: string; mimeType: string; base64Content: string };
      contractStartDate?: string;
      contractEndDate?: string;
      conversionNote?: string;
    },
  ) => Promise<{ deal: PipelineDeal; message: string }>;

  // Personnel & Payroll Hub CRUD & COA Posting
  createHrEmployee: (payload: HrEmployeePayload) => Promise<HrEmployee>;
  updateHrEmployee: (id: string, payload: HrEmployeePayload) => Promise<HrEmployee>;
  deleteHrEmployee: (id: string) => Promise<void>;
  uploadHrEmployeeCv: (
    id: string,
    upload: { fileName: string; mimeType: string; base64Content: string },
  ) => Promise<{ employee: HrEmployee; cvAttachment: HrCvAttachment }>;
  deleteHrEmployeeCv: (id: string) => Promise<HrEmployee>;
  createHrPayrollRun: (payload: HrPayrollRunPayload) => Promise<HrPayrollRun>;
  updateHrPayrollRun: (id: string, payload: HrPayrollRunPayload) => Promise<HrPayrollRun>;
  deleteHrPayrollRun: (id: string) => Promise<void>;
  postHrPayrollToCoa: (
    id: string,
    refreshAccountingAfter?: boolean,
  ) => Promise<{ payrollRun: HrPayrollRun; journalEntry: GeneralJournalEntry }>;
}

const FinancialEcosystemContext = createContext<FinancialEcosystemValue | null>(null);

interface FinancialEcosystemProviderProps {
  children: ReactNode;
  authenticated: boolean;
  userId?: string;
  dbState: RabDatabaseState | null;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onApplySyncedDbState: (nextDb: RabDatabaseState) => void;
  onReloadDbState?: () => Promise<void>;
}

export function FinancialEcosystemProvider({
  children,
  authenticated,
  userId = '',
  dbState,
  apiFetch,
  onApplySyncedDbState,
  onReloadDbState,
}: FinancialEcosystemProviderProps) {
  const { t, language } = useLanguage();
  const [accountingState, setAccountingState] = useState<CompanyAccountingState | null>(null);
  const [loanLedgerState, setLoanLedgerState] = useState<LoanLedgerSyncState | null>(null);
  const [pipelineDeals, setPipelineDeals] = useState<PipelineDeal[]>([]);
  const [pipelineNextCode, setPipelineNextCode] = useState<string>('');
  const [hrEmployees, setHrEmployees] = useState<HrEmployee[]>([]);
  const [hrNextEmployeeCode, setHrNextEmployeeCode] = useState<string>('');
  const [hrPayrollRuns, setHrPayrollRuns] = useState<HrPayrollRun[]>([]);
  const [hrCoaPreview, setHrCoaPreview] = useState<HrCoaPreview | null>(null);
  const [hrCanManage, setHrCanManage] = useState<boolean>(false);
  const [hrCanViewSalary, setHrCanViewSalary] = useState<boolean>(false);
  const [hrLoading, setHrLoading] = useState<boolean>(false);
  const [loanLedgerSyncing, setLoanLedgerSyncing] = useState(false);
  const [allModulesSyncing, setAllModulesSyncing] = useState(false);
  const [supabaseStatus, setSupabaseStatus] = useState<SupabaseSyncStatus | null>(() => ({
    configured: isSupabaseConfigured,
    urlHost: null,
    tableReady: false,
    pendingWriteCount: 0,
    lastHydratedAt: null,
    lastSyncedAt: null,
    lastError: null,
    trackedStores: [],
    syncedStoreKeys: [],
  }));
  const [supabaseRealtimeStatus, setSupabaseRealtimeStatus] = useState<SupabaseRealtimeState>('idle');
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [serverReachable, setServerReachable] = useState<boolean>(true);
  const [supabaseSyncing, setSupabaseSyncing] = useState<boolean>(false);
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

  const upsertPipelineDeal = useCallback((deal: PipelineDeal) => {
    setPipelineDeals((prev) => {
      const idx = prev.findIndex((item) => item.id === deal.id);
      if (idx === -1) return [deal, ...prev];
      const next = [...prev];
      next[idx] = deal;
      return next;
    });
  }, []);

  const loadAccounting = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await apiFetch('/api/accounting');
      if (res.ok) {
        const accData = (await res.json()) as CompanyAccountingState;
        setAccountingState(accData);
        if (userId) {
          void saveCachedAccountingState(userId, accData);
        }
      }
    } catch (err) {
      if (isLikelyNetworkError(err) && userId) {
        const cached = await loadCachedAccountingState(userId);
        if (cached?.data) {
          setAccountingState((prev) => prev || cached.data);
        }
      }
    }
  }, [authenticated, apiFetch, userId]);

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

  const loadPipeline = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await apiFetch('/api/pipeline');
      if (res.ok) {
        const data = (await res.json()) as {
          deals?: PipelineDeal[];
          nextProspectCode?: string;
        };
        if (Array.isArray(data.deals)) {
          setPipelineDeals(data.deals);
        }
        if (typeof data.nextProspectCode === 'string') {
          setPipelineNextCode(data.nextProspectCode);
        }
      }
    } catch {
      // Ignore background pipeline sync failure on initial mount
    }
  }, [authenticated, apiFetch]);

  const loadHrPersonnel = useCallback(async () => {
    if (!authenticated) return;
    setHrLoading(true);
    try {
      const res = await apiFetch('/api/hr/employees');
      if (!res.ok) return;
      const data = (await res.json()) as {
        employees?: HrEmployee[];
        nextEmployeeCode?: string;
        canManageHr?: boolean;
        canViewSalary?: boolean;
      };
      if (Array.isArray(data.employees)) {
        setHrEmployees(data.employees);
        if (userId) {
          void saveCachedHrEmployees(userId, data.employees);
        }
      }
      if (typeof data.nextEmployeeCode === 'string') {
        setHrNextEmployeeCode(data.nextEmployeeCode);
      }
      setHrCanManage(Boolean(data.canManageHr));
      setHrCanViewSalary(Boolean(data.canViewSalary));

      if (data.canViewSalary) {
        const payRes = await apiFetch('/api/hr/payroll');
        if (payRes.ok) {
          const payData = (await payRes.json()) as {
            payrollRuns?: HrPayrollRun[];
            coaAccountsPreview?: HrCoaPreview;
          };
          if (Array.isArray(payData.payrollRuns)) {
            setHrPayrollRuns(payData.payrollRuns);
          }
          if (payData.coaAccountsPreview) {
            setHrCoaPreview(payData.coaAccountsPreview);
          }
        }
      } else {
        setHrPayrollRuns([]);
        setHrCoaPreview(null);
      }
    } catch (err) {
      if (isLikelyNetworkError(err) && userId) {
        const cached = await loadCachedHrEmployees(userId);
        if (cached?.data && cached.data.length > 0) {
          setHrEmployees((prev) => (prev.length > 0 ? prev : cached.data));
        }
      }
    } finally {
      setHrLoading(false);
    }
  }, [authenticated, apiFetch, userId]);

  const loadSupabaseStatus = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await apiFetch('/api/integrations/supabase/status');
      if (res.ok) {
        const data = (await res.json()) as SupabaseSyncStatus;
        setSupabaseStatus(data);
        setServerReachable(true);
      } else {
        setServerReachable(false);
      }
    } catch {
      setServerReachable(false);
    }
  }, [authenticated, apiFetch]);

  const syncSupabaseNow = useCallback(async (): Promise<SupabaseSyncStatus | null> => {
    if (!authenticated) return null;
    setSupabaseSyncing(true);
    try {
      const res = await apiFetch('/api/integrations/supabase/sync', { method: 'POST' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.syncFailed);
      }
      const data = (await res.json()) as SupabaseSyncStatus;
      setSupabaseStatus(data);
      setServerReachable(true);
      return data;
    } catch (err) {
      setServerReachable(false);
      throw err;
    } finally {
      setSupabaseSyncing(false);
    }
  }, [authenticated, apiFetch, t.contextErrors]);

  // Monitor browser online/offline state and recover server reachability rapidly on reconnect
  useEffect(() => {
    const probeHealth = async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) {
          setServerReachable(true);
          if (authenticated) {
            void loadSupabaseStatus();
          }
        } else {
          setServerReachable(false);
        }
      } catch {
        setServerReachable(false);
      }
    };

    const handleOnline = () => {
      setBrowserOnline(true);
      void probeHealth();
    };
    const handleOffline = () => {
      setBrowserOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let reconnectProbeTimer: number | undefined;
    if (authenticated && browserOnline && !serverReachable) {
      reconnectProbeTimer = window.setInterval(() => {
        void probeHealth();
      }, 6000);
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectProbeTimer) {
        window.clearInterval(reconnectProbeTimer);
      }
    };
  }, [authenticated, browserOnline, serverReachable, loadSupabaseStatus]);

  // Clear financial cache cleanly on logout & poll Supabase sync status while signed in
  useEffect(() => {
    if (!authenticated) {
      setAccountingState(null);
      setLoanLedgerState(null);
      setPipelineDeals([]);
      setPipelineNextCode('');
      setHrEmployees([]);
      setHrNextEmployeeCode('');
      setHrPayrollRuns([]);
      setHrCoaPreview(null);
      setHrCanManage(false);
      setHrCanViewSalary(false);
      setHrLoading(false);
      setDualControlNotice(null);
      setDualControlRevision(0);
      setSupabaseRealtimeStatus('idle');
      setServerReachable(true);
      setSupabaseSyncing(false);
      setSupabaseStatus({
        configured: isSupabaseConfigured,
        urlHost: null,
        tableReady: false,
        pendingWriteCount: 0,
        lastHydratedAt: null,
        lastSyncedAt: null,
        lastError: null,
        trackedStores: [],
        syncedStoreKeys: [],
      });
      return;
    }
    void loadSupabaseStatus();

    const intervalId = window.setInterval(() => {
      void loadSupabaseStatus();
    }, 15000);

    let followUpTimerA: number | undefined;
    let followUpTimerB: number | undefined;
    const handleSyncPing = () => {
      setSupabaseSyncing(true);
      if (followUpTimerA) window.clearTimeout(followUpTimerA);
      if (followUpTimerB) window.clearTimeout(followUpTimerB);
      followUpTimerA = window.setTimeout(() => {
        void loadSupabaseStatus();
      }, 250);
      followUpTimerB = window.setTimeout(() => {
        void loadSupabaseStatus().finally(() => {
          setSupabaseSyncing(false);
        });
      }, 950);
    };
    window.addEventListener('rancangrab:supabase-sync-ping', handleSyncPing);

    return () => {
      window.clearInterval(intervalId);
      if (followUpTimerA) window.clearTimeout(followUpTimerA);
      if (followUpTimerB) window.clearTimeout(followUpTimerB);
      window.removeEventListener('rancangrab:supabase-sync-ping', handleSyncPing);
    };
  }, [authenticated, loadSupabaseStatus]);

  // Optional live Supabase Realtime listener for shared non-sensitive ecosystem stores
  useEffect(() => {
    if (!authenticated || !isSupabaseConfigured || !supabase) {
      setSupabaseRealtimeStatus('idle');
      return;
    }

    setSupabaseRealtimeStatus('connecting');
    const client = supabase;
    const channel = client
      .channel('rancangrab-ecosystem-sync')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'rancangrab_app_state',
        },
        (payload) => {
          const storeKey =
            (payload.new as { store_key?: string } | null)?.store_key ?? '';
          void loadSupabaseStatus();
          if (storeKey === 'company_accounting') {
            void loadAccounting();
          } else if (storeKey === 'loan_ledger_sync') {
            void loadLoanLedger();
          } else if (storeKey === 'pipeline_deals') {
            void loadPipeline();
          } else if (storeKey === 'hr_personnel') {
            void loadHrPersonnel();
          } else if (storeKey === 'rab_database' && onReloadDbState) {
            void onReloadDbState();
          }
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setSupabaseRealtimeStatus('subscribed');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setSupabaseRealtimeStatus('error');
        } else if (status === 'CLOSED') {
          setSupabaseRealtimeStatus('idle');
        }
      });

    return () => {
      setSupabaseRealtimeStatus('idle');
      void client.removeChannel(channel);
    };
  }, [
    authenticated,
    loadAccounting,
    loadHrPersonnel,
    loadLoanLedger,
    loadPipeline,
    loadSupabaseStatus,
    onReloadDbState,
  ]);

  const syncAllModules = useCallback(async () => {
    setAllModulesSyncing(true);
    try {
      const res = await apiFetch('/api/integrations/sync-all', { method: 'POST' });
      const body = (await res.json().catch(() => null)) as {
        dbState?: RabDatabaseState;
        accountingState?: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
        pipelineDeals?: PipelineDeal[];
        error?: string;
      } | null;
      if (!res.ok || !body) {
        throw new Error(body?.error || t.contextErrors.syncFailed);
      }
      if (body.dbState) onApplySyncedDbState(body.dbState);
      if (body.accountingState) setAccountingState(body.accountingState);
      if (body.loanLedgerState) setLoanLedgerState(body.loanLedgerState);
      if (body.pipelineDeals) setPipelineDeals(body.pipelineDeals);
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

  const addCoaAccount = useCallback(
    async (
      payload: Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'>,
    ) => {
      const res = await apiFetch('/api/accounting/coa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.addCoaFailed);
      }
      const data = (await res.json()) as {
        account: CompanyCoaAccount;
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      return data.account;
    },
    [apiFetch, t.contextErrors],
  );

  const updateCoaAccount = useCallback(
    async (
      id: string,
      patch: Partial<Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'>>,
    ) => {
      const res = await apiFetch(`/api/accounting/coa/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.updateCoaFailed);
      }
      const data = (await res.json()) as {
        account: CompanyCoaAccount;
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      return data.account;
    },
    [apiFetch, t.contextErrors],
  );

  const deleteCoaAccount = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/accounting/coa/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.deleteCoaFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
    },
    [apiFetch, t.contextErrors],
  );

  const addJournalEntry = useCallback(
    async (
      payload: Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>,
    ) => {
      const res = await apiFetch('/api/accounting/journals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.addGeneralJournalFailed);
      }
      const data = (await res.json()) as {
        journal: GeneralJournalEntry;
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      return data.journal;
    },
    [apiFetch, t.contextErrors],
  );

  const updateJournalEntry = useCallback(
    async (
      id: string,
      patch: Partial<Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>>,
    ) => {
      const res = await apiFetch(`/api/accounting/journals/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.updateGeneralJournalFailed);
      }
      const data = (await res.json()) as {
        journal: GeneralJournalEntry;
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      return data.journal;
    },
    [apiFetch, t.contextErrors],
  );

  const deleteJournalEntry = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/accounting/journals/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.deleteGeneralJournalFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
    },
    [apiFetch, t.contextErrors],
  );

  const updateTransactionTaxTag = useCallback(
    async (payload: {
      sourceType: 'income' | 'expense';
      id: string;
      vatEnabled: boolean;
      vatRate: number;
      pphType: PphTaxType;
      pphRate: number;
      taxDeductibility?: TaxDeductibility;
      taxInvoiceNo?: string;
    }) => {
      const res = await apiFetch('/api/accounting/tax-tags', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.updateTaxTagFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
    },
    [apiFetch, t.contextErrors],
  );

  const addVendor = useCallback(
    async (payload: Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'>) => {
      const res = await apiFetch('/api/accounting/vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.addVendorFailed);
      }
      const data = (await res.json()) as {
        vendor: VendorProfile;
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      return data.vendor;
    },
    [apiFetch, t.contextErrors],
  );

  const updateVendor = useCallback(
    async (
      id: string,
      patch: Partial<Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'>>,
    ) => {
      const res = await apiFetch(`/api/accounting/vendors/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.updateVendorFailed);
      }
      const data = (await res.json()) as {
        vendor: VendorProfile;
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
      return data.vendor;
    },
    [apiFetch, t.contextErrors],
  );

  const deleteVendor = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/accounting/vendors/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || t.contextErrors.deleteVendorFailed);
      }
      const data = (await res.json()) as {
        state: CompanyAccountingState;
        loanLedgerState?: LoanLedgerSyncState;
      };
      setAccountingState(data.state);
      if (data.loanLedgerState) setLoanLedgerState(data.loanLedgerState);
    },
    [apiFetch, t.contextErrors],
  );

  const createPipelineDeal = useCallback(
    async (payload: {
      prospectCode?: string;
      clientName: string;
      projectName: string;
      sector: RabProject['sector'];
      location?: string;
      estimatedValue: number;
      winProbability: number;
      targetClosingDate: string;
      picName: string;
      stage: Exclude<PipelineStage, 'won'>;
      lostReason?: string;
      notes?: string;
      torUpload?: { fileName: string; mimeType: string; base64Content: string; notes?: string };
    }) => {
      const res = await apiFetch('/api/pipeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        deal?: PipelineDeal;
        nextProspectCode?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.deal) {
        throw new Error(body?.error || t.contextErrors.createPipelineFailed);
      }
      upsertPipelineDeal(body.deal);
      if (typeof body.nextProspectCode === 'string') {
        setPipelineNextCode(body.nextProspectCode);
      }
      return body.deal;
    },
    [apiFetch, upsertPipelineDeal, t.contextErrors],
  );

  const updatePipelineDeal = useCallback(
    async (
      id: string,
      patch: Partial<PipelineDeal> & {
        historyNote?: string;
        torUpload?: { fileName: string; mimeType: string; base64Content: string; notes?: string };
      },
    ) => {
      const res = await apiFetch(`/api/pipeline/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const body = (await res.json().catch(() => null)) as {
        deal?: PipelineDeal;
        error?: string;
      } | null;
      if (!res.ok || !body?.deal) {
        throw new Error(body?.error || t.contextErrors.updatePipelineFailed);
      }
      upsertPipelineDeal(body.deal);
      return body.deal;
    },
    [apiFetch, upsertPipelineDeal, t.contextErrors],
  );

  const deletePipelineDeal = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/pipeline/${id}`, { method: 'DELETE' });
      const body = (await res.json().catch(() => null)) as {
        deleted?: string;
        dbState?: RabDatabaseState;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(body?.error || t.contextErrors.deletePipelineFailed);
      }
      setPipelineDeals((prev) => prev.filter((item) => item.id !== id));
      if (body?.dbState) {
        onApplySyncedDbState(body.dbState);
      }
    },
    [apiFetch, onApplySyncedDbState, t.contextErrors],
  );

  const uploadPipelineAttachment = useCallback(
    async (
      id: string,
      upload: { fileName: string; mimeType: string; base64Content: string; notes?: string },
    ) => {
      const res = await apiFetch(`/api/pipeline/${id}/attachments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(upload),
      });
      const body = (await res.json().catch(() => null)) as {
        deal?: PipelineDeal;
        attachment?: PipelineAttachment;
        error?: string;
      } | null;
      if (!res.ok || !body?.deal || !body?.attachment) {
        throw new Error(body?.error || t.contextErrors.uploadPipelineAttachmentFailed);
      }
      upsertPipelineDeal(body.deal);
      return { deal: body.deal, attachment: body.attachment };
    },
    [apiFetch, upsertPipelineDeal, t.contextErrors],
  );

  const createPipelineRabDraft = useCallback(
    async (id: string) => {
      const res = await apiFetch(`/api/pipeline/${id}/create-rab-draft`, {
        method: 'POST',
      });
      const body = (await res.json().catch(() => null)) as {
        deal?: PipelineDeal;
        project?: RabProject;
        dbState?: RabDatabaseState;
        error?: string;
      } | null;
      if (!res.ok || !body?.deal || !body?.project) {
        throw new Error(body?.error || t.contextErrors.createPipelineDraftRabFailed);
      }
      upsertPipelineDeal(body.deal);
      if (body.dbState) {
        onApplySyncedDbState(body.dbState);
      }
      return { deal: body.deal, project: body.project };
    },
    [apiFetch, upsertPipelineDeal, onApplySyncedDbState, t.contextErrors],
  );

  const convertPipelineWon = useCallback(
    async (
      id: string,
      payload: {
        spkUpload: { fileName: string; mimeType: string; base64Content: string };
        contractStartDate?: string;
        contractEndDate?: string;
        conversionNote?: string;
      },
    ) => {
      const res = await apiFetch(`/api/pipeline/${id}/convert-won`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        pendingApproval?: boolean;
        message?: string;
        deal?: PipelineDeal;
        error?: string;
      } | null;
      if (!res.ok || !body?.deal) {
        throw new Error(body?.error || t.contextErrors.convertPipelineWonFailed);
      }
      upsertPipelineDeal(body.deal);
      const notice = body.message || t.contextErrors.dcPipelineWonSubmitted;
      emitDualControlNotice(notice);
      bumpDualControlRevision();
      return { deal: body.deal, message: notice };
    },
    [apiFetch, upsertPipelineDeal, emitDualControlNotice, bumpDualControlRevision, t.contextErrors],
  );

  const upsertHrEmployee = useCallback((employee: HrEmployee) => {
    setHrEmployees((prev) => {
      const idx = prev.findIndex((item) => item.id === employee.id);
      if (idx === -1) return [employee, ...prev];
      const next = [...prev];
      next[idx] = employee;
      return next;
    });
  }, []);

  const upsertHrPayrollRun = useCallback((run: HrPayrollRun) => {
    setHrPayrollRuns((prev) => {
      const idx = prev.findIndex((item) => item.id === run.id);
      if (idx === -1) return [run, ...prev];
      const next = [...prev];
      next[idx] = run;
      return next;
    });
  }, []);

  const createHrEmployee = useCallback(
    async (payload: HrEmployeePayload): Promise<HrEmployee> => {
      const res = await apiFetch('/api/hr/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        employee?: HrEmployee;
        nextEmployeeCode?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.employee) {
        throw new Error(body?.error || t.contextErrors.saveHrEmployeeFailed);
      }
      upsertHrEmployee(body.employee);
      if (typeof body.nextEmployeeCode === 'string') {
        setHrNextEmployeeCode(body.nextEmployeeCode);
      }
      return body.employee;
    },
    [apiFetch, upsertHrEmployee, t.contextErrors],
  );

  const updateHrEmployee = useCallback(
    async (id: string, payload: HrEmployeePayload): Promise<HrEmployee> => {
      const res = await apiFetch(`/api/hr/employees/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        employee?: HrEmployee;
        error?: string;
      } | null;
      if (!res.ok || !body?.employee) {
        throw new Error(body?.error || t.contextErrors.saveHrEmployeeFailed);
      }
      upsertHrEmployee(body.employee);
      return body.employee;
    },
    [apiFetch, upsertHrEmployee, t.contextErrors],
  );

  const deleteHrEmployee = useCallback(
    async (id: string): Promise<void> => {
      const res = await apiFetch(`/api/hr/employees/${id}`, { method: 'DELETE' });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new Error(body?.error || t.contextErrors.deleteHrEmployeeFailed);
      }
      setHrEmployees((prev) => prev.filter((item) => item.id !== id));
    },
    [apiFetch, t.contextErrors],
  );

  const uploadHrEmployeeCv = useCallback(
    async (
      id: string,
      upload: { fileName: string; mimeType: string; base64Content: string },
    ): Promise<{ employee: HrEmployee; cvAttachment: HrCvAttachment }> => {
      const res = await apiFetch(`/api/hr/employees/${id}/cv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(upload),
      });
      const body = (await res.json().catch(() => null)) as {
        employee?: HrEmployee;
        cvAttachment?: HrCvAttachment;
        error?: string;
      } | null;
      if (!res.ok || !body?.employee || !body?.cvAttachment) {
        throw new Error(body?.error || t.contextErrors.uploadHrCvFailed);
      }
      upsertHrEmployee(body.employee);
      return { employee: body.employee, cvAttachment: body.cvAttachment };
    },
    [apiFetch, upsertHrEmployee, t.contextErrors],
  );

  const deleteHrEmployeeCv = useCallback(
    async (id: string): Promise<HrEmployee> => {
      const res = await apiFetch(`/api/hr/employees/${id}/cv`, { method: 'DELETE' });
      const body = (await res.json().catch(() => null)) as {
        employee?: HrEmployee;
        error?: string;
      } | null;
      if (!res.ok || !body?.employee) {
        throw new Error(body?.error || t.contextErrors.uploadHrCvFailed);
      }
      upsertHrEmployee(body.employee);
      return body.employee;
    },
    [apiFetch, upsertHrEmployee, t.contextErrors],
  );

  const createHrPayrollRun = useCallback(
    async (payload: HrPayrollRunPayload): Promise<HrPayrollRun> => {
      const res = await apiFetch('/api/hr/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        payrollRun?: HrPayrollRun;
        error?: string;
      } | null;
      if (!res.ok || !body?.payrollRun) {
        throw new Error(body?.error || t.contextErrors.saveHrPayrollFailed);
      }
      upsertHrPayrollRun(body.payrollRun);
      return body.payrollRun;
    },
    [apiFetch, upsertHrPayrollRun, t.contextErrors],
  );

  const updateHrPayrollRun = useCallback(
    async (id: string, payload: HrPayrollRunPayload): Promise<HrPayrollRun> => {
      const res = await apiFetch(`/api/hr/payroll/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as {
        payrollRun?: HrPayrollRun;
        error?: string;
      } | null;
      if (!res.ok || !body?.payrollRun) {
        throw new Error(body?.error || t.contextErrors.saveHrPayrollFailed);
      }
      upsertHrPayrollRun(body.payrollRun);
      return body.payrollRun;
    },
    [apiFetch, upsertHrPayrollRun, t.contextErrors],
  );

  const deleteHrPayrollRun = useCallback(
    async (id: string): Promise<void> => {
      const res = await apiFetch(`/api/hr/payroll/${id}`, { method: 'DELETE' });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new Error(body?.error || t.contextErrors.saveHrPayrollFailed);
      }
      setHrPayrollRuns((prev) => prev.filter((item) => item.id !== id));
    },
    [apiFetch, t.contextErrors],
  );

  const postHrPayrollToCoa = useCallback(
    async (
      id: string,
      refreshAccountingAfter = false,
    ): Promise<{ payrollRun: HrPayrollRun; journalEntry: GeneralJournalEntry }> => {
      const res = await apiFetch(`/api/hr/payroll/${id}/post-to-coa`, {
        method: 'POST',
      });
      const body = (await res.json().catch(() => null)) as {
        payrollRun?: HrPayrollRun;
        journalEntry?: GeneralJournalEntry;
        error?: string;
      } | null;
      if (!res.ok || !body?.payrollRun || !body?.journalEntry) {
        throw new Error(body?.error || t.contextErrors.postPayrollCoaFailed);
      }
      upsertHrPayrollRun(body.payrollRun);
      if (refreshAccountingAfter) {
        await Promise.all([loadAccounting(), loadLoanLedger()]);
      }
      return { payrollRun: body.payrollRun, journalEntry: body.journalEntry };
    },
    [apiFetch, upsertHrPayrollRun, loadAccounting, loadLoanLedger, t.contextErrors],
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
      pipelineDeals,
      pipelineNextCode,
      hrEmployees,
      hrNextEmployeeCode,
      hrPayrollRuns,
      hrCoaPreview,
      hrCanManage,
      hrCanViewSalary,
      hrLoading,
      loanLedgerSyncing,
      allModulesSyncing,
      portfolioSummaries,
      projectSummaryById,
      portfolioAlerts,
      accountingSummary,
      reconciliationByProjectId,
      headerSyncStatus,
      supabaseStatus,
      supabaseRealtimeStatus,
      browserOnline,
      serverReachable,
      supabaseSyncing,
      dualControlNotice,
      dualControlRevision,
      emitDualControlNotice,
      clearDualControlNotice,
      bumpDualControlRevision,
      setAccountingState,
      setLoanLedgerState,
      setPipelineDeals,
      upsertPipelineDeal,
      loadAccounting,
      loadLoanLedger,
      loadPipeline,
      loadHrPersonnel,
      loadSupabaseStatus,
      syncSupabaseNow,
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
      addCoaAccount,
      updateCoaAccount,
      deleteCoaAccount,
      addJournalEntry,
      updateJournalEntry,
      deleteJournalEntry,
      updateTransactionTaxTag,
      addVendor,
      updateVendor,
      deleteVendor,
      createPipelineDeal,
      updatePipelineDeal,
      deletePipelineDeal,
      uploadPipelineAttachment,
      createPipelineRabDraft,
      convertPipelineWon,
      createHrEmployee,
      updateHrEmployee,
      deleteHrEmployee,
      uploadHrEmployeeCv,
      deleteHrEmployeeCv,
      createHrPayrollRun,
      updateHrPayrollRun,
      deleteHrPayrollRun,
      postHrPayrollToCoa,
    }),
    [
      accountingState,
      loanLedgerState,
      pipelineDeals,
      pipelineNextCode,
      hrEmployees,
      hrNextEmployeeCode,
      hrPayrollRuns,
      hrCoaPreview,
      hrCanManage,
      hrCanViewSalary,
      hrLoading,
      loanLedgerSyncing,
      allModulesSyncing,
      portfolioSummaries,
      projectSummaryById,
      portfolioAlerts,
      accountingSummary,
      reconciliationByProjectId,
      headerSyncStatus,
      supabaseStatus,
      supabaseRealtimeStatus,
      browserOnline,
      serverReachable,
      supabaseSyncing,
      dualControlNotice,
      dualControlRevision,
      emitDualControlNotice,
      clearDualControlNotice,
      bumpDualControlRevision,
      upsertPipelineDeal,
      loadAccounting,
      loadLoanLedger,
      loadPipeline,
      loadHrPersonnel,
      loadSupabaseStatus,
      syncSupabaseNow,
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
      addCoaAccount,
      updateCoaAccount,
      deleteCoaAccount,
      addJournalEntry,
      updateJournalEntry,
      deleteJournalEntry,
      updateTransactionTaxTag,
      addVendor,
      updateVendor,
      deleteVendor,
      createPipelineDeal,
      updatePipelineDeal,
      deletePipelineDeal,
      uploadPipelineAttachment,
      createPipelineRabDraft,
      convertPipelineWon,
      createHrEmployee,
      updateHrEmployee,
      deleteHrEmployee,
      uploadHrEmployeeCv,
      deleteHrEmployeeCv,
      createHrPayrollRun,
      updateHrPayrollRun,
      deleteHrPayrollRun,
      postHrPayrollToCoa,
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
