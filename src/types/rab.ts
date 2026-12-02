export type ProjectSector =
  | 'construction'
  | 'infrastructure'
  | 'mining'
  | 'epc_energy'
  | 'procurement'
  | 'it_digital'
  | 'maintenance'
  | 'agriculture'
  | 'export_import'
  | 'livestock';

export type ResourceCategory = 'material' | 'upah' | 'alat' | 'jasa';

export type ProjectStatus = 'Perencanaan' | 'Berjalan' | 'Review' | 'Selesai';

export type DualControlStatus = 'pending_approval' | 'approved' | 'rejected';

export interface PriceHistoryEntry {
  date: string;
  price: number;
  note: string;
}

export interface UnitPriceItem {
  id: string;
  code: string;
  name: string;
  category: ResourceCategory;
  unit: string;
  basePrice: number;
  supplier: string;
  regionNote: string;
  sectorTags: ProjectSector[];
  updatedAt: string;
  priceHistory: PriceHistoryEntry[];
  vendorId?: string;
  vendorName?: string;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export interface AhspComponent {
  unitPriceId: string;
  coefficient: number;
}

export interface AhspRecipe {
  id: string;
  code: string;
  name: string;
  sector: ProjectSector;
  outputUnit: string;
  overheadPercent: number;
  components: AhspComponent[];
  notes: string;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export type RabSourceType = 'unit_price' | 'ahsp' | 'custom';

export interface RabLineItem {
  id: string;
  code: string;
  description: string;
  unit: string;
  volume: number;
  sourceType: RabSourceType;
  sourceId?: string;
  customUnitPrice?: number;
  categoryOverride?: ResourceCategory;
  overheadPercent: number;
  actualCost: number;
  physicalProgress: number; // 0 to 100
  notes?: string;
}

export interface WbsDivision {
  id: string;
  code: string;
  name: string;
  terminLabel?: string;
  estimatedDays?: number;
  plannedStartDate?: string;
  plannedEndDate?: string;
  projectPicName?: string;
  fieldPicName?: string;
  officePhone?: string;
  mobilePhone?: string;
  officeAddress?: string;
  items: RabLineItem[];
}

export interface ProgressPeriod {
  id: string;
  periodLabel: string;
  plannedPercent: number;
  earnedPercent: number;
  actualCost: number;
}

export type ApprovalStatus = 'pending' | 'approved' | 'revision_requested';

export interface EstimatorApproval {
  status: ApprovalStatus;
  approvedByUserId?: string;
  approvedByUsername?: string;
  approvedByName?: string;
  approvedByRole?: UserRole;
  approvedAt?: string;
  compiledTotal?: number;
  itemCount?: number;
  divisionCount?: number;
  note?: string;
}

export type DocumentCategory =
  | 'rab_softcopy'
  | 'kontrak_spk'
  | 'persetujuan_anggaran'
  | 'bukti_pengkreditan'
  | 'gambar_teknis'
  | 'kurva_s_jadwal'
  | 'bast_berita_acara'
  | 'dokumen_identitas'
  | 'dokumen_pendukung';

export type DocumentSecurityStatus = 'draft' | 'verified_compiled' | 'locked';

export interface ProjectDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  version: string;
  sha256: string;
  securityStatus: DocumentSecurityStatus;
  uploadedByUserId: string;
  uploadedByUsername: string;
  uploadedByName: string;
  uploadedByRole: UserRole;
  uploadedAt: string;
  verifiedByUsername?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  notes?: string;
  storedFileName: string;
  divisionId?: string;
  divisionCode?: string;
  divisionName?: string;
  creditTime?: string;
  creditLocation?: string;
  creditAmount?: number;
  identityHolderName?: string;
  identityHolderRole?: string;
}

export type RabRevisionSource =
  | 'baseline'
  | 'manual_addendum'
  | 'dual_control_approval'
  | 'estimator_approval';

export interface RabRevisionSnapshot {
  id: string;
  revisionNumber: number;
  revisionCode: string;
  createdAt: string;
  createdByUserId: string;
  createdByUsername: string;
  createdByName: string;
  createdByRole: UserRole;
  reason: string;
  source: RabRevisionSource;
  dualControlRequestId?: string;
  subtotalBudget: number;
  taxAmount: number;
  grandTotalBudget: number;
  divisionCount: number;
  itemCount: number;
  frozenItemMetrics?: Record<string, { unitPrice: number; totalBudget: number }>;
  snapshot: {
    code: string;
    name: string;
    sector: ProjectSector;
    subType?: string;
    client: string;
    location: string;
    regionalIndex: number;
    taxPercent: number;
    defaultOverheadPercent: number;
    status: ProjectStatus;
    startDate: string;
    endDate: string;
    divisions: WbsDivision[];
  };
}

export interface DailyFieldLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // ISO timestamp
  periodId?: string;
  periodLabel: string;
  previousProgressPercent: number;
  reportedProgressPercent: number;
  presentEmployeeIds: string[];
  presentEmployeeNames: string[];
  attendanceCount: number;
  totalWorkerPool: number;
  photoDocumentId?: string;
  photoFileName?: string;
  note?: string;
  submittedByUserId: string;
  submittedByUsername: string;
  submittedByName: string;
  submittedByRole: UserRole;
  clientQueueId?: string;
  offlineCapturedAt?: string;
  syncedFromOffline?: boolean;
}

export interface RabProject {
  id: string;
  code: string;
  name: string;
  sector: ProjectSector;
  subType?: string;
  client: string;
  location: string;
  projectPicName?: string;
  fieldPicName?: string;
  officePhone?: string;
  mobilePhone?: string;
  officeAddress?: string;
  regionalIndex: number; // IKW multiplier, e.g., 1.00 = Jakarta/Jawa baseline
  taxPercent: number; // e.g., 11
  defaultOverheadPercent: number;
  status: ProjectStatus;
  startDate: string;
  endDate: string;
  divisions: WbsDivision[];
  sCurve: ProgressPeriod[];
  updatedAt: string;
  estimatorApproval?: EstimatorApproval;
  documents?: ProjectDocument[];
  revisions?: RabRevisionSnapshot[];
  dailyLogs?: DailyFieldLogEntry[];
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
  isPipelineDraft?: boolean;
  pipelineDealId?: string;
}

export interface RabDatabaseState {
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  projects: RabProject[];
}

export type ActiveView =
  | 'pipeline'
  | 'fin_dashboard'
  | 'fin_ledger'
  | 'fin_capital'
  | 'fin_income'
  | 'fin_expense'
  | 'fin_vendors'
  | 'fin_periods'
  | 'fin_coa_journal'
  | 'fin_statements'
  | 'fin_tax'
  | 'fin_reports'
  | 'dashboard'
  | 'rab'
  | 'ahsp'
  | 'database'
  | 'history'
  | 'pm_overview'
  | 'pm_planning'
  | 'pm_progress'
  | 'pm_financial'
  | 'pm_reports'
  | 'hr_payroll'
  | 'user_management'
  | 'account_approval'
  | 'dual_control_queue';

export type UserRole = 'Administrator' | 'HR' | 'Estimator' | 'Project Manager';

export type UserAccountStatus = 'pending_approval' | 'active' | 'rejected';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  status: UserAccountStatus;
  createdAt: string;
  createdByUserId?: string;
  createdByName?: string;
  createdByUsername?: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewedByUsername?: string;
  reviewedByRole?: UserRole;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface AuthSessionResponse {
  token: string;
  user: AuthUser;
}

export type AuditActionCategory =
  | 'auth'
  | 'pipeline'
  | 'project_rab'
  | 'ahsp'
  | 'unit_price'
  | 'account'
  | 'accounting'
  | 'hr'
  | 'dual_control';

export type CapitalSourceType = 'pemilik' | 'investor' | 'lainnya';

export interface InitialCapitalEntry {
  id: string;
  date: string; // YYYY-MM-DD
  referenceNo: string;
  sourceType: CapitalSourceType;
  contributorName: string;
  description: string;
  amount: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export type AccountingPeriodType = 'harian' | 'mingguan' | 'bulanan' | 'tahunan';

export type IncomePaymentStatus = 'Lunas' | 'Sebagian' | 'Belum Lunas';

export type PphTaxType = 'none' | 'pph_4_2' | 'pph_21' | 'pph_23';

export type TaxDeductibility = 'deductible' | 'non_deductible';

export type JournalVatType = 'none' | 'vat_in' | 'vat_out';

export interface CompanyIncomeEntry {
  id: string;
  date: string; // YYYY-MM-DD
  transactionNo: string;
  source: string;
  description: string;
  periodType: AccountingPeriodType;
  periodLabel?: string;
  budgetAmount: number;
  realizedAmount: number;
  paymentStatus: IncomePaymentStatus;
  projectId?: string;
  notes?: string;
  vatEnabled?: boolean;
  vatRate?: number;
  vatAmount?: number;
  dppAmount?: number;
  pphType?: 'none' | 'pph_4_2' | 'pph_23';
  pphRate?: number;
  pphAmount?: number;
  taxInvoiceNo?: string;
  createdAt: string;
  updatedAt: string;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export type ExpenseCategory =
  | 'gaji_upah'
  | 'operasional'
  | 'pembelian_material'
  | 'transportasi_bbm'
  | 'sewa_peralatan'
  | 'administrasi'
  | 'biaya_proyek'
  | 'tak_terduga'
  | 'lainnya';

export type ExpensePaymentMethod =
  | 'Transfer Bank'
  | 'Tunai / Kas Kecil'
  | 'Cek / Giro'
  | 'Kartu Kredit / Debit'
  | 'QRIS / Virtual Account';

export interface ExpenseProofFile {
  fileName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
}

export interface CompanyExpenseEntry {
  id: string;
  date: string; // YYYY-MM-DD
  receiptNo: string;
  category: ExpenseCategory;
  description: string;
  periodType: AccountingPeriodType;
  periodLabel?: string;
  budgetAmount: number;
  realizedAmount: number;
  paymentMethod: ExpensePaymentMethod;
  proofNote: string;
  proofFile?: ExpenseProofFile;
  projectId?: string;
  vendorId?: string;
  vendorName?: string;
  notes?: string;
  vatEnabled?: boolean;
  vatRate?: number;
  vatAmount?: number;
  dppAmount?: number;
  pphType?: PphTaxType;
  pphRate?: number;
  pphAmount?: number;
  taxDeductibility?: TaxDeductibility;
  taxInvoiceNo?: string;
  createdAt: string;
  updatedAt: string;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export type CoaCategory =
  | 'asset'
  | 'liability'
  | 'equity'
  | 'revenue'
  | 'cogs'
  | 'expense';

export type CoaNormalBalance = 'debit' | 'credit';

export interface CompanyCoaAccount {
  id: string;
  code: string;
  name: string;
  category: CoaCategory;
  subGroup: string;
  normalBalance: CoaNormalBalance;
  openingBalance: number;
  isSystem?: boolean;
  isActive: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export type GeneralJournalType =
  | 'non_cash'
  | 'adjustment'
  | 'depreciation'
  | 'accrual'
  | 'tax'
  | 'reclassification'
  | 'payroll';

export interface GeneralJournalLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  memo?: string;
  debit: number;
  credit: number;
}

export interface GeneralJournalEntry {
  id: string;
  journalNo: string;
  date: string; // YYYY-MM-DD
  description: string;
  referenceNo?: string;
  projectId?: string;
  entryType: GeneralJournalType;
  status: 'posted' | 'draft';
  vatType?: JournalVatType;
  vatAmount?: number;
  pphType?: PphTaxType;
  pphAmount?: number;
  taxDeductibility?: TaxDeductibility;
  lines: GeneralJournalLine[];
  totalDebit: number;
  totalCredit: number;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type VendorType =
  | 'supplier'
  | 'subcontractor'
  | 'mandor'
  | 'rental_alat'
  | 'jasa';

export type VendorQualification = 'Kecil' | 'Menengah' | 'Besar';

export type VendorStatus = 'aktif' | 'nonaktif';

export interface VendorProfile {
  id: string;
  code: string;
  name: string;
  vendorType: VendorType;
  qualification: VendorQualification;
  specialization: string;
  npwp?: string;
  picName: string;
  phone?: string;
  email?: string;
  address?: string;
  bankAccount?: string;
  contractNo?: string;
  contractValue: number;
  contractStartDate?: string;
  contractEndDate?: string;
  status: VendorStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyAccountingState {
  companyName: string;
  initialCapitals: InitialCapitalEntry[];
  incomes: CompanyIncomeEntry[];
  expenses: CompanyExpenseEntry[];
  vendors?: VendorProfile[];
  chartOfAccounts?: CompanyCoaAccount[];
  journalEntries?: GeneralJournalEntry[];
  updatedAt: string;
}

export interface AuditChangeDetail {
  field: string;
  before?: string;
  after?: string;
}

export type DualControlModule =
  | 'pipeline_won'
  | 'unit_price'
  | 'ahsp'
  | 'rab_project'
  | 'accounting_capital'
  | 'accounting_income'
  | 'accounting_expense'
  | 'loan_ledger'
  | 'user_account';

export type DualControlActionType = 'create' | 'update' | 'delete' | 'escalate';

export interface DualControlSupportingDocument {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes?: number;
  category?: string;
  uploadedAt?: string;
  uploadedBy?: string;
  notes?: string;
  previewUrl: string;
}

export interface DualControlRequest {
  id: string;
  module: DualControlModule;
  actionType: DualControlActionType;
  targetId?: string;
  targetLabel: string;
  status: DualControlStatus;
  makerUserId: string;
  makerUsername: string;
  makerFullName: string;
  makerRole: UserRole;
  createdAt: string;
  checkerUserId?: string;
  checkerUsername?: string;
  checkerFullName?: string;
  checkerRole?: UserRole;
  reviewedAt?: string;
  reviewNote?: string;
  beforeSnapshot?: unknown;
  afterPayload: unknown;
  changesSummary: AuditChangeDetail[];
  supportingDocuments?: DualControlSupportingDocument[];
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  username: string;
  fullName: string;
  role: UserRole;
  category: AuditActionCategory;
  action: string;
  targetName: string;
  location: string;
  ipAddress: string;
  device: string;
  changes: AuditChangeDetail[];
  dualControlRequestId?: string;
  makerUsername?: string;
  makerFullName?: string;
  makerSubmittedAt?: string;
  checkerUsername?: string;
  checkerFullName?: string;
  checkerReviewedAt?: string;
}

export type ActivityOutcome = 'approved' | 'rejected' | 'submitted' | 'revision' | 'info';

export interface ActivityNotificationItem {
  id: string;
  timestamp: string;
  category: AuditActionCategory;
  action: string;
  targetName: string;
  actorUsername: string;
  actorFullName: string;
  actorRole: UserRole;
  makerUsername?: string;
  makerFullName?: string;
  checkerUsername?: string;
  checkerFullName?: string;
  dualControlRequestId?: string;
  outcome: ActivityOutcome;
  note?: string;
  summaryDetail?: string;
}

export interface LoanLedgerAccount {
  id: string;
  code: string;
  name: string;
  type: string;
  group: string;
  normal_side: string;
  balance: number;
}

export interface LoanLedgerFacility {
  id: string;
  bank_name: string;
  loan_type: string;
  agreement_no: string;
  plafond: number;
  outstanding: number;
  interest_rate: number;
  rate_type: string;
  tenor_months: number;
  start_date: string;
  maturity_date: string;
  account_debt_code: string;
  account_debt_name: string;
  status: string;
  paid_installments: number;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export interface LoanLedgerBudgetRow {
  loan_id: string;
  bank_name: string;
  year: number;
  quarter: number;
  budget_principal: number;
  budget_interest: number;
  realized_principal: number;
  realized_interest: number;
}

export interface LoanLedgerUpcomingInstallment {
  loan_id: string;
  bank_name: string;
  installment_no: number;
  due_date: string;
  amount: number;
  status: string;
}

export interface LoanLedgerJournalSummary {
  id: string;
  voucher_no: string;
  date: string;
  description: string;
  status: string;
  total: number;
}

export interface LoanLedgerDashboard {
  year: number;
  as_of: string;
  total_plafond: number;
  total_outstanding: number;
  beban_bunga_ytd: number;
  laba_bersih_ytd: number;
  saldo_kas: number;
  loan_composition: { bank_name: string; outstanding: number }[];
  upcoming_installments: LoanLedgerUpcomingInstallment[];
  recent_journals: LoanLedgerJournalSummary[];
}

export interface LoanLedgerSyncLogItem {
  id: string;
  timestamp: string;
  direction: 'pull' | 'push';
  username: string;
  projectCode?: string;
  projectName?: string;
  voucherNo?: string;
  amount?: number;
  summary: string;
}

export interface LoanLedgerSyncState {
  connected: boolean;
  domainUrl: string;
  connectedEmail?: string;
  connectedName?: string;
  connectedRole?: string;
  lastSyncedAt?: string;
  lastError?: string;
  dashboard?: LoanLedgerDashboard;
  loans: LoanLedgerFacility[];
  budgets: LoanLedgerBudgetRow[];
  accounts: LoanLedgerAccount[];
  syncHistory: LoanLedgerSyncLogItem[];
}

export interface EcosystemBackupPayload {
  format: 'rancangrab-ecosystem-backup';
  schemaVersion: 1;
  exportedAt: string;
  exportedBy: {
    username: string;
    fullName: string;
    role: UserRole;
  };
  integrityChecksum: string;
  modules: {
    rabDatabase: RabDatabaseState;
    accounting: CompanyAccountingState;
    loanLedger: LoanLedgerSyncState | null;
    auditLogs?: AuditLogEntry[];
    dualControlRequests?: DualControlRequest[];
    pipelineDeals?: PipelineDeal[];
  };
}

export interface BackupRestoreResult {
  restoredAt: string;
  projectsCount: number;
  unitPricesCount: number;
  ahspRecipesCount: number;
  capitalsCount: number;
  incomesCount: number;
  expensesCount: number;
  loanFacilitiesCount: number;
  reconciledProjectsCount: number;
  dbState: RabDatabaseState;
  accountingState: CompanyAccountingState;
  loanLedgerState: LoanLedgerSyncState;
}

export type MigrationDatasetType = 'auto' | 'coa' | 'loans' | 'journals' | 'rab_projects';
export type MigrationImportMode = 'merge' | 'replace';

export interface MigrationReconciliationReport {
  reconciledAt: string;
  totalInitialCapital: number;
  totalIncomeRealized: number;
  totalExpenseRealized: number;
  accountingCashBalance: number;
  loanLedgerCashBalance: number;
  coaCashTotal: number;
  cashGap: number;
  coaCashGap: number;
  loanTotalPlafond: number;
  loanTotalOutstanding: number;
  coaDebtTotal: number;
  loanLiabilityGap: number;
  rabTotalActualCost: number;
  accountingProjectExpenseTotal: number;
  rabExpenseGap: number;
  allSyncedZeroGap: boolean;
}

export interface MigrationImportResult {
  importedAt: string;
  dryRun: boolean;
  detectedFormat: 'json' | 'csv' | 'excel';
  importMode: MigrationImportMode;
  counts: {
    coaImported: number;
    loansImported: number;
    journalsImported: number;
    projectsImported: number;
    capitalsImported: number;
    incomesImported: number;
    expensesImported: number;
  };
  warnings: string[];
  reconciliation: MigrationReconciliationReport;
  dbState: RabDatabaseState;
  accountingState: CompanyAccountingState;
  loanLedgerState: LoanLedgerSyncState;
}

export type PipelineStage =
  | 'lead'
  | 'survey_quotation'
  | 'negotiation'
  | 'won'
  | 'lost';

export interface PipelineAttachment {
  id: string;
  docType: 'tor' | 'spk';
  fileName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
  uploadedByUsername: string;
  uploadedByName: string;
  notes?: string;
}

export interface PipelineStatusHistoryEntry {
  id: string;
  timestamp: string;
  actorUsername: string;
  actorFullName: string;
  actorRole: UserRole;
  fromStage?: PipelineStage;
  toStage: PipelineStage;
  eventType:
    | 'created'
    | 'updated'
    | 'stage_changed'
    | 'rab_draft_linked'
    | 'rab_value_synced'
    | 'won_submitted'
    | 'won_approved'
    | 'won_rejected'
    | 'attachment_added';
  note?: string;
}

export interface PipelineDeal {
  id: string;
  prospectCode: string;
  clientName: string;
  projectName: string;
  sector: ProjectSector;
  location?: string;
  estimatedValue: number;
  winProbability: number; // 0 to 100
  targetClosingDate: string; // YYYY-MM-DD
  picName: string;
  stage: PipelineStage;
  notes: string;
  torAttachments: PipelineAttachment[];
  spkAttachment?: PipelineAttachment;
  linkedRabProjectId?: string;
  wonConvertedProjectId?: string;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
  lostReason?: string;
  statusHistory: PipelineStatusHistoryEntry[];
  createdByUsername: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export type EmploymentStatus = 'tetap' | 'pkwt' | 'probation' | 'freelance';

export type OrgHierarchyLevel =
  | 'direksi'
  | 'kepala_divisi'
  | 'manajer'
  | 'koordinator_supervisor'
  | 'spesialis_engineer'
  | 'staf_pelaksana'
  | 'tenaga_ahli_lepas';

export interface HrJobDescription {
  orgUnit: string;
  level: OrgHierarchyLevel;
  reportsTo: string;
  summary: string;
  responsibilities: string[];
  kpis: string[];
}

export interface HrCvAttachment {
  fileName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploadedAt: string;
  uploadedByUsername: string;
  uploadedByName: string;
}

export interface HrSalaryDeductions {
  bpjsKesehatan: number;
  bpjsKetenagakerjaan: number;
  pph21: number;
  otherDeduction: number;
}

export interface HrSalaryStructure {
  baseSalary: number;
  projectAllowance: number;
  deductions: HrSalaryDeductions;
  totalDeductions: number;
  grossPay: number;
  netPay: number;
  bankName?: string;
  bankAccount?: string;
  npwp?: string;
}

export interface HrEmployee {
  id: string;
  employeeCode: string;
  fullName: string;
  nik: string; // Masked or restricted only where applicable; public directory keeps employee identifier
  position: string;
  department: string;
  employmentStatus: EmploymentStatus;
  joinDate: string; // YYYY-MM-DD
  contractEndDate?: string; // YYYY-MM-DD (for PKWT / Probation / Freelance)
  email?: string;
  phone?: string;
  assignedProjectIds: string[];
  jobDescription: HrJobDescription;
  cvAttachment?: HrCvAttachment;
  // Strictly omitted by backend API for Estimator and Project Manager roles
  salary?: HrSalaryStructure;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HrPayrollItem {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  position: string;
  department: string;
  employmentStatus: EmploymentStatus;
  primaryProjectId?: string;
  baseSalary: number;
  projectAllowance: number;
  deductions: HrSalaryDeductions;
  totalDeductions: number;
  grossPay: number;
  netPay: number;
  notes?: string;
}

export interface HrPayrollRun {
  id: string;
  payrollNo: string; // e.g., PAY-2026-11
  periodKey: string; // YYYY-MM
  periodLabel: string; // e.g., November 2026
  payDate: string; // YYYY-MM-DD
  status: 'draft' | 'posted';
  items: HrPayrollItem[];
  totalBaseSalary: number;
  totalProjectAllowance: number;
  totalGrossPay: number;
  totalPph21: number;
  totalOtherDeductions: number;
  totalDeductions: number;
  totalNetPay: number;
  coaDebitOfficeAccountCode: string; // e.g., 6-1001
  coaDebitProjectAccountCode: string; // e.g., 5-1002
  coaCreditCashAccountCode: string; // e.g., 1-1001
  coaCreditTaxAccountCode: string; // e.g., 2-1102
  coaCreditAccruedAccountCode: string; // e.g., 2-1201
  journalEntryId?: string;
  journalNo?: string;
  postedAt?: string;
  postedByUsername?: string;
  postedByName?: string;
  notes?: string;
  createdByUsername: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrPersonnelState {
  employees: HrEmployee[];
  payrollRuns: HrPayrollRun[];
  updatedAt: string;
}


