import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AhspRecipe,
  CompanyAccountingState,
  CompanyCoaAccount,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  ExpenseProofFile,
  GeneralJournalEntry,
  InitialCapitalEntry,
  LoanLedgerSyncState,
  PphTaxType,
  RabProject,
  TaxDeductibility,
  UnitPriceItem,
  VendorProfile,
} from '../src/types/rab.ts';
import { computeProjectSummary, isApprovedRecord } from '../src/utils/calculations.ts';
import {
  sanitizeText,
  validateCompanyCoaAccountInput,
  validateCompanyNameInput,
  validateGeneralJournalInput,
  validateStrictNumber,
  validateVendorInput,
} from '../src/utils/validation.ts';
import { getDataFilePath, getWritableDataDir, safeAtomicWrite } from './storage.ts';

const SEED_EXPENSE_VENDOR_BINDINGS: Record<string, { vendorId: string; vendorName: string }> = {
  'exp-01': { vendorId: 'vnd-01', vendorName: 'PT Krakatau Steel Niaga' },
  'exp-02': { vendorId: 'vnd-04', vendorName: 'CV Karya Konstruksi Sipil' },
  'exp-03': { vendorId: 'vnd-04', vendorName: 'CV Karya Konstruksi Sipil' },
  'exp-04': { vendorId: 'vnd-02', vendorName: 'PT Semen Indonesia Distributor' },
  'exp-05': { vendorId: 'vnd-05', vendorName: 'PT Nusantara Heavy Equipment Rental' },
  'exp-06': { vendorId: 'vnd-03', vendorName: 'PT Pertamina Patra Niaga' },
  'exp-10': { vendorId: 'vnd-04', vendorName: 'CV Karya Konstruksi Sipil' },
  'exp-15': { vendorId: 'vnd-06', vendorName: 'Tim Mandor Konstruksi Jaya' },
};

export function createSeedVendors(nowIso = new Date().toISOString()): VendorProfile[] {
  return [
    {
      id: 'vnd-01',
      code: 'VND-001',
      name: 'PT Krakatau Steel Niaga',
      vendorType: 'supplier',
      qualification: 'Besar',
      specialization: 'Baja Struktur WF/H-Beam, Besi Beton Ulir & Plat Konstruksi',
      npwp: '01.304.221.9-051.000',
      picName: 'Hendra Wijaya',
      phone: '021-5221246',
      email: 'corporate.sales@krakatauniaga.co.id',
      address: 'Gedung Krakatau Steel Lt. 6, Jl. Jend. Gatot Subroto Kav. 54, Jakarta Selatan',
      bankAccount: 'Mandiri 103-00-8841290-1 a.n. PT Krakatau Steel Niaga',
      contractNo: 'SPK-SUP/2026/001',
      contractValue: 12_000_000_000,
      contractStartDate: '2026-01-10',
      contractEndDate: '2026-12-31',
      status: 'aktif',
      notes: 'Pemasok utama material baja & besi struktur berstandar SNI 2052:2017 · TOP 30 hari',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'vnd-02',
      code: 'VND-002',
      name: 'PT Semen Indonesia Distributor',
      vendorType: 'supplier',
      qualification: 'Besar',
      specialization: 'Semen Portland PCC/OPC, Beton Ready Mix K-350 & Aspal Hotmix',
      npwp: '01.001.629.5-093.000',
      picName: 'Ratna Sari Dewi',
      phone: '021-5261774',
      email: 'order.proyek@sigdistributor.co.id',
      address: 'South Quarter Tower A, Jl. R.A. Kartini Kav. 8, Jakarta Selatan',
      bankAccount: 'BCA 206-3189440 a.n. PT Semen Indonesia Distributor',
      contractNo: 'SPK-SUP/2026/002',
      contractValue: 8_500_000_000,
      contractStartDate: '2026-02-01',
      contractEndDate: '2026-12-31',
      status: 'aktif',
      notes: 'Kontrak payung pengadaan semen curah/sak & batching plant regional',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'vnd-03',
      code: 'VND-003',
      name: 'PT Pertamina Patra Niaga',
      vendorType: 'supplier',
      qualification: 'Besar',
      specialization: 'BBM Industri Solar HSD B35, Pelumas Alat Berat & Aspal Curah',
      npwp: '01.061.182.1-093.000',
      picName: 'Budi Santoso',
      phone: '021-3815111',
      email: 'industri.mining@pertaminapatraniaga.co.id',
      address: 'Wisma Tugu II Lt. 5, Jl. H.R. Rasuna Said Kav. C7-9, Jakarta',
      bankAccount: 'BNI 001-7782319-4 a.n. PT Pertamina Patra Niaga',
      contractNo: 'SPK-ENE/2026/003',
      contractValue: 9_000_000_000,
      contractStartDate: '2026-03-01',
      contractEndDate: '2026-12-31',
      status: 'aktif',
      notes: 'Suplai solar industri armada hauling & genset site dengan fuel card terintegrasi',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'vnd-04',
      code: 'VND-004',
      name: 'CV Karya Konstruksi Sipil',
      vendorType: 'subcontractor',
      qualification: 'Menengah',
      specialization: 'Subkon Pekerjaan Sipil, Pondasi Tiang Pancang, Jalan & Finishing',
      npwp: '02.448.912.3-411.000',
      picName: 'Ir. Bagus Pratama',
      phone: '0812-9480-2211',
      email: 'kontrak@karyakonstruksisipil.com',
      address: 'Jl. Raya Bekasi Km. 21, Cakung, Jakarta Timur',
      bankAccount: 'Mandiri 166-00-4451908-7 a.n. CV Karya Konstruksi Sipil',
      contractNo: 'SPK-SUB/2026/004',
      contractValue: 14_500_000_000,
      contractStartDate: '2026-01-15',
      contractEndDate: '2026-12-31',
      status: 'aktif',
      notes: 'SBU Bangunan Sipil & Gedung kualifikasi M1 · Retensi pelaksanaan 5%',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'vnd-05',
      code: 'VND-005',
      name: 'PT Nusantara Heavy Equipment Rental',
      vendorType: 'rental_alat',
      qualification: 'Besar',
      specialization: 'Sewa Excavator PC400, Dump Truck 30T, Mobile Crane & Drilling Rig',
      npwp: '01.882.553.4-062.000',
      picName: 'Dimas Nugroho',
      phone: '021-89904412',
      email: 'dispatch@nusantaraheavy.co.id',
      address: 'Kawasan Industri Jababeka Tahap II Blok JJ-12, Cikarang',
      bankAccount: 'BCA 542-8891203 a.n. PT Nusantara Heavy Equipment Rental',
      contractNo: 'SPK-ALT/2026/005',
      contractValue: 15_000_000_000,
      contractStartDate: '2026-02-15',
      contractEndDate: '2026-12-31',
      status: 'aktif',
      notes: 'Sewa alat berat termasuk operator bersertifikat SIO & SLA standby 95%',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'vnd-06',
      code: 'VND-006',
      name: 'Tim Mandor Konstruksi Jaya',
      vendorType: 'mandor',
      qualification: 'Kecil',
      specialization: 'Borongan Upah Kerja Lapangan, Pembesian, Bekisting & Pasangan Batu',
      npwp: '31.712.904.6-403.000',
      picName: 'Slamet Riyadi',
      phone: '0813-8820-4500',
      email: 'mandor.jaya@konstruksilapangan.id',
      address: 'Jl. Pondok Gede Raya No. 48, Bekasi',
      bankAccount: 'BRI 0341-01-009482-50-4 a.n. Slamet Riyadi',
      contractNo: 'SPK-MDR/2026/006',
      contractValue: 3_200_000_000,
      contractStartDate: '2026-01-20',
      contractEndDate: '2026-12-31',
      status: 'aktif',
      notes: 'Pembayaran termin opname mingguan berbasis progress fisik lapangan & absensi K3',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function createDefaultCompanyChartOfAccounts(nowIso = new Date().toISOString()): CompanyCoaAccount[] {
  const mk = (
    code: string,
    name: string,
    category: CompanyCoaAccount['category'],
    subGroup: string,
    normalBalance: CompanyCoaAccount['normalBalance'],
    description: string,
  ): CompanyCoaAccount => ({
    id: `coa-${code}`,
    code,
    name,
    category,
    subGroup,
    normalBalance,
    openingBalance: 0,
    isSystem: true,
    isActive: true,
    description,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return [
    // ASET (1-xxxx)
    mk('1-1001', 'Kas & Bank Operasional Terpadu', 'asset', 'Aset Lancar - Kas & Bank', 'debit', 'Saldo kas & giro operasional perusahaan (sinkron Modal, Pemasukan, Pengeluaran & Loan Ledger)'),
    mk('1-1201', 'Piutang Usaha & Tagihan Termin Proyek', 'asset', 'Aset Lancar - Piutang', 'debit', 'Piutang termin kontrak proyek yang sudah ditagihkan atau berstatus Sebagian/Belum Lunas'),
    mk('1-1301', 'PPN Masukan (Dapat Dikreditkan 11%)', 'asset', 'Aset Lancar - Pajak Dibayar Dimuka', 'debit', 'Kredit pajak PPN Masukan 11% atas pembelian material, sewa alat, dan biaya kena pajak'),
    mk('1-1401', 'Uang Muka Pajak PPh (Pasal 23 / 25 / Final)', 'asset', 'Aset Lancar - Pajak Dibayar Dimuka', 'debit', 'Bukti potong pajak dibayar dimuka & pembayaran angsuran pajak'),
    mk('1-2001', 'Aset Tetap — Alat Berat, Mesin & Kendaraan', 'asset', 'Aset Tetap', 'debit', 'Perolehan aset tetap konstruksi, excavator, truk, dan fasilitas workshop'),
    mk('1-2099', 'Akumulasi Penyusutan Aset Tetap', 'asset', 'Aset Tetap (Kontra Aset)', 'credit', 'Akumulasi penyusutan non-kas atas alat berat, mesin, dan kendaraan proyek'),

    // LIABILITAS (2-xxxx)
    mk('2-1001', 'Utang Usaha Vendor & Subkontraktor', 'liability', 'Liabilitas Jangka Pendek', 'credit', 'Akrual tagihan material, subkontraktor, dan pemasok yang belum dibayar tunai'),
    mk('2-1101', 'PPN Keluaran (11%)', 'liability', 'Liabilitas Jangka Pendek - Pajak', 'credit', 'PPN Keluaran 11% yang dipungut dari faktur termin proyek & pendapatan kena pajak'),
    mk('2-1102', 'Utang PPh Pasal 21', 'liability', 'Liabilitas Jangka Pendek - Pajak', 'credit', 'Pemotongan PPh 21 karyawan, tenaga ahli, dan upah yang wajib disetor'),
    mk('2-1103', 'Utang PPh Pasal 23', 'liability', 'Liabilitas Jangka Pendek - Pajak', 'credit', 'Pemotongan PPh 23 (2%) atas sewa peralatan & jasa pihak ketiga'),
    mk('2-1104', 'Utang / Provisi PPh Final Konstruksi Pasal 4(2)', 'liability', 'Liabilitas Jangka Pendek - Pajak', 'credit', 'PPh Final jasa konstruksi Pasal 4(2) atas kontrak proyek konstruksi'),
    mk('2-1201', 'Beban Masih Harus Dibayar (Accrued Expenses)', 'liability', 'Liabilitas Jangka Pendek', 'credit', 'Akrual upah lapangan, subkon, bunga bank, atau utilitas akhir periode'),
    mk('2-1301', 'Pendapatan Ditangguhkan / Kontrak Termin', 'liability', 'Liabilitas Jangka Pendek', 'credit', 'Penyeimbang termin belum lunas / uang muka kontrak sebelum pengakuan kas'),
    mk('2-2001', 'Utang Bank & Kredit Investasi (Loan Ledger)', 'liability', 'Liabilitas Jangka Panjang', 'credit', 'Outstanding fasilitas kredit bank (Mandiri, BCA, Sindikasi) tersinkron Loan Ledger'),

    // EKUITAS (3-xxxx)
    mk('3-1001', 'Modal Disetor Pemilik & Investor', 'equity', 'Ekuitas Pemilik', 'credit', 'Setoran modal saham pendirian & penyertaan investor ekuitas murni'),
    mk('3-2001', 'Laba Ditahan (Retained Earnings)', 'equity', 'Saldo Laba', 'credit', 'Akumulasi laba ditahan tahun sebelumnya & cadangan ekuitas RUPS'),
    mk('3-3001', 'Laba / (Rugi) Tahun Berjalan', 'equity', 'Saldo Laba Berjalan', 'credit', 'Ikhtisar laba bersih periode berjalan dari Laporan Laba Rugi'),
    mk('3-4001', 'Prive / Dividen & Penyesuaian Ekuitas', 'equity', 'Pengurang Ekuitas', 'debit', 'Distribusi dividen, prive pemilik, atau penyesuaian langsung ekuitas'),

    // PENDAPATAN (4-xxxx)
    mk('4-1001', 'Pendapatan Kontrak Konstruksi & Proyek', 'revenue', 'Pendapatan Usaha', 'credit', 'Pendapatan termin proyek konstruksi, infrastruktur, pertambangan, dan EPC (DPP)'),
    mk('4-2001', 'Pendapatan Sewa Alat & Pendapatan Lain-Lain', 'revenue', 'Pendapatan Di Luar Usaha', 'credit', 'Pendapatan non-kontrak utama seperti sewa gudang/alat dan pendapatan lain'),

    // HPP PROYEK (5-xxxx)
    mk('5-1001', 'HPP Proyek — Pembelian Material Konstruksi', 'cogs', 'Harga Pokok Pekerjaan (HPP)', 'debit', 'Biaya material beton, baja, aspal, BBM tambang, dan suplai proyek (DPP)'),
    mk('5-1002', 'HPP Proyek — Biaya Langsung & Subkontraktor', 'cogs', 'Harga Pokok Pekerjaan (HPP)', 'debit', 'Biaya langsung pekerjaan lapangan, mandor/subkon, dan sinkronisasi WBS RAB'),
    mk('5-1003', 'HPP Proyek — Sewa Alat Berat & Transportasi', 'cogs', 'Harga Pokok Pekerjaan (HPP)', 'debit', 'Biaya sewa crane, excavator, genset, BBM operasional lapangan, dan logistik'),
    mk('5-1004', 'HPP Proyek — Penyusutan Alat Proyek (Non-Kas)', 'cogs', 'Harga Pokok Pekerjaan (HPP)', 'debit', 'Alokasi beban penyusutan non-kas peralatan konstruksi ke HPP proyek'),

    // BEBAN OPERASIONAL & PAJAK (6-xxxx / 7-xxxx)
    mk('6-1001', 'Beban Gaji & Tunjangan Staf Kantor', 'expense', 'Beban Operasional & Umum', 'debit', 'Gaji karyawan tetap, engineer kantor pusat, staf keuangan, dan tunjangan'),
    mk('6-1002', 'Beban Operasional, Utilitas & Kantor', 'expense', 'Beban Operasional & Umum', 'debit', 'Listrik, internet, sewa kantor, ATK, serta operasional harian perusahaan'),
    mk('6-1003', 'Beban Administrasi, Legal & Tender', 'expense', 'Beban Operasional & Umum', 'debit', 'Biaya administrasi bank, perizinan, jaminan bank/tender, dan notaris'),
    mk('6-1004', 'Beban Penyusutan Aset Kantor (Non-Kas)', 'expense', 'Beban Penyusutan', 'debit', 'Beban penyusutan non-kas peralatan kantor, IT, dan kendaraan dinas'),
    mk('6-2001', 'Beban Bunga Pinjaman Bank & Provisi Kredit', 'expense', 'Beban Keuangan', 'debit', 'Beban bunga kredit investasi/KMK & biaya provisi pembiayaan bank'),
    mk('6-3001', 'Beban Tak Terduga / Non-Deductible Fiskal', 'expense', 'Beban Lainnya (Non-Deductible)', 'debit', 'Denda, sumbangan, atau pengeluaran tak terduga yang dikoreksi fiskal positif'),
    mk('7-1001', 'Beban Pajak Final Pasal 4(2) & PPh Badan', 'expense', 'Beban Pajak Penghasilan', 'debit', 'Pengakuan beban PPh Final konstruksi Pasal 4(2) & pajak penghasilan badan'),
  ];
}

export function createSeedGeneralJournals(nowIso = new Date().toISOString()): GeneralJournalEntry[] {
  return [
    {
      id: 'gj-seed-001',
      journalNo: 'JU-2026-0001',
      date: '2026-10-31',
      description: 'Penyusutan bulanan non-kas alat berat & peralatan proyek (Oktober 2026)',
      referenceNo: 'MEMO-DEP-2026-10',
      projectId: 'proj-konstruksi-01',
      entryType: 'depreciation',
      status: 'posted',
      vatType: 'none',
      vatAmount: 0,
      pphType: 'none',
      pphAmount: 0,
      taxDeductibility: 'deductible',
      lines: [
        {
          id: 'gjl-seed-001-1',
          accountId: 'coa-5-1004',
          accountCode: '5-1004',
          accountName: 'HPP Proyek — Penyusutan Alat Proyek (Non-Kas)',
          memo: 'Alokasi penyusutan crane & batching plant proyek PRJ-KNS-2026-01',
          debit: 42_500_000,
          credit: 0,
        },
        {
          id: 'gjl-seed-001-2',
          accountId: 'coa-1-2099',
          accountCode: '1-2099',
          accountName: 'Akumulasi Penyusutan Aset Tetap',
          memo: 'Akumulasi penyusutan peralatan proyek Oktober 2026',
          debit: 0,
          credit: 42_500_000,
        },
      ],
      totalDebit: 42_500_000,
      totalCredit: 42_500_000,
      createdBy: 'admin',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'gj-seed-002',
      journalNo: 'JU-2026-0002',
      date: '2026-11-15',
      description: 'Akrual bunga kredit investasi & modal kerja bank bulan November 2026 (Non-Kas)',
      referenceNo: 'MEMO-INT-2026-11',
      entryType: 'accrual',
      status: 'posted',
      vatType: 'none',
      vatAmount: 0,
      pphType: 'none',
      pphAmount: 0,
      taxDeductibility: 'deductible',
      lines: [
        {
          id: 'gjl-seed-002-1',
          accountId: 'coa-6-2001',
          accountCode: '6-2001',
          accountName: 'Beban Bunga Pinjaman Bank & Provisi Kredit',
          memo: 'Akrual beban bunga fasilitas kredit berjalan November 2026',
          debit: 110_500_000,
          credit: 0,
        },
        {
          id: 'gjl-seed-002-2',
          accountId: 'coa-2-1201',
          accountCode: '2-1201',
          accountName: 'Beban Masih Harus Dibayar (Accrued Expenses)',
          memo: 'Kewajiban bunga masih harus dibayar akhir periode',
          debit: 0,
          credit: 110_500_000,
        },
      ],
      totalDebit: 110_500_000,
      totalCredit: 110_500_000,
      createdBy: 'admin',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

function createSeedAccountingState(): CompanyAccountingState {
  const now = new Date().toISOString();
  return {
    companyName: 'PT Nusantara Konstruksi & Energi Mandiri',
    updatedAt: now.slice(0, 10),
    chartOfAccounts: createDefaultCompanyChartOfAccounts(now),
    journalEntries: createSeedGeneralJournals(now),
    vendors: createSeedVendors(now),
    initialCapitals: [
      {
        id: 'cap-01',
        date: '2026-01-05',
        referenceNo: 'MOD-2026-001',
        sourceType: 'pemilik',
        contributorName: 'Pemegang Saham Utama (CoA Internal 3-1001)',
        description: 'Setoran modal disetor pendirian & ekuitas induk perusahaan',
        amount: 10_000_000_000,
        notes: 'Akta Notaris No. 12/2026 — Sinkron Modal Disetor CoA 3-1001',
        createdAt: '2026-01-05T09:00:00Z',
        updatedAt: '2026-01-05T09:00:00Z',
      },
      {
        id: 'cap-02',
        date: '2026-02-10',
        referenceNo: 'MOD-2026-002',
        sourceType: 'investor',
        contributorName: 'PT Cakrawala Investama Ventura (CoA Internal 3-1001)',
        description: 'Penyertaan modal ekuitas investor strategis ekspansi proyek infrastruktur & EPC',
        amount: 5_000_000_000,
        notes: 'Perjanjian Penyertaan Modal Seri A — Total Ekuitas Disetor Rp 15 M',
        createdAt: '2026-02-10T10:30:00Z',
        updatedAt: '2026-02-10T10:30:00Z',
      },
      {
        id: 'cap-04',
        date: '2026-05-15',
        referenceNo: 'MOD-2026-004',
        sourceType: 'lainnya',
        contributorName: 'Saldo Laba Ditahan 2025 (CoA Internal 3-2001)',
        description: 'Saldo awal pengalihan laba ditahan & dana cadangan kas internal',
        amount: 4_200_000_000,
        notes: 'Disahkan RUPS Tahunan 2026 — Sinkron CoA Internal 3-2001 (Ekuitas Murni)',
        createdAt: '2026-05-15T11:00:00Z',
        updatedAt: '2026-05-15T11:00:00Z',
      },
    ],
    incomes: [
      {
        id: 'inc-01',
        date: '2026-07-18',
        transactionNo: 'TRX-IN-2026-001',
        source: 'Termin Kontrak Proyek Konstruksi',
        description: 'Penerimaan Uang Muka & Termin I-II Pembangunan Gedung Workshop Alat Berat & Gudang Logistik',
        periodType: 'bulanan',
        periodLabel: 'Juli 2026',
        budgetAmount: 5_800_000_000,
        realizedAmount: 3_850_000_000,
        paymentStatus: 'Sebagian',
        projectId: 'proj-konstruksi-01',
        notes: 'Sinkron Proyek PRJ-KNS-2026-01 · Rekening Giro Operasional BCA',
        createdAt: '2026-07-18T10:00:00Z',
        updatedAt: '2026-07-18T10:00:00Z',
      },
      {
        id: 'inc-02',
        date: '2026-08-22',
        transactionNo: 'TRX-IN-2026-002',
        source: 'Termin Proyek Infrastruktur Jalan',
        description: 'Pelunasan BAST & Termin Final Rehabilitasi Jalan Akses Logistik & Jembatan Beton',
        periodType: 'bulanan',
        periodLabel: 'Agustus 2026',
        budgetAmount: 4_850_000_000,
        realizedAmount: 4_850_000_000,
        paymentStatus: 'Lunas',
        projectId: 'proj-infra-selesai-01',
        notes: 'Sinkron Proyek PRJ-INF-2026-02 (Selesai 100%)',
        createdAt: '2026-08-22T15:00:00Z',
        updatedAt: '2026-08-22T15:00:00Z',
      },
      {
        id: 'inc-03',
        date: '2026-09-14',
        transactionNo: 'TRX-IN-2026-003',
        source: 'Termin Kontrak Pertambangan',
        description: 'Pencairan Termin Produksi Overburden Removal & Hauling Batubara Pit Utama',
        periodType: 'bulanan',
        periodLabel: 'September 2026',
        budgetAmount: 9_200_000_000,
        realizedAmount: 6_450_000_000,
        paymentStatus: 'Sebagian',
        projectId: 'proj-mining-01',
        notes: 'Sinkron Proyek PRJ-MIN-2026-04 · Rekening Giro Escrow Mandiri',
        createdAt: '2026-09-14T11:20:00Z',
        updatedAt: '2026-09-14T11:20:00Z',
      },
      {
        id: 'inc-04',
        date: '2026-10-16',
        transactionNo: 'TRX-IN-2026-004',
        source: 'Pengadaan Barang & Peralatan IT',
        description: 'Pembayaran Termin Pengadaan & Integrasi Pusat Data serta Sistem Monitoring Fleet',
        periodType: 'bulanan',
        periodLabel: 'Oktober 2026',
        budgetAmount: 2_450_000_000,
        realizedAmount: 1_950_000_000,
        paymentStatus: 'Sebagian',
        projectId: 'proj-pbj-01',
        notes: 'Sinkron Proyek PRJ-PBJ-2026-09 (Progres 91.2%)',
        createdAt: '2026-10-16T13:15:00Z',
        updatedAt: '2026-10-16T13:15:00Z',
      },
      {
        id: 'inc-05',
        date: '2026-10-28',
        transactionNo: 'TRX-IN-2026-005',
        source: 'Termin Proyek Peternakan Terpadu',
        description: 'Pencairan Termin II Pembangunan Farm Sapi Terpadu, Kandang Biosekuriti & Unit Pakan',
        periodType: 'bulanan',
        periodLabel: 'Oktober 2026',
        budgetAmount: 2_650_000_000,
        realizedAmount: 1_850_000_000,
        paymentStatus: 'Sebagian',
        projectId: 'proj-peternakan-01',
        notes: 'Sinkron Proyek PRJ-PTN-2026-08',
        createdAt: '2026-10-28T16:40:00Z',
        updatedAt: '2026-10-28T16:40:00Z',
      },
      {
        id: 'inc-06',
        date: '2026-11-05',
        transactionNo: 'TRX-IN-2026-006',
        source: 'Sewa Gudang Regional (Jurnal Internal JV-2026-0123)',
        description: 'Penerimaan Sewa Gudang Regional — Pendapatan Lain-lain (Sinkron Jurnal Internal 4-2001)',
        periodType: 'mingguan',
        periodLabel: 'Minggu 1 Nov 2026',
        budgetAmount: 25_000_000,
        realizedAmount: 25_000_000,
        paymentStatus: 'Lunas',
        notes: 'Tercatat di Loan Ledger JV-2026-0123 tanggal 2026-11-05',
        createdAt: '2026-11-05T10:00:00Z',
        updatedAt: '2026-11-05T10:00:00Z',
      },
      {
        id: 'inc-07',
        date: '2026-11-12',
        transactionNo: 'TRX-IN-2026-007',
        source: 'Termin Proyek Agroindustri',
        description: 'Pencairan Termin Pengembangan Kawasan Agroindustri Hortikultura & Irigasi',
        periodType: 'mingguan',
        periodLabel: 'Minggu 2 Nov 2026',
        budgetAmount: 1_350_000_000,
        realizedAmount: 850_000_000,
        paymentStatus: 'Sebagian',
        projectId: 'proj-pertanian-01',
        notes: 'Sinkron Proyek PRJ-AGR-2026-07',
        createdAt: '2026-11-12T14:20:00Z',
        updatedAt: '2026-11-12T14:20:00Z',
      },
      {
        id: 'inc-08',
        date: '2026-11-18',
        transactionNo: 'TRX-IN-2026-008',
        source: 'Termin Operasional Ekspor Impor',
        description: 'Pembayaran Termin Pengadaan Mesin Industri Impor & Ekspor Komoditas (18 Kontainer)',
        periodType: 'harian',
        periodLabel: '18 Nov 2026',
        budgetAmount: 1_150_000_000,
        realizedAmount: 793_300_000,
        paymentStatus: 'Sebagian',
        projectId: 'proj-exim-01',
        notes: 'Sinkron Proyek PRJ-EXM-2026-10',
        createdAt: '2026-11-18T11:30:00Z',
        updatedAt: '2026-11-18T11:30:00Z',
      },
      {
        id: 'inc-09',
        date: '2026-11-19',
        transactionNo: 'TRX-IN-2026-009',
        source: 'Tagihan Termin III Proyek Konstruksi',
        description: 'Invoice Termin III Gedung Workshop Alat Berat (Menunggu Kliring Bank)',
        periodType: 'harian',
        periodLabel: '19 Nov 2026',
        budgetAmount: 1_100_000_000,
        realizedAmount: 0,
        paymentStatus: 'Belum Lunas',
        projectId: 'proj-konstruksi-01',
        notes: 'Invoice resmi telah diterbitkan ke pemilik proyek',
        createdAt: '2026-11-19T09:10:00Z',
        updatedAt: '2026-11-19T09:10:00Z',
      },
    ],
    expenses: [
      {
        id: 'exp-01',
        date: '2026-07-22',
        receiptNo: 'BKK-2026-0701',
        category: 'pembelian_material',
        description: 'Pembelian baja struktur, beton ready mix & material utama Gedung Workshop',
        periodType: 'bulanan',
        periodLabel: 'Juli 2026',
        budgetAmount: 4_100_000_000,
        realizedAmount: 3_450_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Faktur Pajak & Surat Jalan Proyek PRJ-KNS-2026-01',
        projectId: 'proj-konstruksi-01',
        vendorId: 'vnd-01',
        vendorName: 'PT Krakatau Steel Niaga',
        createdAt: '2026-07-22T11:00:00Z',
        updatedAt: '2026-07-22T11:00:00Z',
      },
      {
        id: 'exp-02',
        date: '2026-08-14',
        receiptNo: 'BKK-2026-0802',
        category: 'biaya_proyek',
        description: 'Realisasi pekerjaan sipil, pondasi & finishing Workshop Alat Berat',
        periodType: 'bulanan',
        periodLabel: 'Agustus 2026',
        budgetAmount: 2_800_000_000,
        realizedAmount: 2_302_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'BA Opname Lapangan PRJ-KNS-2026-01',
        projectId: 'proj-konstruksi-01',
        vendorId: 'vnd-04',
        vendorName: 'CV Karya Konstruksi Sipil',
        createdAt: '2026-08-14T15:30:00Z',
        updatedAt: '2026-08-14T15:30:00Z',
      },
      {
        id: 'exp-03',
        date: '2026-08-25',
        receiptNo: 'BKK-2026-0805',
        category: 'biaya_proyek',
        description: 'Realisasi konstruksi perkerasan aspal & jembatan akses logistik',
        periodType: 'bulanan',
        periodLabel: 'Agustus 2026',
        budgetAmount: 5_700_000_000,
        realizedAmount: 5_404_900_000,
        paymentMethod: 'Cek / Giro',
        proofNote: 'BAST & Opname Final PRJ-INF-2026-02',
        projectId: 'proj-infra-selesai-01',
        vendorId: 'vnd-04',
        vendorName: 'CV Karya Konstruksi Sipil',
        createdAt: '2026-08-25T16:00:00Z',
        updatedAt: '2026-08-25T16:00:00Z',
      },
      {
        id: 'exp-04',
        date: '2026-08-28',
        receiptNo: 'BKK-2026-0808',
        category: 'pembelian_material',
        description: 'Pengadaan aspal hotmix AC-WC, agregat & besi jembatan akses logistik',
        periodType: 'bulanan',
        periodLabel: 'Agustus 2026',
        budgetAmount: 2_542_212_534,
        realizedAmount: 2_500_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Faktur Vendor Material PRJ-INF-2026-02',
        projectId: 'proj-infra-selesai-01',
        vendorId: 'vnd-02',
        vendorName: 'PT Semen Indonesia Distributor',
        createdAt: '2026-08-28T13:00:00Z',
        updatedAt: '2026-08-28T13:00:00Z',
      },
      {
        id: 'exp-05',
        date: '2026-09-10',
        receiptNo: 'BKK-2026-0901',
        category: 'sewa_peralatan',
        description: 'Sewa armada Excavator PC400, Dump Truck 30T & Drilling Rig proyek tambang',
        periodType: 'bulanan',
        periodLabel: 'September 2026',
        budgetAmount: 11_500_000_000,
        realizedAmount: 9_800_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Timesheet Alat Berat & Invoice Vendor PRJ-MIN-2026-04',
        projectId: 'proj-mining-01',
        vendorId: 'vnd-05',
        vendorName: 'PT Nusantara Heavy Equipment Rental',
        createdAt: '2026-09-10T10:30:00Z',
        updatedAt: '2026-09-10T10:30:00Z',
      },
      {
        id: 'exp-06',
        date: '2026-09-24',
        receiptNo: 'BKK-2026-0904',
        category: 'transportasi_bbm',
        description: 'Pengisian solar industri HSD B35 armada hauling & alat berat tambang',
        periodType: 'bulanan',
        periodLabel: 'September 2026',
        budgetAmount: 4_850_000_000,
        realizedAmount: 4_950_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Rekap Pertamina Patra Niaga PRJ-MIN-2026-04',
        projectId: 'proj-mining-01',
        vendorId: 'vnd-03',
        vendorName: 'PT Pertamina Patra Niaga',
        createdAt: '2026-09-24T17:10:00Z',
        updatedAt: '2026-09-24T17:10:00Z',
      },
      {
        id: 'exp-07',
        date: '2026-09-29',
        receiptNo: 'BKK-2026-0907',
        category: 'biaya_proyek',
        description: 'Biaya blasting ANFO, juru ledak & pengendalian air asam tambang',
        periodType: 'bulanan',
        periodLabel: 'September 2026',
        budgetAmount: 4_500_000_000,
        realizedAmount: 3_452_000_000,
        paymentMethod: 'Cek / Giro',
        proofNote: 'Berita Acara Blasting & Operasi Pit PRJ-MIN-2026-04',
        projectId: 'proj-mining-01',
        createdAt: '2026-09-29T14:20:00Z',
        updatedAt: '2026-09-29T14:20:00Z',
      },
      {
        id: 'exp-08',
        date: '2026-10-08',
        receiptNo: 'BKK-2026-1002',
        category: 'pembelian_material',
        description: 'Pengadaan Server Rack Enterprise, Core Switch & Workstation GIS Fleet',
        periodType: 'bulanan',
        periodLabel: 'Oktober 2026',
        budgetAmount: 2_750_000_000,
        realizedAmount: 2_650_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Faktur Pajak & Packing List PRJ-PBJ-2026-09',
        projectId: 'proj-pbj-01',
        createdAt: '2026-10-08T10:00:00Z',
        updatedAt: '2026-10-08T10:00:00Z',
      },
      {
        id: 'exp-09',
        date: '2026-10-18',
        receiptNo: 'BKK-2026-1005',
        category: 'biaya_proyek',
        description: 'Jasa instalasi fiber optic, konfigurasi jaringan & sistem integrator pusat data',
        periodType: 'bulanan',
        periodLabel: 'Oktober 2026',
        budgetAmount: 750_000_000,
        realizedAmount: 599_500_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'BA Uji Terima Sistem PRJ-PBJ-2026-09',
        projectId: 'proj-pbj-01',
        createdAt: '2026-10-18T11:45:00Z',
        updatedAt: '2026-10-18T11:45:00Z',
      },
      {
        id: 'exp-10',
        date: '2026-10-24',
        receiptNo: 'BKK-2026-1008',
        category: 'biaya_proyek',
        description: 'Pembangunan kandang koloni biosekuriti & unit gudang pakan peternakan',
        periodType: 'bulanan',
        periodLabel: 'Oktober 2026',
        budgetAmount: 3_400_000_000,
        realizedAmount: 2_964_500_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'BA Opname Kemajuan Fisik PRJ-PTN-2026-08',
        projectId: 'proj-peternakan-01',
        vendorId: 'vnd-04',
        vendorName: 'CV Karya Konstruksi Sipil',
        createdAt: '2026-10-24T13:30:00Z',
        updatedAt: '2026-10-24T13:30:00Z',
      },
      {
        id: 'exp-11',
        date: '2026-10-29',
        receiptNo: 'BKK-2026-1011',
        category: 'pembelian_material',
        description: 'Pengadaan bibit sapi unggul, pakan konsentrat & perlengkapan veteriner',
        periodType: 'bulanan',
        periodLabel: 'Oktober 2026',
        budgetAmount: 1_500_000_000,
        realizedAmount: 1_200_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Sertifikat Karantina & Invoice PRJ-PTN-2026-08',
        projectId: 'proj-peternakan-01',
        createdAt: '2026-10-29T16:15:00Z',
        updatedAt: '2026-10-29T16:15:00Z',
      },
      {
        id: 'exp-12',
        date: '2026-11-05',
        receiptNo: 'BKK-2026-1101',
        category: 'pembelian_material',
        description: 'Pengadaan sistem irigasi tetes, rumah kaca & bibit kawasan agroindustri',
        periodType: 'mingguan',
        periodLabel: 'Minggu 1 Nov 2026',
        budgetAmount: 2_150_000_000,
        realizedAmount: 1_714_700_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Rekap Realisasi Pekerjaan PRJ-AGR-2026-07',
        projectId: 'proj-pertanian-01',
        createdAt: '2026-11-05T14:00:00Z',
        updatedAt: '2026-11-05T14:00:00Z',
      },
      {
        id: 'exp-13',
        date: '2026-11-11',
        receiptNo: 'BKK-2026-1103',
        category: 'transportasi_bbm',
        description: 'Ocean freight kontainer FCL 40ft, pengangkutan darat & asuransi kargo',
        periodType: 'mingguan',
        periodLabel: 'Minggu 2 Nov 2026',
        budgetAmount: 1_200_000_000,
        realizedAmount: 985_700_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Bill of Lading & Polis Kargo PRJ-EXM-2026-10',
        projectId: 'proj-exim-01',
        createdAt: '2026-11-11T11:30:00Z',
        updatedAt: '2026-11-11T11:30:00Z',
      },
      {
        id: 'exp-14',
        date: '2026-11-13',
        receiptNo: 'BKK-2026-1105',
        category: 'administrasi',
        description: 'Kepabeanan PEB/PIB, bea masuk, karantina & port handling ekspor impor',
        periodType: 'mingguan',
        periodLabel: 'Minggu 2 Nov 2026',
        budgetAmount: 600_000_000,
        realizedAmount: 500_000_000,
        paymentMethod: 'QRIS / Virtual Account',
        proofNote: 'Billing Bea Cukai & Resi Port Handling PRJ-EXM-2026-10',
        projectId: 'proj-exim-01',
        createdAt: '2026-11-13T15:20:00Z',
        updatedAt: '2026-11-13T15:20:00Z',
      },
      {
        id: 'exp-15',
        date: '2026-11-16',
        receiptNo: 'BKK-2026-1107',
        category: 'gaji_upah',
        description: 'Pembayaran gaji & tunjangan karyawan pusat, engineer & mandor (CoA Internal 6-1001)',
        periodType: 'bulanan',
        periodLabel: 'November 2026',
        budgetAmount: 2_100_000_000,
        realizedAmount: 1_925_000_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Sinkron CoA Internal 6-1001 · Rekap Payroll Tahunan',
        vendorId: 'vnd-06',
        vendorName: 'Tim Mandor Konstruksi Jaya',
        createdAt: '2026-11-16T16:00:00Z',
        updatedAt: '2026-11-16T16:00:00Z',
      },
      {
        id: 'exp-16',
        date: '2026-11-17',
        receiptNo: 'BKK-2026-1108',
        category: 'operasional',
        description: 'Beban operasional kantor pusat, listrik, internet, utilitas & workshop (CoA Internal 6-1002)',
        periodType: 'harian',
        periodLabel: '17 Nov 2026',
        budgetAmount: 500_000_000,
        realizedAmount: 445_000_000,
        paymentMethod: 'QRIS / Virtual Account',
        proofNote: 'Sinkron CoA Internal 6-1002 & JV-2026-0121',
        createdAt: '2026-11-17T09:45:00Z',
        updatedAt: '2026-11-17T09:45:00Z',
      },
      {
        id: 'exp-17',
        date: '2026-11-17',
        receiptNo: 'BKK-2026-1109',
        category: 'administrasi',
        description: 'Beban bunga pinjaman Bank Mandiri, KMK BCA, Sindikasi & provisi kredit (Loan Ledger YTD)',
        periodType: 'bulanan',
        periodLabel: 'November 2026',
        budgetAmount: 1_400_000_000,
        realizedAmount: 1_336_464_121,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Sinkron Beban Bunga YTD Loan Ledger (6-2001 + 6-2002 + 6-2003)',
        createdAt: '2026-11-17T14:15:00Z',
        updatedAt: '2026-11-17T14:15:00Z',
      },
      {
        id: 'exp-18',
        date: '2026-11-18',
        receiptNo: 'BKK-2026-1110',
        category: 'tak_terduga',
        description: 'Perbaikan darurat pompa dewatering & panel distribusi akibat cuaca ekstrem',
        periodType: 'harian',
        periodLabel: '18 Nov 2026',
        budgetAmount: 250_000_000,
        realizedAmount: 210_000_000,
        paymentMethod: 'Tunai / Kas Kecil',
        proofNote: 'Berita Acara Keadaan Darurat Lapangan & Kwitansi Teknisi',
        createdAt: '2026-11-18T18:00:00Z',
        updatedAt: '2026-11-18T18:00:00Z',
      },
      {
        id: 'exp-19',
        date: '2026-11-19',
        receiptNo: 'BKK-2026-1111',
        category: 'lainnya',
        description: 'Pembayaran pajak penghasilan badan & sertifikasi K3 (Sinkron CoA Internal 7-1001)',
        periodType: 'harian',
        periodLabel: '19 Nov 2026',
        budgetAmount: 950_000_000,
        realizedAmount: 907_500_000,
        paymentMethod: 'Transfer Bank',
        proofNote: 'Sinkron CoA Internal 7-1001 & JV-2026-0122',
        createdAt: '2026-11-19T10:15:00Z',
        updatedAt: '2026-11-19T10:15:00Z',
      },
    ],
  };
}

export class AccountingStore {
  private filePath: string;
  private state: CompanyAccountingState;
  private migratedOnLoad = false;

  constructor() {
    this.filePath = getDataFilePath('company-accounting.json');
    this.state = this.loadState();
  }

  consumeMigratedOnLoad(): boolean {
    const flag = this.migratedOnLoad;
    this.migratedOnLoad = false;
    return flag;
  }

  touchSave(): void {
    this.save();
  }

  reloadFromDisk(): void {
    this.state = this.loadState();
  }

  private loadState(): CompanyAccountingState {
    if (!fs.existsSync(this.filePath)) {
      const seed = createSeedAccountingState();
      safeAtomicWrite(this.filePath, seed);
      return seed;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as CompanyAccountingState;
      if (
        !Array.isArray(parsed.initialCapitals) ||
        !Array.isArray(parsed.incomes) ||
        !Array.isArray(parsed.expenses)
      ) {
        const seed = createSeedAccountingState();
        safeAtomicWrite(this.filePath, seed);
        return seed;
      }
      // Auto-upgrade untouched unlinked initial seed so all 4 modules start reconciled
      const isUntouchedOldSeed =
        parsed.initialCapitals.length === 4 &&
        parsed.initialCapitals[0]?.id === 'cap-01' &&
        parsed.initialCapitals[0]?.amount === 2_500_000_000 &&
        parsed.incomes.every((i) => !i.projectId) &&
        parsed.expenses.every((e) => !e.projectId);
      if (isUntouchedOldSeed) {
        const seed = createSeedAccountingState();
        safeAtomicWrite(this.filePath, seed);
        this.migratedOnLoad = true;
        return seed;
      }
      // Migrasi standar akuntansi: pisahkan liabilitas pinjaman bank dari ekuitas Modal Awal
      const pureEquityCapitals = parsed.initialCapitals.filter(
        (c) => (c.sourceType as string) !== 'pinjaman',
      );
      const hasCoa = Array.isArray(parsed.chartOfAccounts) && parsed.chartOfAccounts.length > 0;
      const hasJournals = Array.isArray(parsed.journalEntries);
      const hasVendors = Array.isArray(parsed.vendors);
      if (
        pureEquityCapitals.length !== parsed.initialCapitals.length ||
        !hasCoa ||
        !hasJournals ||
        !hasVendors
      ) {
        const nowIso = new Date().toISOString();
        const nextExpenses = !hasVendors
          ? parsed.expenses.map((exp) => {
              if (exp.vendorId) return exp;
              const binding = SEED_EXPENSE_VENDOR_BINDINGS[exp.id];
              return binding ? { ...exp, ...binding } : exp;
            })
          : parsed.expenses;
        const migrated: CompanyAccountingState = {
          ...parsed,
          initialCapitals: pureEquityCapitals,
          expenses: nextExpenses,
          chartOfAccounts: hasCoa
            ? parsed.chartOfAccounts
            : createDefaultCompanyChartOfAccounts(nowIso),
          journalEntries: hasJournals
            ? parsed.journalEntries
            : createSeedGeneralJournals(nowIso),
          vendors: hasVendors ? parsed.vendors : createSeedVendors(nowIso),
          updatedAt: nowIso.slice(0, 10),
        };
        safeAtomicWrite(this.filePath, migrated);
        this.migratedOnLoad = true;
        return migrated;
      }
      return parsed;
    } catch {
      const seed = createSeedAccountingState();
      safeAtomicWrite(this.filePath, seed);
      return seed;
    }
  }

  private save(): void {
    this.state.updatedAt = new Date().toISOString().slice(0, 10);
    safeAtomicWrite(this.filePath, this.state);
  }

  getProofsDir(): string {
    const dir = path.join(getWritableDataDir(), 'accounting-proofs');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  saveProofFile(params: {
    fileName: string;
    mimeType: string;
    base64Content: string;
  }): ExpenseProofFile {
    const cleanBase64 = params.base64Content.includes(',')
      ? params.base64Content.split(',')[1] || ''
      : params.base64Content;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (!buffer.length) {
      throw new Error('Isi file bukti transaksi kosong.');
    }
    if (buffer.length > 10 * 1024 * 1024) {
      throw new Error('Ukuran file bukti transaksi maksimal 10 MB.');
    }
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const safeExt = path.extname(params.fileName).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
    const storedFileName = `proof-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${safeExt}`;
    const proofsDir = path.resolve(this.getProofsDir());
    const dest = path.resolve(proofsDir, path.basename(storedFileName));
    if (!dest.startsWith(proofsDir + path.sep)) {
      throw new Error('Nama file bukti transaksi tidak valid.');
    }
    fs.writeFileSync(dest, buffer);

    return {
      fileName: path.basename(params.fileName),
      storedFileName,
      mimeType: params.mimeType || 'application/octet-stream',
      sizeBytes: buffer.length,
      sha256,
      uploadedAt: new Date().toISOString(),
    };
  }

  deleteProofFile(storedFileName?: string): void {
    if (!storedFileName) return;
    const proofsDir = path.resolve(this.getProofsDir());
    const safePath = path.resolve(proofsDir, path.basename(storedFileName));
    if (!safePath.startsWith(proofsDir + path.sep)) return;
    try {
      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
    } catch {
      // Ignore deletion failure
    }
  }

  getState(): CompanyAccountingState {
    return this.state;
  }

  restoreState(nextState: CompanyAccountingState): CompanyAccountingState {
    const pureEquityCapitals = (nextState.initialCapitals || []).filter(
      (c) => (c.sourceType as string) !== 'pinjaman',
    );
    const nowIso = new Date().toISOString();
    this.state = {
      companyName: nextState.companyName.trim(),
      initialCapitals: pureEquityCapitals,
      incomes: Array.isArray(nextState.incomes) ? nextState.incomes : [],
      expenses: Array.isArray(nextState.expenses) ? nextState.expenses : [],
      chartOfAccounts:
        Array.isArray(nextState.chartOfAccounts) && nextState.chartOfAccounts.length > 0
          ? nextState.chartOfAccounts
          : createDefaultCompanyChartOfAccounts(nowIso),
      journalEntries: Array.isArray(nextState.journalEntries)
        ? nextState.journalEntries
        : createSeedGeneralJournals(nowIso),
      vendors: Array.isArray(nextState.vendors) ? nextState.vendors : [],
      updatedAt: nowIso.slice(0, 10),
    };
    this.save();
    return this.state;
  }

  applyConsolidatedMigration(params: {
    companyName?: string;
    initialCapitals?: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>[];
    incomes?: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>[];
    expenses?: Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt' | 'proofFile'>[];
    mode: 'merge' | 'replace';
  }): CompanyAccountingState {
    const now = new Date().toISOString();
    const impCapitals = (params.initialCapitals || []).filter(
      (c) => (c.sourceType as string) !== 'pinjaman',
    );
    const impIncomes = params.incomes || [];
    const impExpenses = params.expenses || [];

    const nextCapitals: InitialCapitalEntry[] =
      params.mode === 'replace' && impCapitals.length > 0 ? [] : [...this.state.initialCapitals];
    for (const c of impCapitals) {
      const idx = nextCapitals.findIndex(
        (x) => x.referenceNo.toLowerCase() === c.referenceNo.toLowerCase(),
      );
      if (idx >= 0) {
        nextCapitals[idx] = { ...nextCapitals[idx], ...c, approvalStatus: 'approved', updatedAt: now };
      } else {
        nextCapitals.unshift({
          ...c,
          id: `cap-mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          approvalStatus: 'approved',
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    const nextIncomes: CompanyIncomeEntry[] =
      params.mode === 'replace' && impIncomes.length > 0 ? [] : [...this.state.incomes];
    for (const inc of impIncomes) {
      const idx = nextIncomes.findIndex(
        (x) => x.transactionNo.toLowerCase() === inc.transactionNo.toLowerCase(),
      );
      if (idx >= 0) {
        nextIncomes[idx] = { ...nextIncomes[idx], ...inc, approvalStatus: 'approved', updatedAt: now };
      } else {
        nextIncomes.unshift({
          ...inc,
          id: `inc-mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          approvalStatus: 'approved',
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    const nextExpenses: CompanyExpenseEntry[] =
      params.mode === 'replace' && impExpenses.length > 0 ? [] : [...this.state.expenses];
    for (const exp of impExpenses) {
      const idx = nextExpenses.findIndex(
        (x) => x.receiptNo.toLowerCase() === exp.receiptNo.toLowerCase(),
      );
      if (idx >= 0) {
        nextExpenses[idx] = { ...nextExpenses[idx], ...exp, approvalStatus: 'approved', updatedAt: now };
      } else {
        nextExpenses.unshift({
          ...exp,
          id: `exp-mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          approvalStatus: 'approved',
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    this.state = {
      ...this.state,
      companyName: params.companyName ? validateCompanyNameInput(params.companyName) : this.state.companyName,
      initialCapitals: nextCapitals,
      incomes: nextIncomes,
      expenses: nextExpenses,
      chartOfAccounts:
        Array.isArray(this.state.chartOfAccounts) && this.state.chartOfAccounts.length > 0
          ? this.state.chartOfAccounts
          : createDefaultCompanyChartOfAccounts(now),
      journalEntries: Array.isArray(this.state.journalEntries) ? this.state.journalEntries : [],
      vendors: Array.isArray(this.state.vendors) ? this.state.vendors : [],
      updatedAt: now.slice(0, 10),
    };
    this.save();
    return this.state;
  }

  updateCompanyName(companyName: string): CompanyAccountingState {
    const clean = validateCompanyNameInput(companyName);
    this.state = { ...this.state, companyName: clean };
    this.save();
    return this.state;
  }

  // INITIAL CAPITALS (PURE EQUITY ONLY)
  addCapital(
    payload: Omit<InitialCapitalEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ): { entry: InitialCapitalEntry; state: CompanyAccountingState } {
    if ((payload.sourceType as string) === 'pinjaman') {
      throw new Error(
        'Fasilitas pinjaman/kredit merupakan liabilitas bank dan dicatat eksklusif di modul Loan Ledger Internal, bukan Modal Awal (Ekuitas).',
      );
    }
    const now = new Date().toISOString();
    const entry: InitialCapitalEntry = {
      ...payload,
      id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      amount: Math.max(0, Number(payload.amount) || 0),
      createdAt: now,
      updatedAt: now,
    };
    this.state = {
      ...this.state,
      initialCapitals: [entry, ...this.state.initialCapitals],
    };
    this.save();
    return { entry, state: this.state };
  }

  updateCapital(
    id: string,
    patch: Partial<Omit<InitialCapitalEntry, 'id' | 'createdAt'>>,
  ): { before: InitialCapitalEntry; entry: InitialCapitalEntry; state: CompanyAccountingState } {
    if (patch.sourceType !== undefined && (patch.sourceType as string) === 'pinjaman') {
      throw new Error(
        'Fasilitas pinjaman/kredit merupakan liabilitas bank dan dicatat eksklusif di modul Loan Ledger Internal, bukan Modal Awal (Ekuitas).',
      );
    }
    const existing = this.state.initialCapitals.find((c) => c.id === id);
    if (!existing) throw new Error('Data modal awal tidak ditemukan.');
    const updated: InitialCapitalEntry = {
      ...existing,
      ...patch,
      amount:
        patch.amount !== undefined
          ? Math.max(0, Number(patch.amount) || 0)
          : existing.amount,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      initialCapitals: this.state.initialCapitals.map((c) => (c.id === id ? updated : c)),
    };
    this.save();
    return { before: existing, entry: updated, state: this.state };
  }

  deleteCapital(id: string): { deleted: InitialCapitalEntry; state: CompanyAccountingState } {
    const existing = this.state.initialCapitals.find((c) => c.id === id);
    if (!existing) throw new Error('Data modal awal tidak ditemukan.');
    this.state = {
      ...this.state,
      initialCapitals: this.state.initialCapitals.filter((c) => c.id !== id),
    };
    this.save();
    return { deleted: existing, state: this.state };
  }

  // INCOMES
  addIncome(
    payload: Omit<CompanyIncomeEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ): { entry: CompanyIncomeEntry; state: CompanyAccountingState } {
    const now = new Date().toISOString();
    const entry: CompanyIncomeEntry = {
      ...payload,
      id: `inc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      budgetAmount: Math.max(0, Number(payload.budgetAmount) || 0),
      realizedAmount: Math.max(0, Number(payload.realizedAmount) || 0),
      createdAt: now,
      updatedAt: now,
    };
    this.state = {
      ...this.state,
      incomes: [entry, ...this.state.incomes],
    };
    this.save();
    return { entry, state: this.state };
  }

  updateIncome(
    id: string,
    patch: Partial<Omit<CompanyIncomeEntry, 'id' | 'createdAt'>>,
  ): { before: CompanyIncomeEntry; entry: CompanyIncomeEntry; state: CompanyAccountingState } {
    const existing = this.state.incomes.find((i) => i.id === id);
    if (!existing) throw new Error('Data pemasukan tidak ditemukan.');
    const updated: CompanyIncomeEntry = {
      ...existing,
      ...patch,
      budgetAmount:
        patch.budgetAmount !== undefined
          ? Math.max(0, Number(patch.budgetAmount) || 0)
          : existing.budgetAmount,
      realizedAmount:
        patch.realizedAmount !== undefined
          ? Math.max(0, Number(patch.realizedAmount) || 0)
          : existing.realizedAmount,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      incomes: this.state.incomes.map((i) => (i.id === id ? updated : i)),
    };
    this.save();
    return { before: existing, entry: updated, state: this.state };
  }

  deleteIncome(id: string): { deleted: CompanyIncomeEntry; state: CompanyAccountingState } {
    const existing = this.state.incomes.find((i) => i.id === id);
    if (!existing) throw new Error('Data pemasukan tidak ditemukan.');
    this.state = {
      ...this.state,
      incomes: this.state.incomes.filter((i) => i.id !== id),
    };
    this.save();
    return { deleted: existing, state: this.state };
  }

  // EXPENSES
  addExpense(
    payload: Omit<CompanyExpenseEntry, 'id' | 'createdAt' | 'updatedAt'>,
  ): { entry: CompanyExpenseEntry; state: CompanyAccountingState } {
    const now = new Date().toISOString();
    const entry: CompanyExpenseEntry = {
      ...payload,
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      budgetAmount: Math.max(0, Number(payload.budgetAmount) || 0),
      realizedAmount: Math.max(0, Number(payload.realizedAmount) || 0),
      createdAt: now,
      updatedAt: now,
    };
    this.state = {
      ...this.state,
      expenses: [entry, ...this.state.expenses],
    };
    this.save();
    return { entry, state: this.state };
  }

  updateExpense(
    id: string,
    patch: Partial<Omit<CompanyExpenseEntry, 'id' | 'createdAt'>>,
  ): { before: CompanyExpenseEntry; entry: CompanyExpenseEntry; state: CompanyAccountingState } {
    const existing = this.state.expenses.find((e) => e.id === id);
    if (!existing) throw new Error('Data pengeluaran tidak ditemukan.');
    if (
      patch.proofFile &&
      existing.proofFile &&
      patch.proofFile.storedFileName !== existing.proofFile.storedFileName
    ) {
      this.deleteProofFile(existing.proofFile.storedFileName);
    }
    const updated: CompanyExpenseEntry = {
      ...existing,
      ...patch,
      budgetAmount:
        patch.budgetAmount !== undefined
          ? Math.max(0, Number(patch.budgetAmount) || 0)
          : existing.budgetAmount,
      realizedAmount:
        patch.realizedAmount !== undefined
          ? Math.max(0, Number(patch.realizedAmount) || 0)
          : existing.realizedAmount,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      expenses: this.state.expenses.map((e) => (e.id === id ? updated : e)),
    };
    this.save();
    return { before: existing, entry: updated, state: this.state };
  }

  deleteExpense(id: string): { deleted: CompanyExpenseEntry; state: CompanyAccountingState } {
    const existing = this.state.expenses.find((e) => e.id === id);
    if (!existing) throw new Error('Data pengeluaran tidak ditemukan.');
    if (existing.proofFile) {
      this.deleteProofFile(existing.proofFile.storedFileName);
    }
    this.state = {
      ...this.state,
      expenses: this.state.expenses.filter((e) => e.id !== id),
    };
    this.save();
    return { deleted: existing, state: this.state };
  }

  reconcileWithEcosystem(params: {
    projects: RabProject[];
    unitPrices: UnitPriceItem[];
    ahspRecipes: AhspRecipe[];
    loanLedgerState?: LoanLedgerSyncState | null;
  }): {
    state: CompanyAccountingState;
    syncedLoansCount: number;
    reconciledProjectsCount: number;
  } {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    let syncedLoansCount = 0;
    let reconciledProjectsCount = 0;

    // Pastikan Modal Awal (Ekuitas Murni) tidak tercampur liabilitas pinjaman bank; fasilitas pinjaman eksklusif dari Loan Ledger Internal
    const nextCapitals = this.state.initialCapitals.filter(
      (c) => (c.sourceType as string) !== 'pinjaman',
    );
    syncedLoansCount = params.loanLedgerState?.loans?.length || 0;

    const nextExpenses = [...this.state.expenses];
    for (const proj of params.projects.filter(isApprovedRecord)) {
      const summary = computeProjectSummary(proj, params.unitPrices, params.ahspRecipes);
      const targetActual = Math.round(summary.totalActualCost);
      const projExps = nextExpenses.filter((e) => e.projectId === proj.id && isApprovedRecord(e));
      const recordedActual = Math.round(
        projExps.reduce((acc, e) => acc + (Number(e.realizedAmount) || 0), 0),
      );
      const diff = targetActual - recordedActual;

      if (Math.abs(diff) >= 1) {
        reconciledProjectsCount++;
        const syncEntryId = `exp-sync-${proj.id}`;
        const existingSyncIdx = nextExpenses.findIndex((e) => e.id === syncEntryId);
        if (existingSyncIdx >= 0) {
          const cur = nextExpenses[existingSyncIdx];
          const updatedAmount = Math.max(0, Math.round(cur.realizedAmount + diff));
          nextExpenses[existingSyncIdx] = {
            ...cur,
            date: today,
            budgetAmount: Math.max(cur.budgetAmount, Math.round(summary.subtotalBudget)),
            realizedAmount: updatedAmount,
            updatedAt: now,
          };
        } else if (diff > 0) {
          nextExpenses.unshift({
            id: syncEntryId,
            date: today,
            receiptNo: `BKK-SYNC-${proj.code}`,
            category: 'biaya_proyek',
            description: `Penyesuaian sinkronisasi realisasi biaya proyek ${proj.code} (${proj.name})`,
            periodType: 'bulanan',
            periodLabel: `${today.slice(0, 7)}`,
            budgetAmount: Math.max(diff, Math.round(summary.subtotalBudget - recordedActual)),
            realizedAmount: diff,
            paymentMethod: 'Transfer Bank',
            proofNote: `Sinkron otomatis realisasi WBS/RAB ${proj.code}`,
            projectId: proj.id,
            createdAt: now,
            updatedAt: now,
          });
        } else if (projExps.length > 0) {
          // Adjust last project expense down proportionally when WBS cost decreased
          const lastProjExp = projExps[0];
          const idx = nextExpenses.findIndex((e) => e.id === lastProjExp.id);
          if (idx >= 0) {
            nextExpenses[idx] = {
              ...lastProjExp,
              realizedAmount: Math.max(0, Math.round(lastProjExp.realizedAmount + diff)),
              updatedAt: now,
            };
          }
        }
      }
    }

    this.state = {
      ...this.state,
      initialCapitals: nextCapitals,
      expenses: nextExpenses,
    };
    this.save();
    return {
      state: this.state,
      syncedLoansCount,
      reconciledProjectsCount,
    };
  }

  // CHART OF ACCOUNTS (COA)
  addCoaAccount(rawInput: unknown): { account: CompanyCoaAccount; state: CompanyAccountingState } {
    const clean = validateCompanyCoaAccountInput(rawInput);
    const list = Array.isArray(this.state.chartOfAccounts)
      ? [...this.state.chartOfAccounts]
      : createDefaultCompanyChartOfAccounts();
    if (list.some((a) => a.code.toLowerCase() === clean.code.toLowerCase())) {
      throw new Error(`Kode akun COA "${clean.code}" sudah terdaftar.`);
    }
    const now = new Date().toISOString();
    const account: CompanyCoaAccount = {
      ...clean,
      id: `coa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      isSystem: false,
      createdAt: now,
      updatedAt: now,
    };
    const nextList = [...list, account].sort((a, b) => a.code.localeCompare(b.code));
    this.state = {
      ...this.state,
      chartOfAccounts: nextList,
    };
    this.save();
    return { account, state: this.state };
  }

  updateCoaAccount(
    id: string,
    rawInput: unknown,
  ): { before: CompanyCoaAccount; account: CompanyCoaAccount; state: CompanyAccountingState } {
    const list = Array.isArray(this.state.chartOfAccounts)
      ? [...this.state.chartOfAccounts]
      : createDefaultCompanyChartOfAccounts();
    const existing = list.find((a) => a.id === id);
    if (!existing) {
      throw new Error('Akun COA tidak ditemukan.');
    }
    const clean = validateCompanyCoaAccountInput({ ...existing, ...(rawInput as object) });
    if (
      list.some(
        (a) => a.id !== id && a.code.toLowerCase() === clean.code.toLowerCase(),
      )
    ) {
      throw new Error(`Kode akun COA "${clean.code}" sudah digunakan akun lain.`);
    }
    const updated: CompanyCoaAccount = {
      ...existing,
      ...clean,
      id: existing.id,
      isSystem: existing.isSystem,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      chartOfAccounts: list
        .map((a) => (a.id === id ? updated : a))
        .sort((a, b) => a.code.localeCompare(b.code)),
    };
    this.save();
    return { before: existing, account: updated, state: this.state };
  }

  deleteCoaAccount(id: string): { deleted: CompanyCoaAccount; state: CompanyAccountingState } {
    const list = Array.isArray(this.state.chartOfAccounts)
      ? [...this.state.chartOfAccounts]
      : createDefaultCompanyChartOfAccounts();
    const existing = list.find((a) => a.id === id);
    if (!existing) {
      throw new Error('Akun COA tidak ditemukan.');
    }
    if (existing.isSystem) {
      throw new Error('Akun standar sistem tidak dapat dihapus agar konsistensi laporan terjaga.');
    }
    const usedInJournal = (this.state.journalEntries || []).some((j) =>
      j.lines.some((l) => l.accountId === id || l.accountCode === existing.code),
    );
    if (usedInJournal) {
      throw new Error(
        `Akun ${existing.code} (${existing.name}) masih digunakan pada entri Jurnal Umum.`,
      );
    }
    this.state = {
      ...this.state,
      chartOfAccounts: list.filter((a) => a.id !== id),
    };
    this.save();
    return { deleted: existing, state: this.state };
  }

  // GENERAL JOURNALS (NON-CASH & ADJUSTMENTS)
  addJournalEntry(
    rawInput: unknown,
    createdBy?: string,
  ): { journal: GeneralJournalEntry; state: CompanyAccountingState } {
    const clean = validateGeneralJournalInput(rawInput);
    const list = Array.isArray(this.state.journalEntries) ? [...this.state.journalEntries] : [];
    const now = new Date().toISOString();
    const journal: GeneralJournalEntry = {
      ...clean,
      id: `gj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.state = {
      ...this.state,
      journalEntries: [journal, ...list].sort((a, b) => b.date.localeCompare(a.date)),
    };
    this.save();
    return { journal, state: this.state };
  }

  updateJournalEntry(
    id: string,
    rawInput: unknown,
  ): { before: GeneralJournalEntry; journal: GeneralJournalEntry; state: CompanyAccountingState } {
    const list = Array.isArray(this.state.journalEntries) ? [...this.state.journalEntries] : [];
    const existing = list.find((j) => j.id === id);
    if (!existing) {
      throw new Error('Entri Jurnal Umum tidak ditemukan.');
    }
    const clean = validateGeneralJournalInput({ ...existing, ...(rawInput as object) });
    const updated: GeneralJournalEntry = {
      ...existing,
      ...clean,
      id: existing.id,
      createdBy: existing.createdBy,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      journalEntries: list
        .map((j) => (j.id === id ? updated : j))
        .sort((a, b) => b.date.localeCompare(a.date)),
    };
    this.save();
    return { before: existing, journal: updated, state: this.state };
  }

  deleteJournalEntry(id: string): { deleted: GeneralJournalEntry; state: CompanyAccountingState } {
    const list = Array.isArray(this.state.journalEntries) ? [...this.state.journalEntries] : [];
    const existing = list.find((j) => j.id === id);
    if (!existing) {
      throw new Error('Entri Jurnal Umum tidak ditemukan.');
    }
    this.state = {
      ...this.state,
      journalEntries: list.filter((j) => j.id !== id),
    };
    this.save();
    return { deleted: existing, state: this.state };
  }

  // TAX & FISCAL DEDUCTIBILITY TAGGING ON EXISTING TRANSACTIONS
  updateTransactionTaxTag(params: {
    sourceType: 'income' | 'expense';
    id: string;
    vatEnabled: boolean;
    vatRate: number;
    pphType: PphTaxType;
    pphRate: number;
    taxDeductibility?: TaxDeductibility;
    taxInvoiceNo?: string;
  }): { targetLabel: string; state: CompanyAccountingState } {
    const vatRate = params.vatEnabled
      ? validateStrictNumber(params.vatRate ?? 11, {
          label: 'Tarif PPN (%)',
          min: 0,
          max: 25,
          allowZero: true,
        })
      : 0;
    const pphRate =
      params.pphType !== 'none'
        ? validateStrictNumber(params.pphRate ?? 0, {
            label: 'Tarif PPh (%)',
            min: 0,
            max: 35,
            allowZero: true,
          })
        : 0;
    const taxInvoiceNo = sanitizeText(params.taxInvoiceNo, 60) || undefined;
    const now = new Date().toISOString();

    if (params.sourceType === 'income') {
      const existing = this.state.incomes.find((i) => i.id === params.id);
      if (!existing) throw new Error('Data pemasukan tidak ditemukan.');
      const gross = Math.max(0, Math.round(existing.realizedAmount || 0));
      const dppAmount =
        params.vatEnabled && vatRate > 0 && gross > 0
          ? Math.round((gross * 100) / (100 + vatRate))
          : gross;
      const vatAmount = params.vatEnabled && vatRate > 0 ? gross - dppAmount : 0;
      const pphType =
        params.pphType === 'pph_4_2' || params.pphType === 'pph_23' ? params.pphType : 'none';
      const pphAmount = pphType !== 'none' && pphRate > 0 ? Math.round((dppAmount * pphRate) / 100) : 0;

      const updated: CompanyIncomeEntry = {
        ...existing,
        vatEnabled: params.vatEnabled,
        vatRate,
        vatAmount,
        dppAmount,
        pphType,
        pphRate,
        pphAmount,
        taxInvoiceNo,
        updatedAt: now,
      };
      this.state = {
        ...this.state,
        incomes: this.state.incomes.map((i) => (i.id === params.id ? updated : i)),
      };
      this.save();
      return { targetLabel: `${existing.transactionNo} - ${existing.source}`, state: this.state };
    }

    const existing = this.state.expenses.find((e) => e.id === params.id);
    if (!existing) throw new Error('Data pengeluaran tidak ditemukan.');
    const gross = Math.max(0, Math.round(existing.realizedAmount || 0));
    const dppAmount =
      params.vatEnabled && vatRate > 0 && gross > 0
        ? Math.round((gross * 100) / (100 + vatRate))
        : gross;
    const vatAmount = params.vatEnabled && vatRate > 0 ? gross - dppAmount : 0;
    const pphAmount =
      params.pphType !== 'none' && pphRate > 0 ? Math.round((dppAmount * pphRate) / 100) : 0;
    const taxDeductibility: TaxDeductibility =
      params.taxDeductibility === 'non_deductible' ? 'non_deductible' : 'deductible';

    const updated: CompanyExpenseEntry = {
      ...existing,
      vatEnabled: params.vatEnabled,
      vatRate,
      vatAmount,
      dppAmount,
      pphType: params.pphType,
      pphRate,
      pphAmount,
      taxDeductibility,
      taxInvoiceNo,
      updatedAt: now,
    };
    this.state = {
      ...this.state,
      expenses: this.state.expenses.map((e) => (e.id === params.id ? updated : e)),
    };
    this.save();
    return { targetLabel: `${existing.receiptNo} - ${existing.description}`, state: this.state };
  }

  // VENDORS / REKANAN DIRECTORY
  addVendor(rawInput: unknown): { vendor: VendorProfile; state: CompanyAccountingState } {
    const clean = validateVendorInput(rawInput, 'id');
    const list = Array.isArray(this.state.vendors) ? [...this.state.vendors] : [];
    if (list.some((v) => v.code.toLowerCase() === clean.code.toLowerCase())) {
      throw new Error(`Kode vendor "${clean.code}" sudah terdaftar di direktori.`);
    }
    const now = new Date().toISOString();
    const vendor: VendorProfile = {
      ...clean,
      id: `vnd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.state = {
      ...this.state,
      vendors: [vendor, ...list],
    };
    this.save();
    return { vendor, state: this.state };
  }

  updateVendor(
    id: string,
    rawInput: unknown,
  ): { before: VendorProfile; vendor: VendorProfile; state: CompanyAccountingState } {
    const list = Array.isArray(this.state.vendors) ? [...this.state.vendors] : [];
    const existing = list.find((v) => v.id === id);
    if (!existing) {
      throw new Error('Data vendor tidak ditemukan.');
    }
    const clean = validateVendorInput({ ...existing, ...(rawInput as object) }, 'id');
    if (list.some((v) => v.id !== id && v.code.toLowerCase() === clean.code.toLowerCase())) {
      throw new Error(`Kode vendor "${clean.code}" sudah digunakan rekanan lain.`);
    }
    const updated: VendorProfile = {
      ...existing,
      ...clean,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    const nextExpenses =
      clean.name !== existing.name
        ? this.state.expenses.map((e) =>
            e.vendorId === existing.id ? { ...e, vendorName: clean.name } : e,
          )
        : this.state.expenses;
    this.state = {
      ...this.state,
      vendors: list.map((v) => (v.id === id ? updated : v)),
      expenses: nextExpenses,
    };
    this.save();
    return { before: existing, vendor: updated, state: this.state };
  }

  deleteVendor(id: string): { deleted: VendorProfile; state: CompanyAccountingState } {
    const list = Array.isArray(this.state.vendors) ? [...this.state.vendors] : [];
    const existing = list.find((v) => v.id === id);
    if (!existing) {
      throw new Error('Data vendor tidak ditemukan.');
    }
    this.state = {
      ...this.state,
      vendors: list.filter((v) => v.id !== id),
    };
    this.save();
    return { deleted: existing, state: this.state };
  }
}
