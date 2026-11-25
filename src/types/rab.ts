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
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export interface RabDatabaseState {
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  projects: RabProject[];
}

export type ActiveView =
  | 'fin_dashboard'
  | 'fin_capital'
  | 'fin_income'
  | 'fin_expense'
  | 'fin_periods'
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
  | 'user_management'
  | 'account_approval'
  | 'dual_control_queue';

export type UserRole = 'Administrator' | 'Estimator' | 'Project Manager';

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
  | 'project_rab'
  | 'ahsp'
  | 'unit_price'
  | 'account'
  | 'accounting'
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
  notes?: string;
  createdAt: string;
  updatedAt: string;
  approvalStatus?: DualControlStatus;
  dualControlRequestId?: string;
}

export interface CompanyAccountingState {
  companyName: string;
  initialCapitals: InitialCapitalEntry[];
  incomes: CompanyIncomeEntry[];
  expenses: CompanyExpenseEntry[];
  updatedAt: string;
}

export interface AuditChangeDetail {
  field: string;
  before?: string;
  after?: string;
}

export type DualControlModule =
  | 'unit_price'
  | 'ahsp'
  | 'rab_project'
  | 'accounting_capital'
  | 'accounting_income'
  | 'accounting_expense'
  | 'loan_ledger'
  | 'user_account';

export type DualControlActionType = 'create' | 'update' | 'delete' | 'escalate';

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


