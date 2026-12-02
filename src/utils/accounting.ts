import * as XLSX from 'xlsx';
import { locales, type SupportedLanguage } from '../locales/index.ts';
import type {
  AccountingPeriodType,
  AhspRecipe,
  CapitalSourceType,
  CoaCategory,
  CompanyAccountingState,
  CompanyCoaAccount,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  ExpenseCategory,
  ExpensePaymentMethod,
  GeneralJournalEntry,
  IncomePaymentStatus,
  LoanLedgerSyncState,
  PphTaxType,
  RabProject,
  TaxDeductibility,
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
  const escapeFormulaCell = (raw: string): string => {
    const trimmed = raw.trimStart();
    if (/^[=+\-@\t\r]/.test(trimmed)) {
      return `'${raw}`;
    }
    return raw;
  };
  const csv = [headers, ...rows]
    .map((row) =>
      row
        .map((cell) => {
          const s = typeof cell === 'number' ? String(cell) : escapeFormulaCell(String(cell ?? ''));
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

export interface CorporateExcelMetadata {
  companyName: string;
  reportTitle: string;
  documentRef: string;
  periodOrScope: string;
  printedAt: string;
  makerLabel: string;
  checkerLabel: string;
  approvalStatusLabel: string;
  approvalNote?: string;
  labels?: {
    docRef?: string;
    scope?: string;
    printedAt?: string;
    verificationStatus?: string;
    makerCheckerHeader?: string;
    makerBy?: string;
    checkerBy?: string;
    auditNote?: string;
    signatureLine?: string;
  };
}

export function generateCorporateDocRef(
  prefix: 'RAB' | 'FIN' | 'RPT' | 'TAX' | 'REV',
  codeOrScope: string,
  revisionOrTag?: string,
  dateIso?: string,
): string {
  const datePart = (dateIso || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const cleanCode =
    codeOrScope
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 18) || 'CORP';
  const revPart = revisionOrTag
    ? `/${revisionOrTag
        .toUpperCase()
        .replace(/[^A-Z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')}`
    : '';
  return `DOC/${prefix}/${cleanCode}${revPart}/${datePart}`;
}

export function exportExcelWorkbook(
  sheets: Array<{ sheetName: string; headers: string[]; rows: (string | number)[][] }>,
  fileName: string,
  corporateMeta?: CorporateExcelMetadata,
): void {
  const wb = XLSX.utils.book_new();
  const lbl = corporateMeta?.labels;
  for (const sheet of sheets) {
    const aoa: (string | number)[][] = [];
    if (corporateMeta) {
      aoa.push([corporateMeta.companyName.toUpperCase()]);
      aoa.push([corporateMeta.reportTitle]);
      aoa.push([
        lbl?.docRef || 'No. Referensi Dokumen',
        corporateMeta.documentRef,
        lbl?.scope || 'Periode / Ruang Lingkup',
        corporateMeta.periodOrScope,
      ]);
      aoa.push([
        lbl?.printedAt || 'Tanggal Cetak',
        corporateMeta.printedAt,
        lbl?.verificationStatus || 'Status Verifikasi',
        corporateMeta.approvalStatusLabel,
      ]);
      aoa.push([]);
    }

    aoa.push(sheet.headers);
    for (const r of sheet.rows) {
      aoa.push(r);
    }

    if (corporateMeta) {
      aoa.push([]);
      aoa.push([lbl?.makerCheckerHeader || 'VERIFIKASI & PARAF MEKANISME MAKER - CHECKER']);
      aoa.push([
        lbl?.makerBy || 'Dibuat Oleh (Maker)',
        corporateMeta.makerLabel,
        lbl?.checkerBy || 'Diperiksa / Disetujui (Checker)',
        corporateMeta.checkerLabel,
      ]);
      if (corporateMeta.approvalNote) {
        aoa.push([lbl?.auditNote || 'Catatan Audit / Pengesahan', corporateMeta.approvalNote]);
      }
      aoa.push([
        lbl?.signatureLine || 'Paraf / Tanda Tangan Digital',
        '________________________',
        lbl?.signatureLine || 'Paraf / Tanda Tangan Digital',
        '________________________',
      ]);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const colCount = Math.max(sheet.headers.length, corporateMeta ? 4 : sheet.headers.length);
    ws['!cols'] = Array.from({ length: colCount }, (_unused, idx) => {
      const headerCell = String(sheet.headers[idx] ?? '');
      const maxDataLen = Math.max(
        headerCell.length,
        ...aoa.slice(corporateMeta ? 5 : 1).map((r) => String(r[idx] ?? '').length),
      );
      return { wch: Math.min(48, Math.max(14, maxDataLen + 3)) };
    });
    const safeSheetName = sheet.sheetName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet1';
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
  }
  XLSX.writeFile(wb, fileName);
}

// ============================================================================
// FULL ACCOUNTING (COA, GENERAL JOURNAL, FINANCIAL STATEMENTS) & TAX ENGINE
// ============================================================================

export interface ResolvedTaxBreakdown {
  grossAmount: number;
  dppAmount: number;
  vatEnabled: boolean;
  vatRate: number;
  vatAmount: number;
  pphType: PphTaxType;
  pphRate: number;
  pphAmount: number;
  taxDeductibility: TaxDeductibility;
  taxInvoiceNo?: string;
}

export function resolveIncomeTaxBreakdown(income: CompanyIncomeEntry): ResolvedTaxBreakdown {
  const grossAmount = Math.max(0, Math.round(Number(income.realizedAmount) || 0));
  const hasExplicit = income.vatEnabled !== undefined;
  const vatEnabled = hasExplicit ? Boolean(income.vatEnabled) : true;
  const vatRate = vatEnabled ? Number(income.vatRate ?? 11) : 0;
  const dppAmount =
    vatEnabled && vatRate > 0 && grossAmount > 0
      ? Math.round((grossAmount * 100) / (100 + vatRate))
      : grossAmount;
  const vatAmount = vatEnabled && vatRate > 0 ? grossAmount - dppAmount : 0;

  const pphType: PphTaxType = hasExplicit
    ? income.pphType || 'none'
    : income.projectId
      ? 'pph_4_2'
      : 'none';
  const pphRate =
    pphType === 'none'
      ? 0
      : hasExplicit
        ? Number(income.pphRate ?? (pphType === 'pph_4_2' ? 2.65 : 2))
        : pphType === 'pph_4_2'
          ? 2.65
          : 2;
  const pphAmount =
    pphType !== 'none' && pphRate > 0 ? Math.round((dppAmount * pphRate) / 100) : 0;

  return {
    grossAmount,
    dppAmount,
    vatEnabled,
    vatRate,
    vatAmount,
    pphType,
    pphRate,
    pphAmount,
    taxDeductibility: 'deductible',
    taxInvoiceNo: income.taxInvoiceNo,
  };
}

export function resolveExpenseTaxBreakdown(expense: CompanyExpenseEntry): ResolvedTaxBreakdown {
  const grossAmount = Math.max(0, Math.round(Number(expense.realizedAmount) || 0));
  const hasExplicit =
    expense.vatEnabled !== undefined || expense.taxDeductibility !== undefined;

  const defaultVatCat =
    expense.category === 'pembelian_material' ||
    expense.category === 'biaya_proyek' ||
    expense.category === 'sewa_peralatan';

  const vatEnabled =
    expense.vatEnabled !== undefined ? Boolean(expense.vatEnabled) : defaultVatCat;
  const vatRate = vatEnabled ? Number(expense.vatRate ?? 11) : 0;
  const dppAmount =
    vatEnabled && vatRate > 0 && grossAmount > 0
      ? Math.round((grossAmount * 100) / (100 + vatRate))
      : grossAmount;
  const vatAmount = vatEnabled && vatRate > 0 ? grossAmount - dppAmount : 0;

  const defaultPphType: PphTaxType =
    expense.category === 'sewa_peralatan'
      ? 'pph_23'
      : expense.category === 'gaji_upah'
        ? 'pph_21'
        : 'none';

  const pphType: PphTaxType =
    expense.pphType !== undefined ? expense.pphType : hasExplicit ? 'none' : defaultPphType;
  const pphRate =
    pphType === 'none'
      ? 0
      : expense.pphRate !== undefined
        ? Number(expense.pphRate)
        : pphType === 'pph_23'
          ? 2
          : pphType === 'pph_21'
            ? 5
            : 2.65;
  const pphAmount =
    pphType !== 'none' && pphRate > 0 ? Math.round((dppAmount * pphRate) / 100) : 0;

  const taxDeductibility: TaxDeductibility =
    expense.taxDeductibility !== undefined
      ? expense.taxDeductibility
      : expense.category === 'tak_terduga'
        ? 'non_deductible'
        : 'deductible';

  return {
    grossAmount,
    dppAmount,
    vatEnabled,
    vatRate,
    vatAmount,
    pphType,
    pphRate,
    pphAmount,
    taxDeductibility,
    taxInvoiceNo: expense.taxInvoiceNo,
  };
}

function isWithinDateRange(dateStr: string, dateFrom?: string, dateTo?: string): boolean {
  if (!dateStr) return false;
  if (dateFrom && dateStr < dateFrom) return false;
  if (dateTo && dateStr > dateTo) return false;
  return true;
}

function mapExpenseCategoryToCoaCode(cat: ExpenseCategory): string {
  switch (cat) {
    case 'pembelian_material':
      return '5-1001';
    case 'biaya_proyek':
      return '5-1002';
    case 'sewa_peralatan':
    case 'transportasi_bbm':
      return '5-1003';
    case 'gaji_upah':
      return '6-1001';
    case 'operasional':
      return '6-1002';
    case 'administrasi':
      return '6-1003';
    case 'tak_terduga':
    case 'lainnya':
    default:
      return '6-3001';
  }
}

export function isCogsExpenseCategory(cat: ExpenseCategory): boolean {
  return (
    cat === 'pembelian_material' ||
    cat === 'biaya_proyek' ||
    cat === 'sewa_peralatan' ||
    cat === 'transportasi_bbm'
  );
}

export interface CoaLiveBalanceRow extends CompanyCoaAccount {
  totalDebit: number;
  totalCredit: number;
  liveBalance: number;
}

export function computeCoaLiveBalances(
  state: CompanyAccountingState,
  loanLedgerState?: LoanLedgerSyncState | null,
  asOfDate?: string,
): CoaLiveBalanceRow[] {
  const accounts = Array.isArray(state.chartOfAccounts) ? state.chartOfAccounts : [];
  const debits = new Map<string, number>();
  const credits = new Map<string, number>();
  const addDebit = (code: string, amt: number) => {
    if (!amt) return;
    debits.set(code, (debits.get(code) || 0) + Math.round(amt));
  };
  const addCredit = (code: string, amt: number) => {
    if (!amt) return;
    credits.set(code, (credits.get(code) || 0) + Math.round(amt));
  };

  for (const cap of (state.initialCapitals || []).filter(isApprovedRecord)) {
    if ((cap.sourceType as string) === 'pinjaman') continue;
    if (asOfDate && cap.date > asOfDate) continue;
    const amt = Math.max(0, Math.round(Number(cap.amount) || 0));
    addDebit('1-1001', amt);
    addCredit(cap.sourceType === 'lainnya' ? '3-2001' : '3-1001', amt);
  }

  const loanOutstanding = Math.max(
    0,
    Math.round(Number(loanLedgerState?.dashboard?.total_outstanding) || 0),
  );
  if (loanOutstanding > 0) {
    addDebit('1-1001', loanOutstanding);
    addCredit('2-2001', loanOutstanding);
  }

  for (const inc of (state.incomes || []).filter(isApprovedRecord)) {
    if (asOfDate && inc.date > asOfDate) continue;
    const tax = resolveIncomeTaxBreakdown(inc);
    addDebit('1-1001', tax.grossAmount);
    addCredit(inc.projectId ? '4-1001' : '4-2001', tax.dppAmount);
    if (tax.vatAmount > 0) {
      addCredit('2-1101', tax.vatAmount);
    }
    const unpaid =
      inc.paymentStatus !== 'Lunas'
        ? Math.max(0, Math.round((Number(inc.budgetAmount) || 0) - tax.grossAmount))
        : 0;
    if (unpaid > 0) {
      addDebit('1-1201', unpaid);
      addCredit('2-1301', unpaid);
    }
  }

  for (const exp of (state.expenses || []).filter(isApprovedRecord)) {
    if (asOfDate && exp.date > asOfDate) continue;
    const tax = resolveExpenseTaxBreakdown(exp);
    addCredit('1-1001', tax.grossAmount);
    addDebit(mapExpenseCategoryToCoaCode(exp.category), tax.dppAmount);
    if (tax.vatAmount > 0) {
      addDebit('1-1301', tax.vatAmount);
    }
  }

  for (const j of (state.journalEntries || []).filter((e) => e.status === 'posted')) {
    if (asOfDate && j.date > asOfDate) continue;
    for (const line of j.lines || []) {
      addDebit(line.accountCode, line.debit);
      addCredit(line.accountCode, line.credit);
    }
  }

  // Current net profit feeds 3-3001 summary balance
  let totalRevNet = 0;
  let totalExpAndCogsNet = 0;
  for (const acc of accounts) {
    const d = debits.get(acc.code) || 0;
    const c = credits.get(acc.code) || 0;
    if (acc.category === 'revenue') totalRevNet += c - d;
    if (acc.category === 'cogs' || acc.category === 'expense') totalExpAndCogsNet += d - c;
  }
  const currentNetProfit = totalRevNet - totalExpAndCogsNet;

  return accounts.map((acc) => {
    const totalDebit = debits.get(acc.code) || 0;
    const totalCredit = credits.get(acc.code) || 0;
    const open = Math.round(Number(acc.openingBalance) || 0);
    let liveBalance =
      acc.normalBalance === 'debit'
        ? open + totalDebit - totalCredit
        : open + totalCredit - totalDebit;
    if (acc.code === '3-3001') {
      liveBalance = open + currentNetProfit;
    }
    return {
      ...acc,
      totalDebit,
      totalCredit,
      liveBalance,
    };
  });
}

export interface StatementLineRow {
  code: string;
  name: string;
  source: string;
  amount: number;
}

export interface ComputedIncomeStatement {
  projectId: string | 'all';
  projectName?: string;
  projectCode?: string;
  revenueLines: StatementLineRow[];
  totalRevenue: number;
  cogsLines: StatementLineRow[];
  totalCogs: number;
  grossProfit: number;
  grossMarginPct: number;
  opexLines: StatementLineRow[];
  totalOpex: number;
  operatingIncome: number;
  otherLines: StatementLineRow[];
  totalOtherNet: number;
  preTaxProfit: number;
  taxLines: StatementLineRow[];
  totalTaxExpense: number;
  netProfit: number;
  netMarginPct: number;
  memoPphFinalWithheld: number;
  rabBenchmark?: {
    rabSubtotal: number;
    rabGrandTotal: number;
    wbsActualCost: number;
    billingProgressPct: number;
    cogsAbsorptionPct: number;
  };
}

export function computeIncomeStatement(
  state: CompanyAccountingState,
  projects: RabProject[],
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  options?: {
    projectId?: string;
    dateFrom?: string;
    dateTo?: string;
  },
): ComputedIncomeStatement {
  const projectId = options?.projectId && options.projectId !== 'all' ? options.projectId : 'all';
  const dateFrom = options?.dateFrom || undefined;
  const dateTo = options?.dateTo || undefined;
  const coaByCode = new Map((state.chartOfAccounts || []).map((a) => [a.code, a]));

  const revMap = new Map<string, { name: string; source: string; amount: number }>();
  const cogsMap = new Map<string, { name: string; source: string; amount: number }>();
  const opexMap = new Map<string, { name: string; source: string; amount: number }>();
  const otherMap = new Map<string, { name: string; source: string; amount: number }>();
  const taxMap = new Map<string, { name: string; source: string; amount: number }>();

  const bump = (
    map: Map<string, { name: string; source: string; amount: number }>,
    code: string,
    fallbackName: string,
    source: string,
    delta: number,
  ) => {
    if (!delta) return;
    const coa = coaByCode.get(code);
    const cur = map.get(code);
    if (cur) {
      cur.amount += Math.round(delta);
    } else {
      map.set(code, {
        name: coa?.name || fallbackName,
        source,
        amount: Math.round(delta),
      });
    }
  };

  let memoPphFinalWithheld = 0;

  for (const inc of (state.incomes || []).filter(isApprovedRecord)) {
    if (projectId !== 'all' && inc.projectId !== projectId) continue;
    if (!isWithinDateRange(inc.date, dateFrom, dateTo)) continue;
    const tax = resolveIncomeTaxBreakdown(inc);
    const code = inc.projectId ? '4-1001' : '4-2001';
    bump(
      revMap,
      code,
      inc.projectId ? 'Pendapatan Kontrak Proyek' : 'Pendapatan Lainnya',
      'Pemasukan (DPP Realisasi)',
      tax.dppAmount,
    );
    if (tax.pphType === 'pph_4_2') {
      memoPphFinalWithheld += tax.pphAmount;
    }
  }

  for (const exp of (state.expenses || []).filter(isApprovedRecord)) {
    if (projectId !== 'all' && exp.projectId !== projectId) continue;
    if (!isWithinDateRange(exp.date, dateFrom, dateTo)) continue;
    const tax = resolveExpenseTaxBreakdown(exp);
    const code = mapExpenseCategoryToCoaCode(exp.category);
    if (isCogsExpenseCategory(exp.category)) {
      bump(cogsMap, code, code, 'Pengeluaran Proyek (DPP)', tax.dppAmount);
    } else {
      bump(opexMap, code, code, 'Pengeluaran Operasional (DPP)', tax.dppAmount);
    }
  }

  for (const j of (state.journalEntries || []).filter((e) => e.status === 'posted')) {
    if (projectId !== 'all' && j.projectId !== projectId) continue;
    if (!isWithinDateRange(j.date, dateFrom, dateTo)) continue;
    for (const line of j.lines || []) {
      const coa = coaByCode.get(line.accountCode);
      const cat: CoaCategory | undefined = coa?.category;
      if (cat === 'revenue' || line.accountCode.startsWith('4-')) {
        const net = (line.credit || 0) - (line.debit || 0);
        if (line.accountCode === '4-2001') {
          bump(otherMap, line.accountCode, line.accountName, 'Jurnal Umum Non-Kas', net);
        } else {
          bump(revMap, line.accountCode, line.accountName, 'Jurnal Umum Non-Kas', net);
        }
      } else if (cat === 'cogs' || line.accountCode.startsWith('5-')) {
        const net = (line.debit || 0) - (line.credit || 0);
        bump(cogsMap, line.accountCode, line.accountName, 'Jurnal Umum Non-Kas', net);
      } else if (cat === 'expense' || line.accountCode.startsWith('6-') || line.accountCode.startsWith('7-')) {
        const net = (line.debit || 0) - (line.credit || 0);
        if (line.accountCode.startsWith('7-')) {
          bump(taxMap, line.accountCode, line.accountName, 'Jurnal Pajak', net);
        } else if (line.accountCode.startsWith('6-2')) {
          bump(otherMap, line.accountCode, line.accountName, 'Jurnal Bunga & Keuangan', -net);
        } else {
          bump(opexMap, line.accountCode, line.accountName, 'Jurnal Umum Non-Kas', net);
        }
      }
    }
  }

  const toRows = (map: Map<string, { name: string; source: string; amount: number }>): StatementLineRow[] =>
    Array.from(map.entries())
      .map(([code, v]) => ({ code, name: v.name, source: v.source, amount: v.amount }))
      .filter((r) => r.amount !== 0)
      .sort((a, b) => a.code.localeCompare(b.code));

  const revenueLines = toRows(revMap);
  const cogsLines = toRows(cogsMap);
  const opexLines = toRows(opexMap);
  const otherLines = toRows(otherMap);
  const taxLines = toRows(taxMap);

  const totalRevenue = revenueLines.reduce((s, r) => s + r.amount, 0);
  const totalCogs = cogsLines.reduce((s, r) => s + r.amount, 0);
  const grossProfit = totalRevenue - totalCogs;
  const grossMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;

  const totalOpex = opexLines.reduce((s, r) => s + r.amount, 0);
  const operatingIncome = grossProfit - totalOpex;

  const totalOtherNet = otherLines.reduce((s, r) => s + r.amount, 0);
  const preTaxProfit = operatingIncome + totalOtherNet;

  const totalTaxExpense = taxLines.reduce((s, r) => s + r.amount, 0);
  const netProfit = preTaxProfit - totalTaxExpense;
  const netMarginPct = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

  let rabBenchmark: ComputedIncomeStatement['rabBenchmark'];
  const selectedProj = projectId !== 'all' ? projects.find((p) => p.id === projectId) : undefined;
  const targetProjects = selectedProj ? [selectedProj] : projects.filter(isApprovedRecord);
  if (targetProjects.length > 0) {
    let rabSubtotal = 0;
    let rabGrandTotal = 0;
    let wbsActualCost = 0;
    for (const p of targetProjects) {
      const sum = computeProjectSummary(p, unitPrices, ahspRecipes);
      rabSubtotal += Math.round(sum.subtotalBudget);
      rabGrandTotal += Math.round(sum.grandTotalBudget);
      wbsActualCost += Math.round(sum.totalActualCost);
    }
    rabBenchmark = {
      rabSubtotal,
      rabGrandTotal,
      wbsActualCost,
      billingProgressPct: rabSubtotal > 0 ? (totalRevenue / rabSubtotal) * 100 : 0,
      cogsAbsorptionPct: rabSubtotal > 0 ? (totalCogs / rabSubtotal) * 100 : 0,
    };
  }

  return {
    projectId,
    projectName: selectedProj?.name,
    projectCode: selectedProj?.code,
    revenueLines,
    totalRevenue,
    cogsLines,
    totalCogs,
    grossProfit,
    grossMarginPct,
    opexLines,
    totalOpex,
    operatingIncome,
    otherLines,
    totalOtherNet,
    preTaxProfit,
    taxLines,
    totalTaxExpense,
    netProfit,
    netMarginPct,
    memoPphFinalWithheld,
    rabBenchmark,
  };
}

export interface ComputedBalanceSheet {
  asOfDate: string;
  currentAssets: StatementLineRow[];
  nonCurrentAssets: StatementLineRow[];
  totalAssets: number;
  currentLiabilities: StatementLineRow[];
  longTermLiabilities: StatementLineRow[];
  totalLiabilities: number;
  equityLines: StatementLineRow[];
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  equationGap: number;
}

export function computeBalanceSheet(
  state: CompanyAccountingState,
  projects: RabProject[],
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  loanLedgerState?: LoanLedgerSyncState | null,
  asOfDate?: string,
): ComputedBalanceSheet {
  const effectiveAsOf = asOfDate || new Date().toISOString().slice(0, 10);
  const coaRows = computeCoaLiveBalances(state, loanLedgerState, asOfDate || undefined);

  // Use Income Statement cumulative up to asOfDate so Equity Current Year Net Profit matches exact Balance Sheet identity
  const pnl = computeIncomeStatement(state, projects, unitPrices, ahspRecipes, {
    dateTo: asOfDate || undefined,
  });

  const currentAssets: StatementLineRow[] = [];
  const nonCurrentAssets: StatementLineRow[] = [];
  const currentLiabilities: StatementLineRow[] = [];
  const longTermLiabilities: StatementLineRow[] = [];
  const equityLines: StatementLineRow[] = [];

  for (const acc of coaRows) {
    if (acc.category === 'asset') {
      // Contra-asset like 1-2099 has normalBalance credit; on Balance Sheet Assets side it reduces Assets
      const signedAssetVal =
        acc.normalBalance === 'debit' ? acc.liveBalance : -acc.liveBalance;
      if (signedAssetVal === 0 && !['1-1001', '1-1201', '1-1301'].includes(acc.code)) continue;
      const row: StatementLineRow = {
        code: acc.code,
        name: acc.name,
        source: acc.subGroup,
        amount: signedAssetVal,
      };
      if (acc.code.startsWith('1-2') || acc.code.startsWith('1-3')) {
        nonCurrentAssets.push(row);
      } else {
        currentAssets.push(row);
      }
    } else if (acc.category === 'liability') {
      const signedLiabVal =
        acc.normalBalance === 'credit' ? acc.liveBalance : -acc.liveBalance;
      if (signedLiabVal === 0 && !['2-1101', '2-2001'].includes(acc.code)) continue;
      const row: StatementLineRow = {
        code: acc.code,
        name: acc.name,
        source: acc.subGroup,
        amount: signedLiabVal,
      };
      if (acc.code.startsWith('2-2')) {
        longTermLiabilities.push(row);
      } else {
        currentLiabilities.push(row);
      }
    } else if (acc.category === 'equity') {
      if (acc.code === '3-3001') {
        equityLines.push({
          code: acc.code,
          name: acc.name,
          source: acc.subGroup,
          amount: Math.round(Number(acc.openingBalance) || 0) + pnl.netProfit,
        });
      } else {
        const signedEqVal =
          acc.normalBalance === 'credit' ? acc.liveBalance : -acc.liveBalance;
        if (signedEqVal === 0 && !['3-1001', '3-2001'].includes(acc.code)) continue;
        equityLines.push({
          code: acc.code,
          name: acc.name,
          source: acc.subGroup,
          amount: signedEqVal,
        });
      }
    }
  }

  const totalAssets =
    currentAssets.reduce((s, r) => s + r.amount, 0) +
    nonCurrentAssets.reduce((s, r) => s + r.amount, 0);
  const totalLiabilities =
    currentLiabilities.reduce((s, r) => s + r.amount, 0) +
    longTermLiabilities.reduce((s, r) => s + r.amount, 0);
  const totalEquity = equityLines.reduce((s, r) => s + r.amount, 0);
  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
  const equationGap = totalAssets - totalLiabilitiesAndEquity;

  return {
    asOfDate: effectiveAsOf,
    currentAssets,
    nonCurrentAssets,
    totalAssets,
    currentLiabilities,
    longTermLiabilities,
    totalLiabilities,
    equityLines,
    totalEquity,
    totalLiabilitiesAndEquity,
    equationGap,
  };
}

export interface ComputedCashFlowStatement {
  operatingLines: StatementLineRow[];
  netOperatingCash: number;
  investingLines: StatementLineRow[];
  netInvestingCash: number;
  financingLines: StatementLineRow[];
  netFinancingCash: number;
  netCashChange: number;
  endingCashBalance: number;
}

export function computeCashFlowStatement(
  state: CompanyAccountingState,
  loanLedgerState?: LoanLedgerSyncState | null,
  dateFrom?: string,
  dateTo?: string,
): ComputedCashFlowStatement {
  const incomes = (state.incomes || []).filter(
    (i) => isApprovedRecord(i) && isWithinDateRange(i.date, dateFrom, dateTo),
  );
  const expenses = (state.expenses || []).filter(
    (e) => isApprovedRecord(e) && isWithinDateRange(e.date, dateFrom, dateTo),
  );
  const capitals = (state.initialCapitals || []).filter(
    (c) =>
      isApprovedRecord(c) &&
      (c.sourceType as string) !== 'pinjaman' &&
      isWithinDateRange(c.date, dateFrom, dateTo),
  );

  let cashFromIncomesDpp = 0;
  let cashFromVatOut = 0;
  for (const inc of incomes) {
    const t = resolveIncomeTaxBreakdown(inc);
    cashFromIncomesDpp += t.dppAmount;
    cashFromVatOut += t.vatAmount;
  }

  let cashOutCogsDpp = 0;
  let cashOutOpexDpp = 0;
  let cashOutVatIn = 0;
  for (const exp of expenses) {
    const t = resolveExpenseTaxBreakdown(exp);
    if (isCogsExpenseCategory(exp.category)) {
      cashOutCogsDpp += t.dppAmount;
    } else {
      cashOutOpexDpp += t.dppAmount;
    }
    cashOutVatIn += t.vatAmount;
  }

  // Non-cash journal movements touching fixed assets (1-2xxx excl. depreciation) vs financing/cash
  let journalCapexCashOut = 0;
  let journalCashAdjust = 0;
  for (const j of (state.journalEntries || []).filter(
    (e) => e.status === 'posted' && isWithinDateRange(e.date, dateFrom, dateTo),
  )) {
    for (const l of j.lines || []) {
      if (l.accountCode === '1-1001') {
        journalCashAdjust += (l.debit || 0) - (l.credit || 0);
      } else if (l.accountCode === '1-2001') {
        journalCapexCashOut += (l.debit || 0) - (l.credit || 0);
      }
    }
  }

  const operatingLines: StatementLineRow[] = [
    {
      code: 'CF-OP-01',
      name: 'Penerimaan Kas dari Termin Proyek & Pendapatan (DPP)',
      source: `${incomes.length} transaksi pemasukan`,
      amount: cashFromIncomesDpp,
    },
    {
      code: 'CF-OP-02',
      name: 'Penerimaan PPN Keluaran (11%) dari Pelanggan',
      source: 'PPN Keluaran Dipungut',
      amount: cashFromVatOut,
    },
    {
      code: 'CF-OP-03',
      name: 'Pembayaran Kas HPP Proyek (Material, Subkon, Sewa Alat)',
      source: 'Beban Langsung Proyek (DPP)',
      amount: -cashOutCogsDpp,
    },
    {
      code: 'CF-OP-04',
      name: 'Pembayaran Kas Beban Operasional, Gaji & Umum',
      source: 'Beban Operasional (DPP)',
      amount: -cashOutOpexDpp,
    },
    {
      code: 'CF-OP-05',
      name: 'Pembayaran PPN Masukan (11%) ke Pemasok/Vendor',
      source: 'PPN Masukan Kredit Pajak',
      amount: -cashOutVatIn,
    },
  ];
  if (journalCashAdjust !== 0) {
    operatingLines.push({
      code: 'CF-OP-06',
      name: 'Penyesuaian Kas Lainnya (Jurnal Umum)',
      source: 'Jurnal Umum Posted',
      amount: journalCashAdjust,
    });
  }

  const investingLines: StatementLineRow[] = [];
  if (journalCapexCashOut !== 0) {
    investingLines.push({
      code: 'CF-INV-01',
      name: 'Mutasi Perolehan / Pelepasan Aset Tetap & Alat Berat',
      source: 'Jurnal Aset Tetap 1-2001',
      amount: -journalCapexCashOut,
    });
  }

  const capitalAdditions = capitals.reduce(
    (s, c) => s + Math.max(0, Math.round(Number(c.amount) || 0)),
    0,
  );
  const loanOutstanding = Math.max(
    0,
    Math.round(Number(loanLedgerState?.dashboard?.total_outstanding) || 0),
  );

  const financingLines: StatementLineRow[] = [
    {
      code: 'CF-FIN-01',
      name: 'Setoran Modal Disetor & Saldo Laba Ditahan',
      source: `${capitals.length} entri modal`,
      amount: capitalAdditions,
    },
  ];
  if (!dateFrom && loanOutstanding > 0) {
    financingLines.push({
      code: 'CF-FIN-02',
      name: 'Saldo Pembiayaan Kredit Bank Aktif (Loan Ledger)',
      source: 'Outstanding Kredit Investasi & KMK',
      amount: loanOutstanding,
    });
  }

  const netOperatingCash = operatingLines.reduce((s, r) => s + r.amount, 0);
  const netInvestingCash = investingLines.reduce((s, r) => s + r.amount, 0);
  const netFinancingCash = financingLines.reduce((s, r) => s + r.amount, 0);
  const netCashChange = netOperatingCash + netInvestingCash + netFinancingCash;

  // Ending consolidated cash across full book up to dateTo
  const fullBsCash = computeCoaLiveBalances(state, loanLedgerState, dateTo).find(
    (a) => a.code === '1-1001',
  );
  const endingCashBalance = fullBsCash ? fullBsCash.liveBalance : netCashChange;

  return {
    operatingLines,
    netOperatingCash,
    investingLines,
    netInvestingCash,
    financingLines,
    netFinancingCash,
    netCashChange,
    endingCashBalance,
  };
}

export interface ComputedEquityChangeStatement {
  openingRetainedAndCapital: number;
  ownerCapitalAdditions: number;
  currentNetProfit: number;
  drawingsAndAdjustments: number;
  endingEquity: number;
}

export function computeEquityChangeStatement(
  state: CompanyAccountingState,
  projects: RabProject[],
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  dateFrom?: string,
  dateTo?: string,
): ComputedEquityChangeStatement {
  const capitals = (state.initialCapitals || []).filter(isApprovedRecord);
  let openingRetainedAndCapital = 0;
  let ownerCapitalAdditions = 0;

  for (const cap of capitals) {
    if ((cap.sourceType as string) === 'pinjaman') continue;
    if (dateTo && cap.date > dateTo) continue;
    const amt = Math.max(0, Math.round(Number(cap.amount) || 0));
    if (cap.sourceType === 'lainnya' || (dateFrom && cap.date < dateFrom)) {
      openingRetainedAndCapital += amt;
    } else {
      ownerCapitalAdditions += amt;
    }
  }

  const pnl = computeIncomeStatement(state, projects, unitPrices, ahspRecipes, {
    dateFrom,
    dateTo,
  });

  // Check any non-cash equity journals (e.g., 3-4001 drawings or direct equity adjustments)
  let drawingsAndAdjustments = 0;
  for (const j of (state.journalEntries || []).filter(
    (e) => e.status === 'posted' && isWithinDateRange(e.date, dateFrom, dateTo),
  )) {
    for (const l of j.lines || []) {
      if (l.accountCode.startsWith('3-') && l.accountCode !== '3-3001') {
        drawingsAndAdjustments += (l.credit || 0) - (l.debit || 0);
      }
    }
  }

  const endingEquity =
    openingRetainedAndCapital +
    ownerCapitalAdditions +
    pnl.netProfit +
    drawingsAndAdjustments;

  return {
    openingRetainedAndCapital,
    ownerCapitalAdditions,
    currentNetProfit: pnl.netProfit,
    drawingsAndAdjustments,
    endingEquity,
  };
}

export interface TaxTransactionRow {
  id: string;
  sourceType: 'income' | 'expense' | 'journal';
  date: string;
  refNo: string;
  description: string;
  projectId?: string;
  projectCode?: string;
  projectName?: string;
  dppAmount: number;
  vatDirection: 'out' | 'in' | 'none';
  vatRate: number;
  vatAmount: number;
  pphType: PphTaxType;
  pphRate: number;
  pphAmount: number;
  taxDeductibility: TaxDeductibility;
  taxInvoiceNo?: string;
  editable: boolean;
}

export interface ProjectTaxProjectionRow {
  projectId: string;
  projectCode: string;
  projectName: string;
  rabSubtotal: number;
  rabTaxPercent: number;
  rabEstimatedVat: number;
  realizedVatOut: number;
  realizedVatIn: number;
  realizedPphFinal: number;
}

export interface ComputedTaxRecap {
  totalVatOut: number;
  totalVatIn: number;
  netVatPayable: number; // positive = Kurang Bayar, negative = Lebih Bayar
  totalPphFinal42: number;
  totalPph21: number;
  totalPph23: number;
  totalDeductibleExpense: number;
  totalNonDeductibleExpense: number;
  commercialPreTaxProfit: number;
  fiscalProfitEstimate: number;
  projectProjections: ProjectTaxProjectionRow[];
  transactions: TaxTransactionRow[];
}

export function computeTaxRecapReport(
  state: CompanyAccountingState,
  projects: RabProject[],
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  options?: { dateFrom?: string; dateTo?: string; projectId?: string },
): ComputedTaxRecap {
  const projMap = new Map(projects.map((p) => [p.id, p]));
  const filterProjectId =
    options?.projectId && options.projectId !== 'all' ? options.projectId : undefined;
  const dateFrom = options?.dateFrom;
  const dateTo = options?.dateTo;

  const transactions: TaxTransactionRow[] = [];
  let totalVatOut = 0;
  let totalVatIn = 0;
  let totalPphFinal42 = 0;
  let totalPph21 = 0;
  let totalPph23 = 0;
  let totalDeductibleExpense = 0;
  let totalNonDeductibleExpense = 0;

  const projVatOut = new Map<string, number>();
  const projVatIn = new Map<string, number>();
  const projPph42 = new Map<string, number>();

  for (const inc of (state.incomes || []).filter(isApprovedRecord)) {
    if (filterProjectId && inc.projectId !== filterProjectId) continue;
    if (!isWithinDateRange(inc.date, dateFrom, dateTo)) continue;
    const tax = resolveIncomeTaxBreakdown(inc);
    const proj = inc.projectId ? projMap.get(inc.projectId) : undefined;
    totalVatOut += tax.vatAmount;
    if (tax.pphType === 'pph_4_2') {
      totalPphFinal42 += tax.pphAmount;
      if (inc.projectId) {
        projPph42.set(inc.projectId, (projPph42.get(inc.projectId) || 0) + tax.pphAmount);
      }
    } else if (tax.pphType === 'pph_23') {
      totalPph23 += tax.pphAmount;
    }
    if (inc.projectId && tax.vatAmount > 0) {
      projVatOut.set(inc.projectId, (projVatOut.get(inc.projectId) || 0) + tax.vatAmount);
    }

    transactions.push({
      id: inc.id,
      sourceType: 'income',
      date: inc.date,
      refNo: inc.transactionNo,
      description: `${inc.source} — ${inc.description}`,
      projectId: inc.projectId,
      projectCode: proj?.code,
      projectName: proj?.name,
      dppAmount: tax.dppAmount,
      vatDirection: tax.vatEnabled ? 'out' : 'none',
      vatRate: tax.vatRate,
      vatAmount: tax.vatAmount,
      pphType: tax.pphType,
      pphRate: tax.pphRate,
      pphAmount: tax.pphAmount,
      taxDeductibility: 'deductible',
      taxInvoiceNo: tax.taxInvoiceNo,
      editable: true,
    });
  }

  for (const exp of (state.expenses || []).filter(isApprovedRecord)) {
    if (filterProjectId && exp.projectId !== filterProjectId) continue;
    if (!isWithinDateRange(exp.date, dateFrom, dateTo)) continue;
    const tax = resolveExpenseTaxBreakdown(exp);
    const proj = exp.projectId ? projMap.get(exp.projectId) : undefined;
    totalVatIn += tax.vatAmount;
    if (tax.pphType === 'pph_4_2') totalPphFinal42 += tax.pphAmount;
    else if (tax.pphType === 'pph_21') totalPph21 += tax.pphAmount;
    else if (tax.pphType === 'pph_23') totalPph23 += tax.pphAmount;

    if (tax.taxDeductibility === 'non_deductible') {
      totalNonDeductibleExpense += tax.dppAmount;
    } else {
      totalDeductibleExpense += tax.dppAmount;
    }
    if (exp.projectId && tax.vatAmount > 0) {
      projVatIn.set(exp.projectId, (projVatIn.get(exp.projectId) || 0) + tax.vatAmount);
    }

    transactions.push({
      id: exp.id,
      sourceType: 'expense',
      date: exp.date,
      refNo: exp.receiptNo,
      description: exp.description,
      projectId: exp.projectId,
      projectCode: proj?.code,
      projectName: proj?.name,
      dppAmount: tax.dppAmount,
      vatDirection: tax.vatEnabled ? 'in' : 'none',
      vatRate: tax.vatRate,
      vatAmount: tax.vatAmount,
      pphType: tax.pphType,
      pphRate: tax.pphRate,
      pphAmount: tax.pphAmount,
      taxDeductibility: tax.taxDeductibility,
      taxInvoiceNo: tax.taxInvoiceNo,
      editable: true,
    });
  }

  for (const j of (state.journalEntries || []).filter((e) => e.status === 'posted')) {
    if (filterProjectId && j.projectId !== filterProjectId) continue;
    if (!isWithinDateRange(j.date, dateFrom, dateTo)) continue;
    const vatAmt = Math.max(0, Math.round(Number(j.vatAmount) || 0));
    const pphAmt = Math.max(0, Math.round(Number(j.pphAmount) || 0));
    const hasExpenseLine = (j.lines || []).some(
      (l) => l.accountCode.startsWith('5-') || l.accountCode.startsWith('6-'),
    );
    const expenseDebitSum = (j.lines || [])
      .filter((l) => l.accountCode.startsWith('5-') || l.accountCode.startsWith('6-'))
      .reduce((s, l) => s + Math.max(0, (l.debit || 0) - (l.credit || 0)), 0);

    if (j.vatType === 'vat_out') totalVatOut += vatAmt;
    else if (j.vatType === 'vat_in') totalVatIn += vatAmt;

    if (j.pphType === 'pph_4_2') totalPphFinal42 += pphAmt;
    else if (j.pphType === 'pph_21') totalPph21 += pphAmt;
    else if (j.pphType === 'pph_23') totalPph23 += pphAmt;

    if (hasExpenseLine && expenseDebitSum > 0) {
      if (j.taxDeductibility === 'non_deductible') {
        totalNonDeductibleExpense += expenseDebitSum;
      } else {
        totalDeductibleExpense += expenseDebitSum;
      }
    }

    if (vatAmt > 0 || pphAmt > 0 || (hasExpenseLine && expenseDebitSum > 0)) {
      const proj = j.projectId ? projMap.get(j.projectId) : undefined;
      transactions.push({
        id: j.id,
        sourceType: 'journal',
        date: j.date,
        refNo: j.journalNo,
        description: j.description,
        projectId: j.projectId,
        projectCode: proj?.code,
        projectName: proj?.name,
        dppAmount: expenseDebitSum > 0 ? expenseDebitSum : j.totalDebit,
        vatDirection:
          j.vatType === 'vat_out' ? 'out' : j.vatType === 'vat_in' ? 'in' : 'none',
        vatRate: vatAmt > 0 ? 11 : 0,
        vatAmount: vatAmt,
        pphType: j.pphType || 'none',
        pphRate: 0,
        pphAmount: pphAmt,
        taxDeductibility: j.taxDeductibility || 'deductible',
        taxInvoiceNo: j.referenceNo,
        editable: false,
      });
    }
  }

  transactions.sort((a, b) => b.date.localeCompare(a.date));

  const projectProjections: ProjectTaxProjectionRow[] = projects
    .filter(isApprovedRecord)
    .filter((p) => !filterProjectId || p.id === filterProjectId)
    .map((proj) => {
      const sum = computeProjectSummary(proj, unitPrices, ahspRecipes);
      return {
        projectId: proj.id,
        projectCode: proj.code,
        projectName: proj.name,
        rabSubtotal: Math.round(sum.subtotalBudget),
        rabTaxPercent: proj.taxPercent,
        rabEstimatedVat: Math.round(sum.taxAmount),
        realizedVatOut: projVatOut.get(proj.id) || 0,
        realizedVatIn: projVatIn.get(proj.id) || 0,
        realizedPphFinal: projPph42.get(proj.id) || 0,
      };
    });

  const pnl = computeIncomeStatement(state, projects, unitPrices, ahspRecipes, {
    projectId: filterProjectId,
    dateFrom,
    dateTo,
  });

  return {
    totalVatOut,
    totalVatIn,
    netVatPayable: totalVatOut - totalVatIn,
    totalPphFinal42,
    totalPph21,
    totalPph23,
    totalDeductibleExpense,
    totalNonDeductibleExpense,
    commercialPreTaxProfit: pnl.preTaxProfit,
    fiscalProfitEstimate: pnl.preTaxProfit + totalNonDeductibleExpense,
    projectProjections,
    transactions,
  };
}

