import * as XLSX from 'xlsx';
import type {
  CompanyAccountingState,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  InitialCapitalEntry,
  LoanLedgerAccount,
  LoanLedgerFacility,
  LoanLedgerJournalSummary,
  LoanLedgerSyncState,
  MigrationDatasetType,
  MigrationImportMode,
  MigrationImportResult,
  MigrationReconciliationReport,
  ProjectSector,
  ProjectStatus,
  RabDatabaseState,
  RabProject,
  WbsDivision,
} from '../src/types/rab.ts';
import { computeAccountingSummary } from '../src/utils/accounting.ts';
import {
  computeProjectSummary,
  isApprovedRecord,
  syncProjectSCurveWithWbs,
} from '../src/utils/calculations.ts';
import {
  assertNoDangerousPayload,
  sanitizeCode,
  sanitizeText,
  validateCoaAccountInput,
  validateCompanyExpenseInput,
  validateCompanyIncomeInput,
  validateCompanyNameInput,
  validateInitialCapitalInput,
  validateIsoDate,
  validateJournalSummaryInput,
  validateLoanFacilityInput,
  validateProjectInput,
} from '../src/utils/validation.ts';

type RawRow = Record<string, unknown>;

export interface ParsedMigrationBundle {
  detectedFormat: 'json' | 'csv' | 'excel';
  companyName?: string;
  accounts: Omit<LoanLedgerAccount, 'id'>[];
  loans: Omit<LoanLedgerFacility, 'id'>[];
  journals: Omit<LoanLedgerJournalSummary, 'id'>[];
  projects: Omit<RabProject, 'id' | 'updatedAt'>[];
  initialCapitals: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>[];
  incomes: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>[];
  expenses: Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'>[];
  warnings: string[];
}

function normalizeHeaderKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeRowKeys(row: RawRow): RawRow {
  const out: RawRow = {};
  for (const [k, v] of Object.entries(row)) {
    out[normalizeHeaderKey(k)] = v;
  }
  return out;
}

function pickField(row: RawRow, aliases: string[]): unknown {
  for (const alias of aliases) {
    const val = row[alias];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return undefined;
}

function assertRowSafe(row: RawRow, rowLabel: string): void {
  for (const [key, val] of Object.entries(row)) {
    if (typeof val === 'string') {
      assertNoDangerousPayload(val, `${rowLabel} (${key})`);
    }
  }
}

function parseFlexibleNumber(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return fallback;
  let s = raw.trim().replace(/^Rp\.?\s*/i, '').replace(/%$/, '').trim();
  if (!s) return fallback;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts[parts.length - 1].length === 3 && parts.length >= 2) {
      s = s.replace(/,/g, '');
    } else {
      s = s.replace(',', '.');
    }
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      s = s.replace(/\./g, '');
    }
  }
  const parsed = Number(s);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeFlexibleDate(raw: unknown, fallback = '2026-11-24'): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10);
  }
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return s.slice(0, 10);
}

function mapCoaRows(rows: RawRow[], warnings: string[]): Omit<LoanLedgerAccount, 'id'>[] {
  const out: Omit<LoanLedgerAccount, 'id'>[] = [];
  rows.forEach((raw, idx) => {
    const r = normalizeRowKeys(raw);
    assertRowSafe(r, `CoA baris ke-${idx + 1}`);
    const code = pickField(r, ['code', 'kode', 'kode_akun', 'account_code', 'no_akun']);
    const name = pickField(r, ['name', 'nama', 'nama_akun', 'account_name']);
    if (!code && !name) return;
    if (!code || !name) {
      warnings.push(`Baris CoA ke-${idx + 1} dilewati karena kode atau nama akun kosong.`);
      return;
    }
    const rawType = String(
      pickField(r, ['type', 'tipe', 'tipe_akun', 'kategori_akun']) || '',
    )
      .trim()
      .toUpperCase();
    const codeStr = String(code).trim();
    const inferredType =
      rawType ||
      (codeStr.startsWith('1')
        ? 'ASET'
        : codeStr.startsWith('2')
          ? 'LIABILITAS'
          : codeStr.startsWith('3')
            ? 'EKUITAS'
            : codeStr.startsWith('4')
              ? 'PENDAPATAN'
              : 'BEBAN');
    out.push(
      validateCoaAccountInput({
        code: codeStr,
        name: String(name),
        type: inferredType,
        group: pickField(r, ['group', 'kelompok', 'kelompok_akun', 'sub_kelompok']),
        normal_side: pickField(r, ['normal_side', 'saldo_normal', 'posisi_normal', 'normal']),
        balance: Math.round(
          parseFlexibleNumber(pickField(r, ['balance', 'saldo', 'saldo_akhir', 'nominal']), 0),
        ),
      }),
    );
  });
  return out;
}

function mapLoanRows(rows: RawRow[], warnings: string[]): Omit<LoanLedgerFacility, 'id'>[] {
  const out: Omit<LoanLedgerFacility, 'id'>[] = [];
  rows.forEach((raw, idx) => {
    const r = normalizeRowKeys(raw);
    assertRowSafe(r, `Loan Ledger baris ke-${idx + 1}`);
    const bankName = pickField(r, ['bank_name', 'bank', 'nama_bank', 'kreditur']);
    const agreementNo = pickField(r, ['agreement_no', 'no_akad', 'nomor_akad', 'no_perjanjian']);
    if (!bankName && !agreementNo) return;
    if (!bankName || !agreementNo) {
      warnings.push(`Baris Loan ke-${idx + 1} dilewati karena nama bank atau no akad kosong.`);
      return;
    }
    const plafond = Math.round(
      parseFlexibleNumber(pickField(r, ['plafond', 'plafon', 'limit_kredit']), 0),
    );
    const outstanding = Math.round(
      parseFlexibleNumber(pickField(r, ['outstanding', 'saldo_outstanding', 'baki_debet']), 0),
    );
    const interestRate = parseFlexibleNumber(
      pickField(r, ['interest_rate', 'bunga', 'suku_bunga', 'rate']),
      9,
    );
    const tenor = Math.max(
      1,
      Math.round(parseFlexibleNumber(pickField(r, ['tenor_months', 'tenor', 'jangka_waktu']), 12)),
    );
    const paid = Math.max(
      0,
      Math.round(
        parseFlexibleNumber(
          pickField(r, ['paid_installments', 'angsuran_terbayar', 'terbayar']),
          0,
        ),
      ),
    );
    const startDate = normalizeFlexibleDate(
      pickField(r, ['start_date', 'tgl_mulai', 'tanggal_mulai']),
      '2025-01-01',
    );
    const maturityDate = normalizeFlexibleDate(
      pickField(r, ['maturity_date', 'jatuh_tempo', 'tgl_jatuh_tempo', 'tanggal_jatuh_tempo']),
      '2028-01-01',
    );

    out.push(
      validateLoanFacilityInput({
        bank_name: String(bankName),
        loan_type: String(
          pickField(r, ['loan_type', 'jenis', 'jenis_fasilitas', 'jenis_pinjaman']) ||
            'Kredit Modal Kerja',
        ),
        agreement_no: String(agreementNo),
        plafond,
        outstanding,
        interest_rate: interestRate,
        rate_type: String(pickField(r, ['rate_type', 'skema_bunga', 'tipe_bunga']) || 'Fixed'),
        tenor_months: tenor,
        paid_installments: Math.min(paid, tenor),
        start_date: startDate,
        maturity_date: maturityDate,
        account_debt_code: String(
          pickField(r, ['account_debt_code', 'kode_akun', 'kode_coa']) || '2-2001',
        ),
        account_debt_name: String(
          pickField(r, ['account_debt_name', 'nama_akun']) || `Hutang Bank - ${String(bankName)}`,
        ),
        status: String(pickField(r, ['status', 'status_kredit']) || 'aktif').toLowerCase(),
        approvalStatus: 'approved',
      }),
    );
  });
  return out;
}

function mapJournalRows(
  rows: RawRow[],
  warnings: string[],
): Omit<LoanLedgerJournalSummary, 'id'>[] {
  const out: Omit<LoanLedgerJournalSummary, 'id'>[] = [];
  rows.forEach((raw, idx) => {
    const r = normalizeRowKeys(raw);
    assertRowSafe(r, `Jurnal Umum baris ke-${idx + 1}`);
    const voucherNo = pickField(r, ['voucher_no', 'no_voucher', 'nomor_voucher', 'kode_jurnal']);
    const description = pickField(r, ['description', 'keterangan', 'uraian', 'deskripsi']);
    if (!voucherNo && !description) return;
    if (!voucherNo || !description) {
      warnings.push(`Baris Jurnal ke-${idx + 1} dilewati karena nomor voucher atau keterangan kosong.`);
      return;
    }
    const total = Math.round(
      parseFlexibleNumber(pickField(r, ['total', 'nominal', 'jumlah', 'nilai', 'debit']), 0),
    );
    if (total <= 0) {
      warnings.push(`Baris Jurnal ${String(voucherNo)} dilewati karena nominal <= 0.`);
      return;
    }
    out.push(
      validateJournalSummaryInput({
        voucher_no: String(voucherNo),
        date: normalizeFlexibleDate(
          pickField(r, ['date', 'tanggal', 'tgl_jurnal', 'tanggal_jurnal']),
          '2026-11-24',
        ),
        description: String(description),
        status: String(pickField(r, ['status']) || 'posted').toLowerCase(),
        total,
      }),
    );
  });
  return out;
}

const VALID_SECTORS_SET = new Set<ProjectSector>([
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

const VALID_STATUS_SET = new Set<ProjectStatus>(['Perencanaan', 'Berjalan', 'Review', 'Selesai']);

function normalizeSector(raw: unknown): ProjectSector {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (VALID_SECTORS_SET.has(s as ProjectSector)) return s as ProjectSector;
  if (s.includes('infra') || s.includes('jalan') || s.includes('jembatan')) return 'infrastructure';
  if (s.includes('tambang') || s.includes('min')) return 'mining';
  if (s.includes('epc') || s.includes('energi') || s.includes('listrik')) return 'epc_energy';
  if (s.includes('pengadaan') || s.includes('procure')) return 'procurement';
  if (s.includes('it') || s.includes('digital')) return 'it_digital';
  if (s.includes('maint') || s.includes('pemeliharaan')) return 'maintenance';
  if (s.includes('agri') || s.includes('tani')) return 'agriculture';
  if (s.includes('ekspor') || s.includes('impor') || s.includes('exim')) return 'export_import';
  if (s.includes('ternak') || s.includes('livestock')) return 'livestock';
  return 'construction';
}

function normalizeProjectStatus(raw: unknown): ProjectStatus {
  const s = String(raw || '').trim();
  if (VALID_STATUS_SET.has(s as ProjectStatus)) return s as ProjectStatus;
  if (/selesai|done|complete/i.test(s)) return 'Selesai';
  if (/review|uji/i.test(s)) return 'Review';
  if (/rencana|plan|draft/i.test(s)) return 'Perencanaan';
  return 'Berjalan';
}

function mapFlatRabRows(
  rows: RawRow[],
  warnings: string[],
): Omit<RabProject, 'id' | 'updatedAt'>[] {
  const projectMap = new Map<
    string,
    {
      header: RawRow;
      divisions: Map<string, WbsDivision>;
    }
  >();

  rows.forEach((raw, idx) => {
    const r = normalizeRowKeys(raw);
    assertRowSafe(r, `Portofolio RAB baris ke-${idx + 1}`);

    const rawCode = pickField(r, ['code', 'kode', 'kode_proyek', 'project_code']);
    const rawName = pickField(r, ['name', 'nama_proyek', 'project_name', 'nama']);
    if (!rawCode && !rawName) return;
    if (!rawCode || !rawName) {
      warnings.push(`Baris RAB ke-${idx + 1} dilewati karena kode atau nama proyek kosong.`);
      return;
    }

    const code = sanitizeCode(String(rawCode), 'Kode Proyek', 40);
    const key = code.toLowerCase();
    if (!projectMap.has(key)) {
      projectMap.set(key, { header: r, divisions: new Map() });
    }
    const group = projectMap.get(key)!;

    const divCodeRaw = pickField(r, ['divisi_kode', 'kode_divisi', 'division_code']) || 'DIV-01';
    const divNameRaw =
      pickField(r, ['divisi', 'division', 'nama_divisi', 'division_name']) ||
      'Paket Pekerjaan Konsolidasi';
    const divCode = sanitizeCode(String(divCodeRaw), 'Kode Divisi', 40);
    const divName = sanitizeText(String(divNameRaw), 200, {
      fieldLabel: 'Nama Divisi WBS',
      rejectAngleBrackets: true,
    });

    const itemDescRaw = pickField(r, ['uraian', 'description', 'item', 'pekerjaan']);
    const budgetTotalRaw = parseFlexibleNumber(
      pickField(r, ['pagu', 'pagu_rab', 'budget', 'nilai_kontrak', 'total_budget']),
      0,
    );
    const unitPriceRaw = parseFlexibleNumber(
      pickField(r, ['harga_satuan', 'unit_price', 'custom_unit_price']),
      0,
    );
    const volumeRaw = parseFlexibleNumber(pickField(r, ['volume', 'qty']), itemDescRaw ? 1 : 1);
    const actualCostRaw = Math.round(
      parseFlexibleNumber(
        pickField(r, ['biaya_aktual', 'actual_cost', 'realisasi_biaya', 'realisasi']),
        0,
      ),
    );
    const progressRaw = Math.min(
      100,
      Math.max(
        0,
        parseFlexibleNumber(
          pickField(r, ['progres', 'physical_progress', 'progress', 'progres_fisik']),
          actualCostRaw > 0 ? 50 : 0,
        ),
      ),
    );

    const resolvedUnitPrice =
      unitPriceRaw > 0
        ? Math.round(unitPriceRaw)
        : Math.max(1000, Math.round(budgetTotalRaw / Math.max(1, volumeRaw)));

    if (itemDescRaw || resolvedUnitPrice > 0 || actualCostRaw > 0) {
      if (!group.divisions.has(divCode)) {
        group.divisions.set(divCode, {
          id: `div-mig-${key}-${group.divisions.size + 1}`,
          code: divCode,
          name: divName,
          items: [],
        });
      }
      const div = group.divisions.get(divCode)!;
      const itemDesc = itemDescRaw
        ? sanitizeText(String(itemDescRaw), 300, {
            fieldLabel: 'Uraian Pekerjaan RAB',
            rejectAngleBrackets: true,
          })
        : `Paket Konsolidasi ${sanitizeText(String(rawName), 180, { rejectAngleBrackets: true })}`;
      div.items.push({
        id: `item-mig-${key}-${div.items.length + 1}`,
        code: `${divCode}.${div.items.length + 1}`,
        description: itemDesc,
        unit: sanitizeText(String(pickField(r, ['satuan', 'unit']) || 'ls'), 30) || 'ls',
        volume: Math.max(0.01, volumeRaw),
        sourceType: 'custom',
        customUnitPrice: resolvedUnitPrice,
        overheadPercent: 0,
        actualCost: actualCostRaw,
        physicalProgress: progressRaw,
      });
    }
  });

  const projects: Omit<RabProject, 'id' | 'updatedAt'>[] = [];
  for (const { header, divisions } of projectMap.values()) {
    const startDate = normalizeFlexibleDate(
      pickField(header, ['start_date', 'tgl_mulai', 'tanggal_mulai']),
      '2026-01-10',
    );
    const endDate = normalizeFlexibleDate(
      pickField(header, ['end_date', 'tgl_selesai', 'tanggal_selesai']),
      '2026-12-20',
    );
    const safeEndDate = endDate < startDate ? startDate : endDate;

    const validated = validateProjectInput({
      code: String(pickField(header, ['code', 'kode', 'kode_proyek', 'project_code'])),
      name: String(pickField(header, ['name', 'nama_proyek', 'project_name', 'nama'])),
      sector: normalizeSector(pickField(header, ['sector', 'sektor'])),
      subType: String(pickField(header, ['sub_type', 'sub_jenis', 'kategori']) || 'Konsolidasi Migrasi'),
      client: String(pickField(header, ['client', 'klien', 'pemilik']) || 'Klien Korporasi'),
      location: String(pickField(header, ['location', 'lokasi']) || 'Indonesia'),
      regionalIndex: Math.min(
        3,
        Math.max(0.5, parseFlexibleNumber(pickField(header, ['ikw', 'regional_index']), 1)),
      ),
      taxPercent: Math.min(
        25,
        Math.max(0, parseFlexibleNumber(pickField(header, ['ppn', 'tax_percent']), 11)),
      ),
      defaultOverheadPercent: Math.min(
        50,
        Math.max(
          0,
          parseFlexibleNumber(pickField(header, ['overhead', 'default_overhead_percent']), 10),
        ),
      ),
      status: normalizeProjectStatus(pickField(header, ['status'])),
      startDate,
      endDate: safeEndDate,
      divisions: Array.from(divisions.values()),
      sCurve: [
        { id: 'sc-1', periodLabel: 'Tahap 1', plannedPercent: 25, earnedPercent: 0, actualCost: 0 },
        { id: 'sc-2', periodLabel: 'Tahap 2', plannedPercent: 55, earnedPercent: 0, actualCost: 0 },
        { id: 'sc-3', periodLabel: 'Tahap 3', plannedPercent: 85, earnedPercent: 0, actualCost: 0 },
        { id: 'sc-4', periodLabel: 'Tahap 4', plannedPercent: 100, earnedPercent: 0, actualCost: 0 },
      ],
    });
    validated.approvalStatus = 'approved';
    projects.push(validated);
  }
  return projects;
}

function detectCsvDatasetType(headers: string[]): MigrationDatasetType {
  const joined = headers.map(normalizeHeaderKey).join('|');
  if (joined.includes('agreement_no') || joined.includes('no_akad') || joined.includes('plafon')) {
    return 'loans';
  }
  if (joined.includes('voucher_no') || joined.includes('no_voucher')) {
    return 'journals';
  }
  if (
    joined.includes('nama_proyek') ||
    joined.includes('kode_proyek') ||
    joined.includes('biaya_aktual') ||
    joined.includes('sektor')
  ) {
    return 'rab_projects';
  }
  return 'coa';
}

export function parseMigrationPayload(params: {
  fileName: string;
  buffer?: Buffer;
  rawText?: string;
  datasetType?: MigrationDatasetType;
}): ParsedMigrationBundle {
  const fileName = params.fileName.trim();
  const ext = fileName.toLowerCase().split('.').pop() || '';
  const warnings: string[] = [];
  const datasetType = params.datasetType || 'auto';

  if (ext === 'json') {
    const text = params.rawText ?? params.buffer?.toString('utf-8') ?? '';
    if (!text.trim()) {
      throw new Error('File JSON migrasi kosong.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('Struktur JSON migrasi tidak valid.');
    }

    if (Array.isArray(parsed)) {
      const rows = parsed as RawRow[];
      const effectiveType =
        datasetType !== 'auto'
          ? datasetType
          : rows.length > 0
            ? detectCsvDatasetType(Object.keys(rows[0] || {}))
            : 'coa';
      return {
        detectedFormat: 'json',
        accounts: effectiveType === 'coa' ? mapCoaRows(rows, warnings) : [],
        loans: effectiveType === 'loans' ? mapLoanRows(rows, warnings) : [],
        journals: effectiveType === 'journals' ? mapJournalRows(rows, warnings) : [],
        projects: effectiveType === 'rab_projects' ? mapFlatRabRows(rows, warnings) : [],
        initialCapitals: [],
        incomes: [],
        expenses: [],
        warnings,
      };
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Format root JSON harus berupa objek paket migrasi atau array baris.');
    }

    const obj = parsed as Record<string, unknown>;
    let companyName: string | undefined;
    if (typeof obj.companyName === 'string' && obj.companyName.trim()) {
      companyName = validateCompanyNameInput(obj.companyName);
    }

    const rawCoa = (obj.accounts ?? obj.coa ?? obj.chartOfAccounts ?? []) as RawRow[];
    const rawLoans = (obj.loans ?? obj.loanLedger ?? obj.facilities ?? []) as RawRow[];
    const rawJournals = (obj.journals ?? obj.jurnalUmum ?? obj.recent_journals ?? []) as RawRow[];
    const rawProjects = (obj.projects ?? obj.rabProjects ?? obj.portofolioRab ?? []) as unknown[];
    const rawCapitals = (obj.initialCapitals ?? obj.modalAwal ?? []) as unknown[];
    const rawIncomes = (obj.incomes ?? obj.pemasukan ?? []) as unknown[];
    const rawExpenses = (obj.expenses ?? obj.pengeluaran ?? []) as unknown[];

    const projects: Omit<RabProject, 'id' | 'updatedAt'>[] = [];
    if (Array.isArray(rawProjects) && rawProjects.length > 0) {
      const hasStructuredDivisions = rawProjects.some(
        (p) => p && typeof p === 'object' && Array.isArray((p as RabProject).divisions),
      );
      if (hasStructuredDivisions) {
        for (const proj of rawProjects) {
          assertRowSafe(proj as RawRow, 'Portofolio RAB');
          const validated = validateProjectInput(proj as Partial<RabProject>);
          validated.approvalStatus = 'approved';
          projects.push(validated);
        }
      } else {
        projects.push(...mapFlatRabRows(rawProjects as RawRow[], warnings));
      }
    }

    const initialCapitals = Array.isArray(rawCapitals)
      ? rawCapitals
          .filter((c) => (c as { sourceType?: string })?.sourceType !== 'pinjaman')
          .map((c) => {
            assertRowSafe(c as RawRow, 'Modal Awal');
            const v = validateInitialCapitalInput(c as Record<string, unknown>);
            return { ...v, approvalStatus: 'approved' as const };
          })
      : [];

    const incomes = Array.isArray(rawIncomes)
      ? rawIncomes.map((i) => {
          assertRowSafe(i as RawRow, 'Pemasukan');
          const v = validateCompanyIncomeInput(i as Record<string, unknown>);
          return { ...v, approvalStatus: 'approved' as const };
        })
      : [];

    const expenses = Array.isArray(rawExpenses)
      ? expensesSafeMap(rawExpenses)
      : [];

    return {
      detectedFormat: 'json',
      companyName,
      accounts: Array.isArray(rawCoa) ? mapCoaRows(rawCoa, warnings) : [],
      loans: Array.isArray(rawLoans) ? mapLoanRows(rawLoans, warnings) : [],
      journals: Array.isArray(rawJournals) ? mapJournalRows(rawJournals, warnings) : [],
      projects,
      initialCapitals,
      incomes,
      expenses,
      warnings,
    };
  }

  if (!params.buffer || params.buffer.length === 0) {
    throw new Error('Berkas migrasi kosong.');
  }

  const workbook = XLSX.read(params.buffer, { type: 'buffer', cellDates: false });
  if (!workbook.SheetNames.length) {
    throw new Error('Berkas tidak memiliki sheet/tabel yang dapat dibaca.');
  }

  if (ext === 'csv') {
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<RawRow>(firstSheet, { defval: '' });
    if (rows.length === 0) {
      throw new Error('File CSV kosong atau tidak memiliki baris data.');
    }
    const resolvedType =
      datasetType !== 'auto'
        ? datasetType
        : detectCsvDatasetType(Object.keys(rows[0] || {}));

    return {
      detectedFormat: 'csv',
      accounts: resolvedType === 'coa' ? mapCoaRows(rows, warnings) : [],
      loans: resolvedType === 'loans' ? mapLoanRows(rows, warnings) : [],
      journals: resolvedType === 'journals' ? mapJournalRows(rows, warnings) : [],
      projects: resolvedType === 'rab_projects' ? mapFlatRabRows(rows, warnings) : [],
      initialCapitals: [],
      incomes: [],
      expenses: [],
      warnings,
    };
  }

  // Excel (.xlsx / .xls) multi-sheet matching
  let accounts: Omit<LoanLedgerAccount, 'id'>[] = [];
  let loans: Omit<LoanLedgerFacility, 'id'>[] = [];
  let journals: Omit<LoanLedgerJournalSummary, 'id'>[] = [];
  let projects: Omit<RabProject, 'id' | 'updatedAt'>[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<RawRow>(sheet, { defval: '' });
    if (rows.length === 0) continue;

    const lower = sheetName.trim().toLowerCase();
    if (lower.includes('coa') || lower.includes('chart') || lower.includes('akun')) {
      accounts = [...accounts, ...mapCoaRows(rows, warnings)];
    } else if (lower.includes('loan') || lower.includes('pinjam') || lower.includes('kredit')) {
      loans = [...loans, ...mapLoanRows(rows, warnings)];
    } else if (lower.includes('jurnal') || lower.includes('journal')) {
      journals = [...journals, ...mapJournalRows(rows, warnings)];
    } else if (lower.includes('rab') || lower.includes('proyek') || lower.includes('project') || lower.includes('portofolio')) {
      projects = [...projects, ...mapFlatRabRows(rows, warnings)];
    } else {
      const detected =
        datasetType !== 'auto'
          ? datasetType
          : detectCsvDatasetType(Object.keys(rows[0] || {}));
      if (detected === 'coa') accounts = [...accounts, ...mapCoaRows(rows, warnings)];
      else if (detected === 'loans') loans = [...loans, ...mapLoanRows(rows, warnings)];
      else if (detected === 'journals') journals = [...journals, ...mapJournalRows(rows, warnings)];
      else if (detected === 'rab_projects') projects = [...projects, ...mapFlatRabRows(rows, warnings)];
    }
  }

  return {
    detectedFormat: 'excel',
    accounts,
    loans,
    journals,
    projects,
    initialCapitals: [],
    incomes: [],
    expenses: [],
    warnings,
  };
}

function expensesSafeMap(
  rawExpenses: unknown[],
): Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'>[] {
  return rawExpenses.map((e) => {
    assertRowSafe(e as RawRow, 'Pengeluaran');
    const v = validateCompanyExpenseInput(e as Record<string, unknown>);
    return { ...v, approvalStatus: 'approved' as const };
  });
}

export function buildMigrationReconciliationReport(params: {
  dbState: RabDatabaseState;
  accountingState: CompanyAccountingState;
  loanLedgerState: LoanLedgerSyncState;
}): MigrationReconciliationReport {
  const approvedProjects = params.dbState.projects.filter(isApprovedRecord);
  const portfolio = approvedProjects.map((p) =>
    computeProjectSummary(p, params.dbState.unitPrices, params.dbState.ahspRecipes),
  );
  const summary = computeAccountingSummary(
    params.accountingState,
    approvedProjects,
    params.dbState.unitPrices,
    params.dbState.ahspRecipes,
    params.loanLedgerState,
    portfolio,
  );

  const coaCashTotal = (params.loanLedgerState.accounts || [])
    .filter(
      (a) =>
        a.code.startsWith('1-1') &&
        (a.code === '1-1001' ||
          a.code === '1-1002' ||
          a.code === '1-1003' ||
          /kas|bank/i.test(a.name)),
    )
    .reduce((sum, a) => sum + Math.round(Number(a.balance) || 0), 0);

  const coaDebtTotal = (params.loanLedgerState.accounts || [])
    .filter((a) => a.code.startsWith('2-2'))
    .reduce((sum, a) => sum + Math.round(Number(a.balance) || 0), 0);

  const accountingCashBalance = Math.round(summary.currentCashBalance);
  const loanLedgerCashBalance = Math.round(summary.loanLedgerCashBalance);
  const loanTotalOutstanding = Math.round(summary.loanLedgerOutstanding);
  const cashGap = accountingCashBalance - loanLedgerCashBalance;
  const coaCashGap = accountingCashBalance - coaCashTotal;
  const loanLiabilityGap = loanTotalOutstanding - coaDebtTotal;
  const rabExpenseGap = Math.round(summary.rabVsAccountingExpenseGap);

  return {
    reconciledAt: new Date().toISOString(),
    totalInitialCapital: Math.round(summary.totalInitialCapital),
    totalIncomeRealized: Math.round(summary.totalIncomeRealized),
    totalExpenseRealized: Math.round(summary.totalExpenseRealized),
    accountingCashBalance,
    loanLedgerCashBalance,
    coaCashTotal,
    cashGap,
    coaCashGap,
    loanTotalPlafond: Math.round(summary.loanLedgerPlafond),
    loanTotalOutstanding,
    coaDebtTotal,
    loanLiabilityGap,
    rabTotalActualCost: Math.round(summary.rabTotalActualCost),
    accountingProjectExpenseTotal: Math.round(summary.accountingProjectExpenseTotal),
    rabExpenseGap,
    allSyncedZeroGap:
      cashGap === 0 && coaCashGap === 0 && loanLiabilityGap === 0 && rabExpenseGap === 0,
  };
}

export function buildConsolidatedProjects(params: {
  existingDb: RabDatabaseState;
  importedProjects: Omit<RabProject, 'id' | 'updatedAt'>[];
  mode: MigrationImportMode;
}): RabDatabaseState {
  const today = new Date().toISOString().slice(0, 10);
  let nextProjects: RabProject[] =
    params.mode === 'replace' && params.importedProjects.length > 0
      ? []
      : [...params.existingDb.projects];

  for (const rawProj of params.importedProjects) {
    const idx = nextProjects.findIndex(
      (p) => p.code.toLowerCase() === rawProj.code.toLowerCase(),
    );
    const candidate: RabProject = {
      ...rawProj,
      id:
        idx >= 0
          ? nextProjects[idx].id
          : `proj-mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: today,
      approvalStatus: 'approved',
    };
    const synced = syncProjectSCurveWithWbs(
      candidate,
      params.existingDb.unitPrices,
      params.existingDb.ahspRecipes,
    );
    if (idx >= 0) {
      nextProjects[idx] = synced;
    } else {
      nextProjects.unshift(synced);
    }
  }

  return {
    ...params.existingDb,
    projects: nextProjects,
  };
}

export function buildMigrationTemplate(format: 'xlsx' | 'csv' | 'json'): {
  contentType: string;
  fileName: string;
  data: Buffer | string;
} {
  const sampleCoa = [
    {
      kode: '1-1001',
      nama: 'Kas Utama',
      tipe: 'ASET',
      kelompok: 'Aset Lancar',
      saldo_normal: 'debit',
      saldo: 405000000,
    },
    {
      kode: '1-1002',
      nama: 'Bank BCA - Operasional',
      tipe: 'ASET',
      kelompok: 'Aset Lancar',
      saldo_normal: 'debit',
      saldo: 2236591426,
    },
    {
      kode: '2-2001',
      nama: 'Hutang Kredit Investasi - Bank Mandiri',
      tipe: 'LIABILITAS',
      kelompok: 'Liabilitas Jangka Panjang',
      saldo_normal: 'kredit',
      saldo: 6666666663,
    },
    {
      kode: '3-1001',
      nama: 'Modal Disetor Pemegang Saham',
      tipe: 'EKUITAS',
      kelompok: 'Ekuitas',
      saldo_normal: 'kredit',
      saldo: 15000000000,
    },
    {
      kode: '4-1001',
      nama: 'Pendapatan Kontrak Konstruksi',
      tipe: 'PENDAPATAN',
      kelompok: 'Pendapatan Usaha',
      saldo_normal: 'kredit',
      saldo: 23800000000,
    },
  ];

  const sampleLoans = [
    {
      bank_name: 'Bank Syariah Indonesia (BSI)',
      loan_type: 'Pembiayaan Modal Kerja Proyek',
      agreement_no: 'PK-BSI/2026/01',
      plafond: 3000000000,
      outstanding: 1800000000,
      interest_rate: 8.5,
      rate_type: 'Fixed',
      tenor_months: 36,
      paid_installments: 12,
      start_date: '2025-11-01',
      maturity_date: '2028-11-01',
      account_debt_code: '2-2004',
      status: 'aktif',
    },
  ];

  const sampleJournals = [
    {
      voucher_no: 'JV-2026-0201',
      date: '2026-11-20',
      description: 'Penarikan Fasilitas Pembiayaan Modal Kerja Proyek BSI',
      status: 'posted',
      total: 1800000000,
    },
  ];

  const sampleRab = [
    {
      kode_proyek: 'PRJ-MIG-2026-01',
      nama_proyek: 'Pembangunan Dermaga Logistik Regional (Konsolidasi)',
      sektor: 'infrastructure',
      klien: 'PT Pelabuhan Nusantara',
      lokasi: 'Surabaya, Jawa Timur',
      status: 'Berjalan',
      tgl_mulai: '2026-03-01',
      tgl_selesai: '2026-12-30',
      kode_divisi: 'DIV-01',
      nama_divisi: 'Pekerjaan Pondasi & Tiang Pancang',
      uraian: 'Pemancangan Tiang Beton Prategang & Pile Cap',
      satuan: 'paket',
      volume: 1,
      harga_satuan: 3500000000,
      biaya_aktual: 1250000000,
      progres: 36,
      ppn: 11,
    },
  ];

  if (format === 'json') {
    const jsonBundle = {
      accounts: sampleCoa,
      loans: sampleLoans,
      journals: sampleJournals,
      projects: sampleRab,
    };
    return {
      contentType: 'application/json; charset=utf-8',
      fileName: 'TEMPLATE_MIGRASI_RANCANGRAB.json',
      data: JSON.stringify(jsonBundle, null, 2),
    };
  }

  if (format === 'csv') {
    const ws = XLSX.utils.json_to_sheet(sampleCoa);
    const csv = XLSX.utils.sheet_to_csv(ws);
    return {
      contentType: 'text/csv; charset=utf-8',
      fileName: 'TEMPLATE_MIGRASI_COA_RANCANGRAB.csv',
      data: csv,
    };
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleCoa), 'CoA');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleLoans), 'LoanLedger');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleJournals), 'JurnalUmum');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleRab), 'PortofolioRAB');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  return {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileName: 'TEMPLATE_MIGRASI_RANCANGRAB.xlsx',
    data: buf,
  };
}

export function previewDryRunMigration(params: {
  existingDb: RabDatabaseState;
  existingAccounting: CompanyAccountingState;
  existingLoanLedger: LoanLedgerSyncState;
  bundle: ParsedMigrationBundle;
  mode: MigrationImportMode;
  triggeredBy: string;
}): MigrationImportResult {
  const nextDb = buildConsolidatedProjects({
    existingDb: params.existingDb,
    importedProjects: params.bundle.projects,
    mode: params.mode,
  });

  // Simulate accounting merge/replace without touching disk
  const nextCapitals: InitialCapitalEntry[] =
    params.mode === 'replace' && params.bundle.initialCapitals.length > 0
      ? []
      : [...params.existingAccounting.initialCapitals];
  for (const cap of params.bundle.initialCapitals) {
    nextCapitals.unshift({
      ...cap,
      id: `cap-dry-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  const nextIncomes: CompanyIncomeEntry[] =
    params.mode === 'replace' && params.bundle.incomes.length > 0
      ? []
      : [...params.existingAccounting.incomes];
  for (const inc of params.bundle.incomes) {
    nextIncomes.unshift({
      ...inc,
      id: `inc-dry-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  const nextExpenses: CompanyExpenseEntry[] =
    params.mode === 'replace' && params.bundle.expenses.length > 0
      ? []
      : [...params.existingAccounting.expenses];
  for (const exp of params.bundle.expenses) {
    nextExpenses.unshift({
      ...exp,
      id: `exp-dry-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  // Simulate project expense reconciliation
  for (const proj of nextDb.projects.filter(isApprovedRecord)) {
    const s = computeProjectSummary(proj, nextDb.unitPrices, nextDb.ahspRecipes);
    const targetActual = Math.round(s.totalActualCost);
    const recorded = nextExpenses
      .filter((e) => e.projectId === proj.id && isApprovedRecord(e))
      .reduce((acc, e) => acc + Math.round(Number(e.realizedAmount) || 0), 0);
    const diff = targetActual - recorded;
    if (Math.abs(diff) >= 1 && diff > 0) {
      nextExpenses.unshift({
        id: `exp-sync-${proj.id}`,
        date: new Date().toISOString().slice(0, 10),
        receiptNo: `BKK-SYNC-${proj.code}`,
        category: 'biaya_proyek',
        description: `Penyesuaian sinkronisasi realisasi biaya proyek ${proj.code}`,
        periodType: 'bulanan',
        budgetAmount: Math.max(diff, Math.round(s.subtotalBudget - recorded)),
        realizedAmount: diff,
        paymentMethod: 'Transfer Bank',
        proofNote: `Sinkron otomatis realisasi WBS/RAB ${proj.code}`,
        projectId: proj.id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const nextAccounting: CompanyAccountingState = {
    ...params.existingAccounting,
    companyName: params.bundle.companyName || params.existingAccounting.companyName,
    initialCapitals: nextCapitals,
    incomes: nextIncomes,
    expenses: nextExpenses,
  };

  // Simulate loan ledger state
  const nextAccounts = [...params.existingLoanLedger.accounts];
  for (const acc of params.bundle.accounts) {
    const idx = nextAccounts.findIndex((a) => a.code === acc.code);
    if (idx >= 0) nextAccounts[idx] = { ...nextAccounts[idx], ...acc };
    else nextAccounts.push({ ...acc, id: `acc-dry-${acc.code}` });
  }
  const nextLoans = [...params.existingLoanLedger.loans];
  for (const loan of params.bundle.loans) {
    const idx = nextLoans.findIndex(
      (l) => l.agreement_no.toLowerCase() === loan.agreement_no.toLowerCase(),
    );
    if (idx >= 0) nextLoans[idx] = { ...nextLoans[idx], ...loan, approvalStatus: 'approved' };
    else nextLoans.unshift({ ...loan, id: `loan-dry-${loan.agreement_no}`, approvalStatus: 'approved' });
  }

  const approvedLoans = nextLoans.filter(isApprovedRecord);
  const totalOutstanding = approvedLoans.reduce(
    (s, l) => s + (l.status === 'lunas' ? 0 : Math.max(0, l.outstanding)),
    0,
  );
  const totalPlafond = approvedLoans.reduce((s, l) => s + Math.max(0, l.plafond), 0);
  const pureEquity = nextAccounting.initialCapitals
    .filter((c) => isApprovedRecord(c) && (c.sourceType as string) !== 'pinjaman')
    .reduce((s, c) => s + Math.max(0, c.amount), 0);
  const incRealized = nextAccounting.incomes
    .filter(isApprovedRecord)
    .reduce((s, i) => s + Math.max(0, i.realizedAmount), 0);
  const expRealized = nextAccounting.expenses
    .filter(isApprovedRecord)
    .reduce((s, e) => s + Math.max(0, e.realizedAmount), 0);
  const saldoKas = Math.round(pureEquity + totalOutstanding + incRealized - expRealized);

  // Align CoA cash & debt in dry-run preview too
  const simulatedLoanLedger: LoanLedgerSyncState = {
    ...params.existingLoanLedger,
    loans: nextLoans,
    accounts: nextAccounts,
    dashboard: {
      ...(params.existingLoanLedger.dashboard || {
        year: 2026,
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
      total_plafond: totalPlafond,
      total_outstanding: totalOutstanding,
      saldo_kas: saldoKas,
      laba_bersih_ytd: Math.round(incRealized - expRealized),
    },
  };

  // Reconcile simulated cash/debt CoA for accurate dry-run preview
  const debtMap = new Map<string, number>();
  for (const l of approvedLoans) {
    const eff = l.status === 'lunas' ? 0 : Math.max(0, l.outstanding);
    debtMap.set(l.account_debt_code, (debtMap.get(l.account_debt_code) || 0) + eff);
  }
  simulatedLoanLedger.accounts = simulatedLoanLedger.accounts.map((a) =>
    a.code.startsWith('2-2') ? { ...a, balance: debtMap.get(a.code) || 0 } : a,
  );
  for (const [code, bal] of debtMap.entries()) {
    if (!simulatedLoanLedger.accounts.some((a) => a.code === code)) {
      simulatedLoanLedger.accounts.push({
        id: `acc-dry-${code}`,
        code,
        name: `Hutang Bank (${code})`,
        type: 'LIABILITAS',
        group: 'Liabilitas Jangka Panjang',
        normal_side: 'kredit',
        balance: bal,
      });
    }
  }
  const cashAccs = simulatedLoanLedger.accounts.filter(
    (a) =>
      a.code.startsWith('1-1') &&
      (a.code === '1-1001' || a.code === '1-1002' || a.code === '1-1003' || /kas|bank/i.test(a.name)),
  );
  if (cashAccs.length > 0) {
    const primary =
      cashAccs.find((a) => a.code === '1-1002') ||
      cashAccs.find((a) => a.code === '1-1001') ||
      cashAccs[0];
    const otherCash = cashAccs
      .filter((a) => a.code !== primary.code)
      .reduce((s, a) => s + Math.max(0, a.balance), 0);
    simulatedLoanLedger.accounts = simulatedLoanLedger.accounts.map((a) =>
      a.code === primary.code ? { ...a, balance: Math.max(0, saldoKas - otherCash) } : a,
    );
  }

  return {
    importedAt: new Date().toISOString(),
    dryRun: true,
    detectedFormat: params.bundle.detectedFormat,
    importMode: params.mode,
    counts: {
      coaImported: params.bundle.accounts.length,
      loansImported: params.bundle.loans.length,
      journalsImported: params.bundle.journals.length,
      projectsImported: params.bundle.projects.length,
      capitalsImported: params.bundle.initialCapitals.length,
      incomesImported: params.bundle.incomes.length,
      expensesImported: params.bundle.expenses.length,
    },
    warnings: params.bundle.warnings,
    reconciliation: buildMigrationReconciliationReport({
      dbState: nextDb,
      accountingState: nextAccounting,
      loanLedgerState: simulatedLoanLedger,
    }),
    dbState: nextDb,
    accountingState: nextAccounting,
    loanLedgerState: simulatedLoanLedger,
  };
}
