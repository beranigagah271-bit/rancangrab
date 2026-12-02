import fs from 'fs';
import type {
  CompanyAccountingState,
  DualControlStatus,
  LoanLedgerAccount,
  LoanLedgerBudgetRow,
  LoanLedgerDashboard,
  LoanLedgerFacility,
  LoanLedgerJournalSummary,
  LoanLedgerSyncLogItem,
  LoanLedgerSyncState,
  LoanLedgerUpcomingInstallment,
} from '../src/types/rab.ts';
import { isApprovedRecord } from '../src/utils/calculations.ts';
import {
  assertNoDangerousPayload,
  sanitizeText,
  validateCoaAccountInput,
  validateJournalSummaryInput,
  validateLoanFacilityInput,
} from '../src/utils/validation.ts';
import { getDataFilePath, safeAtomicWrite } from './storage.ts';

export const LOAN_LEDGER_INTERNAL_URL = 'internal://loan-ledger';

interface StoredLoanLedgerRecord {
  state: LoanLedgerSyncState;
}

function getSyncFilePath(): string {
  return getDataFilePath('loan-ledger-sync.json');
}

function createSeedInternalLoans(): LoanLedgerFacility[] {
  return [
    {
      id: 'loan-mdr-001',
      bank_name: 'Bank Mandiri (Persero) Tbk',
      loan_type: 'Kredit Investasi Mesin & Fasilitas Pabrik',
      agreement_no: 'PK-001/DIR/2024',
      plafond: 10_000_000_000,
      outstanding: 6_666_666_663,
      interest_rate: 8.75,
      rate_type: 'Fixed 3 Tahun, lalu Floating',
      tenor_months: 60,
      start_date: '2024-01-15',
      maturity_date: '2029-01-15',
      account_debt_code: '2-2001',
      account_debt_name: 'Hutang Kredit Investasi - Bank Mandiri',
      status: 'aktif',
      paid_installments: 34,
    },
    {
      id: 'loan-syn-003',
      bank_name: 'Sindikasi BNI & BRI',
      loan_type: 'Kredit Sindikasi Ekspansi Gudang Regional',
      agreement_no: 'PK-SIN/2023/11',
      plafond: 8_000_000_000,
      outstanding: 4_166_666_663,
      interest_rate: 9.0,
      rate_type: 'Fixed',
      tenor_months: 48,
      start_date: '2023-09-10',
      maturity_date: '2027-09-10',
      account_debt_code: '2-2003',
      account_debt_name: 'Hutang Sindikasi BNI & BRI',
      status: 'aktif',
      paid_installments: 38,
    },
    {
      id: 'loan-bca-002',
      bank_name: 'PT Bank Central Asia Tbk (BCA)',
      loan_type: 'Kredit Modal Kerja (KMK) Revolving',
      agreement_no: 'PK-042/KMK/2024',
      plafond: 5_000_000_000,
      outstanding: 3_487_222_221,
      interest_rate: 9.25,
      rate_type: 'Floating (Review Triwulan)',
      tenor_months: 36,
      start_date: '2024-06-01',
      maturity_date: '2027-06-01',
      account_debt_code: '2-2002',
      account_debt_name: 'Hutang Kredit Modal Kerja (KMK) - BCA',
      status: 'aktif',
      paid_installments: 29,
    },
  ];
}

function createSeedInternalAccounts(): LoanLedgerAccount[] {
  return [
    {
      id: 'acc-1-1001',
      code: '1-1001',
      name: 'Kas Utama',
      type: 'ASET',
      group: 'Aset Lancar',
      normal_side: 'debit',
      balance: 405_000_000,
    },
    {
      id: 'acc-1-1002',
      code: '1-1002',
      name: 'Bank BCA - Operasional',
      type: 'ASET',
      group: 'Aset Lancar',
      normal_side: 'debit',
      balance: 2_236_591_426,
    },
    {
      id: 'acc-1-1003',
      code: '1-1003',
      name: 'Bank Mandiri - Giro Escrow',
      type: 'ASET',
      group: 'Aset Lancar',
      normal_side: 'debit',
      balance: 4_200_000_000,
    },
    {
      id: 'acc-2-1001',
      code: '2-1001',
      name: 'Hutang Usaha (Vendor)',
      type: 'LIABILITAS',
      group: 'Liabilitas Jangka Pendek',
      normal_side: 'kredit',
      balance: 2_950_000_000,
    },
    {
      id: 'acc-2-2001',
      code: '2-2001',
      name: 'Hutang Kredit Investasi - Bank Mandiri',
      type: 'LIABILITAS',
      group: 'Liabilitas Jangka Panjang',
      normal_side: 'kredit',
      balance: 6_666_666_663,
    },
    {
      id: 'acc-2-2002',
      code: '2-2002',
      name: 'Hutang Kredit Modal Kerja (KMK) - BCA',
      type: 'LIABILITAS',
      group: 'Liabilitas Jangka Panjang',
      normal_side: 'kredit',
      balance: 3_487_222_221,
    },
    {
      id: 'acc-2-2003',
      code: '2-2003',
      name: 'Hutang Sindikasi BNI & BRI',
      type: 'LIABILITAS',
      group: 'Liabilitas Jangka Panjang',
      normal_side: 'kredit',
      balance: 4_166_666_663,
    },
    {
      id: 'acc-4-1001',
      code: '4-1001',
      name: 'Pendapatan Penjualan Proyek',
      type: 'PENDAPATAN',
      group: 'Pendapatan Usaha',
      normal_side: 'kredit',
      balance: 23_800_000_000,
    },
    {
      id: 'acc-5-1001',
      code: '5-1001',
      name: 'Beban Pokok Penjualan (HPP)',
      type: 'BEBAN',
      group: 'Beban Pokok Penjualan',
      normal_side: 'debit',
      balance: 10_450_000_000,
    },
  ];
}

function createSeedJournals(): LoanLedgerJournalSummary[] {
  return [
    {
      id: 'jr-seed-0123',
      voucher_no: 'JV-2026-0123',
      date: '2026-11-05',
      description: 'Penerimaan Sewa Gudang Regional (Pendapatan Lain-lain)',
      status: 'posted',
      total: 25_000_000,
    },
    {
      id: 'jr-seed-0122',
      voucher_no: 'JV-2026-0122',
      date: '2026-11-17',
      description: 'Pembayaran Pajak Penghasilan - November 2026',
      status: 'posted',
      total: 82_500_000,
    },
    {
      id: 'jr-seed-0121',
      voucher_no: 'JV-2026-0121',
      date: '2026-11-17',
      description: 'Pembayaran Beban Operasional & Utilitas Kantor - November 2026',
      status: 'posted',
      total: 45_000_000,
    },
  ];
}

function computeAccountingTotals(accounting?: CompanyAccountingState): {
  pureEquity: number;
  incomeRealized: number;
  expenseRealized: number;
} {
  if (!accounting) {
    return { pureEquity: 0, incomeRealized: 0, expenseRealized: 0 };
  }
  const pureEquity = (accounting.initialCapitals || [])
    .filter((c) => isApprovedRecord(c) && (c.sourceType as string) !== 'pinjaman')
    .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  const incomeRealized = (accounting.incomes || [])
    .filter(isApprovedRecord)
    .reduce((acc, i) => acc + (Number(i.realizedAmount) || 0), 0);
  const expenseRealized = (accounting.expenses || [])
    .filter(isApprovedRecord)
    .reduce((acc, e) => acc + (Number(e.realizedAmount) || 0), 0);
  return { pureEquity, incomeRealized, expenseRealized };
}

function computeUpcomingInstallments(loans: LoanLedgerFacility[]): LoanLedgerUpcomingInstallment[] {
  const now = new Date();
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const year = nextMonth.getUTCFullYear();
  const month = String(nextMonth.getUTCMonth() + 1).padStart(2, '0');

  return loans
    .filter((l) => l.status === 'aktif' && l.outstanding > 0 && l.paid_installments < l.tenor_months)
    .map((l, idx) => {
      const remainingMonths = Math.max(1, l.tenor_months - l.paid_installments);
      const monthlyPrincipal = l.outstanding / remainingMonths;
      const monthlyInterest = (l.outstanding * (l.interest_rate / 100)) / 12;
      const startDay = Math.min(28, Math.max(1, Number(l.start_date.slice(8, 10)) || (idx + 1) * 5));
      return {
        loan_id: l.id,
        bank_name: l.bank_name,
        installment_no: l.paid_installments + 1,
        due_date: `${year}-${month}-${String(startDay).padStart(2, '0')}`,
        amount: Math.round(monthlyPrincipal + monthlyInterest),
        status: 'akan_datang',
      };
    })
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
}

export class LoanLedgerConnector {
  record: StoredLoanLedgerRecord;

  constructor() {
    this.record = this.load();
  }

  reloadFromDisk(): void {
    this.record = this.load();
  }

  load(): StoredLoanLedgerRecord {
    const filePath = getSyncFilePath();
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredLoanLedgerRecord;
        if (parsed && parsed.state) {
          const loans = Array.isArray(parsed.state.loans)
            ? parsed.state.loans
            : createSeedInternalLoans();
          const accounts = Array.isArray(parsed.state.accounts) && parsed.state.accounts.length > 0
            ? parsed.state.accounts
            : createSeedInternalAccounts();
          const budgets = Array.isArray(parsed.state.budgets) ? parsed.state.budgets : [];
          const syncHistory = Array.isArray(parsed.state.syncHistory)
            ? parsed.state.syncHistory
            : [];

          const cleanedState: LoanLedgerSyncState = {
            connected: true,
            domainUrl: LOAN_LEDGER_INTERNAL_URL,
            connectedEmail: 'Modul Internal Aktif',
            connectedName: 'Buku Besar Pinjaman Internal',
            connectedRole: 'admin',
            lastSyncedAt: parsed.state.lastSyncedAt || new Date().toISOString(),
            lastError: undefined,
            dashboard: this.buildDashboardFromLoans(
              loans,
              parsed.state.dashboard,
            ),
            loans,
            budgets,
            accounts,
            syncHistory,
          };

          const needsMigration =
            parsed.state.domainUrl !== LOAN_LEDGER_INTERNAL_URL ||
            Boolean(parsed.state.lastError) ||
            !parsed.state.connected ||
            'sessionCookie' in parsed;

          this.record = { state: cleanedState };
          if (needsMigration) {
            this.save();
          }
          return this.record;
        }
      } catch {
        // Fallback to fresh internal record below
      }
    }

    const seedLoans = createSeedInternalLoans();
    const fresh: StoredLoanLedgerRecord = {
      state: {
        connected: true,
        domainUrl: LOAN_LEDGER_INTERNAL_URL,
        connectedEmail: 'Modul Internal Aktif',
        connectedName: 'Buku Besar Pinjaman Internal',
        connectedRole: 'admin',
        lastSyncedAt: new Date().toISOString(),
        dashboard: this.buildDashboardFromLoans(seedLoans, {
          year: new Date().getFullYear(),
          as_of: new Date().toISOString().slice(0, 10),
          total_plafond: 0,
          total_outstanding: 0,
          beban_bunga_ytd: 1_336_464_121,
          laba_bersih_ytd: 8_761_035_879,
          saldo_kas: 0,
          loan_composition: [],
          upcoming_installments: [],
          recent_journals: createSeedJournals(),
        }),
        loans: seedLoans,
        budgets: [],
        accounts: createSeedInternalAccounts(),
        syncHistory: [],
      },
    };
    safeAtomicWrite(filePath, fresh);
    return fresh;
  }

  private buildDashboardFromLoans(
    loans: LoanLedgerFacility[],
    prevDashboard?: LoanLedgerDashboard,
    accountingState?: CompanyAccountingState,
  ): LoanLedgerDashboard {
    const approvedLoans = loans.filter(isApprovedRecord);
    const total_plafond = approvedLoans.reduce((sum, l) => sum + Math.max(0, Number(l.plafond) || 0), 0);
    const total_outstanding = approvedLoans.reduce(
      (sum, l) => sum + (l.status === 'lunas' ? 0 : Math.max(0, Number(l.outstanding) || 0)),
      0,
    );

    // Annualized / YTD interest estimation linked to active facilities
    const estimatedAnnualInterest = Math.round(
      approvedLoans.reduce((sum, l) => {
        const effOutstanding = l.status === 'lunas' ? 0 : Math.max(0, Number(l.outstanding) || 0);
        return sum + effOutstanding * ((Number(l.interest_rate) || 0) / 100);
      }, 0),
    );

    const byBank = new Map<string, number>();
    for (const loan of approvedLoans) {
      const eff = loan.status === 'lunas' ? 0 : Math.max(0, Number(loan.outstanding) || 0);
      byBank.set(loan.bank_name, (byBank.get(loan.bank_name) || 0) + eff);
    }
    const loan_composition = Array.from(byBank.entries())
      .map(([bank_name, outstanding]) => ({ bank_name, outstanding }))
      .sort((a, b) => b.outstanding - a.outstanding);

    let saldo_kas = prevDashboard?.saldo_kas || 0;
    let laba_bersih_ytd = prevDashboard?.laba_bersih_ytd ?? 0;

    if (accountingState) {
      const { pureEquity, incomeRealized, expenseRealized } =
        computeAccountingTotals(accountingState);
      // Real-time balance sheet cash identity so Kas Pembukuan === Kas Loan Ledger (Rp 0 gap)
      saldo_kas = Math.round(pureEquity + total_outstanding + incomeRealized - expenseRealized);
      laba_bersih_ytd = Math.round(incomeRealized - expenseRealized);
    }

    return {
      year: new Date().getFullYear(),
      as_of: new Date().toISOString().slice(0, 10),
      total_plafond,
      total_outstanding,
      beban_bunga_ytd: estimatedAnnualInterest,
      laba_bersih_ytd,
      saldo_kas,
      loan_composition,
      upcoming_installments: computeUpcomingInstallments(approvedLoans),
      recent_journals:
        prevDashboard?.recent_journals && prevDashboard.recent_journals.length > 0
          ? prevDashboard.recent_journals
          : createSeedJournals(),
    };
  }

  save(): void {
    safeAtomicWrite(getSyncFilePath(), this.record);
  }

  getPublicState(): LoanLedgerSyncState {
    return this.record.state;
  }

  appendSyncLog(entry: Omit<LoanLedgerSyncLogItem, 'id' | 'timestamp'>): void {
    const item: LoanLedgerSyncLogItem = {
      ...entry,
      id: `llsync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    this.record.state.syncHistory = [item, ...this.record.state.syncHistory].slice(0, 40);
  }

  private syncAccountDebtBalances(loans: LoanLedgerFacility[]): LoanLedgerAccount[] {
    const debtTotals = new Map<string, { name: string; balance: number }>();
    for (const loan of loans.filter(isApprovedRecord)) {
      const eff = loan.status === 'lunas' ? 0 : Math.max(0, Number(loan.outstanding) || 0);
      const existing = debtTotals.get(loan.account_debt_code);
      debtTotals.set(loan.account_debt_code, {
        name: loan.account_debt_name || existing?.name || `Hutang Bank - ${loan.bank_name}`,
        balance: (existing?.balance || 0) + eff,
      });
    }

    const baseAccounts = this.record.state.accounts.length > 0
      ? [...this.record.state.accounts]
      : createSeedInternalAccounts();

    // Update existing 2-2xxx liability accounts and add new codes if introduced
    const updated = baseAccounts.map((acc) => {
      if (acc.code.startsWith('2-2')) {
        const match = debtTotals.get(acc.code);
        return { ...acc, balance: match ? match.balance : 0 };
      }
      return acc;
    });

    for (const [code, info] of debtTotals.entries()) {
      if (!updated.some((a) => a.code === code)) {
        updated.push({
          id: `acc-${code}-${Date.now()}`,
          code,
          name: info.name,
          type: 'LIABILITAS',
          group: 'Liabilitas Jangka Panjang',
          normal_side: 'kredit',
          balance: info.balance,
        });
      }
    }
    return updated;
  }

  private syncCashCoaBalances(
    accounts: LoanLedgerAccount[],
    targetCashBalance: number,
  ): LoanLedgerAccount[] {
    const isCashAccount = (acc: LoanLedgerAccount): boolean =>
      acc.code.startsWith('1-1') &&
      (acc.code === '1-1001' ||
        acc.code === '1-1002' ||
        acc.code === '1-1003' ||
        /kas|bank/i.test(acc.name));

    const cashAccounts = accounts.filter(isCashAccount);
    if (cashAccounts.length === 0) {
      return [
        {
          id: 'acc-1-1001',
          code: '1-1001',
          name: 'Kas & Bank Operasional Terpadu',
          type: 'ASET',
          group: 'Aset Lancar',
          normal_side: 'debit',
          balance: Math.max(0, Math.round(targetCashBalance)),
        },
        ...accounts,
      ];
    }

    const currentCashTotal = cashAccounts.reduce(
      (sum, a) => sum + Math.max(0, Math.round(Number(a.balance) || 0)),
      0,
    );
    const diff = Math.round(targetCashBalance) - currentCashTotal;
    if (diff === 0) {
      return accounts;
    }

    // Reconcile cash CoA to primary operational bank/cash account (1-1002 > 1-1001 > first cash account)
    const primaryCash =
      cashAccounts.find((a) => a.code === '1-1002') ||
      cashAccounts.find((a) => a.code === '1-1001') ||
      cashAccounts[0];

    const otherCashSum = cashAccounts
      .filter((a) => a.code !== primaryCash.code)
      .reduce((sum, a) => sum + Math.max(0, Math.round(Number(a.balance) || 0)), 0);

    const nextPrimaryBalance = Math.max(0, Math.round(targetCashBalance) - otherCashSum);
    return accounts.map((acc) =>
      acc.code === primaryCash.code ? { ...acc, balance: nextPrimaryBalance } : acc,
    );
  }

  recalculateWithAccounting(
    accountingState?: CompanyAccountingState,
    triggeredBy?: string,
  ): LoanLedgerSyncState {
    const loans = this.record.state.loans;
    const dashboard = this.buildDashboardFromLoans(
      loans,
      this.record.state.dashboard,
      accountingState,
    );
    let accounts = this.syncAccountDebtBalances(loans);
    if (accountingState) {
      accounts = this.syncCashCoaBalances(accounts, dashboard.saldo_kas);
    }

    this.record.state = {
      ...this.record.state,
      connected: true,
      domainUrl: LOAN_LEDGER_INTERNAL_URL,
      connectedEmail: 'Modul Internal Aktif',
      connectedName: 'Buku Besar Pinjaman Internal',
      connectedRole: 'admin',
      lastSyncedAt: new Date().toISOString(),
      lastError: undefined,
      dashboard,
      accounts,
    };

    if (triggeredBy) {
      this.appendSyncLog({
        direction: 'pull',
        username: triggeredBy,
        amount: dashboard.saldo_kas,
        summary: `Rekonsiliasi Internal Loan Ledger: Plafon Rp ${Math.round(dashboard.total_plafond).toLocaleString('id-ID')} · Outstanding Rp ${Math.round(dashboard.total_outstanding).toLocaleString('id-ID')} · Kas Rp ${Math.round(dashboard.saldo_kas).toLocaleString('id-ID')}`,
      });
    }

    this.save();
    return this.record.state;
  }

  // Backward-compatible synchronous/async-safe wrapper for internal sync callers
  async syncAll(params?: {
    email?: string;
    password?: string;
    triggeredBy?: string;
    accountingState?: CompanyAccountingState;
  }): Promise<LoanLedgerSyncState> {
    return this.recalculateWithAccounting(params?.accountingState, params?.triggeredBy);
  }

  addLoan(
    rawInput: unknown,
    accountingState: CompanyAccountingState,
    triggeredBy: string,
    extra?: {
      approvalStatus?: DualControlStatus;
      dualControlRequestId?: string;
      skipSyncLog?: boolean;
    },
  ): { loan: LoanLedgerFacility; state: LoanLedgerSyncState } {
    const validated = validateLoanFacilityInput(rawInput);
    const newLoan: LoanLedgerFacility = {
      ...validated,
      id: `loan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...(extra?.approvalStatus ? { approvalStatus: extra.approvalStatus } : {}),
      ...(extra?.dualControlRequestId ? { dualControlRequestId: extra.dualControlRequestId } : {}),
    };
    const nextLoans = [newLoan, ...this.record.state.loans];
    this.record.state = {
      ...this.record.state,
      loans: nextLoans,
    };
    if (!extra?.skipSyncLog) {
      this.appendSyncLog({
        direction: 'push',
        username: triggeredBy,
        amount: newLoan.outstanding,
        summary: `Tambah fasilitas kredit ${newLoan.bank_name} (${newLoan.agreement_no}) · Plafon Rp ${Math.round(newLoan.plafond).toLocaleString('id-ID')} · Outstanding Rp ${Math.round(newLoan.outstanding).toLocaleString('id-ID')}`,
      });
    }
    const nextState = this.recalculateWithAccounting(accountingState);
    return { loan: newLoan, state: nextState };
  }

  updateLoan(
    id: string,
    rawInput: unknown,
    accountingState: CompanyAccountingState,
    triggeredBy: string,
  ): { before: LoanLedgerFacility; loan: LoanLedgerFacility; state: LoanLedgerSyncState } {
    const existing = this.record.state.loans.find((l) => l.id === id);
    if (!existing) {
      throw new Error('Data fasilitas kredit tidak ditemukan.');
    }
    const validated = validateLoanFacilityInput({ ...existing, ...(rawInput as object) });
    const updated: LoanLedgerFacility = {
      ...validated,
      id: existing.id,
    };
    this.record.state = {
      ...this.record.state,
      loans: this.record.state.loans.map((l) => (l.id === id ? updated : l)),
    };
    this.appendSyncLog({
      direction: 'push',
      username: triggeredBy,
      amount: updated.outstanding,
      summary: `Pembaruan fasilitas ${updated.bank_name} (${updated.agreement_no}) · Plafon Rp ${Math.round(updated.plafond).toLocaleString('id-ID')} · Outstanding Rp ${Math.round(updated.outstanding).toLocaleString('id-ID')} (${updated.interest_rate.toFixed(2)}%)`,
    });
    const nextState = this.recalculateWithAccounting(accountingState);
    return { before: existing, loan: updated, state: nextState };
  }

  deleteLoan(
    id: string,
    accountingState: CompanyAccountingState,
    triggeredBy: string,
  ): { deleted: LoanLedgerFacility; state: LoanLedgerSyncState } {
    const existing = this.record.state.loans.find((l) => l.id === id);
    if (!existing) {
      throw new Error('Data fasilitas kredit tidak ditemukan.');
    }
    this.record.state = {
      ...this.record.state,
      loans: this.record.state.loans.filter((l) => l.id !== id),
    };
    this.appendSyncLog({
      direction: 'push',
      username: triggeredBy,
      amount: existing.outstanding,
      summary: `Hapus fasilitas kredit ${existing.bank_name} (${existing.agreement_no}) · Outstanding sebelumnya Rp ${Math.round(existing.outstanding).toLocaleString('id-ID')}`,
    });
    const nextState = this.recalculateWithAccounting(accountingState);
    return { deleted: existing, state: nextState };
  }

  setLoanApprovalStatus(
    id: string,
    approvalStatus: DualControlStatus,
    accountingState: CompanyAccountingState,
    triggeredBy?: string,
  ): { loan: LoanLedgerFacility; state: LoanLedgerSyncState } {
    const existing = this.record.state.loans.find((l) => l.id === id);
    if (!existing) {
      throw new Error('Data fasilitas kredit tidak ditemukan.');
    }
    const updated: LoanLedgerFacility = {
      ...existing,
      approvalStatus,
    };
    this.record.state = {
      ...this.record.state,
      loans: this.record.state.loans.map((l) => (l.id === id ? updated : l)),
    };
    if (approvalStatus === 'approved' && triggeredBy) {
      this.appendSyncLog({
        direction: 'push',
        username: triggeredBy,
        amount: updated.outstanding,
        summary: `Persetujuan Dual Control fasilitas ${updated.bank_name} (${updated.agreement_no}) · Plafon Rp ${Math.round(updated.plafond).toLocaleString('id-ID')} · Outstanding Rp ${Math.round(updated.outstanding).toLocaleString('id-ID')}`,
      });
    }
    const nextState = this.recalculateWithAccounting(accountingState);
    return { loan: updated, state: nextState };
  }

  async pushJournalToLoanLedger(input: {
    triggeredBy: string;
    projectCode?: string;
    projectName?: string;
    date: string;
    description: string;
    amount: number;
    debitAccountCode: string;
    creditAccountCode: string;
    asDraft?: boolean;
    accountingState?: CompanyAccountingState;
  }): Promise<{
    voucherNo: string;
    status: string;
    state: LoanLedgerSyncState;
  }> {
    assertNoDangerousPayload(input.description, 'Keterangan Jurnal', { rejectAngleBrackets: true });
    assertNoDangerousPayload(input.debitAccountCode, 'Akun Debit', { rejectAngleBrackets: true });
    assertNoDangerousPayload(input.creditAccountCode, 'Akun Kredit', { rejectAngleBrackets: true });
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Nominal jurnal harus lebih besar dari Rp 0.');
    }
    if (!input.debitAccountCode || !input.creditAccountCode) {
      throw new Error('Akun Debit dan Akun Kredit wajib dipilih.');
    }
    if (input.debitAccountCode === input.creditAccountCode) {
      throw new Error('Akun Debit dan Akun Kredit tidak boleh sama.');
    }

    const existingJournals = this.record.state.dashboard?.recent_journals || createSeedJournals();
    const year = input.date.slice(0, 4) || String(new Date().getFullYear());
    const nextSeq = existingJournals.length + 124;
    const voucherNo = `JV-${year}-${String(nextSeq).padStart(4, '0')}`;
    const targetStatus = input.asDraft ? 'draft' : 'posted';

    const newJournal: LoanLedgerJournalSummary = {
      id: `jr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      voucher_no: voucherNo,
      date: input.date,
      description: sanitizeText(input.description, 300, {
        fieldLabel: 'Keterangan Jurnal',
        rejectAngleBrackets: true,
      }),
      status: targetStatus,
      total: Math.round(input.amount),
    };

    const nextJournals = [newJournal, ...existingJournals].slice(0, 40);
    if (this.record.state.dashboard) {
      this.record.state.dashboard = {
        ...this.record.state.dashboard,
        recent_journals: nextJournals,
      };
    }

    this.appendSyncLog({
      direction: 'push',
      username: input.triggeredBy,
      projectCode: input.projectCode,
      projectName: input.projectName,
      voucherNo,
      amount: input.amount,
      summary: `Posting jurnal internal ${voucherNo} (${targetStatus}) Rp ${Math.round(input.amount).toLocaleString('id-ID')} [${input.debitAccountCode} → ${input.creditAccountCode}]`,
    });

    const refreshedState = this.recalculateWithAccounting(input.accountingState);
    return {
      voucherNo,
      status: targetStatus,
      state: refreshedState,
    };
  }

  disconnect(): LoanLedgerSyncState {
    // Internal module remains active; reset only clears nothing external
    this.record.state = {
      ...this.record.state,
      connected: true,
      domainUrl: LOAN_LEDGER_INTERNAL_URL,
      lastError: undefined,
    };
    this.save();
    return this.record.state;
  }

  restorePublicState(
    nextState: LoanLedgerSyncState | null | undefined,
    accountingState?: CompanyAccountingState,
  ): LoanLedgerSyncState {
    const seedLoans = createSeedInternalLoans();
    const restoredLoans =
      nextState && Array.isArray(nextState.loans)
        ? nextState.loans.map((l, idx) => {
            const validated = validateLoanFacilityInput(l);
            return { ...validated, id: l.id || `loan-restored-${idx + 1}` };
          })
        : seedLoans;

    this.record.state = {
      connected: true,
      domainUrl: LOAN_LEDGER_INTERNAL_URL,
      connectedEmail: 'Modul Internal Aktif',
      connectedName: 'Buku Besar Pinjaman Internal',
      connectedRole: 'admin',
      lastSyncedAt: new Date().toISOString(),
      lastError: undefined,
      dashboard: this.buildDashboardFromLoans(
        restoredLoans,
        nextState?.dashboard,
        accountingState,
      ),
      loans: restoredLoans,
      budgets: nextState && Array.isArray(nextState.budgets) ? nextState.budgets : [],
      accounts:
        nextState && Array.isArray(nextState.accounts) && nextState.accounts.length > 0
          ? nextState.accounts
          : createSeedInternalAccounts(),
      syncHistory: nextState && Array.isArray(nextState.syncHistory) ? nextState.syncHistory : [],
    };
    this.save();
    return this.record.state;
  }

  applyConsolidatedMigration(params: {
    accounts?: Omit<LoanLedgerAccount, 'id'>[];
    loans?: Omit<LoanLedgerFacility, 'id'>[];
    journals?: Omit<LoanLedgerJournalSummary, 'id'>[];
    mode: 'merge' | 'replace';
    accountingState: CompanyAccountingState;
    triggeredBy: string;
  }): LoanLedgerSyncState {
    const validatedAccounts = (params.accounts || []).map((a) => validateCoaAccountInput(a));
    const validatedLoans = (params.loans || []).map((l) => validateLoanFacilityInput(l));
    const validatedJournals = (params.journals || []).map((j) => validateJournalSummaryInput(j));

    let nextAccounts =
      params.mode === 'replace' && validatedAccounts.length > 0
        ? []
        : [...this.record.state.accounts];

    for (const acc of validatedAccounts) {
      const idx = nextAccounts.findIndex((x) => x.code === acc.code);
      if (idx >= 0) {
        nextAccounts[idx] = { ...nextAccounts[idx], ...acc };
      } else {
        nextAccounts.push({
          ...acc,
          id: `acc-${acc.code.replace(/[^A-Za-z0-9-]/g, '')}-${Date.now()}`,
        });
      }
    }
    if (nextAccounts.length === 0) {
      nextAccounts = createSeedInternalAccounts();
    }

    let nextLoans: LoanLedgerFacility[] =
      params.mode === 'replace' && validatedLoans.length > 0
        ? []
        : [...this.record.state.loans];

    for (const loan of validatedLoans) {
      const idx = nextLoans.findIndex(
        (x) => x.agreement_no.toLowerCase() === loan.agreement_no.toLowerCase(),
      );
      if (idx >= 0) {
        nextLoans[idx] = {
          ...nextLoans[idx],
          ...loan,
          approvalStatus: 'approved',
        };
      } else {
        nextLoans.unshift({
          ...loan,
          id: `loan-mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          approvalStatus: 'approved',
        });
      }
    }

    const existingJournals =
      params.mode === 'replace' && validatedJournals.length > 0
        ? []
        : [...(this.record.state.dashboard?.recent_journals || createSeedJournals())];

    for (const jr of validatedJournals) {
      const idx = existingJournals.findIndex(
        (x) => x.voucher_no.toLowerCase() === jr.voucher_no.toLowerCase(),
      );
      if (idx >= 0) {
        existingJournals[idx] = { ...existingJournals[idx], ...jr };
      } else {
        existingJournals.unshift({
          ...jr,
          id: `jr-mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        });
      }
    }

    this.record.state = {
      ...this.record.state,
      accounts: nextAccounts,
      loans: nextLoans,
      dashboard: {
        ...(this.record.state.dashboard || {
          year: new Date().getFullYear(),
          as_of: new Date().toISOString().slice(0, 10),
          total_plafond: 0,
          total_outstanding: 0,
          beban_bunga_ytd: 0,
          laba_bersih_ytd: 0,
          saldo_kas: 0,
          loan_composition: [],
          upcoming_installments: [],
          recent_journals: [],
        }),
        recent_journals: existingJournals.slice(0, 80),
      },
    };

    const synced = this.recalculateWithAccounting(params.accountingState);
    this.appendSyncLog({
      direction: 'pull',
      username: params.triggeredBy,
      amount: synced.dashboard?.saldo_kas || 0,
      summary: `Konsolidasi Migrasi (${params.mode.toUpperCase()}): ${validatedAccounts.length} CoA · ${validatedLoans.length} Loan · ${validatedJournals.length} Jurnal · Kas Rp ${Math.round(synced.dashboard?.saldo_kas || 0).toLocaleString('id-ID')}`,
    });
    this.save();
    return this.record.state;
  }
}
