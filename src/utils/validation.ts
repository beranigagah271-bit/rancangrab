import { getIntlLocale, locales, type SupportedLanguage } from '../locales/index.ts';
import type {
  AccountingPeriodType,
  AhspComponent,
  AhspRecipe,
  CapitalSourceType,
  CompanyAccountingState,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  DualControlStatus,
  ExpenseCategory,
  ExpensePaymentMethod,
  IncomePaymentStatus,
  InitialCapitalEntry,
  LoanLedgerAccount,
  LoanLedgerFacility,
  LoanLedgerJournalSummary,
  ProgressPeriod,
  ProjectSector,
  ProjectStatus,
  RabDatabaseState,
  RabLineItem,
  RabProject,
  RabSourceType,
  ResourceCategory,
  UnitPriceItem,
  WbsDivision,
} from '../types/rab.ts';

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
    notes?: unknown;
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
  const notes = sanitizeText(payload.notes, 400, { lang }) || undefined;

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
    notes,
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

  return {
    companyName,
    initialCapitals,
    incomes,
    expenses,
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


