import {
  AlertTriangle,
  Building2,
  Download,
  Eye,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  AhspRecipe,
  CompanyAccountingState,
  CompanyExpenseEntry,
  RabProject,
  UnitPriceItem,
  VendorProfile,
  VendorQualification,
  VendorStatus,
  VendorType,
} from '../types/rab.ts';
import { exportCsvRows } from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR, isApprovedRecord } from '../utils/calculations.ts';
import { validateVendorInput } from '../utils/validation.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { DualControlStatusBadge } from './DualControlBadge.tsx';

interface VendorDirectoryViewProps {
  accounting: CompanyAccountingState;
  projects: RabProject[];
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  canManage?: boolean;
  initialSearchQuery?: string;
  searchSyncKey?: number;
  onAddVendor: (
    payload: Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'>,
  ) => Promise<VendorProfile>;
  onUpdateVendor: (
    id: string,
    patch: Partial<Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'>>,
  ) => Promise<VendorProfile>;
  onDeleteVendor: (id: string) => Promise<void>;
}

const VENDOR_TYPES: VendorType[] = [
  'supplier',
  'subcontractor',
  'mandor',
  'rental_alat',
  'jasa',
];

const VENDOR_QUALIFICATIONS: VendorQualification[] = ['Kecil', 'Menengah', 'Besar'];

const VENDOR_STATUSES: VendorStatus[] = ['aktif', 'nonaktif'];

export const VendorDirectoryView = memo(function VendorDirectoryView({
  accounting,
  projects,
  unitPrices,
  ahspRecipes,
  canManage = true,
  initialSearchQuery,
  searchSyncKey = 0,
  onAddVendor,
  onUpdateVendor,
  onDeleteVendor,
}: VendorDirectoryViewProps) {
  const { t, language } = useLanguage();
  const nav = useOptionalNavigation();
  const vTxt = t.vendors;
  const vendors = useMemo(() => accounting.vendors || [], [accounting.vendors]);

  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');

  useEffect(() => {
    if (searchSyncKey > 0 && initialSearchQuery !== undefined) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery, searchSyncKey]);
  const [typeFilter, setTypeFilter] = useState<'all' | VendorType>('all');
  const [qualFilter, setQualFilter] = useState<'all' | VendorQualification>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | VendorStatus>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  // Detail modal state
  const [detailVendor, setDetailVendor] = useState<VendorProfile | null>(null);

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'vendor') {
      const found = vendors.find((v) => v.id === detail.id) || null;
      setDetailVendor(found);
    } else if (!detail) {
      setDetailVendor(null);
    }
  }, [nav?.location.detail, vendors]);

  const openDetailModal = (v: VendorProfile) => {
    setDetailVendor(v);
    nav?.openDetail({
      kind: 'vendor',
      id: v.id,
      label: `${v.code} — ${v.name}`,
    });
  };

  const closeDetailModal = () => {
    setDetailVendor(null);
    if (nav?.location.detail?.kind === 'vendor') {
      nav.closeDetail();
    }
  };

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<VendorProfile | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [vendorType, setVendorType] = useState<VendorType>('supplier');
  const [qualification, setQualification] = useState<VendorQualification>('Menengah');
  const [specialization, setSpecialization] = useState('');
  const [npwp, setNpwp] = useState('');
  const [picName, setPicName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [contractNo, setContractNo] = useState('');
  const [contractValue, setContractValue] = useState<number>(0);
  const [contractStartDate, setContractStartDate] = useState('');
  const [contractEndDate, setContractEndDate] = useState('');
  const [status, setStatus] = useState<VendorStatus>('aktif');
  const [notes, setNotes] = useState('');

  // Compute bound realized spend, expense history, and catalog bindings per vendor
  const vendorMetricsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        boundExpenses: CompanyExpenseEntry[];
        approvedSpend: number;
        remainingContract: number;
        utilizationPct: number;
        linkedUnitPrices: UnitPriceItem[];
        linkedAhsps: AhspRecipe[];
      }
    >();

    const approvedAhsps = ahspRecipes.filter(isApprovedRecord);

    for (const v of vendors) {
      const normalizedName = v.name.trim().toLowerCase();
      const boundExpenses = accounting.expenses
        .filter(
          (e) =>
            e.vendorId === v.id ||
            (!e.vendorId && e.vendorName?.trim().toLowerCase() === normalizedName),
        )
        .sort((a, b) => b.date.localeCompare(a.date));

      const approvedSpend = Math.round(
        boundExpenses
          .filter(isApprovedRecord)
          .reduce((acc, e) => acc + (Number(e.realizedAmount) || 0), 0),
      );
      const contractCeiling = Math.max(0, Math.round(v.contractValue || 0));
      const remainingContract = contractCeiling - approvedSpend;
      const utilizationPct =
        contractCeiling > 0 ? Math.min(999, (approvedSpend / contractCeiling) * 100) : 0;

      const linkedUnitPrices = unitPrices.filter(
        (u) =>
          u.vendorId === v.id ||
          (!u.vendorId && u.supplier?.trim().toLowerCase() === normalizedName),
      );
      const linkedUpIds = new Set(linkedUnitPrices.map((u) => u.id));
      const linkedAhsps = approvedAhsps.filter((ahsp) =>
        ahsp.components.some((c) => linkedUpIds.has(c.unitPriceId)),
      );

      map.set(v.id, {
        boundExpenses,
        approvedSpend,
        remainingContract,
        utilizationPct,
        linkedUnitPrices,
        linkedAhsps,
      });
    }
    return map;
  }, [vendors, accounting.expenses, unitPrices, ahspRecipes]);

  const filteredVendors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vendors.filter((v) => {
      if (typeFilter !== 'all' && v.vendorType !== typeFilter) return false;
      if (qualFilter !== 'all' && v.qualification !== qualFilter) return false;
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.code.toLowerCase().includes(q) ||
        v.name.toLowerCase().includes(q) ||
        v.specialization.toLowerCase().includes(q) ||
        v.picName.toLowerCase().includes(q) ||
        (v.contractNo || '').toLowerCase().includes(q)
      );
    });
  }, [vendors, typeFilter, qualFilter, statusFilter, searchQuery]);

  const portfolioTotals = useMemo(() => {
    const activeCount = vendors.filter((v) => v.status === 'aktif').length;
    let totalContract = 0;
    let totalRealized = 0;
    let totalApprovedTrx = 0;
    for (const v of vendors) {
      totalContract += Math.max(0, Math.round(v.contractValue || 0));
      const m = vendorMetricsMap.get(v.id);
      if (m) {
        totalRealized += m.approvedSpend;
        totalApprovedTrx += m.boundExpenses.filter(isApprovedRecord).length;
      }
    }
    const remaining = totalContract - totalRealized;
    const utilizationPct = totalContract > 0 ? (totalRealized / totalContract) * 100 : 0;
    return {
      activeCount,
      totalContract,
      totalRealized,
      totalApprovedTrx,
      remaining,
      utilizationPct,
    };
  }, [vendors, vendorMetricsMap]);

  const openAddModal = () => {
    setEditingVendor(null);
    setCode(`VND-${String(vendors.length + 1).padStart(3, '0')}`);
    setName('');
    setVendorType('supplier');
    setQualification('Menengah');
    setSpecialization('');
    setNpwp('');
    setPicName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setBankAccount('');
    setContractNo(`SPK-VND/${new Date().getFullYear()}/${String(vendors.length + 1).padStart(3, '0')}`);
    setContractValue(0);
    setContractStartDate(new Date().toISOString().slice(0, 10));
    setContractEndDate(`${new Date().getFullYear()}-12-31`);
    setStatus('aktif');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (v: VendorProfile) => {
    setEditingVendor(v);
    setCode(v.code);
    setName(v.name);
    setVendorType(v.vendorType);
    setQualification(v.qualification);
    setSpecialization(v.specialization);
    setNpwp(v.npwp || '');
    setPicName(v.picName);
    setPhone(v.phone || '');
    setEmail(v.email || '');
    setAddress(v.address || '');
    setBankAccount(v.bankAccount || '');
    setContractNo(v.contractNo || '');
    setContractValue(v.contractValue || 0);
    setContractStartDate(v.contractStartDate || '');
    setContractEndDate(v.contractEndDate || '');
    setStatus(v.status);
    setNotes(v.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setFormError(null);

    let validated: Omit<VendorProfile, 'id' | 'createdAt' | 'updatedAt'>;
    try {
      validated = validateVendorInput(
        {
          code,
          name,
          vendorType,
          qualification,
          specialization,
          npwp,
          picName,
          phone,
          email,
          address,
          bankAccount,
          contractNo,
          contractValue,
          contractStartDate: contractStartDate || undefined,
          contractEndDate: contractEndDate || undefined,
          status,
          notes,
        },
        language,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : vTxt.errSave);
      return;
    }

    setSubmitting(true);
    try {
      if (editingVendor) {
        await onUpdateVendor(editingVendor.id, validated);
      } else {
        await onAddVendor(validated);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : vTxt.errSave);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setViewError(null);
    try {
      await onDeleteVendor(id);
      setConfirmDeleteId(null);
      if (detailVendor?.id === id) {
        setDetailVendor(null);
      }
    } catch (err) {
      setViewError(err instanceof Error ? err.message : vTxt.errDelete);
    }
  };

  const handleExportCsv = () => {
    exportCsvRows(
      vTxt.csvHeaders,
      filteredVendors.map((v) => {
        const m = vendorMetricsMap.get(v.id);
        return [
          v.code,
          v.name,
          vTxt.types[v.vendorType],
          vTxt.qualifications[v.qualification],
          v.specialization,
          v.picName,
          v.phone || '-',
          v.contractNo || '-',
          Math.round(v.contractValue),
          m?.approvedSpend ?? 0,
          m?.remainingContract ?? Math.round(v.contractValue),
        ];
      }),
      `${vTxt.csvFilenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const activeDetailMetrics = detailVendor ? vendorMetricsMap.get(detailVendor.id) : undefined;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
              <Building2 className="h-4 w-4 shrink-0" />
              <span>{vTxt.eyebrow}</span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {vTxt.title}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{vTxt.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <NavigationControlBar />
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {vTxt.exportCsvBtn}
            </button>
            {canManage ? (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {vTxt.addBtn}
              </button>
            ) : (
              <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                {vTxt.readOnlyBadge}
              </span>
            )}
          </div>
        </div>

        {/* 4 KPI Strip */}
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="truncate text-xs font-medium text-slate-600">{vTxt.kpiActiveTitle}</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {portfolioTotals.activeCount}
            </div>
            <div className="mt-1 truncate text-[11px] text-slate-500">
              {vTxt.kpiActiveSub(vendors.length)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-blue-200 bg-blue-50/50 p-4">
            <div className="truncate text-xs font-medium text-blue-900">{vTxt.kpiContractTitle}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-blue-950 tabular-nums whitespace-nowrap">
              {formatIDR(portfolioTotals.totalContract, language)}
            </div>
            <div className="mt-1 truncate text-[11px] text-blue-800">{vTxt.kpiContractSub}</div>
          </div>

          <div className="min-w-0 rounded-lg border border-rose-200 bg-rose-50/50 p-4">
            <div className="truncate text-xs font-medium text-rose-900">{vTxt.kpiRealizedTitle}</div>
            <div className="mt-1.5 font-mono text-lg font-semibold text-rose-950 tabular-nums whitespace-nowrap">
              {formatIDR(portfolioTotals.totalRealized, language)}
            </div>
            <div className="mt-1 truncate text-[11px] text-rose-800">
              {vTxt.kpiRealizedSub(portfolioTotals.totalApprovedTrx)}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="truncate text-xs font-medium text-emerald-900">
              {vTxt.kpiRemainingTitle}
            </div>
            <div
              className={`mt-1.5 font-mono text-lg font-semibold tabular-nums whitespace-nowrap ${
                portfolioTotals.remaining >= 0 ? 'text-emerald-900' : 'text-rose-700'
              }`}
            >
              {portfolioTotals.remaining < 0 ? '-' : ''}
              {formatIDR(Math.abs(portfolioTotals.remaining), language)}
            </div>
            <div className="mt-1 truncate text-[11px] text-emerald-800">
              {vTxt.kpiRemainingSub(portfolioTotals.utilizationPct.toFixed(1))}
            </div>
          </div>
        </div>
      </section>

      {viewError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {viewError}
          </span>
          <button
            type="button"
            onClick={() => setViewError(null)}
            className="rounded p-0.5 text-rose-600 hover:bg-rose-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Vendor Table Section */}
      <CollapsibleSection
        title={vTxt.tableTitle}
        defaultOpen={true}
        collapseInCompact={false}
        summaryText={vTxt.tableSummary(filteredVendors.length, vendors.length)}
        bodyClassName="p-0"
      >
        {/* Filter Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={vTxt.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | VendorType)}
              className="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{vTxt.allTypesFilter}</option>
              {VENDOR_TYPES.map((vt) => (
                <option key={vt} value={vt}>
                  {vTxt.types[vt]}
                </option>
              ))}
            </select>

            <select
              value={qualFilter}
              onChange={(e) => setQualFilter(e.target.value as 'all' | VendorQualification)}
              className="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{vTxt.allQualificationsFilter}</option>
              {VENDOR_QUALIFICATIONS.map((vq) => (
                <option key={vq} value={vq}>
                  {vTxt.qualifications[vq]}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | VendorStatus)}
              className="w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">{vTxt.allStatusesFilter}</option>
              {VENDOR_STATUSES.map((vs) => (
                <option key={vs} value={vs}>
                  {vTxt.statuses[vs]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Scrollable Directory Table */}
        <div className="max-h-[540px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[1140px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[230px] py-3 pl-5 pr-3">{vTxt.colCodeName}</th>
                <th className="min-w-[180px] px-3 py-3">{vTxt.colTypeQual}</th>
                <th className="min-w-[175px] px-3 py-3">{vTxt.colContact}</th>
                <th className="min-w-[140px] px-3 py-3 text-right whitespace-nowrap">
                  {vTxt.colContractValue}
                </th>
                <th className="min-w-[140px] px-3 py-3 text-right whitespace-nowrap">
                  {vTxt.colRealizedSpend}
                </th>
                <th className="min-w-[155px] px-3 py-3 text-right whitespace-nowrap">
                  {vTxt.colRemainingContract}
                </th>
                <th className="min-w-[90px] px-3 py-3 text-center whitespace-nowrap">
                  {vTxt.colStatus}
                </th>
                <th className="min-w-[130px] py-3 pl-3 pr-5 text-right whitespace-nowrap">
                  {vTxt.colAction}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVendors.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-500">
                    {vTxt.emptyTable}
                  </td>
                </tr>
              ) : (
                filteredVendors.map((v) => {
                  const m = vendorMetricsMap.get(v.id);
                  const realizedSpend = m?.approvedSpend ?? 0;
                  const remainingContract = m?.remainingContract ?? v.contractValue;
                  const utilPct = m?.utilizationPct ?? 0;
                  const isOver = remainingContract < 0;

                  return (
                    <tr key={v.id} className="align-top hover:bg-slate-50/70">
                      <td className="max-w-xs py-3 pl-5 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-blue-700">
                            {v.code}
                          </span>
                          {v.contractNo && (
                            <span className="font-mono text-[10px] text-slate-400">
                              · {v.contractNo}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-semibold text-slate-900">{v.name}</div>
                        <div
                          className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500"
                          title={v.specialization}
                        >
                          {v.specialization}
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-800">{vTxt.types[v.vendorType]}</div>
                        <div className="mt-1">
                          <span className="inline-block rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {vTxt.qualifications[v.qualification]}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">{v.picName}</div>
                        {v.phone && (
                          <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                            {v.phone}
                          </div>
                        )}
                        {v.email && (
                          <div className="mt-0.5 max-w-[165px] truncate text-[11px] text-slate-500">
                            {v.email}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        <div>{formatIDR(v.contractValue, language)}</div>
                        {(v.contractStartDate || v.contractEndDate) && (
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {v.contractStartDate || '...'} → {v.contractEndDate || '...'}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 text-right font-mono font-semibold text-rose-800 tabular-nums whitespace-nowrap">
                        <div>{formatIDR(realizedSpend, language)}</div>
                        <div className="mt-0.5 font-sans text-[10px] font-normal text-slate-500">
                          {(m?.boundExpenses.length ?? 0)} trx · {(m?.linkedUnitPrices.length ?? 0)} HSD
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            isOver ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {isOver ? '-' : ''}
                          {formatIDR(Math.abs(remainingContract), language)}
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full transition-all ${
                              isOver
                                ? 'bg-rose-600'
                                : utilPct >= 85
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-600'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, utilPct))}%` }}
                          />
                        </div>
                        {isOver && (
                          <div className="mt-0.5 font-sans text-[10px] font-semibold text-rose-700">
                            {vTxt.overContractBadge}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold ${
                            v.status === 'aktif'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {vTxt.statuses[v.status]}
                        </span>
                      </td>

                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        {confirmDeleteId === v.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDelete(v.id)}
                              className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                            >
                              {vTxt.deleteConfirmBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openDetailModal(v)}
                              title={vTxt.detailBtn}
                              aria-label={vTxt.detailBtn}
                              className="rounded p-1.5 text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(v)}
                                  title={vTxt.editBtn}
                                  aria-label={vTxt.editBtn}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(v.id)}
                                  title={vTxt.deleteBtn}
                                  aria-label={vTxt.deleteBtn}
                                  className="rounded p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Vendor Profile & History Detail Modal */}
      {detailVendor && activeDetailMetrics && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetailModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-blue-700">{detailVendor.code}</span>
                  <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {vTxt.types[detailVendor.vendorType]}
                  </span>
                  <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                    {vTxt.qualifications[detailVendor.qualification]}
                  </span>
                </div>
                <h2 className="mt-1 text-base font-semibold text-slate-900">{detailVendor.name}</h2>
                <p className="text-xs text-slate-500">{detailVendor.specialization}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <NavigationControlBar compact onBackOverride={closeDetailModal} />
                <button
                  type="button"
                  onClick={closeDetailModal}
                  aria-label={t.common.close}
                  className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto scroll-thin p-5 text-xs">
              {/* Info Grid */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {vTxt.detailQualificationSection}
                  </div>
                  <div className="text-slate-700">
                    <span className="text-slate-500">{vTxt.detailNpwpLabel}</span>{' '}
                    <span className="font-mono font-medium text-slate-900">
                      {detailVendor.npwp || '-'}
                    </span>
                  </div>
                  <div className="text-slate-700">
                    <span className="text-slate-500">{vTxt.detailAddressLabel}</span>{' '}
                    <span>{detailVendor.address || '-'}</span>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {vTxt.detailContactSection}
                  </div>
                  <div className="flex items-center gap-1.5 font-medium text-slate-900">
                    <UserCheck className="h-3.5 w-3.5 text-slate-500" />
                    {detailVendor.picName}
                  </div>
                  {detailVendor.phone && (
                    <div className="flex items-center gap-1.5 font-mono text-slate-700">
                      <Phone className="h-3.5 w-3.5 text-slate-400" />
                      {detailVendor.phone}
                    </div>
                  )}
                  {detailVendor.email && (
                    <div className="flex items-center gap-1.5 text-slate-700">
                      <Mail className="h-3.5 w-3.5 text-slate-400" />
                      <span className="truncate">{detailVendor.email}</span>
                    </div>
                  )}
                  <div className="text-slate-700">
                    <span className="text-slate-500">{vTxt.detailBankLabel}</span>{' '}
                    <span className="font-mono">{detailVendor.bankAccount || '-'}</span>
                  </div>
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3.5 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-900">
                    {vTxt.detailContractSection}
                  </div>
                  <div className="text-slate-700">
                    <span className="text-slate-500">{vTxt.detailContractNoLabel}</span>{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {detailVendor.contractNo || '-'}
                    </span>
                  </div>
                  <div className="text-slate-700">
                    <span className="text-slate-500">{vTxt.detailContractPeriodLabel}</span>{' '}
                    <span className="font-mono">
                      {detailVendor.contractStartDate || '...'} s/d{' '}
                      {detailVendor.contractEndDate || '...'}
                    </span>
                  </div>
                  <div className="pt-1 font-mono text-sm font-semibold text-emerald-800 tabular-nums">
                    {formatCompactIDR(activeDetailMetrics.remainingContract, language)} /{' '}
                    {formatCompactIDR(detailVendor.contractValue, language)}
                  </div>
                </div>
              </div>

              {/* Bound Expense History */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  {vTxt.detailExpenseHistoryTitle(activeDetailMetrics.boundExpenses.length)}
                </h3>
                {activeDetailMetrics.boundExpenses.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-300 p-5 text-center text-slate-500">
                    {vTxt.detailExpenseEmpty}
                  </div>
                ) : (
                  <div className="overflow-x-auto scroll-thin rounded-md border border-slate-200">
                    <table className="w-full min-w-[700px] border-collapse text-left text-xs text-slate-700">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <th className="min-w-[96px] px-3 py-2">{vTxt.colHistDate}</th>
                          <th className="min-w-[125px] px-3 py-2">{vTxt.colHistReceipt}</th>
                          <th className="min-w-[130px] px-3 py-2">{vTxt.colHistCategory}</th>
                          <th className="min-w-[200px] px-3 py-2">{vTxt.colHistDesc}</th>
                          <th className="min-w-[115px] px-3 py-2">{vTxt.colHistProject}</th>
                          <th className="min-w-[130px] px-3 py-2 text-right">
                            {vTxt.colHistAmount}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeDetailMetrics.boundExpenses.map((exp) => {
                          const proj = exp.projectId
                            ? projects.find((p) => p.id === exp.projectId)
                            : undefined;
                          return (
                            <tr key={exp.id} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 font-mono whitespace-nowrap">{exp.date}</td>
                              <td className="px-3 py-2 font-mono font-semibold text-rose-800 whitespace-nowrap">
                                {exp.receiptNo}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {t.domain.expenseCategories[exp.category] || exp.category}
                              </td>
                              <td className="max-w-xs px-3 py-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="line-clamp-2 text-slate-900">
                                    {exp.description}
                                  </span>
                                  <DualControlStatusBadge status={exp.approvalStatus} />
                                </div>
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-blue-700 whitespace-nowrap">
                                {proj ? proj.code : '-'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatIDR(exp.realizedAmount, language)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Linked Unit Prices & AHSP */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  {vTxt.detailCatalogTitle(
                    activeDetailMetrics.linkedUnitPrices.length,
                    activeDetailMetrics.linkedAhsps.length,
                  )}
                </h3>
                {activeDetailMetrics.linkedUnitPrices.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-300 p-5 text-center text-slate-500">
                    {vTxt.detailCatalogEmpty}
                  </div>
                ) : (
                  <div className="overflow-x-auto scroll-thin rounded-md border border-slate-200">
                    <table className="w-full min-w-[640px] border-collapse text-left text-xs text-slate-700">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <th className="min-w-[90px] px-3 py-2">{vTxt.colCatCode}</th>
                          <th className="min-w-[200px] px-3 py-2">{vTxt.colCatItem}</th>
                          <th className="min-w-[100px] px-3 py-2">{vTxt.colCatCategory}</th>
                          <th className="min-w-[130px] px-3 py-2 text-right">
                            {vTxt.colCatBasePrice}
                          </th>
                          <th className="min-w-[180px] px-3 py-2">{vTxt.colCatAhspUsed}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeDetailMetrics.linkedUnitPrices.map((up) => {
                          const usedIn = activeDetailMetrics.linkedAhsps.filter((a) =>
                            a.components.some((c) => c.unitPriceId === up.id),
                          );
                          return (
                            <tr key={up.id} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 font-mono font-semibold text-slate-700 whitespace-nowrap">
                                {up.code}
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-900">{up.name}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {t.domain.categories[up.category]}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                {formatIDR(up.basePrice, language)} / {up.unit}
                              </td>
                              <td className="px-3 py-2 text-[11px] text-slate-600">
                                {usedIn.length > 0
                                  ? usedIn.map((a) => a.code).join(', ')
                                  : '-'}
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
          </div>
        </div>
      )}

      {/* Add / Edit Vendor Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingVendor ? vTxt.modalEditTitle : vTxt.modalAddTitle}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs"
            >
              {formError && (
                <div
                  role="alert"
                  className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldCode}
                  </label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={vTxt.fieldCodePlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldName}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={vTxt.fieldNamePlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldType}
                  </label>
                  <select
                    value={vendorType}
                    onChange={(e) => setVendorType(e.target.value as VendorType)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {VENDOR_TYPES.map((vt) => (
                      <option key={vt} value={vt}>
                        {vTxt.types[vt]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldQualification}
                  </label>
                  <select
                    value={qualification}
                    onChange={(e) => setQualification(e.target.value as VendorQualification)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {VENDOR_QUALIFICATIONS.map((vq) => (
                      <option key={vq} value={vq}>
                        {vTxt.qualifications[vq]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldStatus}
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as VendorStatus)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {VENDOR_STATUSES.map((vs) => (
                      <option key={vs} value={vs}>
                        {vTxt.statuses[vs]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldSpecialization}
                  </label>
                  <input
                    type="text"
                    required
                    value={specialization}
                    onChange={(e) => setSpecialization(e.target.value)}
                    placeholder={vTxt.fieldSpecializationPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldNpwp}
                  </label>
                  <input
                    type="text"
                    value={npwp}
                    onChange={(e) => setNpwp(e.target.value)}
                    placeholder={vTxt.fieldNpwpPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldPicName}
                  </label>
                  <input
                    type="text"
                    required
                    value={picName}
                    onChange={(e) => setPicName(e.target.value)}
                    placeholder={vTxt.fieldPicNamePlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldPhone}
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={vTxt.fieldPhonePlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldEmail}
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={vTxt.fieldEmailPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldBankAccount}
                  </label>
                  <input
                    type="text"
                    value={bankAccount}
                    onChange={(e) => setBankAccount(e.target.value)}
                    placeholder={vTxt.fieldBankAccountPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldAddress}
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={vTxt.fieldAddressPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldContractNo}
                  </label>
                  <input
                    type="text"
                    value={contractNo}
                    onChange={(e) => setContractNo(e.target.value)}
                    placeholder={vTxt.fieldContractNoPlaceholder}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldContractValue}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={contractValue}
                    onChange={(e) => setContractValue(Number(e.target.value) || 0)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldContractStart}
                  </label>
                  <input
                    type="date"
                    value={contractStartDate}
                    onChange={(e) => setContractStartDate(e.target.value)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-700">
                    {vTxt.fieldContractEnd}
                  </label>
                  <input
                    type="date"
                    value={contractEndDate}
                    onChange={(e) => setContractEndDate(e.target.value)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-700">
                  {vTxt.fieldNotes}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={vTxt.fieldNotesPlaceholder}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {submitting
                    ? t.common.saving
                    : editingVendor
                      ? vTxt.saveChangesBtn
                      : vTxt.saveVendorBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
});
