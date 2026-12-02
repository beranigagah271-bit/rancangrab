import {
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  Lock,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  LoanLedgerFacility,
  LoanLedgerSyncState,
  RabProject,
  UserRole,
} from '../types/rab.ts';
import {
  type ComputedProjectSummary,
  formatCompactIDR,
  formatIDR,
  isApprovedRecord,
} from '../utils/calculations.ts';
import { DualControlStatusBadge } from './DualControlBadge.tsx';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import {
  sanitizeText,
  validateIsoDate,
  validateLoanFacilityInput,
  validateStrictNumber,
} from '../utils/validation.ts';

type NominalSourceMode = 'credited' | 'actual' | 'budget' | 'manual';

interface LoanFormState {
  bank_name: string;
  loan_type: string;
  agreement_no: string;
  plafond: string;
  outstanding: string;
  interest_rate: string;
  rate_type: string;
  tenor_months: string;
  paid_installments: string;
  start_date: string;
  maturity_date: string;
  account_debt_code: string;
  account_debt_name: string;
  status: string;
}

function createEmptyLoanForm(): LoanFormState {
  const today = new Date().toISOString().slice(0, 10);
  const threeYears = new Date();
  threeYears.setFullYear(threeYears.getFullYear() + 3);
  return {
    bank_name: '',
    loan_type: 'Kredit Modal Kerja (KMK)',
    agreement_no: '',
    plafond: '',
    outstanding: '',
    interest_rate: '9.00',
    rate_type: 'Fixed',
    tenor_months: '36',
    paid_installments: '0',
    start_date: today,
    maturity_date: threeYears.toISOString().slice(0, 10),
    account_debt_code: '2-2004',
    account_debt_name: '',
    status: 'aktif',
  };
}

function loanToFormState(loan: LoanLedgerFacility): LoanFormState {
  return {
    bank_name: loan.bank_name,
    loan_type: loan.loan_type,
    agreement_no: loan.agreement_no,
    plafond: String(loan.plafond),
    outstanding: String(loan.outstanding),
    interest_rate: String(loan.interest_rate),
    rate_type: loan.rate_type || 'Fixed',
    tenor_months: String(loan.tenor_months),
    paid_installments: String(loan.paid_installments),
    start_date: loan.start_date,
    maturity_date: loan.maturity_date,
    account_debt_code: loan.account_debt_code || '2-2001',
    account_debt_name: loan.account_debt_name || '',
    status: loan.status || 'aktif',
  };
}

interface LoanLedgerViewProps {
  projects: RabProject[];
  portfolioSummaries: ComputedProjectSummary[];
  activeProjectId: string;
  userRole?: UserRole;
  loanLedgerState: LoanLedgerSyncState | null;
  syncing: boolean;
  onSelectProject: (id: string) => void;
  onAddLoan?: (payload: Omit<LoanLedgerFacility, 'id'>) => Promise<void>;
  onUpdateLoan?: (id: string, payload: Partial<Omit<LoanLedgerFacility, 'id'>>) => Promise<void>;
  onDeleteLoan?: (id: string) => Promise<void>;
  onPushJournal: (payload: {
    projectId?: string;
    date: string;
    description: string;
    amount: number;
    debitAccountCode: string;
    creditAccountCode: string;
    asDraft?: boolean;
  }) => Promise<{ voucherNo: string; status: string }>;
}

export const LoanLedgerView = memo(function LoanLedgerView({
  projects,
  portfolioSummaries,
  activeProjectId,
  userRole = 'Administrator',
  loanLedgerState,
  onSelectProject,
  onAddLoan,
  onUpdateLoan,
  onDeleteLoan,
  onPushJournal,
}: LoanLedgerViewProps) {
  const { t, language, intlLocale } = useLanguage();
  const lx = t.loanLedgerExtra;
  const ll = t.loanLedger;
  const isAdmin = userRole === 'Administrator';
  const canPushJournal = isAdmin;

  // Interactive Loan CRUD Form State (inline on the same page)
  const [loanFormOpen, setLoanFormOpen] = useState(false);
  const [editingLoanId, setEditingLoanId] = useState<string | null>(null);
  const [loanForm, setLoanForm] = useState<LoanFormState>(() => createEmptyLoanForm());
  const [loanFormError, setLoanFormError] = useState<string | null>(null);
  const [savingLoan, setSavingLoan] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingLoanId, setDeletingLoanId] = useState<string | null>(null);

  // Push journal form state
  const [pushProjectId, setPushProjectId] = useState<string>(
    activeProjectId || projects[0]?.id || '',
  );
  const [sourceMode, setSourceMode] = useState<NominalSourceMode>('credited');
  const [manualAmount, setManualAmount] = useState('');
  const [journalDate, setJournalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [journalDesc, setJournalDesc] = useState('');
  const [debitCode, setDebitCode] = useState('1-1003');
  const [creditCode, setCreditCode] = useState('4-1001');
  const [asDraft, setAsDraft] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loanStatusTab, setLoanStatusTab] = useState<'all' | 'aktif' | 'lunas'>('all');
  const [ledgerActivityTab, setLedgerActivityTab] = useState<'journals' | 'coa' | 'history'>('journals');
  const [journalExpandSignal, setJournalExpandSignal] = useState(0);

  const portfolioTotals = useMemo(() => {
    return portfolioSummaries.reduce(
      (acc, s) => {
        const credited = (s.project.documents || [])
          .filter((d) => d.category === 'bukti_pengkreditan')
          .reduce((sum, d) => sum + (typeof d.creditAmount === 'number' ? d.creditAmount : 0), 0);
        acc.grandBudget += s.grandTotalBudget;
        acc.actualCost += s.totalActualCost;
        acc.creditedDocs += credited;
        return acc;
      },
      { grandBudget: 0, actualCost: 0, creditedDocs: 0 },
    );
  }, [portfolioSummaries]);

  const selectedPushSummary = useMemo(
    () => portfolioSummaries.find((s) => s.project.id === pushProjectId) || portfolioSummaries[0],
    [portfolioSummaries, pushProjectId],
  );

  const selectedProjectCredited = useMemo(() => {
    if (!selectedPushSummary) return 0;
    return (selectedPushSummary.project.documents || [])
      .filter((d) => d.category === 'bukti_pengkreditan')
      .reduce((sum, d) => sum + (typeof d.creditAmount === 'number' ? d.creditAmount : 0), 0);
  }, [selectedPushSummary]);

  const resolvedAmount = useMemo(() => {
    if (sourceMode === 'manual') return Number(manualAmount) || 0;
    if (!selectedPushSummary) return 0;
    if (sourceMode === 'credited') {
      return selectedProjectCredited > 0
        ? selectedProjectCredited
        : Math.round(selectedPushSummary.totalActualCost);
    }
    if (sourceMode === 'actual') return Math.round(selectedPushSummary.totalActualCost);
    return Math.round(selectedPushSummary.grandTotalBudget);
  }, [sourceMode, manualAmount, selectedPushSummary, selectedProjectCredited]);

  const dashboard = loanLedgerState?.dashboard;
  const loans = loanLedgerState?.loans || [];
  const approvedLoans = useMemo(() => loans.filter(isApprovedRecord), [loans]);
  const filteredLoans = useMemo(() => {
    if (loanStatusTab === 'all') return loans;
    return loans.filter((l) => l.status === loanStatusTab);
  }, [loans, loanStatusTab]);
  const accounts = loanLedgerState?.accounts || [];
  const syncHistory = loanLedgerState?.syncHistory || [];

  const totalPlafond = useMemo(
    () =>
      dashboard?.total_plafond ??
      approvedLoans.reduce((sum, l) => sum + Math.max(0, Number(l.plafond) || 0), 0),
    [dashboard, approvedLoans],
  );
  const totalOutstanding = useMemo(
    () =>
      dashboard?.total_outstanding ??
      approvedLoans.reduce(
        (sum, l) => sum + (l.status === 'lunas' ? 0 : Math.max(0, Number(l.outstanding) || 0)),
        0,
      ),
    [dashboard, approvedLoans],
  );
  const availablePlafond = Math.max(0, totalPlafond - totalOutstanding);
  const saldoKas = dashboard?.saldo_kas || 0;
  const totalAvailableLiquidity = availablePlafond + saldoKas;
  const coverageRatio =
    portfolioTotals.grandBudget > 0 ? (totalAvailableLiquidity / portfolioTotals.grandBudget) * 100 : 0;

  const openCreateLoanForm = () => {
    if (!isAdmin) return;
    setEditingLoanId(null);
    setLoanForm(createEmptyLoanForm());
    setLoanFormError(null);
    setLoanFormOpen(true);
  };

  const openEditLoanForm = (loan: LoanLedgerFacility) => {
    if (!isAdmin) return;
    setEditingLoanId(loan.id);
    setLoanForm(loanToFormState(loan));
    setLoanFormError(null);
    setLoanFormOpen(true);
  };

  const closeLoanForm = () => {
    setLoanFormOpen(false);
    setEditingLoanId(null);
    setLoanFormError(null);
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoanFormError(null);
    setFeedback(null);

    if (!isAdmin) {
      setLoanFormError(lx.errAdminOnlyLoanForm);
      return;
    }

    let validated: Omit<LoanLedgerFacility, 'id'>;
    try {
      validated = validateLoanFacilityInput(
        {
          bank_name: loanForm.bank_name,
          loan_type: loanForm.loan_type,
          agreement_no: loanForm.agreement_no,
          plafond: Number(loanForm.plafond),
          outstanding: Number(loanForm.outstanding || 0),
          interest_rate: Number(loanForm.interest_rate || 0),
          rate_type: loanForm.rate_type,
          tenor_months: Number(loanForm.tenor_months),
          paid_installments: Number(loanForm.paid_installments || 0),
          start_date: loanForm.start_date,
          maturity_date: loanForm.maturity_date,
          account_debt_code: loanForm.account_debt_code,
          account_debt_name:
            loanForm.account_debt_name.trim() ||
            `${lx.defaultDebtAccountPrefix} - ${loanForm.bank_name.trim()}`,
          status: loanForm.status,
        },
        language,
      );
    } catch (err) {
      setLoanFormError(err instanceof Error ? err.message : lx.errSanitizeInput);
      return;
    }

    setSavingLoan(true);
    try {
      if (editingLoanId) {
        if (!onUpdateLoan) throw new Error(lx.errUpdateUnavailable);
        await onUpdateLoan(editingLoanId, validated);
        setFeedback({
          type: 'ok',
          text: lx.msgLoanUpdatePending(validated.bank_name, validated.agreement_no),
        });
      } else {
        if (!onAddLoan) throw new Error(lx.errAddUnavailable);
        await onAddLoan(validated);
        setFeedback({
          type: 'ok',
          text: lx.msgLoanCreatePending(validated.bank_name, validated.agreement_no),
        });
      }
      closeLoanForm();
    } catch (err) {
      setLoanFormError(err instanceof Error ? err.message : lx.errSaveLoan);
    } finally {
      setSavingLoan(false);
    }
  };

  const handleConfirmDeleteLoan = async (loan: LoanLedgerFacility) => {
    if (!isAdmin || !onDeleteLoan) return;
    setFeedback(null);
    setDeletingLoanId(loan.id);
    try {
      await onDeleteLoan(loan.id);
      setConfirmDeleteId(null);
      if (editingLoanId === loan.id) {
        closeLoanForm();
      }
      setFeedback({
        type: 'ok',
        text:
          loan.approvalStatus === 'pending_approval'
            ? lx.msgDraftCancelled(loan.bank_name, loan.agreement_no)
            : lx.msgDeleteSubmitted(loan.bank_name, loan.agreement_no),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : lx.errDeleteLoan,
      });
    } finally {
      setDeletingLoanId(null);
    }
  };

  const handleSelectProjectForPush = (projId: string, mode: NominalSourceMode) => {
    setPushProjectId(projId);
    onSelectProject(projId);
    setSourceMode(mode);
    const target = portfolioSummaries.find((s) => s.project.id === projId);
    if (target) {
      const label =
        mode === 'credited'
          ? lx.journalModeCreditedTitle
          : mode === 'actual'
            ? lx.journalModeActualTitle
            : lx.journalModeBudgetTitle;
      setJournalDesc(`${label} ${target.project.code} — ${target.project.name}`);
      if (mode === 'actual') {
        setDebitCode('5-1001');
        setCreditCode('1-1002');
      } else {
        setDebitCode('1-1003');
        setCreditCode('4-1001');
      }
    }
    setJournalExpandSignal((n) => n + 1);
  };

  const handleSubmitPush = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!canPushJournal) {
      setFeedback({
        type: 'err',
        text: lx.errAdminOnlyJournal,
      });
      return;
    }
    let validAmount: number;
    let validDate: string;
    try {
      validAmount = validateStrictNumber(resolvedAmount, {
        label: ll.journalNominalLabel,
        min: 1,
        allowZero: false,
        integer: true,
        lang: language,
      });
      validDate = validateIsoDate(journalDate, ll.journalDateLabel, language);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : lx.errPostJournal,
      });
      return;
    }

    const fallbackDesc = selectedPushSummary
      ? lx.rabSyncDesc(selectedPushSummary.project.code, selectedPushSummary.project.name)
      : lx.manualFallbackDesc;
    const cleanDesc = sanitizeText(journalDesc, 250, { lang: language }) || fallbackDesc;

    setPushing(true);
    try {
      const res = await onPushJournal({
        projectId: selectedPushSummary?.project.id,
        date: validDate,
        description: cleanDesc,
        amount: validAmount,
        debitAccountCode: debitCode,
        creditAccountCode: creditCode,
        asDraft,
      });
      setFeedback({
        type: 'ok',
        text: lx.msgJournalSuccess(res.voucherNo, res.status, formatIDR(validAmount, language)),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : lx.errPostJournal,
      });
    } finally {
      setPushing(false);
    }
  };

  const translateRateType = (rateType: string) => {
    if (rateType === 'Fixed') return lx.rateTypeFixed;
    if (rateType === 'Floating') return lx.rateTypeFloating;
    if (rateType === 'Fixed 3 Tahun, lalu Floating') return lx.rateTypeFixed3ThenFloat;
    if (rateType === 'Floating (Review Triwulan)') return lx.rateTypeFloatQuarterly;
    return rateType;
  };

  return (
    <div className="space-y-5">
      {/* Top Internal Loan Ledger Header (Zero External URLs) */}
      <section className="rounded-lg border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 shrink-0 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">{lx.mainHeading}</h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span className="font-medium text-emerald-700">{lx.internalBadge}</span>
              <span aria-hidden="true">·</span>
              <span>{lx.activeValidatedCount(approvedLoans.length)}</span>
              {loanLedgerState?.lastSyncedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {lx.lastUpdatedPrefix}{' '}
                    {new Date(loanLedgerState.lastSyncedAt).toLocaleString(intlLocale)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin ? (
              <button
                type="button"
                onClick={openCreateLoanForm}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {lx.addFacilityBtn}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
                <Lock className="h-3.5 w-3.5 text-slate-500" />
                {lx.adminOnlyLoanLabel}
              </span>
            )}
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-xs font-medium ${
            feedback.type === 'err'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.type === 'err' ? (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Interactive Inline Loan Facility Form (Add / Edit) */}
      {loanFormOpen && isAdmin && (
        <section className="rounded-lg border border-blue-200 bg-blue-50/40 p-5">
          <div className="flex items-start justify-between gap-3 border-b border-blue-200/70 pb-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingLoanId ? lx.editFormTitle : lx.addFormTitle}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{lx.formSubtitle}</p>
            </div>
            <button
              type="button"
              onClick={closeLoanForm}
              aria-label={lx.closeFormTitle}
              className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-white hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {loanFormError && (
            <div
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{loanFormError}</span>
            </div>
          )}

          <form onSubmit={handleSaveLoan} className="mt-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="loan-bank" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldBankName}
                </label>
                <input
                  id="loan-bank"
                  type="text"
                  required
                  value={loanForm.bank_name}
                  onChange={(e) => setLoanForm((f) => ({ ...f, bank_name: e.target.value }))}
                  placeholder={lx.fieldBankPlaceholder}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-type" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldLoanType}
                </label>
                <input
                  id="loan-type"
                  type="text"
                  required
                  value={loanForm.loan_type}
                  onChange={(e) => setLoanForm((f) => ({ ...f, loan_type: e.target.value }))}
                  placeholder={lx.fieldLoanTypePlaceholder}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-agreement" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldAgreementNo}
                </label>
                <input
                  id="loan-agreement"
                  type="text"
                  required
                  value={loanForm.agreement_no}
                  onChange={(e) => setLoanForm((f) => ({ ...f, agreement_no: e.target.value }))}
                  placeholder={lx.fieldAgreementPlaceholder}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="loan-plafond" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldPlafond}
                </label>
                <input
                  id="loan-plafond"
                  type="number"
                  min={1}
                  step={1000000}
                  required
                  value={loanForm.plafond}
                  onChange={(e) => setLoanForm((f) => ({ ...f, plafond: e.target.value }))}
                  placeholder="5000000000"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-outstanding" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldOutstanding}
                </label>
                <input
                  id="loan-outstanding"
                  type="number"
                  min={0}
                  step={100000}
                  required
                  disabled={loanForm.status === 'lunas'}
                  value={loanForm.status === 'lunas' ? '0' : loanForm.outstanding}
                  onChange={(e) => setLoanForm((f) => ({ ...f, outstanding: e.target.value }))}
                  placeholder="3500000000"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              <div>
                <label htmlFor="loan-rate" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldInterestRate}
                </label>
                <input
                  id="loan-rate"
                  type="number"
                  min={0}
                  max={100}
                  step={0.05}
                  required
                  value={loanForm.interest_rate}
                  onChange={(e) => setLoanForm((f) => ({ ...f, interest_rate: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-ratetype" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldRateType}
                </label>
                <select
                  id="loan-ratetype"
                  value={loanForm.rate_type}
                  onChange={(e) => setLoanForm((f) => ({ ...f, rate_type: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="Fixed">{lx.rateTypeFixed}</option>
                  <option value="Floating">{lx.rateTypeFloating}</option>
                  <option value="Fixed 3 Tahun, lalu Floating">{lx.rateTypeFixed3ThenFloat}</option>
                  <option value="Floating (Review Triwulan)">{lx.rateTypeFloatQuarterly}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
              <div>
                <label htmlFor="loan-tenor" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldTenor}
                </label>
                <input
                  id="loan-tenor"
                  type="number"
                  min={1}
                  max={600}
                  required
                  value={loanForm.tenor_months}
                  onChange={(e) => setLoanForm((f) => ({ ...f, tenor_months: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-paid" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.paidInstallmentsLabel}
                </label>
                <input
                  id="loan-paid"
                  type="number"
                  min={0}
                  max={600}
                  required
                  value={loanForm.paid_installments}
                  onChange={(e) =>
                    setLoanForm((f) => ({ ...f, paid_installments: e.target.value }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-start" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.startDateLabel}
                </label>
                <input
                  id="loan-start"
                  type="date"
                  required
                  value={loanForm.start_date}
                  onChange={(e) => setLoanForm((f) => ({ ...f, start_date: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-maturity" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldMaturity}
                </label>
                <input
                  id="loan-maturity"
                  type="date"
                  required
                  value={loanForm.maturity_date}
                  onChange={(e) => setLoanForm((f) => ({ ...f, maturity_date: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="loan-status" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.fieldStatus}
                </label>
                <select
                  id="loan-status"
                  value={loanForm.status}
                  onChange={(e) => setLoanForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="aktif">{t.domain.loanStatuses.aktif}</option>
                  <option value="lunas">{lx.statusSettledZero}</option>
                  <option value="nonaktif">{t.domain.loanStatuses.nonaktif}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="loan-debt-code" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.debtCoaCodeLabel}
                </label>
                <input
                  id="loan-debt-code"
                  type="text"
                  value={loanForm.account_debt_code}
                  onChange={(e) =>
                    setLoanForm((f) => ({ ...f, account_debt_code: e.target.value }))
                  }
                  placeholder="2-2004"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="loan-debt-name" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.debtCoaAccountLabel}
                </label>
                <input
                  id="loan-debt-name"
                  type="text"
                  value={loanForm.account_debt_name}
                  onChange={(e) =>
                    setLoanForm((f) => ({ ...f, account_debt_name: e.target.value }))
                  }
                  placeholder={lx.debtCoaNamePlaceholder}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeLoanForm}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={savingLoan}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {savingLoan
                  ? t.loanLedger.savingAndSyncing
                  : editingLoanId
                    ? t.loanLedger.saveChangesBtn
                    : t.loanLedger.saveFacilityBtn}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 4 KPI Strip: Live Internal Loan Ledger vs RancangRAB */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
          <div className="truncate text-xs font-medium text-slate-500" title={t.loanLedger.kpiTotalPlafond}>
            {t.loanLedger.kpiTotalPlafond}
          </div>
          <div
            title={formatIDR(totalPlafond, language)}
            className="mt-2 truncate font-mono text-2xl font-semibold text-slate-900 tabular-nums whitespace-nowrap"
          >
            {formatCompactIDR(totalPlafond, language)}
          </div>
          <div className="mt-2 truncate font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap" title={formatIDR(totalPlafond, language)}>
            {formatIDR(totalPlafond, language)}
          </div>
        </div>

        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
          <div className="truncate text-xs font-medium text-slate-500" title={t.loanLedger.kpiOutstanding}>
            {t.loanLedger.kpiOutstanding}
          </div>
          <div
            title={formatIDR(totalOutstanding, language)}
            className="mt-2 truncate font-mono text-2xl font-semibold text-blue-700 tabular-nums whitespace-nowrap"
          >
            {formatCompactIDR(totalOutstanding, language)}
          </div>
          <div className="mt-2 truncate font-mono text-xs text-emerald-700 tabular-nums whitespace-nowrap">
            {t.loanLedger.kpiRemainingPlafond} {formatCompactIDR(availablePlafond, language)}
          </div>
        </div>

        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
          <div className="truncate text-xs font-medium text-slate-500" title={t.loanLedger.kpiSyncedCash}>
            {t.loanLedger.kpiSyncedCash}
          </div>
          <div
            title={formatIDR(saldoKas, language)}
            className="mt-2 truncate font-mono text-2xl font-semibold text-emerald-700 tabular-nums whitespace-nowrap"
          >
            {formatCompactIDR(saldoKas, language)}
          </div>
          <div className="mt-2 truncate font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {t.loanLedger.kpiEstAnnualInterest}{' '}
            {formatCompactIDR(dashboard?.beban_bunga_ytd || 0, language)}
          </div>
        </div>

        <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-5">
          <div className="truncate text-xs font-medium text-slate-500" title={t.loanLedger.kpiFundingCoverage}>
            {t.loanLedger.kpiFundingCoverage}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums whitespace-nowrap">
            {`${coverageRatio.toFixed(1)}%`}
          </div>
          <div className="mt-2 truncate font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
            {t.loanLedger.kpiTotalRabCount(projects.length)}{' '}
            {formatCompactIDR(portfolioTotals.grandBudget, language)}
          </div>
        </div>
      </div>

      {/* Bank Facilities CRUD Table + Internal Journal Push */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        {/* Fasilitas Kredit Bank Aktif (Full CRUD Table) */}
        <CollapsibleSection
          className="xl:col-span-7"
          title={t.loanLedger.facilitiesSectionTitle}
          subtitle={t.loanLedger.facilitiesSectionSub}
          icon={<Landmark className="h-4 w-4 text-blue-700" />}
          defaultOpen={true}
          collapseInCompact={true}
          summaryText={`${approvedLoans.length} ${t.common.active} · ${t.loanLedger.colPlafond} ${formatCompactIDR(totalPlafond, language)} · ${t.loanLedger.colOutstanding} ${formatCompactIDR(totalOutstanding, language)}`}
          headerExtra={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 text-[11px]">
                {[
                  { id: 'all' as const, label: `${t.common.all} (${loans.length})` },
                  { id: 'aktif' as const, label: t.common.active },
                  { id: 'lunas' as const, label: t.common.settled },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLoanStatusTab(tab.id)}
                    className={`rounded px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                      loanStatusTab === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {isAdmin && !loanFormOpen && (
                <button
                  type="button"
                  onClick={openCreateLoanForm}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t.common.addNew}
                </button>
              )}
            </div>
          }
          bodyClassName="p-0"
        >
          <div className="max-h-[340px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[230px] py-2.5 pl-4 pr-3">{t.loanLedger.colBankAndContract}</th>
                  <th className="min-w-[105px] px-3 py-2.5 text-right whitespace-nowrap">{t.loanLedger.colPlafond}</th>
                  <th className="min-w-[115px] px-3 py-2.5 text-right whitespace-nowrap">{t.loanLedger.colOutstanding}</th>
                  <th className="min-w-[110px] px-3 py-2.5 text-right whitespace-nowrap">{t.loanLedger.colInterest}</th>
                  {isAdmin && <th className="min-w-[125px] py-2.5 pl-3 pr-4 text-right whitespace-nowrap">{t.loanLedger.colAction}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLoans.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 5 : 4} className="px-3 py-6 text-center text-slate-500">
                      {loans.length === 0
                        ? t.loanLedger.emptyFacilities
                        : t.loanLedger.emptyFilterFacilities}
                    </td>
                  </tr>
                ) : (
                  filteredLoans.map((loan) => {
                    const isConfirming = confirmDeleteId === loan.id;
                    const effOutstanding = loan.status === 'lunas' ? 0 : loan.outstanding;
                    return (
                      <tr key={loan.id} className="hover:bg-slate-50/70">
                        <td className="max-w-xs px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-semibold text-slate-900" title={loan.bank_name}>
                              {loan.bank_name}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium capitalize ${
                                loan.status === 'lunas'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : loan.status === 'nonaktif'
                                    ? 'bg-slate-100 text-slate-600'
                                    : 'bg-blue-50 text-blue-700'
                              }`}
                            >
                              {t.domain.loanStatuses[loan.status as 'aktif' | 'lunas' | 'nonaktif'] ||
                                loan.status}
                            </span>
                            <DualControlStatusBadge status={loan.approvalStatus} />
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-600" title={loan.loan_type}>
                            {loan.loan_type}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {loan.agreement_no} · {loan.paid_installments}/{loan.tenor_months} ·
                            CoA {loan.account_debt_code}
                          </div>
                        </td>
                        <td
                          title={formatIDR(loan.plafond, language)}
                          className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-800"
                        >
                          {formatCompactIDR(loan.plafond, language)}
                        </td>
                        <td
                          title={formatIDR(effOutstanding, language)}
                          className="px-3 py-2.5 text-right font-mono font-semibold text-blue-700 tabular-nums whitespace-nowrap"
                        >
                          {formatCompactIDR(effOutstanding, language)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div>{loan.interest_rate.toFixed(2)}%</div>
                          <div className="text-[10px] text-slate-400">
                            {translateRateType(loan.rate_type)}
                          </div>
                        </td>
                        {isAdmin && (
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingLoanId === loan.id}
                                  onClick={() => void handleConfirmDeleteLoan(loan)}
                                  className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700 disabled:opacity-60"
                                >
                                  {deletingLoanId === loan.id
                                    ? t.common.deleting
                                    : t.common.confirmDelete}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                                >
                                  {t.common.cancel}
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditLoanForm(loan)}
                                  title={t.common.edit}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Pencil className="h-3 w-3" />
                                  {t.common.edit}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(loan.id)}
                                  title={t.common.delete}
                                  className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  {t.common.delete}
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
              {loans.length > 0 && (
                <tfoot className="sticky bottom-0 z-10 bg-slate-50">
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td className="px-3 py-2.5 text-slate-800">
                      {t.loanLedger.totalActiveSummary(approvedLoans.length, loans.length)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-900">
                      {formatIDR(totalPlafond, language)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-blue-800">
                      {formatIDR(totalOutstanding, language)}
                    </td>
                    <td
                      colSpan={isAdmin ? 2 : 1}
                      className="px-3 py-2.5 text-right font-mono text-[11px] text-emerald-700 tabular-nums whitespace-nowrap"
                    >
                      {t.loanLedger.remainingShort} {formatCompactIDR(availablePlafond, language)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CollapsibleSection>

        {/* Internal Journal Form (RancangRAB -> Internal Ledger) */}
        <CollapsibleSection
          className="xl:col-span-5"
          title={t.loanLedger.journalSectionTitle}
          subtitle={t.loanLedger.journalSectionSub}
          icon={<Send className="h-4 w-4 text-blue-700" />}
          defaultOpen={false}
          collapseInCompact={true}
          expandSignal={journalExpandSignal}
          summaryText={
            selectedPushSummary
              ? `${selectedPushSummary.project.code} · ${formatCompactIDR(resolvedAmount, language)}`
              : t.loanLedger.readyForJournal
          }
          bodyClassName="p-5"
        >
          <form onSubmit={handleSubmitPush} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="push-proj" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.sourceProjectLabel}
                </label>
                <select
                  id="push-proj"
                  value={pushProjectId}
                  onChange={(e) => setPushProjectId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="push-source" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {lx.sourceAmountLabel}
                </label>
                <select
                  id="push-source"
                  value={sourceMode}
                  onChange={(e) => setSourceMode(e.target.value as NominalSourceMode)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="credited">
                    {lx.optCreditedProof(formatCompactIDR(selectedProjectCredited, language))}
                  </option>
                  <option value="actual">
                    {lx.optActualCost(
                      selectedPushSummary
                        ? formatCompactIDR(selectedPushSummary.totalActualCost, language)
                        : formatCompactIDR(0, language),
                    )}
                  </option>
                  <option value="budget">
                    {lx.optRabBudget(
                      selectedPushSummary
                        ? formatCompactIDR(selectedPushSummary.grandTotalBudget, language)
                        : formatCompactIDR(0, language),
                    )}
                  </option>
                  <option value="manual">{lx.optManualNominal}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="push-amount" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.journalNominalLabel}
                </label>
                {sourceMode === 'manual' ? (
                  <input
                    id="push-amount"
                    type="number"
                    min={1}
                    step={100000}
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder={lx.manualNominalPlaceholder}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                ) : (
                  <div
                    id="push-amount"
                    className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap"
                  >
                    {formatIDR(resolvedAmount, language)}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="push-date" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.journalDateLabel}
                </label>
                <input
                  id="push-date"
                  type="date"
                  value={journalDate}
                  onChange={(e) => setJournalDate(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="push-debit" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.debitCoaLabel}
                </label>
                <select
                  id="push-debit"
                  value={debitCode}
                  onChange={(e) => setDebitCode(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {accounts.length > 0 ? (
                    accounts.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} — {a.name}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="1-1003">1-1003 — Bank Mandiri - Giro Escrow</option>
                      <option value="1-1002">1-1002 — Bank BCA - Operasional</option>
                      <option value="5-1001">5-1001 — HPP</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="push-credit" className="mb-1.5 block text-xs font-medium text-slate-700">
                  {ll.creditCoaLabel}
                </label>
                <select
                  id="push-credit"
                  value={creditCode}
                  onChange={(e) => setCreditCode(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {accounts.length > 0 ? (
                    accounts.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} — {a.name}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="4-1001">4-1001 — Pendapatan Proyek</option>
                      <option value="1-1002">1-1002 — Bank BCA - Operasional</option>
                      <option value="2-1001">2-1001 — Hutang Usaha</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="push-desc" className="mb-1.5 block text-xs font-medium text-slate-700">
                {lx.journalDescLabel}
              </label>
              <input
                id="push-desc"
                type="text"
                value={journalDesc}
                onChange={(e) => setJournalDesc(e.target.value)}
                placeholder={
                  selectedPushSummary
                    ? lx.rabSyncDesc(selectedPushSummary.project.code, selectedPushSummary.project.name)
                    : lx.journalDescPlaceholder
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={asDraft}
                  onChange={(e) => setAsDraft(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                {lx.saveAsDraftCheckbox}
              </label>

              <button
                type="submit"
                disabled={pushing || !canPushJournal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {pushing
                  ? lx.postingBtn
                  : canPushJournal
                    ? lx.postJournalBtn
                    : lx.adminOnlyJournalLabel}
              </button>
            </div>
          </form>
        </CollapsibleSection>
      </div>

      {/* Two-Way Reconciliation: RancangRAB Projects <-> Internal Loan Ledger */}
      <CollapsibleSection
        title={lx.reconSectionTitle}
        subtitle={lx.reconSectionSub}
        defaultOpen={false}
        collapseInCompact={true}
        summaryText={lx.reconSummary(
          portfolioSummaries.length,
          formatCompactIDR(totalAvailableLiquidity, language),
        )}
        bodyClassName="p-0"
      >
        <div className="max-h-[340px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[840px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[220px] py-3 pl-5 pr-3">{lx.colRabProject}</th>
                <th className="min-w-[135px] px-3 py-3 text-right whitespace-nowrap">{lx.colRabBudgetVat}</th>
                <th className="min-w-[135px] px-3 py-3 text-right whitespace-nowrap">{lx.colActualCostAc}</th>
                <th className="min-w-[135px] px-3 py-3 text-right whitespace-nowrap">{lx.colCreditedProof}</th>
                <th className="min-w-[95px] px-3 py-3 text-right whitespace-nowrap">{lx.colLiquidityShare}</th>
                <th className="min-w-[130px] py-3 pl-3 pr-5 text-right whitespace-nowrap">{lx.colRecordJournal}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {portfolioSummaries.map((ps) => {
                const credited = (ps.project.documents || [])
                  .filter((d) => d.category === 'bukti_pengkreditan')
                  .reduce(
                    (acc, d) => acc + (typeof d.creditAmount === 'number' ? d.creditAmount : 0),
                    0,
                  );
                const sharePct =
                  totalAvailableLiquidity > 0
                    ? (ps.grandTotalBudget / totalAvailableLiquidity) * 100
                    : 0;
                const isActiveRow = ps.project.id === activeProjectId;

                return (
                  <tr
                    key={ps.project.id}
                    className={isActiveRow ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'}
                  >
                    <td className="max-w-xs py-3 pl-5 pr-3">
                      <div className="line-clamp-2 font-semibold leading-relaxed text-slate-900" title={ps.project.name}>
                        {ps.project.name}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {ps.project.code} ·{' '}
                        {t.domain.projectStatuses[ps.project.status] || ps.project.status}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(ps.grandTotalBudget, language)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(ps.totalActualCost, language)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatIDR(credited, language)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                      {`${sharePct.toFixed(1)}%`}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectProjectForPush(
                            ps.project.id,
                            credited > 0 ? 'credited' : 'actual',
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 hover:bg-blue-100"
                      >
                        <ArrowUpRight className="h-3 w-3" />
                        {lx.prepareJournalBtn}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Sync History + Recent Internal Journals + CoA (Combined Tabbed Collapsible Panel) */}
      <CollapsibleSection
        title={ll.bottomSectionTitle}
        subtitle={ll.bottomSectionSub}
        defaultOpen={false}
        collapseInCompact={true}
        summaryText={ll.bottomSummary(
          dashboard?.recent_journals?.length || 0,
          accounts.length,
          syncHistory.length,
        )}
        headerExtra={
          <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setLedgerActivityTab('journals')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                ledgerActivityTab === 'journals'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.loanLedger.tabJournals} ({dashboard?.recent_journals?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setLedgerActivityTab('coa')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                ledgerActivityTab === 'coa'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.loanLedger.tabCoa} ({accounts.length})
            </button>
            <button
              type="button"
              onClick={() => setLedgerActivityTab('history')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                ledgerActivityTab === 'history'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.loanLedger.tabHistory} ({syncHistory.length})
            </button>
          </div>
        }
        bodyClassName="p-0"
      >
        {ledgerActivityTab === 'journals' ? (
          <div className="max-h-[300px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[155px] px-4 py-2.5 whitespace-nowrap">{ll.colVoucherDate}</th>
                  <th className="min-w-[260px] px-4 py-2.5">{ll.colJournalNote}</th>
                  <th className="min-w-[135px] px-4 py-2.5 text-right whitespace-nowrap">{ll.colJournalNominal}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!dashboard?.recent_journals?.length ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                      {lx.emptyJournals}
                    </td>
                  </tr>
                ) : (
                  dashboard.recent_journals.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 whitespace-nowrap font-mono text-[11px]">
                        <div className="font-semibold text-slate-900">{j.voucher_no}</div>
                        <div className="text-slate-500">
                          {j.date} · {j.status}
                        </div>
                      </td>
                      <td className="max-w-md px-4 py-2.5 text-slate-700">
                        <div className="line-clamp-2 leading-relaxed" title={j.description}>
                          {j.description}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(j.total, language)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : ledgerActivityTab === 'coa' ? (
          <div className="max-h-[300px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[96px] px-4 py-2.5 whitespace-nowrap">{ll.colCoaCode}</th>
                  <th className="min-w-[200px] px-4 py-2.5">{ll.colCoaName}</th>
                  <th className="min-w-[200px] px-4 py-2.5 whitespace-nowrap">{lx.colCoaTypeGroup}</th>
                  <th className="min-w-[140px] px-4 py-2.5 text-right whitespace-nowrap">{ll.colCoaBalance}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                      {lx.emptyCoa}
                    </td>
                  </tr>
                ) : (
                  accounts.map((acc) => (
                    <tr key={acc.id || acc.code} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {acc.code}
                      </td>
                      <td className="max-w-xs px-4 py-2.5 text-slate-800">
                        <div className="line-clamp-2 leading-relaxed" title={acc.name}>
                          {acc.name}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700 mr-1.5">
                          {acc.type}
                        </span>
                        {acc.group} · {acc.normal_side}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {formatIDR(acc.balance, language)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="max-h-[300px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[500px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="min-w-[180px] px-4 py-2.5 whitespace-nowrap">{lx.colTimeType}</th>
                  <th className="min-w-[300px] px-4 py-2.5">{ll.colSyncSummary}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {syncHistory.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="px-4 py-6 text-center text-slate-500">
                      {lx.emptyHistory}
                    </td>
                  </tr>
                ) : (
                  syncHistory.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            item.direction === 'push' ? 'text-blue-700' : 'text-emerald-700'
                          }`}
                        >
                          {item.direction === 'push'
                            ? lx.syncTypeMutation
                            : lx.syncTypeReconcile}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {new Date(item.timestamp).toLocaleTimeString(intlLocale)} · @{item.username}
                        </div>
                      </td>
                      <td className="max-w-md px-4 py-2.5 text-slate-700">
                        <div className="line-clamp-2 leading-relaxed" title={item.summary}>
                          {item.summary}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
});
