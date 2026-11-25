import { locales, type SupportedLanguage } from '../locales/index.ts';
import type {
  AccountingPeriodType,
  AhspRecipe,
  CapitalSourceType,
  CompanyAccountingState,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  ExpenseCategory,
  ExpensePaymentMethod,
  IncomePaymentStatus,
  LoanLedgerSyncState,
  RabProject,
  UnitPriceItem,
} from '../types/rab.ts';
import {
  type ComputedProjectSummary,
  computeProjectSummary,
  isApprovedRecord,
} from './calculations.ts';

export const CAPITAL_SOURCE_LABELS: Record<CapitalSourceType, string> = {
  pemilik: 'Modal Pemilik',
  investor: 'Modal Investor',
  lainnya: 'Laba Ditahan',
};

export const CAPITAL_SOURCE_LIST: CapitalSourceType[] = [
  'pemilik',
  'investor',
  'lainnya',
];

export const PERIOD_TYPE_LABELS: Record<AccountingPeriodType, string> = {
  harian: 'Harian',
  mingguan: 'Mingguan',
  bulanan: 'Bulanan',
  tahunan: 'Tahunan',
};

export const PERIOD_TYPE_LIST: AccountingPeriodType[] = [
  'harian',
  'mingguan',
  'bulanan',
  'tahunan',
];

export const INCOME_PAYMENT_STATUS_LIST: IncomePaymentStatus[] = [
  'Lunas',
  'Sebagian',
  'Belum Lunas',
];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  gaji_upah: 'Gaji dan upah karyawan',
  operasional: 'Operasional perusahaan',
  pembelian_material: 'Pembelian barang dan material',
  transportasi_bbm: 'Transportasi dan BBM',
  sewa_peralatan: 'Sewa tempat dan peralatan',
  administrasi: 'Biaya administrasi',
  biaya_proyek: 'Biaya proyek',
  tak_terduga: 'Biaya tak terduga',
  lainnya: 'Pengeluaran lainnya',
};

export const EXPENSE_CATEGORY_LIST: ExpenseCategory[] = [
  'gaji_upah',
  'operasional',
  'pembelian_material',
  'transportasi_bbm',
  'sewa_peralatan',
  'administrasi',
  'biaya_proyek',
  'tak_terduga',
  'lainnya',
];

export const PAYMENT_METHOD_LIST: ExpensePaymentMethod[] = [
  'Transfer Bank',
  'Tunai / Kas Kecil',
  'Cek / Giro',
  'Kartu Kredit / Debit',
  'QRIS / Virtual Account',
];

export interface ExpenseCategorySummary {
  category: ExpenseCategory;
  label: string;
  count: number;
  budget: number;
  realized: number;
  variance: number; // budget - realized
  utilizationPercent: number;
  status: 'Sesuai Anggaran' | 'Waspada (>=90%)' | 'Melebihi Anggaran';
}

export interface ProjectReconciliationItem {
  projectId: string;
  projectCode: string;
  projectName: string;
  status: RabProject['status'];
  rabBudget: number;
  rabSubtotal: number;
  rabActualCost: number;
  rabPhysicalProgress: number;
  accountingIncomeRealized: number;
  accountingIncomeBudget: number;
  accountingExpenseActual: number;
  accountingExpenseBudget: number;
  creditedDocsAmount: number;
  expenseGapVsRab: number; // rabActualCost - accountingExpenseActual
  isSynced: boolean;
}

export interface AccountingSummary {
  totalInitialCapital: number;
  capitalBySource: Record<CapitalSourceType, number>;
  capitalUsed: number;
  remainingUnusedCapital: number;
  capitalUtilizationPercent: number;

  totalIncomeBudget: number;
  totalIncomeRealized: number;
  incomeVariance: number; // realized - budget

  totalExpenseBudget: number;
  totalExpenseRealized: number;
  expenseVariance: number; // budget - realized

  totalCombinedBudget: number; // totalExpenseBudget
  totalCombinedRealized: number; // totalExpenseRealized
  remainingExpenseBudget: number; // totalExpenseBudget - totalExpenseRealized
  expenseAbsorptionPercent: number;

  operationalSurplusDeficit: number; // totalIncomeRealized - totalExpenseRealized
  currentCashBalance: number; // totalInitialCapital (Ekuitas) + loanLedgerOutstanding (Liabilitas Bank) + totalIncomeRealized - totalExpenseRealized

  rabTotalGrandBudget: number;
  rabTotalActualCost: number;
  rabProjectCount: number;

  accountingProjectIncomeTotal: number;
  accountingProjectExpenseTotal: number;
  accountingNonProjectExpenseTotal: number;
  rabVsAccountingExpenseGap: number;
  projectReconciliations: ProjectReconciliationItem[];

  loanLedgerConnected: boolean;
  loanLedgerPlafond: number;
  loanLedgerOutstanding: number; // Liabilitas / kewajiban pinjaman bank eksklusif dari Loan Ledger Internal RancangRAB Enterprise
  loanLedgerAvailablePlafond: number;
  loanLedgerCashBalance: number;
  loanLedgerInterestYtd: number;
  totalFundingEquityAndDebt: number; // totalInitialCapital + loanLedgerOutstanding
  debtToEquityRatio: number; // loanLedgerOutstanding / totalInitialCapital
  cashVsLedgerGap: number;
  combinedAvailableLiquidity: number;
  allModulesSynced: boolean;

  categorySummaries: ExpenseCategorySummary[];
  conditionLabel:
    | 'Sehat & Surplus Operasional'
    | 'Terkendali (Ditopang Modal)'
    | 'Waspada Serapan Anggaran'
    | 'Defisit / Overbudget';
  conditionDescription: string;
}

export function resolveExpenseBudgetStatus(
  budget: number,
  realized: number,
): 'Sesuai Anggaran' | 'Waspada (>=90%)' | 'Melebihi Anggaran' {
  if (budget <= 0 && realized > 0) return 'Melebihi Anggaran';
  if (realized > budget) return 'Melebihi Anggaran';
  if (budget > 0 && realized / budget >= 0.9) return 'Waspada (>=90%)';
  return 'Sesuai Anggaran';
}

export function computeAccountingSummary(
  state: CompanyAccountingState,
  projects: RabProject[] = [],
  unitPrices: UnitPriceItem[] = [],
  ahspRecipes: AhspRecipe[] = [],
  loanLedgerState?: LoanLedgerSyncState | null,
  precomputedPortfolio?: ComputedProjectSummary[],
  lang: SupportedLanguage = 'id',
): AccountingSummary {
  const t = locales[lang];
  const approvedCapitals = state.initialCapitals.filter(isApprovedRecord);
  const approvedIncomes = state.incomes.filter(isApprovedRecord);
  const approvedExpenses = state.expenses.filter(isApprovedRecord);
  const approvedProjects = projects.filter(isApprovedRecord);

  const capitalBySource: Record<CapitalSourceType, number> = {
    pemilik: 0,
    investor: 0,
    lainnya: 0,
  };
  for (const cap of approvedCapitals) {
    // Pinjaman bank merupakan liabilitas (Loan Ledger Internal RancangRAB Enterprise), tidak pernah digabung ke ekuitas modal awal
    if ((cap.sourceType as string) === 'pinjaman') continue;
    const key: CapitalSourceType =
      cap.sourceType === 'pemilik' || cap.sourceType === 'investor' ? cap.sourceType : 'lainnya';
    capitalBySource[key] = (capitalBySource[key] || 0) + (Number(cap.amount) || 0);
  }
  const totalInitialCapital =
    capitalBySource.pemilik + capitalBySource.investor + capitalBySource.lainnya;

  const totalIncomeBudget = approvedIncomes.reduce(
    (acc, it) => acc + (Number(it.budgetAmount) || 0),
    0,
  );
  const totalIncomeRealized = approvedIncomes.reduce(
    (acc, it) => acc + (Number(it.realizedAmount) || 0),
    0,
  );
  const incomeVariance = totalIncomeRealized - totalIncomeBudget;

  const totalExpenseBudget = approvedExpenses.reduce(
    (acc, it) => acc + (Number(it.budgetAmount) || 0),
    0,
  );
  const totalExpenseRealized = approvedExpenses.reduce(
    (acc, it) => acc + (Number(it.realizedAmount) || 0),
    0,
  );
  const expenseVariance = totalExpenseBudget - totalExpenseRealized;
  const remainingExpenseBudget = expenseVariance;

  const llDash = loanLedgerState?.dashboard;
  const loanLedgerConnected = Boolean(loanLedgerState?.connected && llDash);
  const loanLedgerPlafond = llDash?.total_plafond || 0;
  const loanLedgerOutstanding = llDash?.total_outstanding || 0;
  const loanLedgerAvailablePlafond = Math.max(0, loanLedgerPlafond - loanLedgerOutstanding);
  const loanLedgerCashBalance = llDash?.saldo_kas || 0;
  const loanLedgerInterestYtd = llDash?.beban_bunga_ytd || 0;

  const operationalSurplusDeficit = totalIncomeRealized - totalExpenseRealized;
  // Defisit arus kas operasional ditutup terlebih dahulu oleh liabilitas pinjaman bank Loan Ledger Internal, sisanya menggunakan ekuitas modal awal.
  const operationalCashDeficit = Math.max(0, totalExpenseRealized - totalIncomeRealized);
  const capitalUsed = Math.min(
    totalInitialCapital,
    Math.max(0, operationalCashDeficit - loanLedgerOutstanding),
  );
  const remainingUnusedCapital = Math.max(0, totalInitialCapital - capitalUsed);
  const capitalUtilizationPercent =
    totalInitialCapital > 0 ? (capitalUsed / totalInitialCapital) * 100 : 0;

  // Identitas Neraca Kas: Ekuitas Murni + Liabilitas Pinjaman Bank (Loan Ledger Internal) + Pemasukan Operasional - Pengeluaran Operasional
  const currentCashBalance =
    totalInitialCapital + loanLedgerOutstanding + totalIncomeRealized - totalExpenseRealized;
  const expenseAbsorptionPercent =
    totalExpenseBudget > 0 ? (totalExpenseRealized / totalExpenseBudget) * 100 : 0;

  const categorySummaries: ExpenseCategorySummary[] = EXPENSE_CATEGORY_LIST.map((cat) => {
    const matched = approvedExpenses.filter((e) => e.category === cat);
    const budget = matched.reduce((acc, it) => acc + (Number(it.budgetAmount) || 0), 0);
    const realized = matched.reduce((acc, it) => acc + (Number(it.realizedAmount) || 0), 0);
    const variance = budget - realized;
    const utilizationPercent = budget > 0 ? (realized / budget) * 100 : realized > 0 ? 100 : 0;
    return {
      category: cat,
      label: t.domain.expenseCategories[cat] || EXPENSE_CATEGORY_LABELS[cat],
      count: matched.length,
      budget,
      realized,
      variance,
      utilizationPercent,
      status: resolveExpenseBudgetStatus(budget, realized),
    };
  });

  let rabTotalGrandBudget = 0;
  let rabTotalActualCost = 0;
  const projectReconciliations: ProjectReconciliationItem[] = [];

  const precomputedMap = precomputedPortfolio
    ? new Map(precomputedPortfolio.map((s) => [s.project.id, s]))
    : null;

  for (const p of approvedProjects) {
    const s = precomputedMap?.get(p.id) || computeProjectSummary(p, unitPrices, ahspRecipes, lang);
    rabTotalGrandBudget += s.grandTotalBudget;
    rabTotalActualCost += s.totalActualCost;

    const projIncomes = approvedIncomes.filter((i) => i.projectId === p.id);
    const projExpenses = approvedExpenses.filter((e) => e.projectId === p.id);
    const accountingIncomeRealized = projIncomes.reduce(
      (acc, i) => acc + (Number(i.realizedAmount) || 0),
      0,
    );
    const accountingIncomeBudget = projIncomes.reduce(
      (acc, i) => acc + (Number(i.budgetAmount) || 0),
      0,
    );
    const accountingExpenseActual = projExpenses.reduce(
      (acc, e) => acc + (Number(e.realizedAmount) || 0),
      0,
    );
    const accountingExpenseBudget = projExpenses.reduce(
      (acc, e) => acc + (Number(e.budgetAmount) || 0),
      0,
    );
    const creditedDocsAmount = (p.documents || [])
      .filter((d) => d.category === 'bukti_pengkreditan')
      .reduce((acc, d) => acc + (typeof d.creditAmount === 'number' ? d.creditAmount : 0), 0);

    const expenseGapVsRab = Math.round(s.totalActualCost) - Math.round(accountingExpenseActual);
    projectReconciliations.push({
      projectId: p.id,
      projectCode: p.code,
      projectName: p.name,
      status: p.status,
      rabBudget: s.grandTotalBudget,
      rabSubtotal: s.subtotalBudget,
      rabActualCost: s.totalActualCost,
      rabPhysicalProgress: s.physicalProgressPercent,
      accountingIncomeRealized,
      accountingIncomeBudget,
      accountingExpenseActual,
      accountingExpenseBudget,
      creditedDocsAmount,
      expenseGapVsRab,
      isSynced: Math.abs(expenseGapVsRab) < 1000,
    });
  }

  const accountingProjectIncomeTotal = approvedIncomes
    .filter((i) => Boolean(i.projectId))
    .reduce((acc, i) => acc + (Number(i.realizedAmount) || 0), 0);
  const accountingProjectExpenseTotal = approvedExpenses
    .filter((e) => Boolean(e.projectId))
    .reduce((acc, e) => acc + (Number(e.realizedAmount) || 0), 0);
  const accountingNonProjectExpenseTotal = Math.max(
    0,
    totalExpenseRealized - accountingProjectExpenseTotal,
  );
  const rabVsAccountingExpenseGap =
    Math.round(rabTotalActualCost) - Math.round(accountingProjectExpenseTotal);

  const totalFundingEquityAndDebt = totalInitialCapital + loanLedgerOutstanding;
  const debtToEquityRatio =
    totalInitialCapital > 0 ? loanLedgerOutstanding / totalInitialCapital : 0;
  const cashVsLedgerGap = llDash
    ? Math.round(currentCashBalance) - Math.round(loanLedgerCashBalance)
    : 0;
  const combinedAvailableLiquidity = currentCashBalance + loanLedgerAvailablePlafond;

  const allModulesSynced =
    Math.abs(rabVsAccountingExpenseGap) < 1000 && (!llDash || Math.abs(cashVsLedgerGap) < 1000);

  let conditionLabel: AccountingSummary['conditionLabel'] = 'Sehat & Surplus Operasional';
  let conditionDescription = t.domain.accountingConditionsDesc.healthy;

  if (currentCashBalance < 0 || totalExpenseRealized > totalExpenseBudget) {
    conditionLabel = 'Defisit / Overbudget';
    conditionDescription =
      totalExpenseRealized > totalExpenseBudget
        ? t.domain.accountingConditionsDesc.overbudget
        : t.domain.accountingConditionsDesc.deficitCash;
  } else if (expenseAbsorptionPercent >= 90) {
    conditionLabel = 'Waspada Serapan Anggaran';
    conditionDescription = t.domain.accountingConditionsDesc.watchAbsorption;
  } else if (operationalSurplusDeficit < 0) {
    conditionLabel = 'Terkendali (Ditopang Modal)';
    conditionDescription = t.domain.accountingConditionsDesc.equityBacked;
  }

  return {
    totalInitialCapital,
    capitalBySource,
    capitalUsed,
    remainingUnusedCapital,
    capitalUtilizationPercent,
    totalIncomeBudget,
    totalIncomeRealized,
    incomeVariance,
    totalExpenseBudget,
    totalExpenseRealized,
    expenseVariance,
    totalCombinedBudget: totalExpenseBudget,
    totalCombinedRealized: totalExpenseRealized,
    remainingExpenseBudget,
    expenseAbsorptionPercent,
    operationalSurplusDeficit,
    currentCashBalance,
    rabTotalGrandBudget,
    rabTotalActualCost,
    rabProjectCount: approvedProjects.length,
    accountingProjectIncomeTotal,
    accountingProjectExpenseTotal,
    accountingNonProjectExpenseTotal,
    rabVsAccountingExpenseGap,
    projectReconciliations,
    loanLedgerConnected,
    loanLedgerPlafond,
    loanLedgerOutstanding,
    loanLedgerAvailablePlafond,
    loanLedgerCashBalance,
    loanLedgerInterestYtd,
    totalFundingEquityAndDebt,
    debtToEquityRatio,
    cashVsLedgerGap,
    combinedAvailableLiquidity,
    allModulesSynced,
    categorySummaries,
    conditionLabel,
    conditionDescription,
  };
}

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getIsoWeekKey(
  dateStr: string,
  lang: SupportedLanguage = 'id',
): { key: string; label: string } {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) {
    return { key: dateStr, label: dateStr };
  }
  const target = new Date(dt.valueOf());
  const dayNum = (dt.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNum + 3);
  const firstThursday = target.valueOf();
  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay() + 7) % 7));
  }
  const weekNo = 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
  const weekYear = target.getUTCFullYear();
  const months = lang === 'en' ? MONTHS_EN : MONTHS_ID;

  const monday = new Date(dt.valueOf());
  monday.setUTCDate(dt.getUTCDate() - dayNum);
  const sunday = new Date(monday.valueOf());
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const fmt = (d: Date) =>
    `${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]?.slice(0, 3) || ''}`;

  return {
    key: `${weekYear}-W${String(weekNo).padStart(2, '0')}`,
    label:
      lang === 'en'
        ? `Week ${weekNo}, ${weekYear} (${fmt(monday)} – ${fmt(sunday)})`
        : `Minggu ${weekNo}, ${weekYear} (${fmt(monday)} – ${fmt(sunday)})`,
  };
}

export function derivePeriodKeyAndLabel(
  dateStr: string,
  mode: AccountingPeriodType,
  lang: SupportedLanguage = 'id',
): { key: string; label: string } {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    return {
      key: dateStr || 'unknown',
      label: dateStr || (lang === 'en' ? 'Unknown' : 'Tidak Diketahui'),
    };
  }
  const months = lang === 'en' ? MONTHS_EN : MONTHS_ID;
  const year = dateStr.slice(0, 4);
  const monthNum = Number(dateStr.slice(5, 7));
  const day = dateStr.slice(8, 10);

  if (mode === 'harian') {
    const mShort = months[monthNum - 1]?.slice(0, 3) || dateStr.slice(5, 7);
    return {
      key: dateStr.slice(0, 10),
      label: `${day} ${mShort} ${year}`,
    };
  }
  if (mode === 'mingguan') {
    return getIsoWeekKey(dateStr.slice(0, 10), lang);
  }
  if (mode === 'bulanan') {
    const mName = months[monthNum - 1] || dateStr.slice(5, 7);
    return {
      key: `${year}-${dateStr.slice(5, 7)}`,
      label: `${mName} ${year}`,
    };
  }
  return {
    key: year,
    label: lang === 'en' ? `Year ${year}` : `Tahun ${year}`,
  };
}

export interface PeriodLedgerRow {
  periodKey: string;
  periodLabel: string;
  openingCapitalAndCash: number;
  capitalAddedInPeriod: number;
  incomeBudget: number;
  incomeRealized: number;
  expenseBudget: number;
  expenseRealized: number;
  netOperationalCashflow: number;
  endingBalance: number;
  incomes: CompanyIncomeEntry[];
  expenses: CompanyExpenseEntry[];
}

export function buildPeriodLedger(
  state: CompanyAccountingState,
  mode: AccountingPeriodType,
  loanLedgerState?: LoanLedgerSyncState | null,
  lang: SupportedLanguage = 'id',
): PeriodLedgerRow[] {
  const bucketMap = new Map<
    string,
    {
      periodKey: string;
      periodLabel: string;
      capitalAddedInPeriod: number;
      incomeBudget: number;
      incomeRealized: number;
      expenseBudget: number;
      expenseRealized: number;
      incomes: CompanyIncomeEntry[];
      expenses: CompanyExpenseEntry[];
    }
  >();

  const ensureBucket = (dateStr: string) => {
    const { key, label } = derivePeriodKeyAndLabel(dateStr, mode, lang);
    let b = bucketMap.get(key);
    if (!b) {
      b = {
        periodKey: key,
        periodLabel: label,
        capitalAddedInPeriod: 0,
        incomeBudget: 0,
        incomeRealized: 0,
        expenseBudget: 0,
        expenseRealized: 0,
        incomes: [],
        expenses: [],
      };
      bucketMap.set(key, b);
    }
    return b;
  };

  for (const cap of state.initialCapitals.filter(isApprovedRecord)) {
    if ((cap.sourceType as string) === 'pinjaman') continue;
    const b = ensureBucket(cap.date);
    b.capitalAddedInPeriod += Number(cap.amount) || 0;
  }

  for (const inc of state.incomes.filter(isApprovedRecord)) {
    const b = ensureBucket(inc.date);
    b.incomeBudget += Number(inc.budgetAmount) || 0;
    b.incomeRealized += Number(inc.realizedAmount) || 0;
    b.incomes.push(inc);
  }

  for (const exp of state.expenses.filter(isApprovedRecord)) {
    const b = ensureBucket(exp.date);
    b.expenseBudget += Number(exp.budgetAmount) || 0;
    b.expenseRealized += Number(exp.realizedAmount) || 0;
    b.expenses.push(exp);
  }

  const chronological = Array.from(bucketMap.values()).sort((a, b) =>
    a.periodKey.localeCompare(b.periodKey),
  );

  // Saldo kas awal periode membawa porsi likuiditas dari liabilitas pinjaman aktif (eksklusif Loan Ledger Internal)
  let runningBalance = loanLedgerState?.dashboard?.total_outstanding || 0;
  return chronological.map((row) => {
    const opening = runningBalance;
    const netOp = row.incomeRealized - row.expenseRealized;
    const ending = opening + row.capitalAddedInPeriod + netOp;
    runningBalance = ending;
    return {
      ...row,
      openingCapitalAndCash: opening,
      netOperationalCashflow: netOp,
      endingBalance: ending,
      incomes: [...row.incomes].sort((a, b) => b.date.localeCompare(a.date)),
      expenses: [...row.expenses].sort((a, b) => b.date.localeCompare(a.date)),
    };
  });
}

export function exportCsvRows(headers: string[], rows: (string | number)[][], fileName: string): void {
  const csv = [headers, ...rows]
    .map((row) =>
      row
        .map((cell) => {
          const s = String(cell ?? '');
          return s.includes(',') || s.includes('"') || s.includes('\n')
            ? `"${s.replace(/"/g, '""')}"`
            : s;
        })
        .join(','),
    )
    .join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
