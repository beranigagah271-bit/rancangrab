import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AhspRecipe,
  CompanyAccountingState,
  CompanyExpenseEntry,
  CompanyIncomeEntry,
  ExpenseProofFile,
  InitialCapitalEntry,
  LoanLedgerSyncState,
  RabProject,
  UnitPriceItem,
} from '../src/types/rab.ts';
import { computeProjectSummary, isApprovedRecord } from '../src/utils/calculations.ts';
import { validateCompanyNameInput } from '../src/utils/validation.ts';
import { getDataFilePath, getWritableDataDir, safeAtomicWrite } from './storage.ts';

function createSeedAccountingState(): CompanyAccountingState {
  const now = new Date().toISOString();
  return {
    companyName: 'PT Nusantara Konstruksi & Energi Mandiri',
    updatedAt: now.slice(0, 10),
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

  constructor() {
    this.filePath = getDataFilePath('company-accounting.json');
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
        return seed;
      }
      // Migrasi standar akuntansi: pisahkan liabilitas pinjaman bank dari ekuitas Modal Awal
      const pureEquityCapitals = parsed.initialCapitals.filter(
        (c) => (c.sourceType as string) !== 'pinjaman',
      );
      if (pureEquityCapitals.length !== parsed.initialCapitals.length) {
        const migrated: CompanyAccountingState = {
          ...parsed,
          initialCapitals: pureEquityCapitals,
          updatedAt: new Date().toISOString().slice(0, 10),
        };
        safeAtomicWrite(this.filePath, migrated);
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
    this.state = {
      companyName: nextState.companyName.trim(),
      initialCapitals: pureEquityCapitals,
      incomes: Array.isArray(nextState.incomes) ? nextState.incomes : [],
      expenses: Array.isArray(nextState.expenses) ? nextState.expenses : [],
      updatedAt: new Date().toISOString().slice(0, 10),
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
      companyName: params.companyName ? validateCompanyNameInput(params.companyName) : this.state.companyName,
      initialCapitals: nextCapitals,
      incomes: nextIncomes,
      expenses: nextExpenses,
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
}
