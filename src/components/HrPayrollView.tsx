import {
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  Eye,
  FileCode2,
  FileImage,
  FileText,
  FolderKanban,
  Layers,
  Lock,
  Network,
  Paperclip,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  type HrEmployeePayload,
  type HrPayrollRunPayload,
  useFinancialEcosystem,
} from '../context/FinancialEcosystemContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { useUiDensity } from '../context/UiDensityContext.tsx';
import type {
  AuthUser,
  EmploymentStatus,
  HrEmployee,
  HrPayrollItem,
  HrPayrollRun,
  OrgHierarchyLevel,
  RabProject,
} from '../types/rab.ts';
import { formatCompactIDR, formatIDR } from '../utils/calculations.ts';
import {
  calculateEmployeeTenure,
  computePayrollRunTotals,
  computeSalaryTotals,
  roundIdrInt,
} from '../utils/hr.ts';
import {
  canAccessView,
  getRolePermissions,
} from '../utils/rbac.ts';
import { NavigationControlBar } from './NavigationControlBar.tsx';

interface HrPayrollViewProps {
  currentUser: AuthUser;
  projects: RabProject[];
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

type HrTab = 'directory' | 'orgAllocation' | 'payrollCoa';
type PreviewKind = 'image' | 'pdf' | 'text' | 'unsupported';

const MAX_CV_BYTES = 10 * 1024 * 1024;
const EMPLOYMENT_STATUS_ORDER: EmploymentStatus[] = ['tetap', 'pkwt', 'probation', 'freelance'];
const ORG_LEVEL_ORDER: OrgHierarchyLevel[] = [
  'direksi',
  'kepala_divisi',
  'manajer',
  'koordinator_supervisor',
  'spesialis_engineer',
  'staf_pelaksana',
  'tenaga_ahli_lepas',
];

function detectPreviewKind(mimeType: string, fileName: string): PreviewKind {
  const mime = (mimeType || '').toLowerCase();
  const ext = (fileName || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(ext)) return 'image';
  if (mime === 'application/pdf' || ext.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('text/') || /\.(txt|csv)$/i.test(ext)) return 'text';
  return 'unsupported';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] || '' : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error || new Error('File read failed'));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusBadgeClass(status: EmploymentStatus): string {
  if (status === 'tetap') return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  if (status === 'pkwt') return 'border-blue-200 bg-blue-50 text-blue-800';
  if (status === 'probation') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-indigo-200 bg-indigo-50 text-indigo-800';
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function currentMonthYm(): string {
  return new Date().toISOString().slice(0, 7);
}

interface EmployeeFormState {
  employeeCode: string;
  fullName: string;
  nik: string;
  position: string;
  department: string;
  employmentStatus: EmploymentStatus;
  joinDate: string;
  contractEndDate: string;
  email: string;
  phone: string;
  assignedProjectIds: string[];
  isActive: boolean;
  orgUnit: string;
  orgLevel: OrgHierarchyLevel;
  reportsTo: string;
  jobSummary: string;
  responsibilitiesText: string;
  kpisText: string;
  baseSalary: string;
  projectAllowance: string;
  bpjsKesehatan: string;
  bpjsKetenagakerjaan: string;
  pph21: string;
  otherDeduction: string;
  bankName: string;
  bankAccount: string;
  npwp: string;
  cvUpload: { fileName: string; mimeType: string; base64Content: string } | null;
}

function createEmptyEmployeeForm(nextCode: string): EmployeeFormState {
  return {
    employeeCode: nextCode || '',
    fullName: '',
    nik: '',
    position: '',
    department: '',
    employmentStatus: 'pkwt',
    joinDate: todayYmd(),
    contractEndDate: '',
    email: '',
    phone: '',
    assignedProjectIds: [],
    isActive: true,
    orgUnit: '',
    orgLevel: 'spesialis_engineer',
    reportsTo: '',
    jobSummary: '',
    responsibilitiesText: '',
    kpisText: '',
    baseSalary: '0',
    projectAllowance: '0',
    bpjsKesehatan: '0',
    bpjsKetenagakerjaan: '0',
    pph21: '0',
    otherDeduction: '0',
    bankName: '',
    bankAccount: '',
    npwp: '',
    cvUpload: null,
  };
}

function employeeToFormState(emp: HrEmployee): EmployeeFormState {
  return {
    employeeCode: emp.employeeCode,
    fullName: emp.fullName,
    nik: emp.nik,
    position: emp.position,
    department: emp.department,
    employmentStatus: emp.employmentStatus,
    joinDate: emp.joinDate,
    contractEndDate: emp.contractEndDate || '',
    email: emp.email || '',
    phone: emp.phone || '',
    assignedProjectIds: [...(emp.assignedProjectIds || [])],
    isActive: emp.isActive,
    orgUnit: emp.jobDescription.orgUnit,
    orgLevel: emp.jobDescription.level,
    reportsTo: emp.jobDescription.reportsTo,
    jobSummary: emp.jobDescription.summary,
    responsibilitiesText: (emp.jobDescription.responsibilities || []).join('\n'),
    kpisText: (emp.jobDescription.kpis || []).join('\n'),
    baseSalary: String(emp.salary?.baseSalary ?? 0),
    projectAllowance: String(emp.salary?.projectAllowance ?? 0),
    bpjsKesehatan: String(emp.salary?.deductions?.bpjsKesehatan ?? 0),
    bpjsKetenagakerjaan: String(emp.salary?.deductions?.bpjsKetenagakerjaan ?? 0),
    pph21: String(emp.salary?.deductions?.pph21 ?? 0),
    otherDeduction: String(emp.salary?.deductions?.otherDeduction ?? 0),
    bankName: emp.salary?.bankName || '',
    bankAccount: emp.salary?.bankAccount || '',
    npwp: emp.salary?.npwp || '',
    cvUpload: null,
  };
}

function employeeToPayrollItem(emp: HrEmployee): HrPayrollItem {
  const sal = computeSalaryTotals({
    baseSalary: emp.salary?.baseSalary ?? 0,
    projectAllowance: emp.salary?.projectAllowance ?? 0,
    deductions: emp.salary?.deductions ?? {},
  });
  return {
    employeeId: emp.id,
    employeeCode: emp.employeeCode,
    fullName: emp.fullName,
    position: emp.position,
    department: emp.department,
    employmentStatus: emp.employmentStatus,
    primaryProjectId: emp.assignedProjectIds?.[0] || undefined,
    baseSalary: sal.baseSalary,
    projectAllowance: sal.projectAllowance,
    deductions: sal.deductions,
    totalDeductions: sal.totalDeductions,
    grossPay: sal.grossPay,
    netPay: sal.netPay,
  };
}

export const HrPayrollView = memo(function HrPayrollView({
  currentUser,
  projects,
  apiFetch,
}: HrPayrollViewProps) {
  const { t, language, intlLocale } = useLanguage();
  const { fieldMode } = useUiDensity();
  const nav = useOptionalNavigation();
  const eco = useFinancialEcosystem()!;

  const rolePerms = getRolePermissions(currentUser.role);
  const canManage = Boolean(eco.hrCanManage && rolePerms.canManageHrAndPayroll);
  const canSeeSalary = Boolean(eco.hrCanViewSalary && rolePerms.canViewPrivateSalary);
  const canOpenRab = canAccessView(currentUser.role, 'rab');
  const canOpenCoaJournal = canAccessView(currentUser.role, 'fin_coa_journal');

  const [activeTab, setActiveTab] = useState<HrTab>('directory');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EmploymentStatus>('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [activeOnly, setActiveOnly] = useState<boolean>(true);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [confirmDeleteEmpId, setConfirmDeleteEmpId] = useState<string | null>(null);

  // Employee Detail Modal + CV Preview
  const [detailEmployeeId, setDetailEmployeeId] = useState<string | null>(null);
  const [uploadingDetailCv, setUploadingDetailCv] = useState(false);
  const [deletingDetailCv, setDeletingDetailCv] = useState(false);
  const [cvPreview, setCvPreview] = useState<{
    fileName: string;
    mimeType: string;
    kind: PreviewKind;
    blobUrl?: string;
    textContent?: string;
    loading: boolean;
    error?: string;
  } | null>(null);

  // Employee Create / Edit Modal
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
  const [empForm, setEmpForm] = useState<EmployeeFormState>(() =>
    createEmptyEmployeeForm(eco.hrNextEmployeeCode),
  );
  const [savingEmp, setSavingEmp] = useState(false);

  // Payroll Editor State (Admin & HR only)
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [creatingPayrollRun, setCreatingPayrollRun] = useState(false);
  const [runPeriodMonth, setRunPeriodMonth] = useState<string>(currentMonthYm());
  const [runPeriodLabel, setRunPeriodLabel] = useState<string>('');
  const [runPayDate, setRunPayDate] = useState<string>(todayYmd());
  const [runNotes, setRunNotes] = useState<string>('');
  const [runItems, setRunItems] = useState<HrPayrollItem[]>([]);
  const [savingPayroll, setSavingPayroll] = useState(false);
  const [postingCoa, setPostingCoa] = useState(false);
  const [confirmDeleteRunId, setConfirmDeleteRunId] = useState<string | null>(null);

  // Ensure restricted roles never land on payrollCoa tab
  useEffect(() => {
    if (!canSeeSalary && activeTab === 'payrollCoa') {
      setActiveTab('directory');
    }
  }, [canSeeSalary, activeTab]);

  // Sync deep-linked navigation detail (e.g. from Global Search)
  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'hr_employee') {
      const match = eco.hrEmployees.find((e) => e.id === detail.id);
      if (match) {
        setDetailEmployeeId(match.id);
      }
    }
  }, [nav?.location.detail, eco.hrEmployees]);

  // Revoke CV blob URLs on change / unmount
  useEffect(() => {
    return () => {
      if (cvPreview?.blobUrl) {
        URL.revokeObjectURL(cvPreview.blobUrl);
      }
    };
  }, [cvPreview]);

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const employees = eco.hrEmployees;
  const payrollRuns = canSeeSalary ? eco.hrPayrollRuns : [];

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const emp of employees) {
      if (emp.department) set.add(emp.department);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      if (activeOnly && !emp.isActive) return false;
      if (statusFilter !== 'all' && emp.employmentStatus !== statusFilter) return false;
      if (departmentFilter !== 'all' && emp.department !== departmentFilter) return false;
      if (projectFilter !== 'all' && !emp.assignedProjectIds.includes(projectFilter)) return false;
      if (!q) return true;
      return (
        emp.employeeCode.toLowerCase().includes(q) ||
        emp.fullName.toLowerCase().includes(q) ||
        emp.nik.toLowerCase().includes(q) ||
        emp.position.toLowerCase().includes(q) ||
        emp.department.toLowerCase().includes(q) ||
        emp.jobDescription.orgUnit.toLowerCase().includes(q)
      );
    });
  }, [employees, activeOnly, statusFilter, departmentFilter, projectFilter, searchQuery]);

  const kpis = useMemo(() => {
    const active = employees.filter((e) => e.isActive);
    const tetap = active.filter((e) => e.employmentStatus === 'tetap').length;
    const pkwt = active.filter((e) => e.employmentStatus === 'pkwt').length;
    const probation = active.filter((e) => e.employmentStatus === 'probation').length;
    const freelance = active.filter((e) => e.employmentStatus === 'freelance').length;
    const allocatedCount = active.filter((e) => e.assignedProjectIds.length > 0).length;
    const latestRun = payrollRuns[0] || null;
    return {
      total: employees.length,
      activeCount: active.length,
      tetap,
      pkwt,
      probation,
      freelance,
      allocatedCount,
      latestRun,
    };
  }, [employees, payrollRuns]);

  const detailEmployee = useMemo(
    () => (detailEmployeeId ? employees.find((e) => e.id === detailEmployeeId) || null : null),
    [detailEmployeeId, employees],
  );

  // Sync selected payroll run into editable draft fields
  const selectedRun: HrPayrollRun | null = useMemo(() => {
    if (!canSeeSalary || payrollRuns.length === 0) return null;
    return payrollRuns.find((r) => r.id === selectedRunId) || payrollRuns[0];
  }, [canSeeSalary, payrollRuns, selectedRunId]);

  useEffect(() => {
    if (!canSeeSalary || creatingPayrollRun) return;
    if (!selectedRun) {
      setRunItems([]);
      return;
    }
    setSelectedRunId(selectedRun.id);
    setRunPeriodMonth(selectedRun.periodKey);
    setRunPeriodLabel(selectedRun.periodLabel);
    setRunPayDate(selectedRun.payDate);
    setRunNotes(selectedRun.notes || '');
    setRunItems(
      selectedRun.items.map((item) => ({
        ...item,
        deductions: { ...item.deductions },
      })),
    );
  }, [canSeeSalary, creatingPayrollRun, selectedRun]);

  const formatTenureText = useCallback(
    (joinDate: string): string => {
      const tenure = calculateEmployeeTenure(joinDate);
      if (tenure.isFutureJoin || tenure.totalMonths === 0) {
        return t.hr.tenure.lessThanMonth;
      }
      if (tenure.years === 0) {
        return t.hr.tenure.monthsOnly(tenure.months);
      }
      return t.hr.tenure.yearsMonths(tenure.years, tenure.months);
    },
    [t.hr.tenure],
  );

  const openDetailModal = useCallback(
    (emp: HrEmployee) => {
      setDetailEmployeeId(emp.id);
      setCvPreview(null);
      nav?.openDetail({ kind: 'hr_employee', id: emp.id, label: emp.fullName });
    },
    [nav],
  );

  const closeDetailModal = useCallback(() => {
    setDetailEmployeeId(null);
    setCvPreview(null);
    if (nav?.location.detail?.kind === 'hr_employee') {
      nav.closeDetail();
    }
  }, [nav]);

  const openCreateEmployeeModal = () => {
    if (!canManage) return;
    setEditorMode('create');
    setEditingEmployeeId(null);
    setEmpForm(createEmptyEmployeeForm(eco.hrNextEmployeeCode));
  };

  const openEditEmployeeModal = (emp: HrEmployee) => {
    if (!canManage) return;
    setEditorMode('edit');
    setEditingEmployeeId(emp.id);
    setEmpForm(employeeToFormState(emp));
  };

  const handleEmpFormCvPick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_CV_BYTES) {
      setFeedback({ type: 'error', text: t.hr.messages.errFileSize });
      return;
    }
    try {
      const base64Content = await readFileAsBase64(file);
      setEmpForm((prev) => ({
        ...prev,
        cvUpload: {
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Content,
        },
      }));
    } catch {
      setFeedback({ type: 'error', text: t.hr.messages.errReadFile });
    }
  };

  const liveFormSalary = useMemo(
    () =>
      computeSalaryTotals({
        baseSalary: Number(empForm.baseSalary) || 0,
        projectAllowance: Number(empForm.projectAllowance) || 0,
        deductions: {
          bpjsKesehatan: Number(empForm.bpjsKesehatan) || 0,
          bpjsKetenagakerjaan: Number(empForm.bpjsKetenagakerjaan) || 0,
          pph21: Number(empForm.pph21) || 0,
          otherDeduction: Number(empForm.otherDeduction) || 0,
        },
      }),
    [empForm],
  );

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setFeedback(null);
    setSavingEmp(true);
    try {
      const payload: HrEmployeePayload = {
        employeeCode: empForm.employeeCode.trim() || undefined,
        fullName: empForm.fullName.trim(),
        nik: empForm.nik.trim(),
        position: empForm.position.trim(),
        department: empForm.department.trim(),
        employmentStatus: empForm.employmentStatus,
        joinDate: empForm.joinDate,
        contractEndDate: empForm.contractEndDate.trim() || undefined,
        email: empForm.email.trim() || undefined,
        phone: empForm.phone.trim() || undefined,
        assignedProjectIds: empForm.assignedProjectIds,
        isActive: empForm.isActive,
        jobDescription: {
          orgUnit: empForm.orgUnit.trim() || empForm.department.trim(),
          level: empForm.orgLevel,
          reportsTo: empForm.reportsTo.trim(),
          summary: empForm.jobSummary.trim(),
          responsibilities: empForm.responsibilitiesText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          kpis: empForm.kpisText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        },
        ...(canSeeSalary
          ? {
              salary: {
                ...computeSalaryTotals({
                  baseSalary: roundIdrInt(Number(empForm.baseSalary) || 0),
                  projectAllowance: roundIdrInt(Number(empForm.projectAllowance) || 0),
                  deductions: {
                    bpjsKesehatan: roundIdrInt(Number(empForm.bpjsKesehatan) || 0),
                    bpjsKetenagakerjaan: roundIdrInt(Number(empForm.bpjsKetenagakerjaan) || 0),
                    pph21: roundIdrInt(Number(empForm.pph21) || 0),
                    otherDeduction: roundIdrInt(Number(empForm.otherDeduction) || 0),
                  },
                }),
                bankName: empForm.bankName.trim() || undefined,
                bankAccount: empForm.bankAccount.trim() || undefined,
                npwp: empForm.npwp.trim() || undefined,
              },
            }
          : {}),
      };

      if (editorMode === 'create') {
        const created = await eco.createHrEmployee(payload);
        if (empForm.cvUpload) {
          await eco.uploadHrEmployeeCv(created.id, empForm.cvUpload);
        }
        setFeedback({ type: 'success', text: t.hr.messages.msgEmployeeCreated(created.employeeCode) });
      } else if (editorMode === 'edit' && editingEmployeeId) {
        const updated = await eco.updateHrEmployee(editingEmployeeId, payload);
        if (empForm.cvUpload) {
          await eco.uploadHrEmployeeCv(updated.id, empForm.cvUpload);
        }
        setFeedback({ type: 'success', text: t.hr.messages.msgEmployeeUpdated(updated.employeeCode) });
      }
      setEditorMode(null);
      setEditingEmployeeId(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errSaveEmployee,
      });
    } finally {
      setSavingEmp(false);
    }
  };

  const handleDeleteEmployee = async (emp: HrEmployee) => {
    if (!canManage) return;
    setFeedback(null);
    try {
      await eco.deleteHrEmployee(emp.id);
      setConfirmDeleteEmpId(null);
      if (detailEmployeeId === emp.id) {
        closeDetailModal();
      }
      setFeedback({ type: 'success', text: t.hr.messages.msgEmployeeDeleted(emp.fullName) });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errDeleteEmployee,
      });
    }
  };

  const handleDetailCvUpload = async (emp: HrEmployee, file: File | undefined) => {
    if (!canManage || !file) return;
    if (file.size > MAX_CV_BYTES) {
      setFeedback({ type: 'error', text: t.hr.messages.errFileSize });
      return;
    }
    setUploadingDetailCv(true);
    setFeedback(null);
    try {
      const base64Content = await readFileAsBase64(file);
      const result = await eco.uploadHrEmployeeCv(emp.id, {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Content,
      });
      setCvPreview(null);
      setFeedback({
        type: 'success',
        text: t.hr.messages.msgCvUploaded(result.cvAttachment.fileName),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errUploadCv,
      });
    } finally {
      setUploadingDetailCv(false);
    }
  };

  const handleDetailCvDelete = async (emp: HrEmployee) => {
    if (!canManage) return;
    setDeletingDetailCv(true);
    setFeedback(null);
    try {
      await eco.deleteHrEmployeeCv(emp.id);
      setCvPreview(null);
      setFeedback({ type: 'success', text: t.hr.messages.msgCvDeleted });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errDeleteCv,
      });
    } finally {
      setDeletingDetailCv(false);
    }
  };

  const handlePreviewCv = async (emp: HrEmployee) => {
    if (!emp.cvAttachment) return;
    const { fileName, mimeType } = emp.cvAttachment;
    const kind = detectPreviewKind(mimeType, fileName);
    setCvPreview({ fileName, mimeType, kind, loading: kind !== 'unsupported' });

    if (kind === 'unsupported') return;

    try {
      const res = await apiFetch(`/api/hr/employees/${emp.id}/cv/download?inline=1`);
      if (!res.ok) throw new Error(t.hr.messages.errLoadPreview);
      const blob = await res.blob();
      if (kind === 'text') {
        const textContent = await blob.text();
        setCvPreview({ fileName, mimeType, kind, textContent, loading: false });
      } else {
        const blobUrl = URL.createObjectURL(blob);
        setCvPreview({ fileName, mimeType, kind, blobUrl, loading: false });
      }
    } catch (err) {
      setCvPreview({
        fileName,
        mimeType,
        kind,
        loading: false,
        error: err instanceof Error ? err.message : t.hr.messages.errLoadPreview,
      });
    }
  };

  const handleDownloadCv = async (emp: HrEmployee) => {
    if (!emp.cvAttachment) return;
    try {
      const res = await apiFetch(`/api/hr/employees/${emp.id}/cv/download`);
      if (!res.ok) throw new Error(t.hr.messages.errLoadPreview);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = emp.cvAttachment.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errLoadPreview,
      });
    }
  };

  // Org Grouping & Project Allocation Matrix Data
  const employeesByOrgLevel = useMemo(() => {
    const map = new Map<OrgHierarchyLevel, HrEmployee[]>();
    for (const lvl of ORG_LEVEL_ORDER) map.set(lvl, []);
    for (const emp of employees) {
      if (!emp.isActive) continue;
      const list = map.get(emp.jobDescription.level) || [];
      list.push(emp);
      map.set(emp.jobDescription.level, list);
    }
    return ORG_LEVEL_ORDER.map((lvl) => ({
      level: lvl,
      label: t.hr.orgLevels[lvl],
      members: map.get(lvl) || [],
    })).filter((g) => g.members.length > 0);
  }, [employees, t.hr.orgLevels]);

  const projectAllocations = useMemo(() => {
    const activeEmps = employees.filter((e) => e.isActive);
    const assignedGroups = projects.map((proj) => ({
      project: proj,
      members: activeEmps.filter((e) => e.assignedProjectIds.includes(proj.id)),
    }));
    const unassigned = activeEmps.filter((e) => e.assignedProjectIds.length === 0);
    return { assignedGroups, unassigned };
  }, [employees, projects]);

  // Payroll Worksheet Calculations
  const isSelectedRunLocked = !creatingPayrollRun && selectedRun?.status === 'posted';

  const payrollRunComputedTotals = useMemo(
    () => computePayrollRunTotals(runItems),
    [runItems],
  );

  const handleStartNewPayrollRun = () => {
    if (!canManage || !canSeeSalary) return;
    const ym = currentMonthYm();
    const dt = new Date(`${ym}-01T00:00:00`);
    const label = dt.toLocaleDateString(intlLocale, { month: 'long', year: 'numeric' });
    setCreatingPayrollRun(true);
    setRunPeriodMonth(ym);
    setRunPeriodLabel(label);
    setRunPayDate(todayYmd());
    setRunNotes('');
    setRunItems(employees.filter((e) => e.isActive).map(employeeToPayrollItem));
  };

  const handlePrefillActiveEmployees = () => {
    if (!canManage || !canSeeSalary || isSelectedRunLocked) return;
    setRunItems(employees.filter((e) => e.isActive).map(employeeToPayrollItem));
  };

  const updatePayrollRowNumber = (
    employeeId: string,
    field:
      | 'baseSalary'
      | 'projectAllowance'
      | 'bpjsKesehatan'
      | 'bpjsKetenagakerjaan'
      | 'pph21'
      | 'otherDeduction',
    rawVal: string,
  ) => {
    if (isSelectedRunLocked) return;
    const val = roundIdrInt(Number(rawVal) || 0);
    setRunItems((prev) =>
      prev.map((row) => {
        if (row.employeeId !== employeeId) return row;
        const nextDed = { ...row.deductions };
        let nextBase = row.baseSalary;
        let nextAllow = row.projectAllowance;
        if (field === 'baseSalary') nextBase = val;
        else if (field === 'projectAllowance') nextAllow = val;
        else nextDed[field] = val;
        const computed = computeSalaryTotals({
          baseSalary: nextBase,
          projectAllowance: nextAllow,
          deductions: nextDed,
        });
        return {
          ...row,
          baseSalary: computed.baseSalary,
          projectAllowance: computed.projectAllowance,
          deductions: computed.deductions,
          totalDeductions: computed.totalDeductions,
          grossPay: computed.grossPay,
          netPay: computed.netPay,
        };
      }),
    );
  };

  const updatePayrollRowProject = (employeeId: string, primaryProjectId: string) => {
    if (isSelectedRunLocked) return;
    setRunItems((prev) =>
      prev.map((row) =>
        row.employeeId === employeeId
          ? { ...row, primaryProjectId: primaryProjectId || undefined }
          : row,
      ),
    );
  };

  const handleSavePayrollRun = async () => {
    if (!canManage || !canSeeSalary || isSelectedRunLocked) return;
    setFeedback(null);
    setSavingPayroll(true);
    try {
      const payload: HrPayrollRunPayload = {
        periodKey: runPeriodMonth,
        periodLabel: runPeriodLabel.trim() || runPeriodMonth,
        payDate: runPayDate,
        notes: runNotes.trim() || undefined,
        items: runItems.map((it) => ({
          ...it,
          deductions: { ...it.deductions },
        })),
      };
      if (creatingPayrollRun || !selectedRun) {
        const created = await eco.createHrPayrollRun(payload);
        setCreatingPayrollRun(false);
        setSelectedRunId(created.id);
        setFeedback({ type: 'success', text: t.hr.messages.msgPayrollSaved(created.payrollNo) });
      } else {
        const updated = await eco.updateHrPayrollRun(selectedRun.id, payload);
        setFeedback({ type: 'success', text: t.hr.messages.msgPayrollSaved(updated.payrollNo) });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errSavePayroll,
      });
    } finally {
      setSavingPayroll(false);
    }
  };

  const handleDeletePayrollRun = async (run: HrPayrollRun) => {
    if (!canManage || !canSeeSalary || run.status === 'posted') return;
    setFeedback(null);
    try {
      await eco.deleteHrPayrollRun(run.id);
      setConfirmDeleteRunId(null);
      setSelectedRunId('');
      setFeedback({ type: 'success', text: t.hr.messages.msgPayrollDeleted(run.payrollNo) });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errSavePayroll,
      });
    }
  };

  const handlePostPayrollToCoa = async () => {
    if (!canManage || !canSeeSalary || !selectedRun || selectedRun.status === 'posted') return;
    setFeedback(null);
    setPostingCoa(true);
    try {
      const res = await eco.postHrPayrollToCoa(
        selectedRun.id,
        currentUser.role === 'Administrator',
      );
      setFeedback({
        type: 'success',
        text: t.hr.messages.msgPayrollPostedCoa(res.journalEntry.journalNo),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : t.hr.messages.errPostCoa,
      });
    } finally {
      setPostingCoa(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-700">
              <Users className="h-4 w-4 shrink-0" />
              <span>{t.hr.eyebrow}</span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{t.hr.title}</h1>
            <p className="max-w-3xl text-xs leading-relaxed text-slate-600">{t.hr.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <NavigationControlBar
              onExtraRefresh={eco.loadHrPersonnel}
              externalRefreshing={eco.hrLoading}
            />
            {canManage && (
              <button
                type="button"
                onClick={openCreateEmployeeModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.hr.addEmployeeBtn}
              </button>
            )}
          </div>
        </div>

        {/* Privacy & Role Isolation Notice for Project Manager / Estimator */}
        {!canSeeSalary && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span className="leading-relaxed">{t.hr.restrictedBanner}</span>
          </div>
        )}
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'error' ? (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span className="break-words">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label={t.common.close}
            className="rounded p-1 hover:bg-black/5 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div
        className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${
          canSeeSalary ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
        }`}
      >
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span className="truncate">{t.hr.kpi.activeHeadcountTitle}</span>
            <Users className="h-4 w-4 shrink-0 text-indigo-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {kpis.activeCount}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500">
            {t.hr.kpi.activeHeadcountSub(kpis.total)}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span className="truncate">{t.hr.kpi.contractMixTitle}</span>
            <UserCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {kpis.tetap} / {kpis.pkwt}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500">
            {t.hr.kpi.contractMixSub(kpis.tetap, kpis.pkwt, kpis.probation, kpis.freelance)}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span className="truncate">{t.hr.kpi.projectAllocationTitle}</span>
            <FolderKanban className="h-4 w-4 shrink-0 text-blue-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {kpis.allocatedCount}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500">
            {t.hr.kpi.projectAllocationSub(projects.length)}
          </div>
        </div>

        {canSeeSalary && (
          <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span className="truncate">{t.hr.kpi.monthlyPayrollTitle}</span>
              <Wallet className="h-4 w-4 shrink-0 text-emerald-700" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {kpis.latestRun ? formatCompactIDR(kpis.latestRun.totalNetPay, language) : 'Rp 0'}
            </div>
            <div className="mt-1 truncate text-[11px] text-slate-500">
              {kpis.latestRun
                ? t.hr.kpi.monthlyPayrollSub(
                    kpis.latestRun.periodLabel,
                    kpis.latestRun.status === 'posted'
                      ? t.hr.payroll.postedBadge
                      : t.hr.payroll.draftBadge,
                  )
                : '—'}
            </div>
          </div>
        )}
      </div>

      {/* Tab Navigation */}
      <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'directory'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="h-3.5 w-3.5 shrink-0" />
          {t.hr.tabs.directory}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('orgAllocation')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'orgAllocation'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Network className="h-3.5 w-3.5 shrink-0" />
          {t.hr.tabs.orgAllocation}
        </button>

        {canSeeSalary && canManage && (
          <button
            type="button"
            onClick={() => setActiveTab('payrollCoa')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'payrollCoa'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wallet className="h-3.5 w-3.5 shrink-0" />
            {t.hr.tabs.payrollCoa}
          </button>
        )}
      </div>

      {/* TAB 1: DIRECTORY & CONTRACTS */}
      {activeTab === 'directory' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.hr.filters.searchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | EmploymentStatus)}
                aria-label={t.hr.filters.allStatuses}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">{t.hr.filters.allStatuses}</option>
                {EMPLOYMENT_STATUS_ORDER.map((st) => (
                  <option key={st} value={st}>
                    {t.hr.statuses[st]}
                  </option>
                ))}
              </select>

              <select
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                aria-label={t.hr.filters.allDepartments}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">{t.hr.filters.allDepartments}</option>
                {departments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>

              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                aria-label={t.hr.filters.allProjects}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">{t.hr.filters.allProjects}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-900">{t.hr.directoryTable.title}</span>
                <span className="mx-2 text-slate-300">·</span>
                <span>{t.hr.directoryTable.summary(filteredEmployees.length, employees.length)}</span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={activeOnly}
                  onChange={(e) => setActiveOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                <span>{activeOnly ? t.hr.filters.onlyActive : t.hr.filters.includeInactive}</span>
              </label>
            </div>
          </div>

          {/* Directory Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredEmployees.length === 0 ? (
              <div className="p-10 text-center">
                <Users className="mx-auto h-8 w-8 text-slate-300" />
                <div className="mt-2 text-sm font-semibold text-slate-900">
                  {t.hr.directoryTable.emptyTitle}
                </div>
                <p className="mt-1 text-xs text-slate-500">{t.hr.directoryTable.emptyDesc}</p>
              </div>
            ) : fieldMode ? (
              <div className="grid grid-cols-1 gap-3 p-3 sm:p-4 md:grid-cols-2">
                {filteredEmployees.map((emp) => {
                  const assignedProjects = emp.assignedProjectIds
                    .map((id) => projectById.get(id))
                    .filter((p): p is RabProject => Boolean(p));
                  const isDeletingConfirm = confirmDeleteEmpId === emp.id;

                  return (
                    <article
                      key={emp.id}
                      className="rounded-xl border border-slate-300 bg-white p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-blue-800">
                            {emp.employeeCode}
                          </span>
                          {!emp.isActive && (
                            <span className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {t.hr.activeStates.inactive}
                            </span>
                          )}
                        </div>
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-xs font-semibold ${statusBadgeClass(
                            emp.employmentStatus,
                          )}`}
                        >
                          {t.hr.statuses[emp.employmentStatus]}
                        </span>
                      </div>

                      <div>
                        <button
                          type="button"
                          onClick={() => openDetailModal(emp)}
                          className="text-left text-base font-bold leading-snug text-slate-950 hover:text-blue-700 hover:underline break-words"
                        >
                          {emp.fullName}
                        </button>
                        <div className="mt-0.5 text-sm font-semibold text-slate-800">
                          {emp.position} · <span className="font-medium text-slate-600">{emp.department}</span>
                        </div>
                        <div className="mt-1 text-xs font-medium text-slate-600">
                          {formatTenureText(emp.joinDate)}
                        </div>
                      </div>

                      {assignedProjects.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {assignedProjects.map((proj) =>
                            canOpenRab ? (
                              <button
                                key={proj.id}
                                type="button"
                                onClick={() =>
                                  nav?.navigate({
                                    view: 'rab',
                                    projectId: proj.id,
                                    detail: null,
                                  })
                                }
                                title={proj.name}
                                className="min-h-[36px] rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1 font-mono text-xs font-bold text-blue-900 hover:bg-blue-100 whitespace-nowrap"
                              >
                                {proj.code}
                              </button>
                            ) : (
                              <span
                                key={proj.id}
                                title={proj.name}
                                className="rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-800 whitespace-nowrap"
                              >
                                {proj.code}
                              </span>
                            ),
                          )}
                        </div>
                      )}

                      {canSeeSalary && (
                        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                          <span className="font-semibold text-slate-600">
                            {t.hr.directoryTable.colNetSalary}
                          </span>
                          <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                            {formatIDR(emp.salary?.netPay ?? 0, language)}
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                        <button
                          type="button"
                          onClick={() => openDetailModal(emp)}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Eye className="h-4 w-4 shrink-0" />
                          {t.hr.directoryTable.viewDetailBtn}
                        </button>

                        {emp.cvAttachment && (
                          <button
                            type="button"
                            onClick={() => {
                              openDetailModal(emp);
                              void handlePreviewCv(emp);
                            }}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                          >
                            <Paperclip className="h-4 w-4 shrink-0" />
                            {t.hr.directoryTable.cvReady}
                          </button>
                        )}

                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditEmployeeModal(emp)}
                              title={t.hr.directoryTable.editBtn}
                              aria-label={`${t.hr.directoryTable.editBtn} ${emp.fullName}`}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 hover:bg-slate-50"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>

                            {isDeletingConfirm ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteEmployee(emp)}
                                className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-800 whitespace-nowrap"
                              >
                                {t.hr.directoryTable.confirmDeleteBtn}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteEmpId(emp.id)}
                                title={t.hr.directoryTable.deleteBtn}
                                aria-label={`${t.hr.directoryTable.deleteBtn} ${emp.fullName}`}
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-rose-800 hover:bg-rose-100"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto scroll-thin">
                <table className="w-full min-w-[980px] border-collapse text-left text-xs text-slate-700">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3 whitespace-nowrap">{t.hr.directoryTable.colCodeName}</th>
                      <th className="px-4 py-3 whitespace-nowrap">{t.hr.directoryTable.colNikDept}</th>
                      <th className="px-4 py-3 whitespace-nowrap">{t.hr.directoryTable.colStatusTenure}</th>
                      <th className="px-4 py-3 whitespace-nowrap">{t.hr.directoryTable.colJobOrg}</th>
                      <th className="px-4 py-3 whitespace-nowrap">{t.hr.directoryTable.colProjects}</th>
                      <th className="px-4 py-3 whitespace-nowrap">{t.hr.directoryTable.colCv}</th>
                      {canSeeSalary && (
                        <th className="px-4 py-3 text-right whitespace-nowrap">
                          {t.hr.directoryTable.colNetSalary}
                        </th>
                      )}
                      <th className="px-4 py-3 text-right whitespace-nowrap">
                        {t.hr.directoryTable.colActions}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 align-top">
                    {filteredEmployees.map((emp) => {
                      const assignedProjects = emp.assignedProjectIds
                        .map((id) => projectById.get(id))
                        .filter((p): p is RabProject => Boolean(p));
                      const isDeletingConfirm = confirmDeleteEmpId === emp.id;

                      return (
                        <tr key={emp.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 max-w-[210px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-semibold text-slate-600">
                                {emp.employeeCode}
                              </span>
                              {!emp.isActive && (
                                <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                  {t.hr.activeStates.inactive}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => openDetailModal(emp)}
                              className="mt-0.5 text-left font-semibold text-slate-900 hover:text-blue-700 hover:underline break-words"
                            >
                              {emp.fullName}
                            </button>
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="font-mono text-[11px] text-slate-700 tabular-nums">
                              {emp.nik}
                            </div>
                            <div className="mt-0.5 font-medium text-slate-900">{emp.position}</div>
                            <div className="text-[11px] text-slate-500">{emp.department}</div>
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span
                              className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(
                                emp.employmentStatus,
                              )}`}
                            >
                              {t.hr.statuses[emp.employmentStatus]}
                            </span>
                            <div className="mt-1 font-medium text-slate-900">
                              {formatTenureText(emp.joinDate)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {t.hr.tenure.joinLabel}: {emp.joinDate}
                              {emp.contractEndDate
                                ? ` · ${t.hr.tenure.contractEndLabel}: ${emp.contractEndDate}`
                                : ''}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 max-w-[220px]">
                            <div className="font-medium text-slate-900">
                              {emp.jobDescription.orgUnit}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {t.hr.orgLevels[emp.jobDescription.level]}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-500">
                              {t.hr.orgView.reportsToLabel}: {emp.jobDescription.reportsTo || '—'}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 max-w-[200px]">
                            {assignedProjects.length === 0 ? (
                              <span className="text-[11px] text-slate-400">
                                {t.hr.directoryTable.noProjectAssigned}
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {assignedProjects.map((proj) =>
                                  canOpenRab ? (
                                    <button
                                      key={proj.id}
                                      type="button"
                                      onClick={() =>
                                        nav?.navigate({
                                          view: 'rab',
                                          projectId: proj.id,
                                          detail: null,
                                        })
                                      }
                                      title={proj.name}
                                      className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                                    >
                                      {proj.code}
                                    </button>
                                  ) : (
                                    <span
                                      key={proj.id}
                                      title={proj.name}
                                      className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700 whitespace-nowrap"
                                    >
                                      {proj.code}
                                    </span>
                                  ),
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {emp.cvAttachment ? (
                              <button
                                type="button"
                                onClick={() => {
                                  openDetailModal(emp);
                                  void handlePreviewCv(emp);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                              >
                                <Paperclip className="h-3 w-3 shrink-0" />
                                {t.hr.directoryTable.cvReady}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {t.hr.directoryTable.noCv}
                              </span>
                            )}
                          </td>

                          {canSeeSalary && (
                            <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {formatIDR(emp.salary?.netPay ?? 0, language)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatCompactIDR(emp.salary?.grossPay ?? 0, language)}
                              </div>
                            </td>
                          )}

                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openDetailModal(emp)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" />
                                {t.hr.directoryTable.viewDetailBtn}
                              </button>

                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditEmployeeModal(emp)}
                                    title={t.hr.directoryTable.editBtn}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>

                                  {isDeletingConfirm ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteEmployee(emp)}
                                      className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                                    >
                                      {t.hr.directoryTable.confirmDeleteBtn}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteEmpId(emp.id)}
                                      title={t.hr.directoryTable.deleteBtn}
                                      className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ORG STRUCTURE, JOB DESK & RAB PROJECT ALLOCATION */}
      {activeTab === 'orgAllocation' && (
        <div className="space-y-6">
          {/* Org Hierarchy Cards */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{t.hr.orgView.orgTitle}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {t.hr.orgView.orgSubtitle}
              </p>
            </div>

            <div className="space-y-5">
              {employeesByOrgLevel.map((group) => (
                <div key={group.level} className="space-y-2.5">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-700">
                      <Layers className="h-3.5 w-3.5 text-indigo-600" />
                      <span>{group.label}</span>
                    </div>
                    <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
                      {t.hr.orgView.memberCount(group.members.length)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {group.members.map((emp) => (
                      <div
                        key={emp.id}
                        className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-slate-500">
                              {emp.employeeCode}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass(
                                emp.employmentStatus,
                              )}`}
                            >
                              {t.hr.statuses[emp.employmentStatus]}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-slate-900">{emp.fullName}</div>
                          <div className="text-xs font-medium text-blue-800">{emp.position}</div>
                          <div className="text-[11px] text-slate-500">
                            {emp.jobDescription.orgUnit} · {t.hr.orgView.reportsToLabel}:{' '}
                            <span className="font-medium text-slate-700">
                              {emp.jobDescription.reportsTo || '—'}
                            </span>
                          </div>
                          <p className="pt-1 text-xs leading-relaxed text-slate-600 line-clamp-3">
                            {emp.jobDescription.summary || '—'}
                          </p>
                        </div>

                        <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 text-[11px] text-slate-500">
                          <span>
                            {t.hr.orgView.responsibilitiesCount(
                              emp.jobDescription.responsibilities.length,
                            )}{' '}
                            · {t.hr.orgView.kpiCount(emp.jobDescription.kpis.length)}
                          </span>
                          <button
                            type="button"
                            onClick={() => openDetailModal(emp)}
                            className="font-semibold text-blue-700 hover:underline whitespace-nowrap"
                          >
                            {t.hr.directoryTable.viewDetailBtn}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Per-Project RAB Labor Allocation Matrix */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {t.hr.orgView.projectMatrixTitle}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {t.hr.orgView.projectMatrixSubtitle}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {projectAllocations.assignedGroups.map(({ project, members }) => (
                <div
                  key={project.id}
                  className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-semibold text-blue-700">
                        {project.code}
                      </div>
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {project.name}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {project.client} · {project.location}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 tabular-nums">
                        {t.hr.orgView.memberCount(members.length)}
                      </span>
                      {canOpenRab && (
                        <button
                          type="button"
                          onClick={() =>
                            nav?.navigate({ view: 'rab', projectId: project.id, detail: null })
                          }
                          className="rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100 whitespace-nowrap"
                        >
                          {t.hr.orgView.openRabBtn}
                        </button>
                      )}
                    </div>
                  </div>

                  {members.length === 0 ? (
                    <div className="text-xs text-slate-400">{t.hr.orgView.noMembersInProject}</div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {members.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => openDetailModal(m)}
                              className="font-semibold text-slate-900 hover:text-blue-700 hover:underline truncate"
                            >
                              {m.fullName}
                            </button>
                            <div className="truncate text-[11px] text-slate-500">
                              {m.position} · {formatTenureText(m.joinDate)}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass(
                              m.employmentStatus,
                            )}`}
                          >
                            {t.hr.statuses[m.employmentStatus]}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {/* Unassigned Corporate Staff */}
              {projectAllocations.unassigned.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Building2 className="h-4 w-4 text-slate-500" />
                      <span>{t.hr.orgView.unassignedLabel}</span>
                    </div>
                    <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 tabular-nums">
                      {t.hr.orgView.memberCount(projectAllocations.unassigned.length)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200/70">
                    {projectAllocations.unassigned.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => openDetailModal(m)}
                            className="font-semibold text-slate-900 hover:text-blue-700 hover:underline truncate"
                          >
                            {m.fullName}
                          </button>
                          <div className="truncate text-[11px] text-slate-500">
                            {m.position} · {m.department}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass(
                            m.employmentStatus,
                          )}`}
                        >
                          {t.hr.statuses[m.employmentStatus]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PAYROLL & COA LEDGER INTEGRATION (STRICTLY ADMIN & HR ONLY) */}
      {activeTab === 'payrollCoa' && canSeeSalary && canManage && (
        <div className="space-y-5">
          {/* Top Selector & Actions */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {t.hr.payroll.sectionTitle}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {t.hr.payroll.sectionSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={handleStartNewPayrollRun}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.hr.payroll.createRunBtn}
              </button>
            </div>

            {payrollRuns.length > 0 && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {t.hr.payroll.runSelectorTitle}
                </div>
                <div className="flex flex-wrap gap-2">
                  {payrollRuns.map((run) => {
                    const active = !creatingPayrollRun && selectedRun?.id === run.id;
                    return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => {
                          setCreatingPayrollRun(false);
                          setSelectedRunId(run.id);
                          setConfirmDeleteRunId(null);
                        }}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-blue-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-mono font-semibold">{run.payrollNo}</span>
                        <span>· {run.periodLabel}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            run.status === 'posted'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {run.status === 'posted'
                            ? t.hr.payroll.postedBadge
                            : t.hr.payroll.draftBadge}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {!creatingPayrollRun && !selectedRun ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <Wallet className="mx-auto h-8 w-8 text-slate-300" />
              <div className="mt-2 text-sm font-semibold text-slate-900">
                {t.hr.payroll.emptyRunsTitle}
              </div>
              <p className="mt-1 text-xs text-slate-500">{t.hr.payroll.emptyRunsDesc}</p>
            </div>
          ) : (
            <>
              {/* Payroll Run Form & Worksheet */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.payroll.periodMonthLabel}
                    </label>
                    <input
                      type="month"
                      value={runPeriodMonth}
                      disabled={isSelectedRunLocked}
                      onChange={(e) => setRunPeriodMonth(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.payroll.periodLabelInput}
                    </label>
                    <input
                      type="text"
                      value={runPeriodLabel}
                      disabled={isSelectedRunLocked}
                      onChange={(e) => setRunPeriodLabel(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.payroll.paymentDateLabel}
                    </label>
                    <input
                      type="date"
                      value={runPayDate}
                      disabled={isSelectedRunLocked}
                      onChange={(e) => setRunPayDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.payroll.notesLabel}
                    </label>
                    <input
                      type="text"
                      value={runNotes}
                      disabled={isSelectedRunLocked}
                      onChange={(e) => setRunNotes(e.target.value)}
                      placeholder={t.hr.payroll.notesPlaceholder}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isSelectedRunLocked && (
                      <button
                        type="button"
                        onClick={handlePrefillActiveEmployees}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {t.hr.payroll.prefillActiveBtn}
                      </button>
                    )}
                    {!isSelectedRunLocked && !creatingPayrollRun && selectedRun && (
                      <>
                        {confirmDeleteRunId === selectedRun.id ? (
                          <button
                            type="button"
                            onClick={() => void handleDeletePayrollRun(selectedRun)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 whitespace-nowrap"
                          >
                            {t.hr.payroll.confirmDeleteRunBtn}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRunId(selectedRun.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {t.hr.payroll.deleteRunBtn}
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isSelectedRunLocked && (
                      <button
                        type="button"
                        disabled={savingPayroll || runItems.length === 0}
                        onClick={() => void handleSavePayrollRun()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap"
                      >
                        {savingPayroll ? t.hr.payroll.savingRunBtn : t.hr.payroll.saveRunBtn}
                      </button>
                    )}

                    {!creatingPayrollRun && selectedRun && selectedRun.status === 'draft' && (
                      <button
                        type="button"
                        disabled={postingCoa}
                        onClick={() => void handlePostPayrollToCoa()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {postingCoa ? t.hr.payroll.postingCoaBtn : t.hr.payroll.postCoaBtn}
                      </button>
                    )}
                  </div>
                </div>

                {selectedRun?.status === 'posted' && selectedRun.journalNo && (
                  <div className="flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 sm:flex-row sm:items-center sm:justify-between">
                    <div className="font-medium">
                      {t.hr.payroll.postedJournalInfo(
                        selectedRun.journalNo,
                        (selectedRun.postedAt || '').slice(0, 10),
                        selectedRun.postedByName || selectedRun.postedByUsername || '—',
                      )}
                    </div>
                    {canOpenCoaJournal && (
                      <button
                        type="button"
                        onClick={() =>
                          nav?.navigate({
                            view: 'fin_coa_journal',
                            coaTab: 'journal',
                            detail: null,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                      >
                        {t.hr.payroll.openCoaJournalBtn}
                      </button>
                    )}
                  </div>
                )}

                {/* Payroll Items Grid */}
                <div className="overflow-x-auto scroll-thin rounded-lg border border-slate-200">
                  <table className="w-full min-w-[1120px] border-collapse text-left text-xs text-slate-700">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 whitespace-nowrap">{t.hr.payroll.colEmployee}</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">{t.hr.payroll.colDeptStatus}</th>
                        <th className="px-3 py-2.5 whitespace-nowrap">{t.hr.payroll.colProjectLink}</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {t.hr.payroll.colBaseSalary}
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {t.hr.payroll.colProjectAllowance}
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {t.hr.payroll.colGross}
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {t.hr.payroll.colBpjs}
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {t.hr.payroll.colPph21}
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {t.hr.payroll.colOtherDed}
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">
                          {t.hr.payroll.colNetPay}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {runItems.map((row) => (
                        <tr key={row.employeeId} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{row.fullName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {row.employeeCode} · {row.position}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div>{row.department}</div>
                            <span
                              className={`mt-0.5 inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClass(
                                row.employmentStatus,
                              )}`}
                            >
                              {t.hr.statuses[row.employmentStatus]}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              value={row.primaryProjectId || ''}
                              disabled={isSelectedRunLocked}
                              onChange={(e) =>
                                updatePayrollRowProject(row.employeeId, e.target.value)
                              }
                              className="w-36 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800 disabled:bg-slate-100"
                            >
                              <option value="">—</option>
                              {projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.code}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              disabled={isSelectedRunLocked}
                              value={row.baseSalary}
                              onChange={(e) =>
                                updatePayrollRowNumber(row.employeeId, 'baseSalary', e.target.value)
                              }
                              className="w-28 rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              disabled={isSelectedRunLocked}
                              value={row.projectAllowance}
                              onChange={(e) =>
                                updatePayrollRowNumber(
                                  row.employeeId,
                                  'projectAllowance',
                                  e.target.value,
                                )
                              }
                              className="w-28 rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-medium tabular-nums text-slate-900 whitespace-nowrap">
                            {formatIDR(row.grossPay, language)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="flex flex-col items-end gap-1">
                              <input
                                type="number"
                                min={0}
                                step={1000}
                                disabled={isSelectedRunLocked}
                                value={row.deductions.bpjsKesehatan}
                                onChange={(e) =>
                                  updatePayrollRowNumber(
                                    row.employeeId,
                                    'bpjsKesehatan',
                                    e.target.value,
                                  )
                                }
                                title={t.hr.detailModal.bpjsKesLabel}
                                className="w-24 rounded border border-slate-200 bg-white px-2 py-0.5 text-right font-mono text-[11px] tabular-nums disabled:bg-slate-100"
                              />
                              <input
                                type="number"
                                min={0}
                                step={1000}
                                disabled={isSelectedRunLocked}
                                value={row.deductions.bpjsKetenagakerjaan}
                                onChange={(e) =>
                                  updatePayrollRowNumber(
                                    row.employeeId,
                                    'bpjsKetenagakerjaan',
                                    e.target.value,
                                  )
                                }
                                title={t.hr.detailModal.bpjsTkLabel}
                                className="w-24 rounded border border-slate-200 bg-white px-2 py-0.5 text-right font-mono text-[11px] tabular-nums disabled:bg-slate-100"
                              />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              disabled={isSelectedRunLocked}
                              value={row.deductions.pph21}
                              onChange={(e) =>
                                updatePayrollRowNumber(row.employeeId, 'pph21', e.target.value)
                              }
                              className="w-24 rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              disabled={isSelectedRunLocked}
                              value={row.deductions.otherDeduction}
                              onChange={(e) =>
                                updatePayrollRowNumber(
                                  row.employeeId,
                                  'otherDeduction',
                                  e.target.value,
                                )
                              }
                              className="w-24 rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-emerald-800 whitespace-nowrap">
                            {formatIDR(row.netPay, language)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                      <tr>
                        <td colSpan={3} className="px-3 py-3 text-xs">
                          {t.hr.payroll.totalSummaryLabel} ({runItems.length})
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatIDR(payrollRunComputedTotals.totalBaseSalary, language)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatIDR(payrollRunComputedTotals.totalProjectAllowance, language)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatIDR(payrollRunComputedTotals.totalGrossPay, language)}
                        </td>
                        <td colSpan={3} className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          -{formatIDR(payrollRunComputedTotals.totalDeductions, language)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-emerald-800 tabular-nums whitespace-nowrap">
                          {formatIDR(payrollRunComputedTotals.totalNetPay, language)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Double-Entry COA Journal Preview */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {t.hr.payroll.coaVoucherTitle}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600">{t.hr.payroll.coaVoucherSubtitle}</p>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs text-slate-700 tabular-nums">
                    <span>
                      {t.hr.payroll.coaVoucherNoLabel}:{' '}
                      <strong className="text-slate-900">
                        {selectedRun?.journalNo || selectedRun?.payrollNo || 'PAY-DRAFT'}
                      </strong>
                    </span>
                    <span>
                      {t.hr.payroll.coaPostingDateLabel}:{' '}
                      <strong className="text-slate-900">{runPayDate}</strong>
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto scroll-thin rounded-lg border border-slate-200">
                  <table className="w-full min-w-[640px] border-collapse text-left text-xs text-slate-700">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5">{t.hr.payroll.colCoaAccount}</th>
                        <th className="px-4 py-2.5">{t.hr.payroll.colCoaRole}</th>
                        <th className="px-4 py-2.5 text-right">{t.hr.payroll.colDebit}</th>
                        <th className="px-4 py-2.5 text-right">{t.hr.payroll.colCredit}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      <tr>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                          {eco.hrCoaPreview?.debitOffice.code || '6-1001'}
                        </td>
                        <td className="px-4 py-2.5">{t.hr.payroll.debitPayrollExpense}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {formatIDR(payrollRunComputedTotals.totalBaseSalary, language)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">
                          —
                        </td>
                      </tr>
                      {payrollRunComputedTotals.totalProjectAllowance > 0 && (
                        <tr>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {eco.hrCoaPreview?.debitProject.code || '5-1002'}
                          </td>
                          <td className="px-4 py-2.5">{t.hr.payroll.debitProjectAllowance}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                            {formatIDR(payrollRunComputedTotals.totalProjectAllowance, language)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">
                            —
                          </td>
                        </tr>
                      )}
                      {payrollRunComputedTotals.totalNetPay > 0 && (
                        <tr>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {eco.hrCoaPreview?.creditCash.code || '1-1001'}
                          </td>
                          <td className="px-4 py-2.5">{t.hr.payroll.creditBankCash}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">
                            —
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-800">
                            {formatIDR(payrollRunComputedTotals.totalNetPay, language)}
                          </td>
                        </tr>
                      )}
                      {payrollRunComputedTotals.totalPph21 > 0 && (
                        <tr>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {eco.hrCoaPreview?.creditTax.code || '2-1102'}
                          </td>
                          <td className="px-4 py-2.5">{t.hr.payroll.creditPph21Payable}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">
                            —
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                            {formatIDR(payrollRunComputedTotals.totalPph21, language)}
                          </td>
                        </tr>
                      )}
                      {payrollRunComputedTotals.totalOtherDeductions > 0 && (
                        <tr>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                            {eco.hrCoaPreview?.creditAccrued.code || '2-1201'}
                          </td>
                          <td className="px-4 py-2.5">{t.hr.payroll.creditBpjsOtherPayable}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400">
                            —
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                            {formatIDR(payrollRunComputedTotals.totalOtherDeductions, language)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                      <tr>
                        <td colSpan={2} className="px-4 py-2.5">
                          {t.hr.payroll.totalBalancedLabel}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatIDR(payrollRunComputedTotals.totalGrossPay, language)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatIDR(
                            payrollRunComputedTotals.totalNetPay +
                              payrollRunComputedTotals.totalPph21 +
                              payrollRunComputedTotals.totalOtherDeductions,
                            language,
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* EMPLOYEE DETAIL, JOB DESK, CV PREVIEW & PRIVATE SALARY MODAL */}
      {detailEmployee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.hr.detailModal.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetailModal();
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900">{t.hr.detailModal.title}</h2>
                <p className="mt-0.5 truncate text-xs text-slate-600">
                  {t.hr.detailModal.subtitle(detailEmployee.employeeCode, detailEmployee.fullName)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      closeDetailModal();
                      openEditEmployeeModal(detailEmployee);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {t.hr.directoryTable.editBtn}
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeDetailModal}
                  aria-label={t.common.close}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto scroll-thin p-6">
              {/* Identity & Tenure Grid */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t.hr.detailModal.identitySection}
                </div>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <div className="text-[11px] text-slate-500">{t.hr.detailModal.nikLabel}</div>
                    <div className="mt-0.5 font-mono font-semibold text-slate-900">
                      {detailEmployee.nik}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{t.hr.detailModal.statusLabel}</div>
                    <div className="mt-0.5">
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(
                          detailEmployee.employmentStatus,
                        )}`}
                      >
                        {t.hr.statuses[detailEmployee.employmentStatus]}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">{t.hr.detailModal.tenureLabel}</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {formatTenureText(detailEmployee.joinDate)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {t.hr.detailModal.joinDateLabel}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 font-mono text-slate-800">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      {detailEmployee.joinDate}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {t.hr.detailModal.contractEndLabel}
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800">
                      {detailEmployee.contractEndDate || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {t.hr.detailModal.emailLabel} / {t.hr.detailModal.phoneLabel}
                    </div>
                    <div className="mt-0.5 truncate text-slate-800">
                      {[detailEmployee.email, detailEmployee.phone].filter(Boolean).join(' · ') ||
                        '—'}
                    </div>
                  </div>
                </div>

                {/* Assigned Projects */}
                <div className="border-t border-slate-200 pt-3">
                  <div className="text-[11px] font-medium text-slate-500">
                    {t.hr.detailModal.projectAllocationTitle(
                      detailEmployee.assignedProjectIds.length,
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {detailEmployee.assignedProjectIds.length === 0 ? (
                      <span className="text-xs text-slate-400">
                        {t.hr.directoryTable.noProjectAssigned}
                      </span>
                    ) : (
                      detailEmployee.assignedProjectIds.map((pid) => {
                        const proj = projectById.get(pid);
                        if (!proj) return null;
                        return (
                          <span
                            key={pid}
                            className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800"
                          >
                            <Briefcase className="h-3 w-3 shrink-0" />
                            <span className="font-mono">{proj.code}</span>
                            <span>— {proj.name}</span>
                          </span>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Structured Job Description */}
              <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t.hr.detailModal.jobDeskSection}
                </div>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                  <div>
                    <div className="text-[11px] text-slate-500">{t.hr.detailModal.orgUnitLabel}</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {detailEmployee.jobDescription.orgUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {t.hr.detailModal.orgLevelLabel}
                    </div>
                    <div className="mt-0.5 font-medium text-slate-800">
                      {t.hr.orgLevels[detailEmployee.jobDescription.level]}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {t.hr.detailModal.reportsToLabel}
                    </div>
                    <div className="mt-0.5 font-medium text-slate-800">
                      {detailEmployee.jobDescription.reportsTo || '—'}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-500">{t.hr.detailModal.summaryLabel}</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                    {detailEmployee.jobDescription.summary || '—'}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-600">
                      {t.hr.detailModal.responsibilitiesLabel}
                    </div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                      {detailEmployee.jobDescription.responsibilities.length === 0 ? (
                        <li className="list-none text-slate-400">—</li>
                      ) : (
                        detailEmployee.jobDescription.responsibilities.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))
                      )}
                    </ul>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-600">
                      {t.hr.detailModal.kpisLabel}
                    </div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                      {detailEmployee.jobDescription.kpis.length === 0 ? (
                        <li className="list-none text-slate-400">—</li>
                      ) : (
                        detailEmployee.jobDescription.kpis.map((k, i) => <li key={i}>{k}</li>)
                      )}
                    </ul>
                  </div>
                </div>
              </div>

              {/* CV History & Inline Preview */}
              <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    {t.hr.detailModal.cvSection}
                  </div>
                  {canManage && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {uploadingDetailCv
                          ? t.hr.detailModal.uploadingCvBtn
                          : t.hr.detailModal.uploadCvBtn}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.txt"
                        className="sr-only"
                        disabled={uploadingDetailCv}
                        onChange={(e) => {
                          void handleDetailCvUpload(detailEmployee, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>

                {detailEmployee.cvAttachment ? (
                  <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {detectPreviewKind(
                        detailEmployee.cvAttachment.mimeType,
                        detailEmployee.cvAttachment.fileName,
                      ) === 'image' ? (
                        <FileImage className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      ) : detectPreviewKind(
                          detailEmployee.cvAttachment.mimeType,
                          detailEmployee.cvAttachment.fileName,
                        ) === 'text' ? (
                        <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
                      ) : (
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {detailEmployee.cvAttachment.fileName}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {formatFileSize(detailEmployee.cvAttachment.sizeBytes)} ·{' '}
                          {detailEmployee.cvAttachment.uploadedAt.slice(0, 10)} · @
                          {detailEmployee.cvAttachment.uploadedByUsername}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handlePreviewCv(detailEmployee)}
                        className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {t.hr.detailModal.previewCvBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownloadCv(detailEmployee)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t.hr.detailModal.downloadCvBtn}
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          disabled={deletingDetailCv}
                          onClick={() => void handleDetailCvDelete(detailEmployee)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {t.hr.detailModal.deleteCvBtn}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">{t.hr.detailModal.noCvDesc}</p>
                )}

                {cvPreview && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {cvPreview.fileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCvPreview(null)}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {t.hr.detailModal.closePreviewBtn}
                      </button>
                    </div>
                    {cvPreview.loading ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        {t.hr.detailModal.cvPreviewLoading}
                      </div>
                    ) : cvPreview.error ? (
                      <div className="py-4 text-center text-xs text-rose-700">{cvPreview.error}</div>
                    ) : cvPreview.kind === 'image' && cvPreview.blobUrl ? (
                      <img
                        src={cvPreview.blobUrl}
                        alt={cvPreview.fileName}
                        className="mx-auto max-h-[420px] rounded border border-slate-200 object-contain"
                      />
                    ) : cvPreview.kind === 'pdf' && cvPreview.blobUrl ? (
                      <iframe
                        src={cvPreview.blobUrl}
                        title={cvPreview.fileName}
                        className="h-[440px] w-full rounded border border-slate-200 bg-white"
                      />
                    ) : cvPreview.kind === 'text' && cvPreview.textContent !== undefined ? (
                      <pre className="max-h-[360px] overflow-auto rounded border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-800 whitespace-pre-wrap">
                        {cvPreview.textContent}
                      </pre>
                    ) : (
                      <div className="py-4 text-center text-xs text-slate-600">
                        {t.hr.detailModal.cvPreviewUnsupported}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Private Salary Section — Strictly Rendered ONLY for Admin & HR */}
              {canSeeSalary && detailEmployee.salary ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
                      {t.hr.detailModal.compensationSection}
                    </div>
                    <span className="font-mono text-xs font-bold text-emerald-900 tabular-nums">
                      {t.hr.detailModal.netTakeHomeLabel}:{' '}
                      {formatIDR(detailEmployee.salary.netPay, language)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                    <div className="rounded border border-emerald-200/80 bg-white p-3">
                      <div className="text-[11px] text-slate-500">
                        {t.hr.detailModal.baseSalaryLabel}
                      </div>
                      <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                        {formatIDR(detailEmployee.salary.baseSalary, language)}
                      </div>
                    </div>
                    <div className="rounded border border-emerald-200/80 bg-white p-3">
                      <div className="text-[11px] text-slate-500">
                        {t.hr.detailModal.projectAllowanceLabel}
                      </div>
                      <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                        {formatIDR(detailEmployee.salary.projectAllowance, language)}
                      </div>
                    </div>
                    <div className="rounded border border-emerald-200/80 bg-white p-3">
                      <div className="text-[11px] text-slate-500">
                        {t.hr.detailModal.grossIncomeLabel}
                      </div>
                      <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                        {formatIDR(detailEmployee.salary.grossPay, language)}
                      </div>
                    </div>
                  </div>

                  <div className="rounded border border-emerald-200/80 bg-white p-3 space-y-2 text-xs">
                    <div className="font-semibold text-slate-700">
                      {t.hr.detailModal.deductionsTitle}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono tabular-nums">
                      <div>
                        <div className="font-sans text-[11px] text-slate-500">
                          {t.hr.detailModal.bpjsKesLabel}
                        </div>
                        <div>{formatIDR(detailEmployee.salary.deductions.bpjsKesehatan, language)}</div>
                      </div>
                      <div>
                        <div className="font-sans text-[11px] text-slate-500">
                          {t.hr.detailModal.bpjsTkLabel}
                        </div>
                        <div>
                          {formatIDR(detailEmployee.salary.deductions.bpjsKetenagakerjaan, language)}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[11px] text-slate-500">
                          {t.hr.detailModal.pph21Label}
                        </div>
                        <div>{formatIDR(detailEmployee.salary.deductions.pph21, language)}</div>
                      </div>
                      <div>
                        <div className="font-sans text-[11px] text-slate-500">
                          {t.hr.detailModal.otherDedLabel}
                        </div>
                        <div>
                          {formatIDR(detailEmployee.salary.deductions.otherDeduction, language)}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                      <span>
                        {t.hr.detailModal.bankAccountLabel}:{' '}
                        <span className="font-mono text-slate-900">
                          {[detailEmployee.salary.bankName, detailEmployee.salary.bankAccount]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </span>
                      </span>
                      <span>
                        {t.hr.detailModal.npwpLabel}:{' '}
                        <span className="font-mono text-slate-900">
                          {detailEmployee.salary.npwp || '—'}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                  <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>{t.hr.detailModal.compRestrictedNote}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT EMPLOYEE MODAL (ADMIN & HR ONLY) */}
      {editorMode && canManage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            editorMode === 'create'
              ? t.hr.employeeModal.createTitle
              : t.hr.employeeModal.editTitle
          }
        >
          <form
            onSubmit={(e) => void handleSaveEmployee(e)}
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editorMode === 'create'
                  ? t.hr.employeeModal.createTitle
                  : t.hr.employeeModal.editTitle}
              </h2>
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                aria-label={t.common.close}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto scroll-thin p-6">
              {/* 1. Identity & Status */}
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t.hr.employeeModal.sectionIdentity}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldCode}
                    </label>
                    <input
                      type="text"
                      value={empForm.employeeCode}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, employeeCode: e.target.value }))
                      }
                      placeholder={t.hr.employeeModal.fieldCodeAutoHint}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldFullName}
                    </label>
                    <input
                      type="text"
                      required
                      value={empForm.fullName}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, fullName: e.target.value }))
                      }
                      placeholder={t.hr.employeeModal.fieldFullNamePlaceholder}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldNik}
                    </label>
                    <input
                      type="text"
                      required
                      value={empForm.nik}
                      onChange={(e) => setEmpForm((prev) => ({ ...prev, nik: e.target.value }))}
                      placeholder={t.hr.employeeModal.fieldNikPlaceholder}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldPosition}
                    </label>
                    <input
                      type="text"
                      required
                      value={empForm.position}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, position: e.target.value }))
                      }
                      placeholder={t.hr.employeeModal.fieldPositionPlaceholder}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldDepartment}
                    </label>
                    <input
                      type="text"
                      required
                      value={empForm.department}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, department: e.target.value }))
                      }
                      placeholder={t.hr.employeeModal.fieldDepartmentPlaceholder}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldStatus}
                    </label>
                    <select
                      value={empForm.employmentStatus}
                      onChange={(e) =>
                        setEmpForm((prev) => ({
                          ...prev,
                          employmentStatus: e.target.value as EmploymentStatus,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {EMPLOYMENT_STATUS_ORDER.map((st) => (
                        <option key={st} value={st}>
                          {t.hr.statuses[st]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldJoinDate}
                    </label>
                    <input
                      type="date"
                      required
                      value={empForm.joinDate}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, joinDate: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldContractEndDate}
                    </label>
                    <input
                      type="date"
                      value={empForm.contractEndDate}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, contractEndDate: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldEmail}
                    </label>
                    <input
                      type="email"
                      value={empForm.email}
                      onChange={(e) => setEmpForm((prev) => ({ ...prev, email: e.target.value }))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldPhone}
                    </label>
                    <input
                      type="text"
                      value={empForm.phone}
                      onChange={(e) => setEmpForm((prev) => ({ ...prev, phone: e.target.value }))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={empForm.isActive}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, isActive: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                      <span>{t.hr.employeeModal.fieldIsActive}</span>
                    </label>
                  </div>
                </div>

                {/* Project Allocation Multi-Checkbox */}
                <div>
                  <div className="mb-1.5 text-xs font-medium text-slate-700">
                    {t.hr.employeeModal.fieldProjectAllocation}
                  </div>
                  <div className="grid max-h-32 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2">
                    {projects.map((p) => {
                      const checked = empForm.assignedProjectIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-white"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setEmpForm((prev) => ({
                                ...prev,
                                assignedProjectIds: e.target.checked
                                  ? [...prev.assignedProjectIds, p.id]
                                  : prev.assignedProjectIds.filter((id) => id !== p.id),
                              }));
                            }}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                          />
                          <span className="truncate">
                            <span className="font-mono font-semibold text-slate-700">{p.code}</span>{' '}
                            — {p.name}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 2. Job Description & Org Structure */}
              <div className="space-y-3 border-t border-slate-200 pt-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t.hr.employeeModal.sectionJobDesk}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldOrgUnit}
                    </label>
                    <input
                      type="text"
                      required
                      value={empForm.orgUnit}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, orgUnit: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldOrgLevel}
                    </label>
                    <select
                      value={empForm.orgLevel}
                      onChange={(e) =>
                        setEmpForm((prev) => ({
                          ...prev,
                          orgLevel: e.target.value as OrgHierarchyLevel,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {ORG_LEVEL_ORDER.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {t.hr.orgLevels[lvl]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldReportsTo}
                    </label>
                    <input
                      type="text"
                      value={empForm.reportsTo}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, reportsTo: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    {t.hr.employeeModal.fieldJobSummary}
                  </label>
                  <textarea
                    rows={2}
                    value={empForm.jobSummary}
                    onChange={(e) =>
                      setEmpForm((prev) => ({ ...prev, jobSummary: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldResponsibilities}
                    </label>
                    <textarea
                      rows={4}
                      value={empForm.responsibilitiesText}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, responsibilitiesText: e.target.value }))
                      }
                      placeholder={t.hr.employeeModal.fieldResponsibilitiesPlaceholder}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {t.hr.employeeModal.fieldKpis}
                    </label>
                    <textarea
                      rows={4}
                      value={empForm.kpisText}
                      onChange={(e) =>
                        setEmpForm((prev) => ({ ...prev, kpisText: e.target.value }))
                      }
                      placeholder={t.hr.employeeModal.fieldKpisPlaceholder}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* 3. CV Attachment */}
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t.hr.employeeModal.sectionCv}
                </div>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.txt"
                  onChange={(e) => void handleEmpFormCvPick(e.target.files?.[0])}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700"
                />
                <p className="text-[11px] text-slate-500">
                  {empForm.cvUpload ? empForm.cvUpload.fileName : t.hr.employeeModal.fieldCvHint}
                </p>
              </div>

              {/* 4. Private Compensation & Deductions (Admin & HR only) */}
              {canSeeSalary && (
                <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
                    {t.hr.employeeModal.sectionCompensation}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldBaseSalary}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={empForm.baseSalary}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, baseSalary: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldProjectAllowance}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={empForm.projectAllowance}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, projectAllowance: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldBpjsKes}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={empForm.bpjsKesehatan}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, bpjsKesehatan: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldBpjsTk}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={empForm.bpjsKetenagakerjaan}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, bpjsKetenagakerjaan: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldPph21}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={empForm.pph21}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, pph21: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldOtherDed}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={empForm.otherDeduction}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, otherDeduction: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldBankName}
                      </label>
                      <input
                        type="text"
                        value={empForm.bankName}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, bankName: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldBankAccountNo}
                      </label>
                      <input
                        type="text"
                        value={empForm.bankAccount}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, bankAccount: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t.hr.employeeModal.fieldNpwp}
                      </label>
                      <input
                        type="text"
                        value={empForm.npwp}
                        onChange={(e) =>
                          setEmpForm((prev) => ({ ...prev, npwp: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5 text-xs">
                    <span>
                      {t.hr.employeeModal.liveGrossLabel}:{' '}
                      <strong className="font-mono tabular-nums">
                        {formatIDR(liveFormSalary.grossPay, language)}
                      </strong>
                    </span>
                    <span>
                      {t.hr.employeeModal.liveDeductionsLabel}:{' '}
                      <strong className="font-mono text-rose-700 tabular-nums">
                        -{formatIDR(liveFormSalary.totalDeductions, language)}
                      </strong>
                    </span>
                    <span>
                      {t.hr.employeeModal.liveNetLabel}:{' '}
                      <strong className="font-mono text-emerald-800 tabular-nums">
                        {formatIDR(liveFormSalary.netPay, language)}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={savingEmp}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {savingEmp
                  ? t.hr.employeeModal.savingBtn
                  : editorMode === 'create'
                    ? t.hr.employeeModal.saveCreateBtn
                    : t.hr.employeeModal.saveEditBtn}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
});
