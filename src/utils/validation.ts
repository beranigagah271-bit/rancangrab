import { getIntlLocale, locales, type SupportedLanguage } from '../locales/index.ts';
import type {
  AccountingPeriodType,
  AhspComponent,
  AhspRecipe,
  CapitalSourceType,
  CoaCategory,
  CoaNormalBalance,
  CompanyAccountingState,
  CompanyCoaAccount,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  DailyFieldLogEntry,
  DualControlStatus,
  EmploymentStatus,
  ExpenseCategory,
  ExpensePaymentMethod,
  GeneralJournalEntry,
  GeneralJournalLine,
  GeneralJournalType,
  HrEmployee,
  HrJobDescription,
  HrPayrollItem,
  HrPayrollRun,
  HrSalaryStructure,
  IncomePaymentStatus,
  InitialCapitalEntry,
  JournalVatType,
  LoanLedgerAccount,
  LoanLedgerFacility,
  LoanLedgerJournalSummary,
  OrgHierarchyLevel,
  PipelineDeal,
  PipelineStage,
  PphTaxType,
  ProgressPeriod,
  ProjectSector,
  ProjectStatus,
  RabDatabaseState,
  RabLineItem,
  RabProject,
  RabRevisionSnapshot,
  RabRevisionSource,
  RabSourceType,
  ResourceCategory,
  TaxDeductibility,
  UnitPriceItem,
  UserRole,
  VendorProfile,
  VendorQualification,
  VendorStatus,
  VendorType,
  WbsDivision,
} from '../types/rab.ts';
import { computePayrollRunTotals, computeSalaryTotals } from './hr.ts';

function sanitizeDualControlStatus(raw: unknown): DualControlStatus | undefined {
  if (raw === 'pending_approval' || raw === 'approved' || raw === 'rejected') {
    return raw;
  }
  return undefined;
}

const VALID_SECTORS = new Set<ProjectSector>([
  'construction',
  'infrastructure',
  'mining',
  'epc_energy',
  'procurement',
  'it_digital',
  'maintenance',
  'agriculture',
  'export_import',
  'livestock',
]);

const VALID_STATUSES = new Set<ProjectStatus>([
  'Perencanaan',
  'Berjalan',
  'Review',
  'Selesai',
]);

const VALID_RESOURCE_CATEGORIES = new Set<ResourceCategory>([
  'material',
  'upah',
  'alat',
  'jasa',
]);

const VALID_CAPITAL_SOURCES = new Set<CapitalSourceType>(['pemilik', 'investor', 'lainnya']);

const VALID_PERIOD_TYPES = new Set<AccountingPeriodType>([
  'harian',
  'mingguan',
  'bulanan',
  'tahunan',
]);

const VALID_PAYMENT_STATUSES = new Set<IncomePaymentStatus>([
  'Lunas',
  'Sebagian',
  'Belum Lunas',
]);

const VALID_EXPENSE_CATEGORIES = new Set<ExpenseCategory>([
  'gaji_upah',
  'operasional',
  'pembelian_material',
  'transportasi_bbm',
  'sewa_peralatan',
  'administrasi',
  'biaya_proyek',
  'tak_terduga',
  'lainnya',
]);

const VALID_PAYMENT_METHODS = new Set<ExpensePaymentMethod>([
  'Transfer Bank',
  'Tunai / Kas Kecil',
  'Cek / Giro',
  'Kartu Kredit / Debit',
  'QRIS / Virtual Account',
]);

const MAX_CURRENCY_IDR = 100_000_000_000_000; // Rp 100 Triliun cap against overflow/bad input

const DANGEROUS_XSS_PATTERNS: RegExp[] = [
  /<\s*\/?\s*[a-zA-Z!?]/,
  /<[^>]*>/,
  /\b(?:javascript|vbscript)\s*:/i,
  /\bdata\s*:\s*text\/html/i,
  /\bon[a-z]{2,}\s*=/i,
  /\b(?:alert|confirm|prompt|eval|Function)\s*\(/,
  /\bdocument\s*\.\s*(?:cookie|write|location)\b/i,
  /\bwindow\s*\.\s*location\b/i,
  /\b(?:innerHTML|outerHTML|srcdoc)\b/i,
];

export function assertNoDangerousPayload(
  raw: unknown,
  fieldLabel = 'Input',
  opts?: { rejectAngleBrackets?: boolean; lang?: SupportedLanguage },
): void {
  if (typeof raw !== 'string') return;
  const lang = opts?.lang || 'id';
  const normalized = raw.replace(/\u0000/g, '');
  if (opts?.rejectAngleBrackets && /[<>]/.test(normalized)) {
    throw new Error(locales[lang].validation.invalidCharsError(fieldLabel));
  }
  for (const pattern of DANGEROUS_XSS_PATTERNS) {
    if (pattern.test(normalized)) {
      throw new Error(locales[lang].validation.invalidCharsError(fieldLabel));
    }
  }
}

export function sanitizeText(
  raw: unknown,
  maxLength = 300,
  options?: { allowNewlines?: boolean; fieldLabel?: string; rejectAngleBrackets?: boolean; lang?: SupportedLanguage },
): string {
  if (typeof raw !== 'string') return '';
  const lang = options?.lang || 'id';
  assertNoDangerousPayload(raw, options?.fieldLabel || locales[lang].validation.defaultTextFieldLabel, {
    rejectAngleBrackets: options?.rejectAngleBrackets,
    lang,
  });

  let cleaned = raw.replace(/\u0000/g, '');
  if (options?.allowNewlines) {
    cleaned = cleaned.replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  } else {
    cleaned = cleaned.replace(/[\u0001-\u001F\u007F]/g, ' ');
  }

  cleaned = options?.allowNewlines
    ? cleaned.replace(/[ \t]+/g, ' ').trim()
    : cleaned.replace(/\s+/g, ' ').trim();

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).trim();
  }
  return cleaned;
}

export function sanitizeCode(
  raw: unknown,
  label: string,
  maxLength = 50,
  lang: SupportedLanguage = 'id',
): string {
  const v = locales[lang].validation;
  assertNoDangerousPayload(raw, label, { rejectAngleBrackets: true, lang });
  const cleaned = sanitizeText(raw, maxLength, { fieldLabel: label, rejectAngleBrackets: true, lang });
  if (cleaned.length < 2) {
    throw new Error(v.requiredFieldError(label));
  }
  if (!/^[A-Za-z0-9._/\-\s]+$/.test(cleaned)) {
    throw new Error(v.invalidCodeError(label));
  }
  return cleaned;
}

export function sanitizeOptionalPhone(
  raw: unknown,
  label: string,
  lang: SupportedLanguage = 'id',
): string | undefined {
  const cleaned = sanitizeText(raw, 28, { fieldLabel: label, rejectAngleBrackets: true, lang });
  if (!cleaned) return undefined;
  if (!/^[0-9+\-().\s]{6,28}$/.test(cleaned)) {
    throw new Error(locales[lang].validation.invalidPhoneError(label));
  }
  return cleaned;
}

export function sanitizeOptionalEmail(
  raw: unknown,
  label: string,
  lang: SupportedLanguage = 'id',
): string | undefined {
  const cleaned = sanitizeText(raw, 140, { fieldLabel: label, rejectAngleBrackets: true, lang });
  if (!cleaned) return undefined;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) {
    throw new Error(
      lang === 'en'
        ? `${label} must be a valid email address.`
        : `${label} harus berupa alamat email yang valid.`,
    );
  }
  return cleaned;
}

export function validateStrictNumber(
  raw: unknown,
  opts: {
    label: string;
    min?: number;
    max?: number;
    allowZero?: boolean;
    integer?: boolean;
    lang?: SupportedLanguage;
  },
): number {
  const lang = opts.lang || 'id';
  const v = locales[lang].validation;
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (typeof num !== 'number' || !Number.isFinite(num)) {
    throw new Error(v.invalidNumberError(opts.label));
  }
  const min = opts.min ?? 0;
  const max = opts.max ?? MAX_CURRENCY_IDR;
  if (num < min) {
    throw new Error(v.minValueError(opts.label, min));
  }
  if (!opts.allowZero && num <= 0) {
    throw new Error(v.cannotBeZeroError(opts.label));
  }
  if (num > max) {
    throw new Error(v.maxValueError(opts.label, max.toLocaleString(getIntlLocale(lang))));
  }
  return opts.integer ? Math.round(num) : num;
}

export function validateIsoDate(
  raw: unknown,
  label: string,
  lang: SupportedLanguage = 'id',
): string {
  const v = locales[lang].validation;
  const str = sanitizeText(raw, 20, { fieldLabel: label, rejectAngleBrackets: true, lang });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw new Error(v.invalidDateFormatError(label));
  }
  const [yStr, mStr, dStr] = str.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
    throw new Error(v.invalidCalendarDateError(label));
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new Error(v.invalidCalendarDateError(label));
  }
  return str;
}

export function validateCompanyNameInput(raw: unknown, lang: SupportedLanguage = 'id'): string {
  const isEn = lang === 'en';
  const clean = sanitizeText(raw, 120, {
    fieldLabel: isEn ? 'Company Name' : 'Nama Perusahaan',
    rejectAngleBrackets: true,
    lang,
  });
  if (clean.length < 3) {
    throw new Error(
      isEn
        ? 'Company name must be at least 3 characters and contain no disallowed characters.'
        : 'Nama perusahaan minimal 3 karakter dan tidak boleh mengandung karakter terlarang.',
    );
  }
  return clean;
}

export function validateInitialCapitalInput(
  payload: {
    date?: unknown;
    referenceNo?: unknown;
    sourceType?: unknown;
    contributorName?: unknown;
    description?: unknown;
    amount?: unknown;
    notes?: unknown;
  },
  lang: SupportedLanguage = 'id',
): Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'> {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  const date = validateIsoDate(payload.date, v.capitalDateLabel, lang);
  const referenceNo = sanitizeCode(payload.referenceNo, v.capitalRefLabel, 50, lang);

  if (typeof payload.sourceType !== 'string' || !VALID_CAPITAL_SOURCES.has(payload.sourceType as CapitalSourceType)) {
    throw new Error(
      isEn
        ? 'Initial Capital type only supports Owner Capital, Investor Capital, or Other Equity. Bank loans must be recorded in the internal Loan Ledger module.'
        : 'Jenis Modal Awal hanya mendukung Modal Pemilik, Modal Investor, atau Laba Ditahan. Pinjaman bank wajib dicatat di modul Loan Ledger Internal.',
    );
  }
  const contributorName = sanitizeText(payload.contributorName, 160, {
    fieldLabel: v.capitalSourceLabel,
    rejectAngleBrackets: true,
    lang,
  });
  if (contributorName.length < 2) {
    throw new Error(v.requiredFieldError(v.capitalSourceLabel));
  }
  const description = sanitizeText(payload.description, 400, { lang });
  if (description.length < 3) {
    throw new Error(
      isEn
        ? 'Initial capital description must be at least 3 characters.'
        : 'Keterangan modal awal minimal 3 karakter.',
    );
  }
  const amount = validateStrictNumber(payload.amount, {
    label: v.capitalAmountLabel,
    min: 1,
    max: MAX_CURRENCY_IDR,
    allowZero: false,
    integer: true,
    lang,
  });
  const notes = sanitizeText(payload.notes, 400, { lang }) || undefined;

  return {
    date,
    referenceNo,
    sourceType: payload.sourceType as CapitalSourceType,
    contributorName,
    description,
    amount,
    notes,
  };
}

const VALID_PPH_TYPES = new Set<PphTaxType>(['none', 'pph_4_2', 'pph_21', 'pph_23']);
const VALID_DEDUCTIBILITIES = new Set<TaxDeductibility>(['deductible', 'non_deductible']);
const VALID_COMPANY_COA_CATEGORIES = new Set<CoaCategory>([
  'asset',
  'liability',
  'equity',
  'revenue',
  'cogs',
  'expense',
]);
const VALID_JOURNAL_TYPES = new Set<GeneralJournalType>([
  'non_cash',
  'adjustment',
  'depreciation',
  'accrual',
  'tax',
  'reclassification',
  'payroll',
]);
const VALID_JOURNAL_VAT_TYPES = new Set<JournalVatType>(['none', 'vat_in', 'vat_out']);

function parseTaxFieldsForTransaction(
  payload: Record<string, unknown>,
  grossAmount: number,
  options: {
    isIncome: boolean;
    expenseCategory?: ExpenseCategory;
    hasProject: boolean;
    lang: SupportedLanguage;
  },
): {
  vatEnabled?: boolean;
  vatRate?: number;
  vatAmount?: number;
  dppAmount?: number;
  pphType?: PphTaxType;
  pphRate?: number;
  pphAmount?: number;
  taxDeductibility?: TaxDeductibility;
  taxInvoiceNo?: string;
} {
  const { isIncome, expenseCategory, hasProject, lang } = options;
  const hasExplicitTax =
    payload.vatEnabled !== undefined ||
    payload.vatRate !== undefined ||
    payload.pphType !== undefined ||
    payload.taxDeductibility !== undefined ||
    payload.taxInvoiceNo !== undefined;

  if (!hasExplicitTax) {
    return {};
  }

  const vatEnabled = Boolean(payload.vatEnabled);
  const vatRate = vatEnabled
    ? validateStrictNumber(payload.vatRate ?? 11, {
        label: lang === 'en' ? 'VAT Rate (%)' : 'Tarif PPN (%)',
        min: 0,
        max: 25,
        allowZero: true,
        lang,
      })
    : 0;

  let dppAmount = grossAmount;
  let vatAmount = 0;
  if (vatEnabled && vatRate > 0 && grossAmount > 0) {
    dppAmount = Math.round((grossAmount * 100) / (100 + vatRate));
    vatAmount = grossAmount - dppAmount;
  }

  const rawPphType = typeof payload.pphType === 'string' ? payload.pphType : 'none';
  let pphType: PphTaxType = VALID_PPH_TYPES.has(rawPphType as PphTaxType)
    ? (rawPphType as PphTaxType)
    : 'none';
  if (isIncome && pphType === 'pph_21') {
    pphType = 'none';
  }

  const defaultPphRate =
    pphType === 'pph_4_2'
      ? hasProject
        ? 2.65
        : 2.65
      : pphType === 'pph_23'
        ? 2
        : pphType === 'pph_21'
          ? 5
          : 0;

  const pphRate =
    pphType !== 'none'
      ? validateStrictNumber(payload.pphRate ?? defaultPphRate, {
          label: lang === 'en' ? 'PPh Rate (%)' : 'Tarif PPh (%)',
          min: 0,
          max: 35,
          allowZero: true,
          lang,
        })
      : 0;

  const pphAmount =
    pphType !== 'none' && pphRate > 0 ? Math.round((dppAmount * pphRate) / 100) : 0;

  const taxInvoiceNo = sanitizeText(payload.taxInvoiceNo, 60, {
    fieldLabel: lang === 'en' ? 'Tax Invoice No.' : 'No. Faktur Pajak',
    rejectAngleBrackets: true,
    lang,
  }) || undefined;

  let taxDeductibility: TaxDeductibility | undefined;
  if (!isIncome) {
    const rawDed = typeof payload.taxDeductibility === 'string' ? payload.taxDeductibility : undefined;
    if (rawDed && VALID_DEDUCTIBILITIES.has(rawDed as TaxDeductibility)) {
      taxDeductibility = rawDed as TaxDeductibility;
    } else {
      taxDeductibility = expenseCategory === 'tak_terduga' ? 'non_deductible' : 'deductible';
    }
  }

  return {
    vatEnabled,
    vatRate,
    vatAmount,
    dppAmount,
    pphType,
    pphRate,
    pphAmount,
    ...(taxDeductibility ? { taxDeductibility } : {}),
    ...(taxInvoiceNo ? { taxInvoiceNo } : {}),
  };
}

export function validateCompanyIncomeInput(
  payload: {
    date?: unknown;
    transactionNo?: unknown;
    source?: unknown;
    description?: unknown;
    periodType?: unknown;
    periodLabel?: unknown;
    budgetAmount?: unknown;
    realizedAmount?: unknown;
    paymentStatus?: unknown;
    projectId?: unknown;
    notes?: unknown;
    vatEnabled?: unknown;
    vatRate?: unknown;
    pphType?: unknown;
    pphRate?: unknown;
    taxInvoiceNo?: unknown;
  },
  lang: SupportedLanguage = 'id',
): Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'> {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  const date = validateIsoDate(payload.date, v.incomeDateLabel, lang);
  const transactionNo = sanitizeCode(payload.transactionNo, v.incomeRefLabel, 50, lang);
  const source = sanitizeText(payload.source, 160, { lang });
  if (source.length < 2) {
    throw new Error(v.requiredFieldError(v.incomeSourceLabel));
  }
  const description = sanitizeText(payload.description, 400, { lang });
  if (description.length < 3) {
    throw new Error(
      isEn
        ? 'Income description must be at least 3 characters.'
        : 'Keterangan pemasukan minimal 3 karakter.',
    );
  }

  const periodType: AccountingPeriodType =
    typeof payload.periodType === 'string' && VALID_PERIOD_TYPES.has(payload.periodType as AccountingPeriodType)
      ? (payload.periodType as AccountingPeriodType)
      : 'bulanan';

  const paymentStatus: IncomePaymentStatus =
    typeof payload.paymentStatus === 'string' &&
    VALID_PAYMENT_STATUSES.has(payload.paymentStatus as IncomePaymentStatus)
      ? (payload.paymentStatus as IncomePaymentStatus)
      : 'Lunas';

  const budgetAmount = validateStrictNumber(payload.budgetAmount ?? 0, {
    label: v.incomeBudgetLabel,
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });
  const realizedAmount = validateStrictNumber(payload.realizedAmount ?? 0, {
    label: v.incomeRealizedLabel,
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });

  if (budgetAmount === 0 && realizedAmount === 0) {
    throw new Error(
      isEn
        ? 'Either target budget or realized income must be greater than Rp 0.'
        : 'Target rencana atau realisasi pemasukan harus lebih dari Rp 0.',
    );
  }
  if (paymentStatus === 'Lunas' && realizedAmount <= 0) {
    throw new Error(
      isEn
        ? 'Paid in Full status requires realized income greater than Rp 0.'
        : 'Status Lunas mewajibkan nominal realisasi pemasukan lebih besar dari Rp 0.',
    );
  }

  const periodLabel = sanitizeText(payload.periodLabel, 60, { lang }) || undefined;
  const projectId = sanitizeText(payload.projectId, 80, { lang }) || undefined;
  const notes = sanitizeText(payload.notes, 400, { lang }) || undefined;
  const taxFields = parseTaxFieldsForTransaction(payload as Record<string, unknown>, realizedAmount, {
    isIncome: true,
    hasProject: Boolean(projectId),
    lang,
  });

  return {
    date,
    transactionNo,
    source,
    description,
    periodType,
    periodLabel,
    budgetAmount,
    realizedAmount,
    paymentStatus,
    projectId,
    notes,
    ...(taxFields.vatEnabled !== undefined
      ? {
          vatEnabled: taxFields.vatEnabled,
          vatRate: taxFields.vatRate,
          vatAmount: taxFields.vatAmount,
          dppAmount: taxFields.dppAmount,
          pphType:
            taxFields.pphType === 'pph_4_2' || taxFields.pphType === 'pph_23'
              ? taxFields.pphType
              : 'none',
          pphRate: taxFields.pphRate,
          pphAmount: taxFields.pphAmount,
          taxInvoiceNo: taxFields.taxInvoiceNo,
        }
      : {}),
  };
}

export function validateCompanyExpenseInput(
  payload: {
    date?: unknown;
    receiptNo?: unknown;
    category?: unknown;
    description?: unknown;
    periodType?: unknown;
    periodLabel?: unknown;
    budgetAmount?: unknown;
    realizedAmount?: unknown;
    paymentMethod?: unknown;
    proofNote?: unknown;
    projectId?: unknown;
    vendorId?: unknown;
    vendorName?: unknown;
    notes?: unknown;
    vatEnabled?: unknown;
    vatRate?: unknown;
    pphType?: unknown;
    pphRate?: unknown;
    taxDeductibility?: unknown;
    taxInvoiceNo?: unknown;
  },
  lang: SupportedLanguage = 'id',
): Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'> {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  const date = validateIsoDate(payload.date, v.expenseDateLabel, lang);
  const receiptNo = sanitizeCode(payload.receiptNo, v.expenseProofNoteLabel, 50, lang);

  if (
    typeof payload.category !== 'string' ||
    !VALID_EXPENSE_CATEGORIES.has(payload.category as ExpenseCategory)
  ) {
    throw new Error(
      isEn ? 'Invalid expense category.' : 'Kategori pengeluaran tidak valid.',
    );
  }

  const description = sanitizeText(payload.description, 400, { lang });
  if (description.length < 3) {
    throw new Error(
      isEn
        ? 'Expense description must be at least 3 characters.'
        : 'Keterangan pengeluaran minimal 3 karakter.',
    );
  }

  const periodType: AccountingPeriodType =
    typeof payload.periodType === 'string' && VALID_PERIOD_TYPES.has(payload.periodType as AccountingPeriodType)
      ? (payload.periodType as AccountingPeriodType)
      : 'bulanan';

  if (
    typeof payload.paymentMethod !== 'string' ||
    !VALID_PAYMENT_METHODS.has(payload.paymentMethod as ExpensePaymentMethod)
  ) {
    throw new Error(v.expenseInvalidMethodError);
  }

  const budgetAmount = validateStrictNumber(payload.budgetAmount ?? 0, {
    label: v.expenseBudgetLabel,
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });
  const realizedAmount = validateStrictNumber(payload.realizedAmount ?? 0, {
    label: v.expenseRealizedLabel,
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });

  if (budgetAmount === 0 && realizedAmount === 0) {
    throw new Error(
      isEn
        ? 'Either expense budget ceiling or realized expense must be greater than Rp 0.'
        : 'Nominal anggaran atau realisasi pengeluaran harus lebih dari Rp 0.',
    );
  }

  const proofNote = sanitizeText(payload.proofNote, 200, { lang }) || v.defaultProofAttached;
  const periodLabel = sanitizeText(payload.periodLabel, 60, { lang }) || undefined;
  const projectId = sanitizeText(payload.projectId, 80, { lang }) || undefined;
  const vendorId = sanitizeText(payload.vendorId, 80, { lang }) || undefined;
  const vendorName = sanitizeText(payload.vendorName, 160, {
    fieldLabel: lang === 'en' ? 'Vendor Name' : 'Nama Vendor',
    rejectAngleBrackets: true,
    lang,
  }) || undefined;
  const notes = sanitizeText(payload.notes, 400, { lang }) || undefined;
  const taxFields = parseTaxFieldsForTransaction(payload as Record<string, unknown>, realizedAmount, {
    isIncome: false,
    expenseCategory: payload.category as ExpenseCategory,
    hasProject: Boolean(projectId),
    lang,
  });

  return {
    date,
    receiptNo,
    category: payload.category as ExpenseCategory,
    description,
    periodType,
    periodLabel,
    budgetAmount,
    realizedAmount,
    paymentMethod: payload.paymentMethod as ExpensePaymentMethod,
    proofNote,
    projectId,
    ...(vendorId ? { vendorId } : {}),
    ...(vendorName ? { vendorName } : {}),
    notes,
    ...(taxFields.vatEnabled !== undefined || taxFields.taxDeductibility !== undefined
      ? taxFields
      : {}),
  };
}

export function validateUnitPriceInput(
  payload: {
    code?: unknown;
    name?: unknown;
    category?: unknown;
    unit?: unknown;
    basePrice?: unknown;
    supplier?: unknown;
    vendorId?: unknown;
    vendorName?: unknown;
    regionNote?: unknown;
    sectorTags?: unknown;
  },
  lang: SupportedLanguage = 'id',
): Omit<UnitPriceItem, 'id' | 'updatedAt' | 'priceHistory'> {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  const code = sanitizeCode(payload.code, v.unitPriceCodeLabel, 40, lang);
  const name = sanitizeText(payload.name, 200, { lang });
  if (name.length < 2) {
    throw new Error(v.requiredFieldError(v.unitPriceNameLabel));
  }
  if (
    typeof payload.category !== 'string' ||
    !VALID_RESOURCE_CATEGORIES.has(payload.category as ResourceCategory)
  ) {
    throw new Error(
      isEn
        ? 'Resource category must be material, labor (upah), equipment (alat), or services (jasa).'
        : 'Kategori sumber daya harus berupa material, upah, alat, atau jasa.',
    );
  }
  const unit = sanitizeText(payload.unit, 30, { lang });
  if (!unit) {
    throw new Error(v.requiredFieldError(v.unitPriceUnitLabel));
  }
  const basePrice = validateStrictNumber(payload.basePrice, {
    label: v.unitPricePriceLabel,
    min: 1,
    max: MAX_CURRENCY_IDR,
    allowZero: false,
    integer: true,
    lang,
  });
  const supplier = sanitizeText(payload.supplier, 150, { lang }) || v.defaultSupplier;
  const vendorId = sanitizeText(payload.vendorId, 80, { lang }) || undefined;
  const vendorName = sanitizeText(payload.vendorName, 160, {
    fieldLabel: lang === 'en' ? 'Vendor Name' : 'Nama Vendor',
    rejectAngleBrackets: true,
    lang,
  }) || undefined;
  const regionNote = sanitizeText(payload.regionNote, 150, { lang }) || v.defaultRegionNote;
  const rawTags = Array.isArray(payload.sectorTags) ? payload.sectorTags : ['construction'];
  const sectorTags = rawTags.filter(
    (s): s is ProjectSector => typeof s === 'string' && VALID_SECTORS.has(s as ProjectSector),
  );

  return {
    code,
    name,
    category: payload.category as ResourceCategory,
    unit,
    basePrice,
    supplier,
    ...(vendorId ? { vendorId } : {}),
    ...(vendorName ? { vendorName } : {}),
    regionNote,
    sectorTags: sectorTags.length > 0 ? sectorTags : ['construction'],
  };
}

export function validateAhspInput(
  payload: {
    code?: unknown;
    name?: unknown;
    sector?: unknown;
    outputUnit?: unknown;
    overheadPercent?: unknown;
    components?: unknown;
    notes?: unknown;
  },
  lang: SupportedLanguage = 'id',
): Omit<AhspRecipe, 'id'> {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  const code = sanitizeCode(payload.code, v.ahspCodeLabel, 40, lang);
  const name = sanitizeText(payload.name, 200, { lang });
  if (name.length < 2) {
    throw new Error(v.requiredFieldError(v.ahspNameLabel));
  }
  const sector: ProjectSector =
    typeof payload.sector === 'string' && VALID_SECTORS.has(payload.sector as ProjectSector)
      ? (payload.sector as ProjectSector)
      : 'construction';
  const outputUnit = sanitizeText(payload.outputUnit, 30, { lang });
  if (!outputUnit) {
    throw new Error(v.requiredFieldError(v.ahspUnitLabel));
  }
  const overheadPercent = validateStrictNumber(payload.overheadPercent ?? 0, {
    label: v.ahspOverheadLabel,
    min: 0,
    max: 50,
    allowZero: true,
    lang,
  });

  const rawComponents = Array.isArray(payload.components) ? payload.components : [];
  const components: AhspComponent[] = rawComponents.map((comp, idx) => {
    const c = comp as Partial<AhspComponent>;
    const unitPriceId = sanitizeText(c.unitPriceId, 80, { lang });
    if (!unitPriceId) {
      throw new Error(
        isEn
          ? `AHSP component row #${idx + 1} has no unit price resource selected.`
          : `Komponen AHSP baris ke-${idx + 1} belum memilih sumber daya harga satuan.`,
      );
    }
    const coefficient = validateStrictNumber(c.coefficient, {
      label: isEn
        ? `AHSP component coefficient row #${idx + 1}`
        : `Koefisien komponen AHSP baris ke-${idx + 1}`,
      min: 0.0001,
      max: 100_000,
      allowZero: false,
      lang,
    });
    return { unitPriceId, coefficient };
  });

  return {
    code,
    name,
    sector,
    outputUnit,
    overheadPercent,
    components,
    notes: sanitizeText(payload.notes, 400, { lang }),
  };
}

export function validateLineItem(
  item: Partial<RabLineItem>,
  contextLabel: string,
  lang: SupportedLanguage = 'id',
): RabLineItem {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  const id = sanitizeText(item.id, 80, { lang }) || `item-${Date.now()}`;
  const code = sanitizeText(item.code, 40, { lang }) || '-';
  const description = sanitizeText(item.description, 300, { lang });
  if (description.length < 2) {
    throw new Error(
      isEn
        ? `Work description in ${contextLabel} must be at least 2 characters.`
        : `Uraian pekerjaan pada ${contextLabel} minimal 2 karakter.`,
    );
  }
  const unit = sanitizeText(item.unit, 30, { lang }) || 'unit';
  const volume = validateStrictNumber(item.volume ?? 0, {
    label: `${v.lineVolumeLabel} "${description}"`,
    min: 0,
    max: 100_000_000,
    allowZero: true,
    lang,
  });
  const sourceType: RabSourceType =
    item.sourceType === 'unit_price' || item.sourceType === 'ahsp' || item.sourceType === 'custom'
      ? item.sourceType
      : 'custom';
  const overheadPercent = validateStrictNumber(item.overheadPercent ?? 0, {
    label: `${v.lineOverheadLabel} "${description}"`,
    min: 0,
    max: 100,
    allowZero: true,
    lang,
  });
  const actualCost = validateStrictNumber(item.actualCost ?? 0, {
    label: `${v.lineActualCostLabel} "${description}"`,
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });
  const physicalProgress = validateStrictNumber(item.physicalProgress ?? 0, {
    label: `${v.lineProgressLabel} "${description}"`,
    min: 0,
    max: 100,
    allowZero: true,
    lang,
  });

  const customUnitPrice =
    sourceType === 'custom' || item.customUnitPrice !== undefined
      ? validateStrictNumber(item.customUnitPrice ?? 0, {
          label: `${v.lineCustomPriceLabel} "${description}"`,
          min: 0,
          max: MAX_CURRENCY_IDR,
          allowZero: true,
          integer: true,
          lang,
        })
      : undefined;

  const categoryOverride =
    item.categoryOverride && VALID_RESOURCE_CATEGORIES.has(item.categoryOverride)
      ? item.categoryOverride
      : undefined;

  return {
    id,
    code,
    description,
    unit,
    volume,
    sourceType,
    sourceId: sanitizeText(item.sourceId, 80, { lang }) || undefined,
    customUnitPrice,
    categoryOverride,
    overheadPercent,
    actualCost,
    physicalProgress,
    notes: sanitizeText(item.notes, 300, { lang }) || undefined,
  };
}

export function validateWbsDivisions(
  rawDivisions: unknown,
  lang: SupportedLanguage = 'id',
): WbsDivision[] {
  if (!Array.isArray(rawDivisions)) return [];
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  return rawDivisions.map((rawDiv, divIdx) => {
    const div = rawDiv as Partial<WbsDivision>;
    const id = sanitizeText(div.id, 80, { lang }) || `div-${Date.now()}-${divIdx}`;
    const code = sanitizeCode(
      div.code || `DIV-${divIdx + 1}`,
      isEn ? `WBS Division Code #${divIdx + 1}` : `Kode Divisi WBS ke-${divIdx + 1}`,
      40,
      lang,
    );
    const name = sanitizeText(div.name, 200, { lang });
    if (name.length < 2) {
      throw new Error(
        isEn
          ? `WBS Division Name (${code}) must be at least 2 characters.`
          : `Nama Divisi WBS (${code}) minimal 2 karakter.`,
      );
    }

    const plannedStartDate = div.plannedStartDate
      ? validateIsoDate(div.plannedStartDate, `${v.startDateLabel} (${code})`, lang)
      : undefined;
    const plannedEndDate = div.plannedEndDate
      ? validateIsoDate(div.plannedEndDate, `${v.endDateLabel} (${code})`, lang)
      : undefined;
    if (plannedStartDate && plannedEndDate && plannedEndDate < plannedStartDate) {
      throw new Error(
        isEn
          ? `Planned End Date (${code}) cannot be earlier than Start Date.`
          : `Tanggal Selesai Rencana (${code}) tidak boleh lebih awal dari Tanggal Mulai.`,
      );
    }

    const itemsRaw = Array.isArray(div.items) ? div.items : [];
    const items = itemsRaw.map((it, idx) =>
      validateLineItem(
        it,
        isEn ? `Division ${code} row #${idx + 1}` : `Divisi ${code} baris ke-${idx + 1}`,
        lang,
      ),
    );

    return {
      id,
      code,
      name,
      terminLabel: sanitizeText(div.terminLabel, 80, { lang }) || undefined,
      estimatedDays:
        div.estimatedDays !== undefined && div.estimatedDays !== null
          ? validateStrictNumber(div.estimatedDays, {
              label: isEn ? `Estimated Days (${code})` : `Estimasi Hari (${code})`,
              min: 0,
              max: 3650,
              allowZero: true,
              integer: true,
              lang,
            })
          : undefined,
      plannedStartDate,
      plannedEndDate,
      projectPicName: sanitizeText(div.projectPicName, 120, { lang }) || undefined,
      fieldPicName: sanitizeText(div.fieldPicName, 120, { lang }) || undefined,
      officePhone: sanitizeOptionalPhone(div.officePhone, `${v.officePhoneLabel} (${code})`, lang),
      mobilePhone: sanitizeOptionalPhone(div.mobilePhone, `${v.mobilePhoneLabel} (${code})`, lang),
      officeAddress: sanitizeText(div.officeAddress, 250, { lang }) || undefined,
      items,
    };
  });
}

export function validateSCurvePeriods(
  rawPeriods: unknown,
  lang: SupportedLanguage = 'id',
): ProgressPeriod[] {
  if (!Array.isArray(rawPeriods)) return [];
  const isEn = lang === 'en';
  return rawPeriods.map((raw, idx) => {
    const p = raw as Partial<ProgressPeriod>;
    const id = sanitizeText(p.id, 80, { lang }) || `sc-${idx + 1}`;
    const periodLabel =
      sanitizeText(p.periodLabel, 60, { lang }) || (isEn ? `Period ${idx + 1}` : `Periode ${idx + 1}`);
    const plannedPercent = validateStrictNumber(p.plannedPercent ?? 0, {
      label: isEn ? `Planned Weight ${periodLabel} (%)` : `Bobot Rencana ${periodLabel} (%)`,
      min: 0,
      max: 100,
      allowZero: true,
      lang,
    });
    const earnedPercent = validateStrictNumber(p.earnedPercent ?? 0, {
      label: isEn ? `Actual Progress ${periodLabel} (%)` : `Progres Aktual ${periodLabel} (%)`,
      min: 0,
      max: 100,
      allowZero: true,
      lang,
    });
    const actualCost = validateStrictNumber(p.actualCost ?? 0, {
      label: isEn ? `Actual Cost ${periodLabel}` : `Biaya Aktual ${periodLabel}`,
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    return {
      id,
      periodLabel,
      plannedPercent,
      earnedPercent,
      actualCost,
    };
  });
}

function sanitizeRabRevisions(
  rawRevisions: unknown,
  lang: SupportedLanguage = 'id',
): RabRevisionSnapshot[] | undefined {
  if (!Array.isArray(rawRevisions) || rawRevisions.length === 0) return undefined;
  const validSources = new Set<RabRevisionSource>([
    'baseline',
    'manual_addendum',
    'dual_control_approval',
    'estimator_approval',
  ]);
  const validRoles = new Set<UserRole>(['Administrator', 'HR', 'Estimator', 'Project Manager']);
  const sanitized: RabRevisionSnapshot[] = [];

  for (let i = 0; i < rawRevisions.length; i += 1) {
    const r = rawRevisions[i] as Partial<RabRevisionSnapshot> | null;
    if (!r || typeof r !== 'object' || !r.snapshot || typeof r.snapshot !== 'object') continue;
    const revNum =
      typeof r.revisionNumber === 'number' && Number.isFinite(r.revisionNumber) && r.revisionNumber >= 1
        ? Math.round(r.revisionNumber)
        : i + 1;
    const revCode =
      sanitizeText(r.revisionCode, 24, { lang }) || `Rev.${String(revNum).padStart(2, '0')}`;
    const snap = r.snapshot;
    let divisions: WbsDivision[] = [];
    try {
      divisions = validateWbsDivisions(snap.divisions ?? [], lang);
    } catch {
      divisions = [];
    }
    const safeRole: UserRole =
      typeof r.createdByRole === 'string' && validRoles.has(r.createdByRole as UserRole)
        ? (r.createdByRole as UserRole)
        : 'Administrator';
    const safeSource: RabRevisionSource =
      typeof r.source === 'string' && validSources.has(r.source as RabRevisionSource)
        ? (r.source as RabRevisionSource)
        : 'manual_addendum';

    const frozenItemMetrics: Record<string, { unitPrice: number; totalBudget: number }> = {};
    if (r.frozenItemMetrics && typeof r.frozenItemMetrics === 'object') {
      for (const [k, val] of Object.entries(r.frozenItemMetrics)) {
        if (val && typeof val === 'object' && Number.isFinite(val.unitPrice) && Number.isFinite(val.totalBudget)) {
          frozenItemMetrics[k] = {
            unitPrice: Math.max(0, Math.round(val.unitPrice)),
            totalBudget: Math.max(0, Math.round(val.totalBudget)),
          };
        }
      }
    }

    sanitized.push({
      id: sanitizeText(r.id, 80, { lang }) || `rev-${revNum}-${i + 1}`,
      revisionNumber: revNum,
      revisionCode: revCode,
      createdAt: sanitizeText(r.createdAt, 40, { lang }) || new Date().toISOString(),
      createdByUserId: sanitizeText(r.createdByUserId, 80, { lang }) || 'system',
      createdByUsername: sanitizeText(r.createdByUsername, 80, { lang }) || 'system',
      createdByName: sanitizeText(r.createdByName, 140, { lang }) || 'System',
      createdByRole: safeRole,
      reason: sanitizeText(r.reason, 400, { lang }) || revCode,
      source: safeSource,
      ...(sanitizeText(r.dualControlRequestId, 80, { lang })
        ? { dualControlRequestId: sanitizeText(r.dualControlRequestId, 80, { lang }) }
        : {}),
      subtotalBudget: Math.max(0, Math.round(Number(r.subtotalBudget) || 0)),
      taxAmount: Math.max(0, Math.round(Number(r.taxAmount) || 0)),
      grandTotalBudget: Math.max(0, Math.round(Number(r.grandTotalBudget) || 0)),
      divisionCount: Math.max(0, Math.round(Number(r.divisionCount) || divisions.length)),
      itemCount: Math.max(
        0,
        Math.round(Number(r.itemCount) || divisions.reduce((a, d) => a + d.items.length, 0)),
      ),
      ...(Object.keys(frozenItemMetrics).length > 0 ? { frozenItemMetrics } : {}),
      snapshot: {
        code: sanitizeText(snap.code, 40, { lang }) || 'RAB',
        name: sanitizeText(snap.name, 200, { lang }) || 'RAB Snapshot',
        sector:
          typeof snap.sector === 'string' && VALID_SECTORS.has(snap.sector as ProjectSector)
            ? (snap.sector as ProjectSector)
            : 'construction',
        ...(sanitizeText(snap.subType, 120, { lang })
          ? { subType: sanitizeText(snap.subType, 120, { lang }) }
          : {}),
        client: sanitizeText(snap.client, 160, { lang }) || '-',
        location: sanitizeText(snap.location, 160, { lang }) || '-',
        regionalIndex: Number.isFinite(Number(snap.regionalIndex)) ? Number(snap.regionalIndex) : 1,
        taxPercent: Number.isFinite(Number(snap.taxPercent)) ? Number(snap.taxPercent) : 11,
        defaultOverheadPercent: Number.isFinite(Number(snap.defaultOverheadPercent))
          ? Number(snap.defaultOverheadPercent)
          : 10,
        status:
          typeof snap.status === 'string' && VALID_STATUSES.has(snap.status as ProjectStatus)
            ? (snap.status as ProjectStatus)
            : 'Perencanaan',
        startDate: sanitizeText(snap.startDate, 20, { lang }) || '2026-01-01',
        endDate: sanitizeText(snap.endDate, 20, { lang }) || '2026-12-31',
        divisions,
      },
    });
  }

  return sanitized.length > 0 ? sanitized : undefined;
}

function sanitizeDailyFieldLogs(
  rawLogs: unknown,
  lang: SupportedLanguage = 'id',
): DailyFieldLogEntry[] | undefined {
  if (!Array.isArray(rawLogs) || rawLogs.length === 0) return undefined;
  const validRoles = new Set<UserRole>(['Administrator', 'HR', 'Estimator', 'Project Manager']);
  const sanitized: DailyFieldLogEntry[] = [];
  for (let i = 0; i < rawLogs.length; i += 1) {
    const item = rawLogs[i] as Partial<DailyFieldLogEntry> | null;
    if (!item || typeof item !== 'object') continue;
    const prevPct = Number(item.previousProgressPercent);
    const repPct = Number(item.reportedProgressPercent);
    const safeRole: UserRole =
      typeof item.submittedByRole === 'string' && validRoles.has(item.submittedByRole as UserRole)
        ? (item.submittedByRole as UserRole)
        : 'Project Manager';
    const presentIds = Array.isArray(item.presentEmployeeIds)
      ? item.presentEmployeeIds
          .map((id) => sanitizeText(id, 80, { lang }))
          .filter(Boolean)
      : [];
    const presentNames = Array.isArray(item.presentEmployeeNames)
      ? item.presentEmployeeNames
          .map((name) => sanitizeText(name, 140, { lang }))
          .filter(Boolean)
      : [];
    sanitized.push({
      id: sanitizeText(item.id, 80, { lang }) || `dlog-${Date.now()}-${i + 1}`,
      date: sanitizeText(item.date, 20, { lang }) || new Date().toISOString().slice(0, 10),
      timestamp: sanitizeText(item.timestamp, 40, { lang }) || new Date().toISOString(),
      ...(sanitizeText(item.periodId, 80, { lang })
        ? { periodId: sanitizeText(item.periodId, 80, { lang }) }
        : {}),
      periodLabel: sanitizeText(item.periodLabel, 60, { lang }) || 'P1',
      previousProgressPercent: Number.isFinite(prevPct)
        ? Math.round(Math.min(100, Math.max(0, prevPct)) * 10) / 10
        : 0,
      reportedProgressPercent: Number.isFinite(repPct)
        ? Math.round(Math.min(100, Math.max(0, repPct)) * 10) / 10
        : 0,
      presentEmployeeIds: presentIds,
      presentEmployeeNames: presentNames,
      attendanceCount: Math.max(0, Math.round(Number(item.attendanceCount) || presentIds.length)),
      totalWorkerPool: Math.max(0, Math.round(Number(item.totalWorkerPool) || presentIds.length)),
      ...(sanitizeText(item.photoDocumentId, 80, { lang })
        ? { photoDocumentId: sanitizeText(item.photoDocumentId, 80, { lang }) }
        : {}),
      ...(sanitizeText(item.photoFileName, 180, { lang })
        ? { photoFileName: sanitizeText(item.photoFileName, 180, { lang }) }
        : {}),
      ...(sanitizeText(item.note, 320, { lang })
        ? { note: sanitizeText(item.note, 320, { lang }) }
        : {}),
      submittedByUserId: sanitizeText(item.submittedByUserId, 80, { lang }) || 'system',
      submittedByUsername: sanitizeText(item.submittedByUsername, 80, { lang }) || 'system',
      submittedByName: sanitizeText(item.submittedByName, 140, { lang }) || 'System',
      submittedByRole: safeRole,
      ...(sanitizeText(item.clientQueueId, 100, { lang })
        ? { clientQueueId: sanitizeText(item.clientQueueId, 100, { lang }) }
        : {}),
      ...(sanitizeText(item.offlineCapturedAt, 40, { lang })
        ? { offlineCapturedAt: sanitizeText(item.offlineCapturedAt, 40, { lang }) }
        : {}),
      ...(item.syncedFromOffline ? { syncedFromOffline: true } : {}),
    });
  }
  return sanitized.length > 0 ? sanitized : undefined;
}

export function validateProjectInput(
  payload: Partial<RabProject>,
  lang: SupportedLanguage = 'id',
): Omit<RabProject, 'id' | 'updatedAt'> {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  const code = sanitizeCode(payload.code, v.projectCodeLabel, 40, lang);
  const name = sanitizeText(payload.name, 200, { lang });
  if (name.length < 3) {
    throw new Error(
      isEn ? 'Project name must be at least 3 characters.' : 'Nama proyek minimal 3 karakter.',
    );
  }
  if (typeof payload.sector !== 'string' || !VALID_SECTORS.has(payload.sector as ProjectSector)) {
    throw new Error(isEn ? 'Invalid project sector.' : 'Sektor proyek tidak valid.');
  }
  const status: ProjectStatus =
    typeof payload.status === 'string' && VALID_STATUSES.has(payload.status as ProjectStatus)
      ? (payload.status as ProjectStatus)
      : 'Perencanaan';

  const startDate = validateIsoDate(payload.startDate || '2026-01-01', v.startDateLabel, lang);
  const endDate = validateIsoDate(payload.endDate || startDate, v.endDateLabel, lang);
  if (endDate < startDate) {
    throw new Error(v.endBeforeStartError);
  }

  const regionalIndex = validateStrictNumber(payload.regionalIndex ?? 1, {
    label: v.ikwLabel,
    min: 0.5,
    max: 3.0,
    allowZero: false,
    lang,
  });
  const taxPercent = validateStrictNumber(payload.taxPercent ?? 11, {
    label: v.taxLabel,
    min: 0,
    max: 25,
    allowZero: true,
    lang,
  });
  const defaultOverheadPercent = validateStrictNumber(payload.defaultOverheadPercent ?? 10, {
    label: v.defaultOverheadLabel,
    min: 0,
    max: 50,
    allowZero: true,
    lang,
  });

  const divisions = validateWbsDivisions(payload.divisions ?? [], lang);
  const sCurve = validateSCurvePeriods(payload.sCurve ?? [], lang);
  const revisions = sanitizeRabRevisions(payload.revisions, lang);
  const dailyLogs = sanitizeDailyFieldLogs(payload.dailyLogs, lang);

  return {
    code,
    name,
    sector: payload.sector as ProjectSector,
    subType: sanitizeText(payload.subType, 120, { lang }) || undefined,
    client: sanitizeText(payload.client, 160, { lang }) || v.defaultClient,
    location: sanitizeText(payload.location, 160, { lang }) || v.defaultLocation,
    projectPicName: sanitizeText(payload.projectPicName, 120, { lang }) || undefined,
    fieldPicName: sanitizeText(payload.fieldPicName, 120, { lang }) || undefined,
    officePhone: sanitizeOptionalPhone(payload.officePhone, v.officePhoneLabel, lang),
    mobilePhone: sanitizeOptionalPhone(payload.mobilePhone, v.mobilePhoneLabel, lang),
    officeAddress: sanitizeText(payload.officeAddress, 250, { lang }) || undefined,
    regionalIndex,
    taxPercent,
    defaultOverheadPercent,
    status,
    startDate,
    endDate,
    divisions,
    sCurve,
    estimatorApproval: payload.estimatorApproval,
    documents: payload.documents,
    ...(revisions ? { revisions } : {}),
    ...(dailyLogs ? { dailyLogs } : {}),
    ...(payload.isPipelineDraft ? { isPipelineDraft: true } : {}),
    ...(typeof payload.pipelineDealId === 'string' && payload.pipelineDealId.trim()
      ? { pipelineDealId: sanitizeText(payload.pipelineDealId, 80, { lang }) }
      : {}),
  };
}

export function validateRestoredDatabaseState(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): RabDatabaseState {
  const isEn = lang === 'en';
  const v = locales[lang].validation;
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn
        ? 'Invalid rabDatabase payload in backup file.'
        : 'Data rabDatabase pada file backup tidak valid.',
    );
  }
  const candidate = raw as Partial<RabDatabaseState>;
  if (
    !Array.isArray(candidate.unitPrices) ||
    !Array.isArray(candidate.ahspRecipes) ||
    !Array.isArray(candidate.projects)
  ) {
    throw new Error(
      isEn
        ? 'Incomplete unitPrices, ahspRecipes, or projects structure in backup.'
        : 'Struktur unitPrices, ahspRecipes, atau projects pada backup tidak lengkap.',
    );
  }

  const unitPrices: UnitPriceItem[] = candidate.unitPrices.map((u, idx) => {
    const clean = validateUnitPriceInput(u, lang);
    const id = sanitizeText(u.id, 80, { lang }) || `up-restored-${idx + 1}`;
    const updatedAt = u.updatedAt
      ? validateIsoDate(
          u.updatedAt.slice(0, 10),
          isEn ? 'Unit Price Date' : 'Tanggal Harga Satuan',
          lang,
        )
      : new Date().toISOString().slice(0, 10);
    const priceHistory = Array.isArray(u.priceHistory) && u.priceHistory.length > 0
      ? u.priceHistory.map((h) => ({
          date: sanitizeText(h.date, 20, { lang }) || updatedAt,
          price: validateStrictNumber(h.price, {
            label: isEn ? 'Price History' : 'Riwayat Harga',
            min: 1,
            allowZero: false,
            integer: true,
            lang,
          }),
          note: sanitizeText(h.note, 200, { lang }) || v.backupRestoreDefault,
        }))
      : [{ date: updatedAt, price: clean.basePrice, note: v.backupRestoreDefault }];
    return {
      ...clean,
      id,
      updatedAt,
      priceHistory,
      ...(sanitizeDualControlStatus(u.approvalStatus)
        ? { approvalStatus: sanitizeDualControlStatus(u.approvalStatus) }
        : {}),
      ...(sanitizeText(u.dualControlRequestId, 80, { lang })
        ? { dualControlRequestId: sanitizeText(u.dualControlRequestId, 80, { lang }) }
        : {}),
    };
  });

  const ahspRecipes: AhspRecipe[] = candidate.ahspRecipes.map((a, idx) => {
    const clean = validateAhspInput(a, lang);
    const id = sanitizeText(a.id, 80, { lang }) || `ahsp-restored-${idx + 1}`;
    return {
      ...clean,
      id,
      ...(sanitizeDualControlStatus(a.approvalStatus)
        ? { approvalStatus: sanitizeDualControlStatus(a.approvalStatus) }
        : {}),
      ...(sanitizeText(a.dualControlRequestId, 80, { lang })
        ? { dualControlRequestId: sanitizeText(a.dualControlRequestId, 80, { lang }) }
        : {}),
    };
  });

  const projects: RabProject[] = candidate.projects.map((p, idx) => {
    const clean = validateProjectInput(p, lang);
    const id = sanitizeText(p.id, 80, { lang }) || `proj-restored-${idx + 1}`;
    const updatedAt = p.updatedAt
      ? sanitizeText(p.updatedAt, 30, { lang })
      : new Date().toISOString().slice(0, 10);
    return {
      ...clean,
      id,
      updatedAt,
      ...(sanitizeDualControlStatus(p.approvalStatus)
        ? { approvalStatus: sanitizeDualControlStatus(p.approvalStatus) }
        : {}),
      ...(sanitizeText(p.dualControlRequestId, 80, { lang })
        ? { dualControlRequestId: sanitizeText(p.dualControlRequestId, 80, { lang }) }
        : {}),
    };
  });

  return { unitPrices, ahspRecipes, projects };
}

export function validateRestoredAccountingState(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): CompanyAccountingState {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn
        ? 'Invalid accounting payload in backup file.'
        : 'Data accounting pada file backup tidak valid.',
    );
  }
  const candidate = raw as Partial<CompanyAccountingState>;
  const companyName = validateCompanyNameInput(candidate.companyName, lang);
  if (
    !Array.isArray(candidate.initialCapitals) ||
    !Array.isArray(candidate.incomes) ||
    !Array.isArray(candidate.expenses)
  ) {
    throw new Error(
      isEn
        ? 'Incomplete initialCapitals, incomes, or expenses structure in backup.'
        : 'Struktur initialCapitals, incomes, atau expenses pada backup tidak lengkap.',
    );
  }

  const nowIso = new Date().toISOString();
  const initialCapitals: InitialCapitalEntry[] = candidate.initialCapitals
    .filter((c) => (c.sourceType as string) !== 'pinjaman')
    .map((c, idx) => {
      const clean = validateInitialCapitalInput(c, lang);
      return {
        ...clean,
        id: sanitizeText(c.id, 80, { lang }) || `cap-restored-${idx + 1}`,
        createdAt: sanitizeText(c.createdAt, 40, { lang }) || nowIso,
        updatedAt: sanitizeText(c.updatedAt, 40, { lang }) || nowIso,
        ...(sanitizeDualControlStatus(c.approvalStatus)
          ? { approvalStatus: sanitizeDualControlStatus(c.approvalStatus) }
          : {}),
        ...(sanitizeText(c.dualControlRequestId, 80, { lang })
          ? { dualControlRequestId: sanitizeText(c.dualControlRequestId, 80, { lang }) }
          : {}),
      };
    });

  const incomes: CompanyIncomeEntry[] = candidate.incomes.map((i, idx) => {
    const clean = validateCompanyIncomeInput(i, lang);
    return {
      ...clean,
      id: sanitizeText(i.id, 80, { lang }) || `inc-restored-${idx + 1}`,
      createdAt: sanitizeText(i.createdAt, 40, { lang }) || nowIso,
      updatedAt: sanitizeText(i.updatedAt, 40, { lang }) || nowIso,
      ...(sanitizeDualControlStatus(i.approvalStatus)
        ? { approvalStatus: sanitizeDualControlStatus(i.approvalStatus) }
        : {}),
      ...(sanitizeText(i.dualControlRequestId, 80, { lang })
        ? { dualControlRequestId: sanitizeText(i.dualControlRequestId, 80, { lang }) }
        : {}),
    };
  });

  const expenses: CompanyExpenseEntry[] = candidate.expenses.map((e, idx) => {
    const clean = validateCompanyExpenseInput(e, lang);
    return {
      ...clean,
      id: sanitizeText(e.id, 80, { lang }) || `exp-restored-${idx + 1}`,
      proofFile: e.proofFile,
      createdAt: sanitizeText(e.createdAt, 40, { lang }) || nowIso,
      updatedAt: sanitizeText(e.updatedAt, 40, { lang }) || nowIso,
      ...(sanitizeDualControlStatus(e.approvalStatus)
        ? { approvalStatus: sanitizeDualControlStatus(e.approvalStatus) }
        : {}),
      ...(sanitizeText(e.dualControlRequestId, 80, { lang })
        ? { dualControlRequestId: sanitizeText(e.dualControlRequestId, 80, { lang }) }
        : {}),
    };
  });

  const chartOfAccounts: CompanyCoaAccount[] | undefined = Array.isArray(candidate.chartOfAccounts)
    ? candidate.chartOfAccounts.map((acc, idx) => {
        const clean = validateCompanyCoaAccountInput(acc, lang);
        return {
          ...clean,
          id: sanitizeText(acc.id, 80, { lang }) || `coa-restored-${idx + 1}`,
          isSystem: Boolean(acc.isSystem),
          createdAt: sanitizeText(acc.createdAt, 40, { lang }) || nowIso,
          updatedAt: sanitizeText(acc.updatedAt, 40, { lang }) || nowIso,
        };
      })
    : undefined;

  const journalEntries: GeneralJournalEntry[] | undefined = Array.isArray(candidate.journalEntries)
    ? candidate.journalEntries.map((j, idx) => {
        const clean = validateGeneralJournalInput(j, lang);
        return {
          ...clean,
          id: sanitizeText(j.id, 80, { lang }) || `gj-restored-${idx + 1}`,
          createdBy: sanitizeText(j.createdBy, 80, { lang }) || undefined,
          createdAt: sanitizeText(j.createdAt, 40, { lang }) || nowIso,
          updatedAt: sanitizeText(j.updatedAt, 40, { lang }) || nowIso,
        };
      })
    : undefined;

  const vendors: VendorProfile[] | undefined = Array.isArray(candidate.vendors)
    ? candidate.vendors.map((vnd, idx) => {
        const clean = validateVendorInput(vnd, lang);
        return {
          ...clean,
          id: sanitizeText(vnd.id, 80, { lang }) || `vnd-restored-${idx + 1}`,
          createdAt: sanitizeText(vnd.createdAt, 40, { lang }) || nowIso,
          updatedAt: sanitizeText(vnd.updatedAt, 40, { lang }) || nowIso,
        };
      })
    : undefined;

  return {
    companyName,
    initialCapitals,
    incomes,
    expenses,
    ...(vendors ? { vendors } : {}),
    ...(chartOfAccounts ? { chartOfAccounts } : {}),
    ...(journalEntries ? { journalEntries } : {}),
    updatedAt: sanitizeText(candidate.updatedAt, 30, { lang }) || nowIso.slice(0, 10),
  };
}

const VALID_LOAN_STATUSES = new Set(['aktif', 'lunas', 'nonaktif']);

export function validateLoanFacilityInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): Omit<LoanLedgerFacility, 'id'> {
  const v = locales[lang].validation;
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn ? 'Credit facility data cannot be empty.' : 'Data fasilitas kredit tidak boleh kosong.',
    );
  }
  const input = raw as Partial<LoanLedgerFacility>;

  const bank_name = sanitizeText(input.bank_name, 120, {
    fieldLabel: v.loanBankLabel,
    rejectAngleBrackets: true,
    lang,
  });
  if (bank_name.length < 2) {
    throw new Error(v.requiredFieldError(v.loanBankLabel));
  }

  const loan_type = sanitizeText(input.loan_type, 120, {
    fieldLabel: v.loanTypeLabel,
    rejectAngleBrackets: true,
    lang,
  });
  if (loan_type.length < 2) {
    throw new Error(v.requiredFieldError(v.loanTypeLabel));
  }

  const agreement_no = sanitizeCode(input.agreement_no, v.loanContractLabel, 60, lang);

  const plafond = validateStrictNumber(input.plafond, {
    label: v.loanPlafondLabel,
    min: 1,
    allowZero: false,
    integer: true,
    lang,
  });

  const statusRaw = typeof input.status === 'string' ? input.status.trim().toLowerCase() : 'aktif';
  const status = VALID_LOAN_STATUSES.has(statusRaw) ? statusRaw : 'aktif';

  let outstanding = validateStrictNumber(input.outstanding ?? 0, {
    label: v.loanOutstandingLabel,
    min: 0,
    max: plafond,
    allowZero: true,
    integer: true,
    lang,
  });
  if (status === 'lunas') {
    outstanding = 0;
  }

  const interest_rate = validateStrictNumber(input.interest_rate ?? 0, {
    label: v.loanInterestLabel,
    min: 0,
    max: 100,
    allowZero: true,
    lang,
  });

  const rate_type =
    sanitizeText(input.rate_type, 60, {
      fieldLabel: v.loanRateTypeLabel,
      rejectAngleBrackets: true,
      lang,
    }) || 'Fixed';

  const tenor_months = validateStrictNumber(input.tenor_months, {
    label: v.loanTenorLabel,
    min: 1,
    max: 600,
    allowZero: false,
    integer: true,
    lang,
  });

  const paid_installments = validateStrictNumber(input.paid_installments ?? 0, {
    label: isEn ? 'Paid Installments (Months)' : 'Angsuran Terbayar (Bulan)',
    min: 0,
    max: tenor_months,
    allowZero: true,
    integer: true,
    lang,
  });

  const start_date = validateIsoDate(
    input.start_date,
    isEn ? 'Facility Start Date' : 'Tanggal Mulai Kredit',
    lang,
  );
  const maturity_date = validateIsoDate(input.maturity_date, v.loanMaturityLabel, lang);
  if (maturity_date < start_date) {
    throw new Error(
      isEn
        ? 'Maturity Date cannot be earlier than Facility Start Date.'
        : 'Tanggal Jatuh Tempo tidak boleh lebih awal daripada Tanggal Mulai Kredit.',
    );
  }

  const account_debt_code = sanitizeCode(
    input.account_debt_code || '2-2001',
    isEn ? 'Liability Account Code' : 'Kode Akun Liabilitas',
    24,
    lang,
  );
  const account_debt_name =
    sanitizeText(input.account_debt_name, 120, {
      fieldLabel: isEn ? 'Liability Account Name' : 'Nama Akun Liabilitas',
      rejectAngleBrackets: true,
      lang,
    }) || `${isEn ? 'Bank Loan' : 'Hutang Bank'} - ${bank_name}`;

  return {
    bank_name,
    loan_type,
    agreement_no,
    plafond,
    outstanding,
    interest_rate: Number(interest_rate.toFixed(2)),
    rate_type,
    tenor_months,
    start_date,
    maturity_date,
    account_debt_code,
    account_debt_name,
    status,
    paid_installments,
    ...(sanitizeDualControlStatus(input.approvalStatus)
      ? { approvalStatus: sanitizeDualControlStatus(input.approvalStatus) }
      : {}),
    ...(sanitizeText(input.dualControlRequestId, 80, { lang })
      ? { dualControlRequestId: sanitizeText(input.dualControlRequestId, 80, { lang }) }
      : {}),
  };
}

const VALID_COA_TYPES = new Set(['ASET', 'LIABILITAS', 'EKUITAS', 'PENDAPATAN', 'BEBAN']);

export function validateCoaAccountInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): Omit<LoanLedgerAccount, 'id'> {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn ? 'CoA account data cannot be empty.' : 'Data akun CoA tidak boleh kosong.',
    );
  }
  const input = raw as Partial<LoanLedgerAccount>;
  const code = sanitizeCode(
    input.code,
    isEn ? 'Account Code (CoA)' : 'Kode Akun (CoA)',
    24,
    lang,
  );
  const name = sanitizeText(input.name, 160, {
    fieldLabel: isEn ? 'Account Name (CoA)' : 'Nama Akun (CoA)',
    rejectAngleBrackets: true,
    lang,
  });
  if (name.length < 2) {
    throw new Error(
      isEn
        ? `CoA account name (${code}) must be at least 2 characters.`
        : `Nama akun CoA (${code}) minimal 2 karakter.`,
    );
  }
  const rawType = sanitizeText(input.type || 'ASET', 40, {
    fieldLabel: isEn ? 'Account Type (CoA)' : 'Tipe Akun (CoA)',
    rejectAngleBrackets: true,
    lang,
  }).toUpperCase();
  const type = VALID_COA_TYPES.has(rawType) ? rawType : 'ASET';
  const group =
    sanitizeText(input.group, 100, {
      fieldLabel: isEn ? 'Account Group (CoA)' : 'Kelompok Akun (CoA)',
      rejectAngleBrackets: true,
      lang,
    }) ||
    (type === 'ASET'
      ? isEn
        ? 'Current Assets'
        : 'Aset Lancar'
      : type === 'LIABILITAS'
        ? isEn
          ? 'Long-Term Liabilities'
          : 'Liabilitas Jangka Panjang'
        : type);

  const rawSide = sanitizeText(input.normal_side, 20, {
    fieldLabel: isEn ? 'Normal Balance Side' : 'Saldo Normal Akun',
    rejectAngleBrackets: true,
    lang,
  }).toLowerCase();
  const normal_side =
    rawSide === 'debit' || rawSide === 'kredit'
      ? rawSide
      : type === 'ASET' || type === 'BEBAN'
        ? 'debit'
        : 'kredit';

  const balance = validateStrictNumber(input.balance ?? 0, {
    label: isEn ? `Account Balance ${code}` : `Saldo Akun ${code}`,
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });

  return {
    code,
    name,
    type,
    group,
    normal_side,
    balance,
  };
}

export function validateJournalSummaryInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): Omit<LoanLedgerJournalSummary, 'id'> {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn ? 'General journal data cannot be empty.' : 'Data jurnal umum tidak boleh kosong.',
    );
  }
  const input = raw as Partial<LoanLedgerJournalSummary>;
  const voucher_no = sanitizeCode(
    input.voucher_no,
    isEn ? 'Journal Voucher No.' : 'Nomor Voucher Jurnal',
    50,
    lang,
  );
  const date = validateIsoDate(
    input.date,
    isEn ? 'Journal Date' : 'Tanggal Jurnal',
    lang,
  );
  const description = sanitizeText(input.description, 400, {
    fieldLabel: isEn ? 'Journal Description' : 'Keterangan Jurnal',
    rejectAngleBrackets: true,
    lang,
  });
  if (description.length < 3) {
    throw new Error(
      isEn
        ? `Journal description (${voucher_no}) must be at least 3 characters.`
        : `Keterangan jurnal (${voucher_no}) minimal 3 karakter.`,
    );
  }
  const rawStatus = sanitizeText(input.status || 'posted', 24, {
    fieldLabel: isEn ? 'Journal Status' : 'Status Jurnal',
    rejectAngleBrackets: true,
    lang,
  }).toLowerCase();
  const status = rawStatus === 'draft' ? 'draft' : 'posted';
  const total = validateStrictNumber(input.total, {
    label: isEn ? `Journal Amount (${voucher_no})` : `Nominal Jurnal (${voucher_no})`,
    min: 1,
    max: MAX_CURRENCY_IDR,
    allowZero: false,
    integer: true,
    lang,
  });

  return {
    voucher_no,
    date,
    description,
    status,
    total,
  };
}

export function validateCompanyCoaAccountInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): Omit<CompanyCoaAccount, 'id' | 'createdAt' | 'updatedAt' | 'isSystem'> {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn ? 'COA account payload cannot be empty.' : 'Data akun COA tidak boleh kosong.',
    );
  }
  const input = raw as Partial<CompanyCoaAccount>;
  const code = sanitizeCode(
    input.code,
    isEn ? 'Account Code' : 'Kode Akun',
    24,
    lang,
  );
  const name = sanitizeText(input.name, 160, {
    fieldLabel: isEn ? 'Account Name' : 'Nama Akun',
    rejectAngleBrackets: true,
    lang,
  });
  if (name.length < 2) {
    throw new Error(
      isEn
        ? `Account name (${code}) must be at least 2 characters.`
        : `Nama akun (${code}) minimal 2 karakter.`,
    );
  }
  if (
    typeof input.category !== 'string' ||
    !VALID_COMPANY_COA_CATEGORIES.has(input.category as CoaCategory)
  ) {
    throw new Error(
      isEn ? 'Invalid COA account category.' : 'Kategori akun COA tidak valid.',
    );
  }
  const category = input.category as CoaCategory;
  const subGroup =
    sanitizeText(input.subGroup, 100, {
      fieldLabel: isEn ? 'Account Sub-Group' : 'Sub-Kelompok Akun',
      rejectAngleBrackets: true,
      lang,
    }) || category.toUpperCase();

  const normalBalance: CoaNormalBalance =
    input.normalBalance === 'debit' || input.normalBalance === 'credit'
      ? input.normalBalance
      : category === 'asset' || category === 'cogs' || category === 'expense'
        ? 'debit'
        : 'credit';

  const openingBalance = validateStrictNumber(input.openingBalance ?? 0, {
    label: isEn ? 'Opening Balance' : 'Saldo Awal',
    min: -MAX_CURRENCY_IDR,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });

  const description = sanitizeText(input.description, 300, { lang }) || undefined;
  const isActive = input.isActive === undefined ? true : Boolean(input.isActive);

  return {
    code,
    name,
    category,
    subGroup,
    normalBalance,
    openingBalance,
    isActive,
    description,
  };
}

export function validateGeneralJournalInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): Omit<GeneralJournalEntry, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'> {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn ? 'General journal payload cannot be empty.' : 'Data jurnal umum tidak boleh kosong.',
    );
  }
  const input = raw as Partial<GeneralJournalEntry>;
  const journalNo = sanitizeCode(
    input.journalNo,
    isEn ? 'Journal No.' : 'Nomor Jurnal',
    50,
    lang,
  );
  const date = validateIsoDate(
    input.date,
    isEn ? 'Journal Date' : 'Tanggal Jurnal',
    lang,
  );
  const description = sanitizeText(input.description, 400, {
    fieldLabel: isEn ? 'Journal Description' : 'Uraian Jurnal',
    rejectAngleBrackets: true,
    lang,
  });
  if (description.length < 3) {
    throw new Error(
      isEn
        ? 'Journal description must be at least 3 characters.'
        : 'Uraian transaksi jurnal minimal 3 karakter.',
    );
  }
  const referenceNo = sanitizeText(input.referenceNo, 80, { lang }) || undefined;
  const projectId = sanitizeText(input.projectId, 80, { lang }) || undefined;
  const entryType: GeneralJournalType =
    typeof input.entryType === 'string' &&
    VALID_JOURNAL_TYPES.has(input.entryType as GeneralJournalType)
      ? (input.entryType as GeneralJournalType)
      : 'non_cash';
  const status: 'posted' | 'draft' = input.status === 'draft' ? 'draft' : 'posted';

  const vatType: JournalVatType =
    typeof input.vatType === 'string' && VALID_JOURNAL_VAT_TYPES.has(input.vatType as JournalVatType)
      ? (input.vatType as JournalVatType)
      : 'none';
  const vatAmount =
    vatType !== 'none'
      ? validateStrictNumber(input.vatAmount ?? 0, {
          label: isEn ? 'VAT Amount' : 'Nominal PPN',
          min: 0,
          max: MAX_CURRENCY_IDR,
          allowZero: true,
          integer: true,
          lang,
        })
      : 0;

  const pphType: PphTaxType =
    typeof input.pphType === 'string' && VALID_PPH_TYPES.has(input.pphType as PphTaxType)
      ? (input.pphType as PphTaxType)
      : 'none';
  const pphAmount =
    pphType !== 'none'
      ? validateStrictNumber(input.pphAmount ?? 0, {
          label: isEn ? 'PPh Amount' : 'Nominal PPh',
          min: 0,
          max: MAX_CURRENCY_IDR,
          allowZero: true,
          integer: true,
          lang,
        })
      : 0;

  const taxDeductibility: TaxDeductibility =
    typeof input.taxDeductibility === 'string' &&
    VALID_DEDUCTIBILITIES.has(input.taxDeductibility as TaxDeductibility)
      ? (input.taxDeductibility as TaxDeductibility)
      : 'deductible';

  const rawLines = Array.isArray(input.lines) ? input.lines : [];
  if (rawLines.length < 2) {
    throw new Error(
      isEn
        ? 'A general journal requires at least 2 account lines.'
        : 'Jurnal umum minimal memiliki 2 baris akun.',
    );
  }

  let totalDebit = 0;
  let totalCredit = 0;

  const lines: GeneralJournalLine[] = rawLines.map((line, idx) => {
    const l = line as Partial<GeneralJournalLine>;
    const accountId = sanitizeText(l.accountId, 80, { lang });
    const accountCode = sanitizeCode(
      l.accountCode,
      isEn ? `Line #${idx + 1} Account Code` : `Kode Akun Baris #${idx + 1}`,
      24,
      lang,
    );
    const accountName = sanitizeText(l.accountName, 160, {
      fieldLabel: isEn ? `Line #${idx + 1} Account Name` : `Nama Akun Baris #${idx + 1}`,
      rejectAngleBrackets: true,
      lang,
    });
    if (!accountName) {
      throw new Error(
        isEn
          ? `Line #${idx + 1} must select a valid COA account.`
          : `Baris #${idx + 1} wajib memilih akun COA yang valid.`,
      );
    }
    const debit = validateStrictNumber(l.debit ?? 0, {
      label: isEn ? `Debit Line #${idx + 1}` : `Debit Baris #${idx + 1}`,
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const credit = validateStrictNumber(l.credit ?? 0, {
      label: isEn ? `Credit Line #${idx + 1}` : `Kredit Baris #${idx + 1}`,
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    if (debit === 0 && credit === 0) {
      throw new Error(
        isEn
          ? `Line #${idx + 1} (${accountCode}) must have either Debit or Credit > Rp 0.`
          : `Baris #${idx + 1} (${accountCode}) wajib memiliki nominal Debit atau Kredit > Rp 0.`,
      );
    }
    if (debit > 0 && credit > 0) {
      throw new Error(
        isEn
          ? `Line #${idx + 1} (${accountCode}) cannot have both Debit and Credit simultaneously.`
          : `Baris #${idx + 1} (${accountCode}) tidak boleh mengisi Debit dan Kredit bersamaan.`,
      );
    }
    totalDebit += debit;
    totalCredit += credit;

    return {
      id: sanitizeText(l.id, 80, { lang }) || `gjl-${Date.now()}-${idx + 1}`,
      accountId: accountId || `coa-${accountCode}`,
      accountCode,
      accountName,
      memo: sanitizeText(l.memo, 200, { lang }) || undefined,
      debit,
      credit,
    };
  });

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new Error(
      isEn
        ? `General journal (${journalNo}) must balance (Total Debit Rp ${totalDebit.toLocaleString('en-US')} ≠ Total Credit Rp ${totalCredit.toLocaleString('en-US')}).`
        : `Jurnal umum (${journalNo}) wajib seimbang (Total Debit Rp ${totalDebit.toLocaleString('id-ID')} ≠ Total Kredit Rp ${totalCredit.toLocaleString('id-ID')}).`,
    );
  }

  return {
    journalNo,
    date,
    description,
    referenceNo,
    projectId,
    entryType,
    status,
    vatType,
    vatAmount,
    pphType,
    pphAmount,
    taxDeductibility,
    lines,
    totalDebit,
    totalCredit,
  };
}

const VALID_VENDOR_TYPES = new Set<VendorType>([
  'supplier',
  'subcontractor',
  'mandor',
  'rental_alat',
  'jasa',
]);
const VALID_VENDOR_QUALIFICATIONS = new Set<VendorQualification>(['Kecil', 'Menengah', 'Besar']);
const VALID_VENDOR_STATUSES = new Set<VendorStatus>(['aktif', 'nonaktif']);

export function validateVendorInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'> {
  const isEn = lang === 'en';
  const lbl = locales[lang].vendors.valLabels;
  const v = locales[lang].validation;

  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn ? 'Vendor profile data cannot be empty.' : 'Data profil vendor tidak boleh kosong.',
    );
  }
  const input = raw as Partial<VendorProfile>;

  const code = sanitizeCode(input.code, lbl.code, 40, lang);
  const name = sanitizeText(input.name, 160, {
    fieldLabel: lbl.name,
    rejectAngleBrackets: true,
    lang,
  });
  if (name.length < 2) {
    throw new Error(v.requiredFieldError(lbl.name));
  }

  const vendorType: VendorType =
    typeof input.vendorType === 'string' && VALID_VENDOR_TYPES.has(input.vendorType as VendorType)
      ? (input.vendorType as VendorType)
      : 'supplier';

  const qualification: VendorQualification =
    typeof input.qualification === 'string' &&
    VALID_VENDOR_QUALIFICATIONS.has(input.qualification as VendorQualification)
      ? (input.qualification as VendorQualification)
      : 'Menengah';

  const specialization = sanitizeText(input.specialization, 200, {
    fieldLabel: lbl.specialization,
    rejectAngleBrackets: true,
    lang,
  });
  if (specialization.length < 2) {
    throw new Error(v.requiredFieldError(lbl.specialization));
  }

  const npwp = sanitizeText(input.npwp, 40, { rejectAngleBrackets: true, lang }) || undefined;
  const picName = sanitizeText(input.picName, 120, {
    fieldLabel: lbl.picName,
    rejectAngleBrackets: true,
    lang,
  });
  if (picName.length < 2) {
    throw new Error(v.requiredFieldError(lbl.picName));
  }

  const phone = sanitizeOptionalPhone(input.phone, lbl.phone, lang);
  const email = sanitizeOptionalEmail(input.email, lbl.email, lang);
  const address = sanitizeText(input.address, 250, { rejectAngleBrackets: true, lang }) || undefined;
  const bankAccount =
    sanitizeText(input.bankAccount, 140, { rejectAngleBrackets: true, lang }) || undefined;
  const contractNo =
    sanitizeText(input.contractNo, 60, { rejectAngleBrackets: true, lang }) || undefined;

  const contractValue = validateStrictNumber(input.contractValue ?? 0, {
    label: lbl.contractValue,
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });

  const contractStartDate = input.contractStartDate
    ? validateIsoDate(input.contractStartDate, lbl.contractStart, lang)
    : undefined;
  const contractEndDate = input.contractEndDate
    ? validateIsoDate(input.contractEndDate, lbl.contractEnd, lang)
    : undefined;
  if (contractStartDate && contractEndDate && contractEndDate < contractStartDate) {
    throw new Error(lbl.endBeforeStart);
  }

  const status: VendorStatus =
    typeof input.status === 'string' && VALID_VENDOR_STATUSES.has(input.status as VendorStatus)
      ? (input.status as VendorStatus)
      : 'aktif';

  const notes = sanitizeText(input.notes, 400, { rejectAngleBrackets: true, lang }) || undefined;

  return {
    code,
    name,
    vendorType,
    qualification,
    specialization,
    ...(npwp ? { npwp } : {}),
    picName,
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(address ? { address } : {}),
    ...(bankAccount ? { bankAccount } : {}),
    ...(contractNo ? { contractNo } : {}),
    contractValue,
    ...(contractStartDate ? { contractStartDate } : {}),
    ...(contractEndDate ? { contractEndDate } : {}),
    status,
    ...(notes ? { notes } : {}),
  };
}

const VALID_PIPELINE_STAGES = new Set<PipelineStage>([
  'lead',
  'survey_quotation',
  'negotiation',
  'won',
  'lost',
]);

export function validatePipelineDealInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): {
  clientName: string;
  projectName: string;
  sector: ProjectSector;
  location?: string;
  estimatedValue: number;
  winProbability: number;
  targetClosingDate: string;
  picName: string;
  stage: PipelineStage;
  notes: string;
  lostReason?: string;
} {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      isEn ? 'Pipeline deal payload cannot be empty.' : 'Data prospek pipeline tidak boleh kosong.',
    );
  }
  const input = raw as Partial<PipelineDeal>;

  const clientName = sanitizeText(input.clientName, 160, {
    fieldLabel: isEn ? 'Client / Institution Name' : 'Nama Calon Klien / Instansi',
    rejectAngleBrackets: true,
    lang,
  });
  if (clientName.length < 2) {
    throw new Error(
      isEn
        ? 'Client / institution name must be at least 2 characters.'
        : 'Nama calon klien / instansi minimal 2 karakter.',
    );
  }

  const projectName = sanitizeText(input.projectName, 200, {
    fieldLabel: isEn ? 'Work Package / Project Name' : 'Nama Paket Pekerjaan / Proyek',
    rejectAngleBrackets: true,
    lang,
  });
  if (projectName.length < 3) {
    throw new Error(
      isEn
        ? 'Work package / project name must be at least 3 characters.'
        : 'Nama paket pekerjaan / proyek minimal 3 karakter.',
    );
  }

  const sector: ProjectSector =
    typeof input.sector === 'string' && VALID_SECTORS.has(input.sector as ProjectSector)
      ? (input.sector as ProjectSector)
      : 'construction';

  const location =
    sanitizeText(input.location, 140, {
      fieldLabel: isEn ? 'Project Location' : 'Lokasi Proyek',
      rejectAngleBrackets: true,
      lang,
    }) || undefined;

  const estimatedValue = validateStrictNumber(input.estimatedValue ?? 0, {
    label: isEn ? 'Estimated Contract Value' : 'Estimasi Nilai Kontrak (Rp)',
    min: 0,
    max: MAX_CURRENCY_IDR,
    allowZero: true,
    integer: true,
    lang,
  });

  const winProbability = validateStrictNumber(input.winProbability ?? 20, {
    label: isEn ? 'Win Probability (%)' : 'Probabilitas Menang (%)',
    min: 0,
    max: 100,
    allowZero: true,
    lang,
  });

  const targetClosingDate = validateIsoDate(
    input.targetClosingDate,
    isEn ? 'Target Closing Date' : 'Target Tanggal Closing',
    lang,
  );

  const picName = sanitizeText(input.picName, 120, {
    fieldLabel: isEn ? 'Marketing / Estimator PIC' : 'PIC Marketing / Estimator',
    rejectAngleBrackets: true,
    lang,
  });
  if (picName.length < 2) {
    throw new Error(
      isEn
        ? 'Marketing / Estimator PIC name must be at least 2 characters.'
        : 'Nama PIC Marketing / Estimator minimal 2 karakter.',
    );
  }

  const stage: PipelineStage =
    typeof input.stage === 'string' && VALID_PIPELINE_STAGES.has(input.stage as PipelineStage)
      ? (input.stage as PipelineStage)
      : 'lead';

  const notes = sanitizeText(input.notes ?? '', 800, {
    fieldLabel: isEn ? 'Notes' : 'Catatan Prospek',
    rejectAngleBrackets: true,
    lang,
  });

  const lostReason =
    stage === 'lost'
      ? sanitizeText(input.lostReason ?? '', 300, {
          fieldLabel: isEn ? 'Loss / Cancellation Reason' : 'Alasan Batal / Kalah Tender',
          rejectAngleBrackets: true,
          lang,
        }) || undefined
      : undefined;

  return {
    clientName,
    projectName,
    sector,
    ...(location ? { location } : {}),
    estimatedValue,
    winProbability: Math.round(winProbability),
    targetClosingDate,
    picName,
    stage,
    notes,
    ...(lostReason ? { lostReason } : {}),
  };
}

const VALID_EMPLOYMENT_STATUSES = new Set<EmploymentStatus>([
  'tetap',
  'pkwt',
  'probation',
  'freelance',
]);

const VALID_ORG_LEVELS = new Set<OrgHierarchyLevel>([
  'direksi',
  'kepala_divisi',
  'manajer',
  'koordinator_supervisor',
  'spesialis_engineer',
  'staf_pelaksana',
  'tenaga_ahli_lepas',
]);

export function validateHrEmployeeInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): {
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
  assignedProjectIds: string[];
  jobDescription: HrJobDescription;
  salary?: HrSalaryStructure;
  notes?: string;
  isActive: boolean;
} {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(isEn ? 'Employee payload cannot be empty.' : 'Data pegawai tidak boleh kosong.');
  }
  const input = raw as Partial<HrEmployee>;

  const employeeCode = input.employeeCode
    ? sanitizeCode(input.employeeCode, isEn ? 'Employee ID' : 'Kode Pegawai', 30, lang)
    : undefined;

  const fullName = sanitizeText(input.fullName, 140, {
    fieldLabel: isEn ? 'Full Name' : 'Nama Lengkap',
    rejectAngleBrackets: true,
    lang,
  });
  if (fullName.length < 2) {
    throw new Error(
      isEn ? 'Full name must be at least 2 characters.' : 'Nama lengkap pegawai minimal 2 karakter.',
    );
  }

  const nik = sanitizeText(input.nik, 24, {
    fieldLabel: 'NIK',
    rejectAngleBrackets: true,
    lang,
  }).replace(/\s+/g, '');
  if (nik.length < 6 || !/^[0-9A-Za-z.-]+$/.test(nik)) {
    throw new Error(
      isEn
        ? 'NIK must be at least 6 alphanumeric/digit characters.'
        : 'NIK wajib diisi minimal 6 karakter angka atau kode identitas.',
    );
  }

  const position = sanitizeText(input.position, 120, {
    fieldLabel: isEn ? 'Position' : 'Jabatan',
    rejectAngleBrackets: true,
    lang,
  });
  if (position.length < 2) {
    throw new Error(isEn ? 'Position is required.' : 'Jabatan pegawai wajib diisi.');
  }

  const department = sanitizeText(input.department, 120, {
    fieldLabel: isEn ? 'Department' : 'Departemen',
    rejectAngleBrackets: true,
    lang,
  });
  if (department.length < 2) {
    throw new Error(isEn ? 'Department is required.' : 'Departemen pegawai wajib diisi.');
  }

  if (
    typeof input.employmentStatus !== 'string' ||
    !VALID_EMPLOYMENT_STATUSES.has(input.employmentStatus as EmploymentStatus)
  ) {
    throw new Error(
      isEn ? 'Invalid employment status.' : 'Status kepegawaian tidak valid.',
    );
  }
  const employmentStatus = input.employmentStatus as EmploymentStatus;

  const joinDate = validateIsoDate(
    input.joinDate,
    isEn ? 'Join Date' : 'Tanggal Bergabung',
    lang,
  );
  const contractEndDate = input.contractEndDate
    ? validateIsoDate(
        input.contractEndDate,
        isEn ? 'Contract End Date' : 'Tanggal Akhir Kontrak',
        lang,
      )
    : undefined;
  if (contractEndDate && contractEndDate < joinDate) {
    throw new Error(
      isEn
        ? 'Contract end date cannot be earlier than join date.'
        : 'Tanggal berakhir kontrak tidak boleh lebih awal dari tanggal bergabung.',
    );
  }

  const email = sanitizeOptionalEmail(input.email, 'Email', lang);
  const phone = sanitizeOptionalPhone(input.phone, isEn ? 'Phone' : 'No. Telepon', lang);

  const rawProjIds = Array.isArray(input.assignedProjectIds) ? input.assignedProjectIds : [];
  const assignedProjectIds = Array.from(
    new Set(
      rawProjIds
        .map((id) => sanitizeText(id, 80, { rejectAngleBrackets: true, lang }))
        .filter(Boolean),
    ),
  );

  const rawJd = (input.jobDescription || {}) as Partial<HrJobDescription>;
  const orgUnit =
    sanitizeText(rawJd.orgUnit, 120, {
      fieldLabel: isEn ? 'Org Unit' : 'Unit Organisasi',
      rejectAngleBrackets: true,
      lang,
    }) || department;
  const level: OrgHierarchyLevel =
    typeof rawJd.level === 'string' && VALID_ORG_LEVELS.has(rawJd.level as OrgHierarchyLevel)
      ? (rawJd.level as OrgHierarchyLevel)
      : 'staf_pelaksana';
  const reportsTo =
    sanitizeText(rawJd.reportsTo, 120, {
      fieldLabel: isEn ? 'Reports To' : 'Atasan Langsung',
      rejectAngleBrackets: true,
      lang,
    }) || '-';
  const summary =
    sanitizeText(rawJd.summary, 600, {
      fieldLabel: isEn ? 'Role Summary' : 'Ringkasan Uraian Tugas',
      rejectAngleBrackets: true,
      lang,
    }) || `${position} — ${department}`;
  const responsibilities = (Array.isArray(rawJd.responsibilities) ? rawJd.responsibilities : [])
    .map((r) => sanitizeText(r, 240, { rejectAngleBrackets: true, lang }))
    .filter(Boolean)
    .slice(0, 20);
  const kpis = (Array.isArray(rawJd.kpis) ? rawJd.kpis : [])
    .map((k) => sanitizeText(k, 200, { rejectAngleBrackets: true, lang }))
    .filter(Boolean)
    .slice(0, 12);

  let salary: HrSalaryStructure | undefined;
  if (input.salary && typeof input.salary === 'object') {
    const s = input.salary;
    const baseSalary = validateStrictNumber(s.baseSalary ?? 0, {
      label: isEn ? 'Base Salary' : 'Gaji Pokok',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const projectAllowance = validateStrictNumber(s.projectAllowance ?? 0, {
      label: isEn ? 'Project Allowance' : 'Tunjangan Proyek',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const d = s.deductions || ({} as Partial<HrSalaryStructure['deductions']>);
    const bpjsKesehatan = validateStrictNumber(d.bpjsKesehatan ?? 0, {
      label: 'BPJS Kesehatan',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const bpjsKetenagakerjaan = validateStrictNumber(d.bpjsKetenagakerjaan ?? 0, {
      label: 'BPJS Ketenagakerjaan',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const pph21 = validateStrictNumber(d.pph21 ?? 0, {
      label: 'PPh 21',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const otherDeduction = validateStrictNumber(d.otherDeduction ?? 0, {
      label: isEn ? 'Other Deduction' : 'Potongan Lainnya',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const bankName =
      sanitizeText(s.bankName, 80, { rejectAngleBrackets: true, lang }) || undefined;
    const bankAccount =
      sanitizeText(s.bankAccount, 80, { rejectAngleBrackets: true, lang }) || undefined;
    const npwp = sanitizeText(s.npwp, 40, { rejectAngleBrackets: true, lang }) || undefined;

    salary = computeSalaryTotals({
      baseSalary,
      projectAllowance,
      deductions: {
        bpjsKesehatan,
        bpjsKetenagakerjaan,
        pph21,
        otherDeduction,
      },
      bankName,
      bankAccount,
      npwp,
    });
  }

  const notes = sanitizeText(input.notes, 400, { rejectAngleBrackets: true, lang }) || undefined;
  const isActive = input.isActive === undefined ? true : Boolean(input.isActive);

  return {
    ...(employeeCode ? { employeeCode } : {}),
    fullName,
    nik,
    position,
    department,
    employmentStatus,
    joinDate,
    ...(contractEndDate ? { contractEndDate } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    assignedProjectIds,
    jobDescription: {
      orgUnit,
      level,
      reportsTo,
      summary,
      responsibilities,
      kpis,
    },
    ...(salary ? { salary } : {}),
    ...(notes ? { notes } : {}),
    isActive,
  };
}

export function validateHrPayrollRunInput(
  raw: unknown,
  lang: SupportedLanguage = 'id',
): Omit<
  HrPayrollRun,
  | 'id'
  | 'status'
  | 'journalEntryId'
  | 'journalNo'
  | 'postedAt'
  | 'postedByUsername'
  | 'postedByName'
  | 'createdByUsername'
  | 'createdByName'
  | 'createdAt'
  | 'updatedAt'
> {
  const isEn = lang === 'en';
  if (!raw || typeof raw !== 'object') {
    throw new Error(isEn ? 'Payroll payload cannot be empty.' : 'Data penggajian tidak boleh kosong.');
  }
  const input = raw as Partial<HrPayrollRun>;

  const periodKey = sanitizeText(input.periodKey, 10, { rejectAngleBrackets: true, lang });
  if (!/^\d{4}-\d{2}$/.test(periodKey)) {
    throw new Error(
      isEn
        ? 'Payroll period must use YYYY-MM format.'
        : 'Periode penggajian harus berformat YYYY-MM (contoh: 2026-11).',
    );
  }

  const payrollNo = sanitizeCode(
    input.payrollNo || `PAY-${periodKey}`,
    isEn ? 'Payroll No.' : 'Nomor Payroll',
    40,
    lang,
  );
  const periodLabel =
    sanitizeText(input.periodLabel, 60, {
      fieldLabel: isEn ? 'Period Label' : 'Label Periode',
      rejectAngleBrackets: true,
      lang,
    }) || periodKey;
  const payDate = validateIsoDate(
    input.payDate,
    isEn ? 'Payment Date' : 'Tanggal Pembayaran',
    lang,
  );

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length === 0) {
    throw new Error(
      isEn
        ? 'Payroll run must include at least 1 employee line.'
        : 'Daftar penggajian minimal harus memuat 1 pegawai.',
    );
  }

  const items: HrPayrollItem[] = rawItems.map((it, idx) => {
    const row = (it || {}) as Partial<HrPayrollItem>;
    const employeeId = sanitizeText(row.employeeId, 80, { rejectAngleBrackets: true, lang });
    if (!employeeId) {
      throw new Error(
        isEn ? `Payroll row #${idx + 1} missing employeeId.` : `Baris payroll #${idx + 1} tidak memiliki ID pegawai.`,
      );
    }
    const employeeCode = sanitizeText(row.employeeCode, 40, { rejectAngleBrackets: true, lang }) || '-';
    const fullName = sanitizeText(row.fullName, 140, { rejectAngleBrackets: true, lang }) || '-';
    const position = sanitizeText(row.position, 120, { rejectAngleBrackets: true, lang }) || '-';
    const department = sanitizeText(row.department, 120, { rejectAngleBrackets: true, lang }) || '-';
    const employmentStatus: EmploymentStatus =
      typeof row.employmentStatus === 'string' &&
      VALID_EMPLOYMENT_STATUSES.has(row.employmentStatus as EmploymentStatus)
        ? (row.employmentStatus as EmploymentStatus)
        : 'tetap';
    const primaryProjectId =
      sanitizeText(row.primaryProjectId, 80, { rejectAngleBrackets: true, lang }) || undefined;

    const baseSalary = validateStrictNumber(row.baseSalary ?? 0, {
      label: isEn ? `Base Salary (${fullName})` : `Gaji Pokok (${fullName})`,
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const projectAllowance = validateStrictNumber(row.projectAllowance ?? 0, {
      label: isEn ? `Project Allowance (${fullName})` : `Tunjangan Proyek (${fullName})`,
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const d = row.deductions || ({} as Partial<HrPayrollItem['deductions']>);
    const bpjsKesehatan = validateStrictNumber(d.bpjsKesehatan ?? 0, {
      label: 'BPJS Kesehatan',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const bpjsKetenagakerjaan = validateStrictNumber(d.bpjsKetenagakerjaan ?? 0, {
      label: 'BPJS Ketenagakerjaan',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const pph21 = validateStrictNumber(d.pph21 ?? 0, {
      label: 'PPh 21',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });
    const otherDeduction = validateStrictNumber(d.otherDeduction ?? 0, {
      label: isEn ? 'Other Deduction' : 'Potongan Lainnya',
      min: 0,
      max: MAX_CURRENCY_IDR,
      allowZero: true,
      integer: true,
      lang,
    });

    const computed = computeSalaryTotals({
      baseSalary,
      projectAllowance,
      deductions: {
        bpjsKesehatan,
        bpjsKetenagakerjaan,
        pph21,
        otherDeduction,
      },
    });
    const itemNotes = sanitizeText(row.notes, 200, { rejectAngleBrackets: true, lang }) || undefined;

    return {
      employeeId,
      employeeCode,
      fullName,
      position,
      department,
      employmentStatus,
      ...(primaryProjectId ? { primaryProjectId } : {}),
      baseSalary: computed.baseSalary,
      projectAllowance: computed.projectAllowance,
      deductions: computed.deductions,
      totalDeductions: computed.totalDeductions,
      grossPay: computed.grossPay,
      netPay: computed.netPay,
      ...(itemNotes ? { notes: itemNotes } : {}),
    };
  });

  const totals = computePayrollRunTotals(items);
  if (totals.totalGrossPay <= 0) {
    throw new Error(
      isEn
        ? 'Total gross payroll must be greater than Rp 0.'
        : 'Total penghasilan bruto payroll harus lebih besar dari Rp 0.',
    );
  }

  const coaDebitOfficeAccountCode = sanitizeCode(
    input.coaDebitOfficeAccountCode || '6-1001',
    'COA Debit Gaji',
    24,
    lang,
  );
  const coaDebitProjectAccountCode = sanitizeCode(
    input.coaDebitProjectAccountCode || '5-1002',
    'COA Debit Tunjangan Proyek',
    24,
    lang,
  );
  const coaCreditCashAccountCode = sanitizeCode(
    input.coaCreditCashAccountCode || '1-1001',
    'COA Kredit Kas/Bank',
    24,
    lang,
  );
  const coaCreditTaxAccountCode = sanitizeCode(
    input.coaCreditTaxAccountCode || '2-1102',
    'COA Kredit Utang PPh 21',
    24,
    lang,
  );
  const coaCreditAccruedAccountCode = sanitizeCode(
    input.coaCreditAccruedAccountCode || '2-1201',
    'COA Kredit BPJS & Potongan',
    24,
    lang,
  );
  const notes = sanitizeText(input.notes, 400, { rejectAngleBrackets: true, lang }) || undefined;

  return {
    payrollNo,
    periodKey,
    periodLabel,
    payDate,
    items,
    ...totals,
    coaDebitOfficeAccountCode,
    coaDebitProjectAccountCode,
    coaCreditCashAccountCode,
    coaCreditTaxAccountCode,
    coaCreditAccruedAccountCode,
    ...(notes ? { notes } : {}),
  };
}





