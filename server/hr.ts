import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AuthUser,
  HrCvAttachment,
  HrEmployee,
  HrPayrollItem,
  HrPayrollRun,
  HrPersonnelState,
  UserRole,
} from '../src/types/rab.ts';
import {
  computePayrollRunTotals,
  computeSalaryTotals,
  redactEmployeePrivateFields,
} from '../src/utils/hr.ts';
import { getDataFilePath, getWritableDataDir, safeAtomicWrite } from './storage.ts';

const ALLOWED_CV_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.doc',
  '.docx',
]);

const MAX_CV_BYTES = 10 * 1024 * 1024; // 10 MB

function getHrCvDir(): string {
  const dir = path.join(getWritableDataDir(), 'hr-cv-files');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function createSeedHrState(nowIso = new Date().toISOString()): HrPersonnelState {
  const emp1Salary = computeSalaryTotals({
    baseSalary: 24_500_000,
    projectAllowance: 5_500_000,
    deductions: {
      bpjsKesehatan: 245_000,
      bpjsKetenagakerjaan: 490_000,
      pph21: 2_350_000,
      otherDeduction: 0,
    },
    bankName: 'Bank Mandiri',
    bankAccount: '103-00-9918204-2',
    npwp: '48.210.441.2-017.000',
  });

  const emp2Salary = computeSalaryTotals({
    baseSalary: 19_000_000,
    projectAllowance: 4_250_000,
    deductions: {
      bpjsKesehatan: 190_000,
      bpjsKetenagakerjaan: 380_000,
      pph21: 1_450_000,
      otherDeduction: 0,
    },
    bankName: 'Bank BCA',
    bankAccount: '542-7721904',
    npwp: '54.991.118.4-042.000',
  });

  const emp3Salary = computeSalaryTotals({
    baseSalary: 15_500_000,
    projectAllowance: 3_750_000,
    deductions: {
      bpjsKesehatan: 155_000,
      bpjsKetenagakerjaan: 310_000,
      pph21: 980_000,
      otherDeduction: 250_000,
    },
    bankName: 'Bank BNI',
    bankAccount: '009-4418273-1',
    npwp: '62.104.882.1-403.000',
  });

  const emp4Salary = computeSalaryTotals({
    baseSalary: 14_000_000,
    projectAllowance: 1_500_000,
    deductions: {
      bpjsKesehatan: 140_000,
      bpjsKetenagakerjaan: 280_000,
      pph21: 720_000,
      otherDeduction: 0,
    },
    bankName: 'Bank Mandiri',
    bankAccount: '166-00-5582910-8',
    npwp: '71.402.339.5-015.000',
  });

  const emp5Salary = computeSalaryTotals({
    baseSalary: 10_500_000,
    projectAllowance: 1_750_000,
    deductions: {
      bpjsKesehatan: 105_000,
      bpjsKetenagakerjaan: 210_000,
      pph21: 385_000,
      otherDeduction: 0,
    },
    bankName: 'Bank BCA',
    bankAccount: '206-9910482',
    npwp: '80.519.224.7-412.000',
  });

  const emp6Salary = computeSalaryTotals({
    baseSalary: 9_000_000,
    projectAllowance: 6_000_000,
    deductions: {
      bpjsKesehatan: 0,
      bpjsKetenagakerjaan: 0,
      pph21: 375_000,
      otherDeduction: 0,
    },
    bankName: 'Bank BRI',
    bankAccount: '0341-01-008291-50-2',
    npwp: '77.882.910.3-405.000',
  });

  const employees: HrEmployee[] = [
    {
      id: 'emp-001',
      employeeCode: 'EMP-2021-001',
      fullName: 'Ir. Hendrawan Pratama, MT',
      nik: '3174051408850003',
      position: 'Kepala Divisi Operasi & Konstruksi',
      department: 'Operasional Konstruksi',
      employmentStatus: 'tetap',
      joinDate: '2021-03-15',
      email: 'hendrawan.pratama@nusantarakonstruksi.co.id',
      phone: '0811-8840-2190',
      assignedProjectIds: ['proj-konstruksi-01', 'proj-infra-selesai-01'],
      jobDescription: {
        orgUnit: 'Direktorat Operasi & Teknik',
        level: 'kepala_divisi',
        reportsTo: 'Direktur Utama',
        summary:
          'Memimpin eksekusi portofolio proyek konstruksi sipil dan infrastruktur strategis, pengendalian mutu K3, serta keselarasan target S-Curve dan biaya aktual proyek.',
        responsibilities: [
          'Mengendalikan jadwal pelaksanaan proyek konstruksi dan pencapaian bobot S-Curve bulanan.',
          'Menyetujui pengajuan opname subkontraktor dan rencana pengadaan material utama.',
          'Berkoordinasi dengan Divisi Engineering & Keuangan untuk mitigasi deviasi biaya proyek.',
        ],
        kpis: [
          'Deviasi jadwal proyek <= 3% terhadap baseline S-Curve',
          'Zero Fatality & Kepatuhan K3 100%',
          'Realisasi margin kotor portofolio >= 16%',
        ],
      },
      salary: emp1Salary,
      notes: 'Pemegang SKA Ahli Utama Teknik Bangunan Gedung (LPJK Aktif)',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-002',
      employeeCode: 'EMP-2022-004',
      fullName: 'Rina Kusuma Wardani, ST',
      nik: '3275025209900007',
      position: 'Lead Cost Estimator & AHSP',
      department: 'Engineering & Estimator',
      employmentStatus: 'tetap',
      joinDate: '2022-07-01',
      email: 'rina.kusuma@nusantarakonstruksi.co.id',
      phone: '0812-9011-7745',
      assignedProjectIds: ['proj-konstruksi-01', 'proj-mining-01', 'proj-pbj-01'],
      jobDescription: {
        orgUnit: 'Departemen Engineering & Cost Control',
        level: 'manajer',
        reportsTo: 'Kepala Divisi Operasi & Konstruksi',
        summary:
          'Mengelola standar analisa harga satuan pekerjaan (AHSP/SNI), verifikasi kewajaran BoQ tender, serta evaluasi addendum revisi RAB proyek.',
        responsibilities: [
          'Menyusun dan memutakhirkan database harga satuan material, upah, dan sewa alat.',
          'Melakukan review Checker pada antrean persetujuan Dual Control proyek & transaksi.',
          'Menyiapkan dokumen analisis harga penawaran untuk prospek pipeline tender.',
        ],
        kpis: [
          'Akurasi estimasi RAB vs realisasi tender <= 4%',
          'SLA review persetujuan Dual Control < 24 jam kerja',
        ],
      },
      salary: emp2Salary,
      notes: 'Sertifikasi Quantity Surveyor Madya & Checker Dual Control',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-003',
      employeeCode: 'EMP-2025-012',
      fullName: 'Bagas Aditya Nugroho, ST',
      nik: '3578092104930002',
      position: 'Site Manager Pertambangan & Alat Berat',
      department: 'Operasional Pertambangan',
      employmentStatus: 'pkwt',
      joinDate: '2025-02-01',
      contractEndDate: '2027-01-31',
      email: 'bagas.aditya@nusantarakonstruksi.co.id',
      phone: '0813-5520-8831',
      assignedProjectIds: ['proj-mining-01'],
      jobDescription: {
        orgUnit: 'Site Operasional Pertambangan',
        level: 'manajer',
        reportsTo: 'Kepala Divisi Operasi & Konstruksi',
        summary:
          'Bertanggung jawab atas operasional harian site pertambangan, ketersediaan armada hauling & excavator, serta pelaporan progres volume overburden.',
        responsibilities: [
          'Mengawasi produktivitas armada alat berat dan konsumsi BBM HSD B35 harian.',
          'Menyusun Berita Acara Opname volume produksi mingguan bersama klien.',
          'Memastikan kepatuhan prosedur keselamatan tambang (SMKP Minerba).',
        ],
        kpis: [
          'Physical Availability (PA) alat berat >= 92%',
          'Pencapaian target BCM bulanan >= 98%',
        ],
      },
      salary: emp3Salary,
      notes: 'Kontrak PKWT Periode 24 Bulan · Penempatan Site Kalimantan',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-004',
      employeeCode: 'EMP-2024-008',
      fullName: 'Dewi Lestari Anggraini, SE, Ak',
      nik: '3173066811920004',
      position: 'Senior Finance, Tax & HR Payroll Specialist',
      department: 'Keuangan, Pajak & SDM',
      employmentStatus: 'pkwt',
      joinDate: '2024-06-10',
      contractEndDate: '2026-12-31',
      email: 'dewi.anggraini@nusantarakonstruksi.co.id',
      phone: '0812-3309-6412',
      assignedProjectIds: ['proj-pbj-01', 'proj-pertanian-01'],
      jobDescription: {
        orgUnit: 'Divisi Keuangan, Akuntansi & SDM',
        level: 'koordinator_supervisor',
        reportsTo: 'Direktur Keuangan & SDM',
        summary:
          'Mengelola siklus pembukuan buku besar (COA), kepatuhan pajak PPN/PPh, serta perhitungan penggajian bulanan dan pelaporan BPJS/PPh 21.',
        responsibilities: [
          'Menyiapkan rekap penggajian bulanan beserta pemotongan BPJS & PPh Pasal 21.',
          'Memposting jurnal penyesuaian dan payroll ke Buku Besar COA secara tepat waktu.',
          'Melakukan rekonsiliasi saldo kas bank operasional dan faktur pajak proyek.',
        ],
        kpis: [
          'Ketepatan tanggal tutup buku & posting payroll <= tanggal 28 tiap bulan',
          'Kepatuhan pelaporan SPT Masa PPN & PPh 100% tepat waktu',
        ],
      },
      salary: emp4Salary,
      notes: 'Brevet A & B Terapan · Perpanjangan kontrak sedang diproses',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-005',
      employeeCode: 'EMP-2026-019',
      fullName: 'Fajar Ramadhan Putra, S.T.',
      nik: '3276010903980005',
      position: 'Junior Quantity Surveyor & Pengendali Biaya',
      department: 'Engineering & Estimator',
      employmentStatus: 'probation',
      joinDate: '2026-09-15',
      contractEndDate: '2026-12-15',
      email: 'fajar.ramadhan@nusantarakonstruksi.co.id',
      phone: '0856-9120-3348',
      assignedProjectIds: ['proj-konstruksi-01', 'proj-pertanian-01'],
      jobDescription: {
        orgUnit: 'Departemen Engineering & Cost Control',
        level: 'staf_pelaksana',
        reportsTo: 'Lead Cost Estimator & AHSP',
        summary:
          'Mendukung perhitungan volume gambar kerja (take-off quantity), pemeriksaan progres fisik WBS mingguan, dan arsip dokumen tender.',
        responsibilities: [
          'Melakukan pengukuran volume pekerjaan sipil dan arsitektur berdasarkan shop drawing.',
          'Membantu pembaruan progres fisik item WBS pada aplikasi RancangRAB.',
          'Mengkompilasi penawaran harga vendor untuk pembaruan harga satuan.',
        ],
        kpis: [
          'Ketepatan laporan opname mingguan tepat waktu',
          'Lulus evaluasi masa percobaan 3 bulan dengan skor >= 85%',
        ],
      },
      salary: emp5Salary,
      notes: 'Masa percobaan 3 bulan (Evaluasi akhir Desember 2026)',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-006',
      employeeCode: 'EMP-2026-022',
      fullName: 'Dr. Ir. Bambang Setyawan',
      nik: '3374011805790001',
      position: 'Tenaga Ahli Geoteknik & K3 Konstruksi',
      department: 'Engineering & HSE',
      employmentStatus: 'freelance',
      joinDate: '2026-05-01',
      contractEndDate: '2026-12-31',
      email: 'bambang.geoteknik@konsultan-independen.id',
      phone: '0811-2780-9045',
      assignedProjectIds: ['proj-mining-01', 'proj-konstruksi-01'],
      jobDescription: {
        orgUnit: 'Tim Konsultan Teknis & K3 Independen',
        level: 'tenaga_ahli_lepas',
        reportsTo: 'Kepala Divisi Operasi & Konstruksi',
        summary:
          'Memberikan supervisi teknis geoteknik lereng tambang, pengujian daya dukung pondasi tiang pancang, serta audit kepatuhan SMK3 proyek.',
        responsibilities: [
          'Menyusun rekomendasi teknis stabilitas lereng pit tambang dan pondasi gedung.',
          'Melakukan inspeksi keselamatan kerja bulanan serta menandatangani laporan audit HSE.',
        ],
        kpis: [
          'Laporan inspeksi geoteknik & audit K3 diterbitkan maksimal H+3 pasca kunjungan site',
        ],
      },
      salary: emp6Salary,
      notes: 'Tenaga ahli eksternal per penugasan proyek (PPh 21 Tenaga Ahli)',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const sampleItems: HrPayrollItem[] = employees.map((emp) => {
    const s = emp.salary!;
    return {
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      position: emp.position,
      department: emp.department,
      employmentStatus: emp.employmentStatus,
      primaryProjectId: emp.assignedProjectIds[0],
      baseSalary: s.baseSalary,
      projectAllowance: s.projectAllowance,
      deductions: s.deductions,
      totalDeductions: s.totalDeductions,
      grossPay: s.grossPay,
      netPay: s.netPay,
    };
  });

  const totals = computePayrollRunTotals(sampleItems);

  const samplePayroll: HrPayrollRun = {
    id: 'pay-2026-11',
    payrollNo: 'PAY-2026-11',
    periodKey: '2026-11',
    periodLabel: 'November 2026',
    payDate: '2026-11-28',
    status: 'draft',
    items: sampleItems,
    ...totals,
    coaDebitOfficeAccountCode: '6-1001',
    coaDebitProjectAccountCode: '5-1002',
    coaCreditCashAccountCode: '1-1001',
    coaCreditTaxAccountCode: '2-1102',
    coaCreditAccruedAccountCode: '2-1201',
    notes: 'Draf rekap gaji & tunjangan proyek periode November 2026 (siap diposting ke Buku Besar COA).',
    createdByUsername: 'admin',
    createdByName: 'Administrator Proyek',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    employees,
    payrollRuns: [samplePayroll],
    updatedAt: nowIso,
  };
}

export class HrStore {
  private filePath: string;
  private state: HrPersonnelState;

  constructor() {
    this.filePath = getDataFilePath('hr-personnel.json');
    this.state = this.loadState();
  }

  private loadState(): HrPersonnelState {
    if (!fs.existsSync(this.filePath)) {
      const seed = createSeedHrState();
      safeAtomicWrite(this.filePath, seed);
      return seed;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<HrPersonnelState>;
      if (!Array.isArray(parsed.employees) || !Array.isArray(parsed.payrollRuns)) {
        const seed = createSeedHrState();
        safeAtomicWrite(this.filePath, seed);
        return seed;
      }
      return {
        employees: parsed.employees,
        payrollRuns: parsed.payrollRuns,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    } catch {
      const seed = createSeedHrState();
      safeAtomicWrite(this.filePath, seed);
      return seed;
    }
  }

  private save(): void {
    this.state.updatedAt = new Date().toISOString();
    safeAtomicWrite(this.filePath, this.state);
  }

  reloadFromDisk(): void {
    this.state = this.loadState();
  }

  private canViewSalary(role: UserRole): boolean {
    return role === 'Administrator' || role === 'HR';
  }

  nextEmployeeCode(): string {
    const year = new Date().getFullYear();
    const prefix = `EMP-${year}-`;
    let maxSeq = 0;
    for (const emp of this.state.employees) {
      if (emp.employeeCode.startsWith(prefix)) {
        const tail = Number(emp.employeeCode.slice(prefix.length));
        if (Number.isFinite(tail) && tail > maxSeq) {
          maxSeq = tail;
        }
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  }

  listEmployees(role: UserRole): HrEmployee[] {
    if (this.canViewSalary(role)) {
      return this.state.employees;
    }
    return this.state.employees.map(redactEmployeePrivateFields);
  }

  getEmployeeById(id: string, role: UserRole): HrEmployee | undefined {
    const found = this.state.employees.find((e) => e.id === id);
    if (!found) return undefined;
    return this.canViewSalary(role) ? found : redactEmployeePrivateFields(found);
  }

  getRawEmployeeById(id: string): HrEmployee | undefined {
    return this.state.employees.find((e) => e.id === id);
  }

  createEmployee(
    input: Omit<HrEmployee, 'id' | 'employeeCode' | 'cvAttachment' | 'createdAt' | 'updatedAt'> & {
      employeeCode?: string;
    },
  ): HrEmployee {
    const nowIso = new Date().toISOString();
    const code = input.employeeCode || this.nextEmployeeCode();
    if (this.state.employees.some((e) => e.employeeCode.toLowerCase() === code.toLowerCase())) {
      throw new Error(`Kode pegawai "${code}" sudah digunakan.`);
    }
    if (this.state.employees.some((e) => e.nik.toLowerCase() === input.nik.toLowerCase())) {
      throw new Error(`NIK "${input.nik}" sudah terdaftar pada direktori pegawai.`);
    }

    const created: HrEmployee = {
      ...input,
      id: `emp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      employeeCode: code,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state = {
      ...this.state,
      employees: [created, ...this.state.employees],
    };
    this.save();
    return created;
  }

  updateEmployee(
    id: string,
    patch: Omit<HrEmployee, 'id' | 'employeeCode' | 'cvAttachment' | 'createdAt' | 'updatedAt'> & {
      employeeCode?: string;
    },
  ): { before: HrEmployee; after: HrEmployee } {
    const existing = this.state.employees.find((e) => e.id === id);
    if (!existing) {
      throw new Error('Data pegawai tidak ditemukan.');
    }
    const nextCode = patch.employeeCode || existing.employeeCode;
    if (
      this.state.employees.some(
        (e) => e.id !== id && e.employeeCode.toLowerCase() === nextCode.toLowerCase(),
      )
    ) {
      throw new Error(`Kode pegawai "${nextCode}" sudah digunakan oleh pegawai lain.`);
    }
    if (
      this.state.employees.some(
        (e) => e.id !== id && e.nik.toLowerCase() === patch.nik.toLowerCase(),
      )
    ) {
      throw new Error(`NIK "${patch.nik}" sudah digunakan oleh pegawai lain.`);
    }

    const updated: HrEmployee = {
      ...existing,
      ...patch,
      id: existing.id,
      employeeCode: nextCode,
      cvAttachment: existing.cvAttachment,
      salary: patch.salary ?? existing.salary,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      employees: this.state.employees.map((e) => (e.id === id ? updated : e)),
    };
    this.save();
    return { before: existing, after: updated };
  }

  deleteEmployee(id: string): HrEmployee {
    const existing = this.state.employees.find((e) => e.id === id);
    if (!existing) {
      throw new Error('Data pegawai tidak ditemukan.');
    }
    if (existing.cvAttachment?.storedFileName) {
      this.removeCvDiskFile(existing.cvAttachment.storedFileName);
    }
    this.state = {
      ...this.state,
      employees: this.state.employees.filter((e) => e.id !== id),
    };
    this.save();
    return existing;
  }

  saveCvFile(params: {
    employeeId: string;
    fileName: string;
    mimeType?: string;
    base64Content: string;
    uploadedBy: AuthUser;
  }): { employee: HrEmployee; cvAttachment: HrCvAttachment } {
    const existing = this.state.employees.find((e) => e.id === params.employeeId);
    if (!existing) {
      throw new Error('Data pegawai tidak ditemukan.');
    }
    const cleanBase64 = params.base64Content.includes(',')
      ? params.base64Content.split(',')[1] || ''
      : params.base64Content;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (!buffer.length) {
      throw new Error('Isi berkas CV kosong atau tidak valid.');
    }
    if (buffer.length > MAX_CV_BYTES) {
      throw new Error('Ukuran berkas CV maksimal 10 MB.');
    }
    const rawExt = path.extname(params.fileName || '').toLowerCase();
    const safeExt = ALLOWED_CV_EXTENSIONS.has(rawExt) ? rawExt : '';
    if (!safeExt) {
      throw new Error(
        'Format berkas CV hanya mendukung PDF, DOC/DOCX, atau gambar (PNG, JPG, WEBP).',
      );
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const storedFileName = `cv-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`;
    const baseDir = path.resolve(getHrCvDir());
    const targetPath = path.resolve(baseDir, path.basename(storedFileName));
    if (!targetPath.startsWith(baseDir + path.sep)) {
      throw new Error('Nama berkas CV tidak valid.');
    }
    fs.writeFileSync(targetPath, buffer);

    if (existing.cvAttachment?.storedFileName) {
      this.removeCvDiskFile(existing.cvAttachment.storedFileName);
    }

    const cvAttachment: HrCvAttachment = {
      fileName: path.basename(params.fileName),
      storedFileName,
      mimeType: params.mimeType || 'application/octet-stream',
      sizeBytes: buffer.length,
      sha256,
      uploadedAt: new Date().toISOString(),
      uploadedByUsername: params.uploadedBy.username,
      uploadedByName: params.uploadedBy.fullName,
    };

    const updated: HrEmployee = {
      ...existing,
      cvAttachment,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      employees: this.state.employees.map((e) => (e.id === params.employeeId ? updated : e)),
    };
    this.save();
    return { employee: updated, cvAttachment };
  }

  deleteEmployeeCv(employeeId: string): HrEmployee {
    const existing = this.state.employees.find((e) => e.id === employeeId);
    if (!existing) {
      throw new Error('Data pegawai tidak ditemukan.');
    }
    if (existing.cvAttachment?.storedFileName) {
      this.removeCvDiskFile(existing.cvAttachment.storedFileName);
    }
    const { cvAttachment: _removed, ...rest } = existing;
    const updated: HrEmployee = {
      ...rest,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      employees: this.state.employees.map((e) => (e.id === employeeId ? updated : e)),
    };
    this.save();
    return updated;
  }

  resolveCvPath(storedFileName: string): string {
    const baseDir = path.resolve(getHrCvDir());
    const targetPath = path.resolve(baseDir, path.basename(storedFileName));
    if (!targetPath.startsWith(baseDir + path.sep)) {
      throw new Error('Jalur berkas CV tidak valid.');
    }
    return targetPath;
  }

  private removeCvDiskFile(storedFileName?: string): void {
    if (!storedFileName) return;
    try {
      const targetPath = this.resolveCvPath(storedFileName);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {
      // Ignore unlink errors
    }
  }

  // PAYROLL RUNS
  listPayrollRuns(): HrPayrollRun[] {
    return [...this.state.payrollRuns].sort((a, b) => b.periodKey.localeCompare(a.periodKey));
  }

  getPayrollRunById(id: string): HrPayrollRun | undefined {
    return this.state.payrollRuns.find((r) => r.id === id);
  }

  createPayrollRun(
    input: Omit<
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
    >,
    actor: AuthUser,
  ): HrPayrollRun {
    if (
      this.state.payrollRuns.some(
        (r) => r.payrollNo.toLowerCase() === input.payrollNo.toLowerCase(),
      )
    ) {
      throw new Error(`Nomor payroll "${input.payrollNo}" sudah tercatat.`);
    }
    const nowIso = new Date().toISOString();
    const created: HrPayrollRun = {
      ...input,
      id: `pay-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      status: 'draft',
      createdByUsername: actor.username,
      createdByName: actor.fullName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.state = {
      ...this.state,
      payrollRuns: [created, ...this.state.payrollRuns],
    };
    this.save();
    return created;
  }

  updatePayrollRun(
    id: string,
    input: Omit<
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
    >,
  ): HrPayrollRun {
    const existing = this.state.payrollRuns.find((r) => r.id === id);
    if (!existing) {
      throw new Error('Data periode penggajian tidak ditemukan.');
    }
    if (existing.status === 'posted') {
      throw new Error(
        'Payroll yang sudah diposting ke Buku Besar COA tidak dapat diubah lagi.',
      );
    }
    if (
      this.state.payrollRuns.some(
        (r) => r.id !== id && r.payrollNo.toLowerCase() === input.payrollNo.toLowerCase(),
      )
    ) {
      throw new Error(`Nomor payroll "${input.payrollNo}" sudah digunakan periode lain.`);
    }
    const updated: HrPayrollRun = {
      ...existing,
      ...input,
      id: existing.id,
      status: existing.status,
      createdByUsername: existing.createdByUsername,
      createdByName: existing.createdByName,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.state = {
      ...this.state,
      payrollRuns: this.state.payrollRuns.map((r) => (r.id === id ? updated : r)),
    };
    this.save();
    return updated;
  }

  markPayrollRunPosted(
    id: string,
    journalEntryId: string,
    journalNo: string,
    actor: AuthUser,
  ): HrPayrollRun {
    const existing = this.state.payrollRuns.find((r) => r.id === id);
    if (!existing) {
      throw new Error('Data periode penggajian tidak ditemukan.');
    }
    const nowIso = new Date().toISOString();
    const updated: HrPayrollRun = {
      ...existing,
      status: 'posted',
      journalEntryId,
      journalNo,
      postedAt: nowIso,
      postedByUsername: actor.username,
      postedByName: actor.fullName,
      updatedAt: nowIso,
    };
    this.state = {
      ...this.state,
      payrollRuns: this.state.payrollRuns.map((r) => (r.id === id ? updated : r)),
    };
    this.save();
    return updated;
  }

  deletePayrollRun(id: string): HrPayrollRun {
    const existing = this.state.payrollRuns.find((r) => r.id === id);
    if (!existing) {
      throw new Error('Data periode penggajian tidak ditemukan.');
    }
    if (existing.status === 'posted') {
      throw new Error(
        'Payroll yang sudah diposting ke Buku Besar COA tidak dapat dihapus demi integritas audit akuntansi.',
      );
    }
    this.state = {
      ...this.state,
      payrollRuns: this.state.payrollRuns.filter((r) => r.id !== id),
    };
    this.save();
    return existing;
  }
}
