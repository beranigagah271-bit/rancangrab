import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  FolderKanban,
  Search,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  CompanyAccountingState,
  HrEmployee,
  PipelineDeal,
  RabProject,
  UserRole,
} from '../types/rab.ts';
import { formatCompactIDR } from '../utils/calculations.ts';
import { canAccessView, getRolePermissions } from '../utils/rbac.ts';

export type GlobalSearchSelection =
  | { kind: 'project'; projectId: string }
  | { kind: 'pipeline'; query: string }
  | { kind: 'hr_employee'; employeeId: string; fullName: string }
  | { kind: 'vendor'; query: string }
  | { kind: 'income'; query: string }
  | { kind: 'expense'; query: string }
  | { kind: 'journal'; query: string };

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  userRole: UserRole;
  projects: RabProject[];
  pipelineDeals?: PipelineDeal[];
  hrEmployees?: HrEmployee[];
  accounting?: CompanyAccountingState | null;
  onSelectResult: (selection: GlobalSearchSelection) => void;
}

interface SearchHit {
  key: string;
  section: 'pipeline' | 'projects' | 'personnel' | 'vendors' | 'transactions';
  kindLabel: string;
  title: string;
  subtitle: string;
  metaRight?: string;
  badgeClass: string;
  selection: GlobalSearchSelection;
}

export const GlobalSearchModal = memo(function GlobalSearchModal({
  open,
  onClose,
  userRole,
  projects,
  pipelineDeals = [],
  hrEmployees = [],
  accounting,
  onSelectResult,
}: GlobalSearchModalProps) {
  const { t, language } = useLanguage();
  const gs = t.globalSearch;
  const perms = useMemo(() => getRolePermissions(userRole), [userRole]);
  const isPmExclusive = perms.isPmExclusiveMode;
  const canSearchPipeline = canAccessView(userRole, 'pipeline');
  const canSearchProjects = userRole !== 'HR';
  const canSearchAccounting = !isPmExclusive && userRole !== 'HR' && Boolean(accounting);
  const canSearchHr = canAccessView(userRole, 'hr_payroll');

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);
    return () => window.clearTimeout(timer);
  }, [open]);

  const hits = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: SearchHit[] = [];

    // 0. Pipeline Deals (PM sees Won-only; Admin/Estimator sees all stages)
    if (canSearchPipeline) {
      const matchedPipeline = pipelineDeals
        .filter((d) => {
          if (isPmExclusive && d.stage !== 'won') return false;
          return (
            d.prospectCode.toLowerCase().includes(q) ||
            d.clientName.toLowerCase().includes(q) ||
            d.projectName.toLowerCase().includes(q) ||
            (d.picName || '').toLowerCase().includes(q) ||
            (d.location || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 6);

      for (const d of matchedPipeline) {
        results.push({
          key: `pip-${d.id}`,
          section: 'pipeline',
          kindLabel: gs.kindPipeline,
          title: `${d.prospectCode} — ${d.projectName}`,
          subtitle: [d.clientName, d.picName, t.pipeline.stages[d.stage]?.shortLabel || d.stage]
            .filter(Boolean)
            .join(' · '),
          metaRight: formatCompactIDR(d.estimatedValue, language),
          badgeClass: 'border-cyan-200 bg-cyan-50 text-cyan-800',
          selection: { kind: 'pipeline', query: d.prospectCode },
        });
      }
    }

    // 1. Projects (Admin, Estimator, PM)
    if (canSearchProjects) {
      const matchedProjects = projects
        .filter((p) => {
          return (
            p.code.toLowerCase().includes(q) ||
            p.name.toLowerCase().includes(q) ||
            (p.location || '').toLowerCase().includes(q) ||
            (p.client || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 8);

      for (const p of matchedProjects) {
        results.push({
          key: `proj-${p.id}`,
          section: 'projects',
          kindLabel: gs.kindProject,
          title: `${p.code} — ${p.name}`,
          subtitle: [p.location, p.client].filter(Boolean).join(' · '),
          metaRight: t.domain.projectStatuses[p.status] || p.status,
          badgeClass: 'border-blue-200 bg-blue-50 text-blue-800',
          selection: { kind: 'project', projectId: p.id },
        });
      }
    }

    // 1b. HR Employees (strictly non-salary metadata only)
    if (canSearchHr) {
      const matchedEmployees = hrEmployees
        .filter((emp) => {
          return (
            emp.employeeCode.toLowerCase().includes(q) ||
            emp.fullName.toLowerCase().includes(q) ||
            emp.nik.toLowerCase().includes(q) ||
            emp.position.toLowerCase().includes(q) ||
            emp.department.toLowerCase().includes(q) ||
            emp.jobDescription.orgUnit.toLowerCase().includes(q)
          );
        })
        .slice(0, 6);

      for (const emp of matchedEmployees) {
        results.push({
          key: `emp-${emp.id}`,
          section: 'personnel',
          kindLabel: gs.kindEmployee,
          title: `${emp.employeeCode} — ${emp.fullName}`,
          subtitle: [emp.position, emp.department, emp.jobDescription.orgUnit]
            .filter(Boolean)
            .join(' · '),
          metaRight: t.hr.statuses[emp.employmentStatus] || emp.employmentStatus,
          badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
          selection: { kind: 'hr_employee', employeeId: emp.id, fullName: emp.fullName },
        });
      }
    }

    // 2. Vendors & Accounting Transactions (restricted from PM and HR roles)
    if (canSearchAccounting && accounting) {
      const matchedVendors = (accounting.vendors || [])
        .filter((v) => {
          return (
            v.code.toLowerCase().includes(q) ||
            v.name.toLowerCase().includes(q) ||
            (v.specialization || '').toLowerCase().includes(q) ||
            (v.picName || '').toLowerCase().includes(q) ||
            (v.contractNo || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 6);

      for (const v of matchedVendors) {
        results.push({
          key: `vendor-${v.id}`,
          section: 'vendors',
          kindLabel: gs.kindVendor,
          title: `${v.code} — ${v.name}`,
          subtitle: [t.vendors.types[v.vendorType], v.specialization, v.picName]
            .filter(Boolean)
            .join(' · '),
          metaRight: formatCompactIDR(v.contractValue, language),
          badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
          selection: { kind: 'vendor', query: v.code || v.name },
        });
      }

      const matchedIncomes = accounting.incomes
        .filter((inc) => {
          return (
            inc.transactionNo.toLowerCase().includes(q) ||
            inc.source.toLowerCase().includes(q) ||
            inc.description.toLowerCase().includes(q) ||
            (inc.periodLabel || '').toLowerCase().includes(q)
          );
        })
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 6);

      for (const inc of matchedIncomes) {
        results.push({
          key: `inc-${inc.id}`,
          section: 'transactions',
          kindLabel: gs.kindIncome,
          title: `${inc.transactionNo} — ${inc.source}`,
          subtitle: `${inc.date} · ${inc.description}`,
          metaRight: `+${formatCompactIDR(inc.realizedAmount, language)}`,
          badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
          selection: { kind: 'income', query: inc.transactionNo },
        });
      }

      const matchedExpenses = accounting.expenses
        .filter((exp) => {
          return (
            exp.receiptNo.toLowerCase().includes(q) ||
            exp.description.toLowerCase().includes(q) ||
            (exp.vendorName || '').toLowerCase().includes(q) ||
            (exp.proofNote || '').toLowerCase().includes(q)
          );
        })
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 6);

      for (const exp of matchedExpenses) {
        results.push({
          key: `exp-${exp.id}`,
          section: 'transactions',
          kindLabel: gs.kindExpense,
          title: `${exp.receiptNo} — ${exp.description}`,
          subtitle: [exp.date, exp.vendorName, t.domain.expenseCategories[exp.category]]
            .filter(Boolean)
            .join(' · '),
          metaRight: `-${formatCompactIDR(exp.realizedAmount, language)}`,
          badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
          selection: { kind: 'expense', query: exp.receiptNo },
        });
      }

      const matchedJournals = (accounting.journalEntries || [])
        .filter((j) => {
          return (
            j.journalNo.toLowerCase().includes(q) ||
            (j.referenceNo || '').toLowerCase().includes(q) ||
            j.description.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5);

      for (const j of matchedJournals) {
        const debitTotal = j.lines.reduce((s, l) => s + l.debit, 0);
        results.push({
          key: `jrn-${j.id}`,
          section: 'transactions',
          kindLabel: gs.kindJournal,
          title: `${j.journalNo} — ${j.description}`,
          subtitle: [j.date, j.referenceNo].filter(Boolean).join(' · '),
          metaRight: formatCompactIDR(debitTotal, language),
          badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
          selection: { kind: 'journal', query: j.journalNo },
        });
      }
    }

    return results;
  }, [
    query,
    projects,
    pipelineDeals,
    hrEmployees,
    accounting,
    isPmExclusive,
    canSearchPipeline,
    canSearchProjects,
    canSearchAccounting,
    canSearchHr,
    gs,
    t,
    language,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' && hits.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % hits.length);
      } else if (e.key === 'ArrowUp' && hits.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + hits.length) % hits.length);
      } else if (e.key === 'Enter' && hits[activeIndex]) {
        e.preventDefault();
        onSelectResult(hits[activeIndex].selection);
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, hits, activeIndex, onClose, onSelectResult]);

  if (!open) return null;

  const grouped: {
    id: SearchHit['section'];
    label: string;
    items: (SearchHit & { flatIdx: number })[];
  }[] = (
    [
      { id: 'pipeline' as const, label: gs.sectionPipeline },
      { id: 'projects' as const, label: gs.sectionProjects },
      { id: 'personnel' as const, label: gs.sectionPersonnel },
      { id: 'vendors' as const, label: gs.sectionVendors },
      { id: 'transactions' as const, label: gs.sectionTransactions },
    ]
  )
    .map((sec) => ({
      ...sec,
      items: hits
        .map((h, idx) => ({ ...h, flatIdx: idx }))
        .filter((h) => h.section === sec.id),
    }))
    .filter((sec) => sec.items.length > 0);

  const renderSectionIcon = (selection: GlobalSearchSelection) => {
    if (selection.kind === 'pipeline') return <TrendingUp className="h-4 w-4 text-cyan-700" />;
    if (selection.kind === 'project') return <FolderKanban className="h-4 w-4 text-blue-700" />;
    if (selection.kind === 'hr_employee') return <Users className="h-4 w-4 text-indigo-700" />;
    if (selection.kind === 'vendor') return <Building2 className="h-4 w-4 text-sky-700" />;
    if (selection.kind === 'income') return <ArrowDownLeft className="h-4 w-4 text-emerald-700" />;
    if (selection.kind === 'expense') return <ArrowUpRight className="h-4 w-4 text-rose-700" />;
    return <BookOpen className="h-4 w-4 text-indigo-700" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-12 sm:pt-20"
      role="dialog"
      aria-modal="true"
      aria-label={gs.modalTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-2xl">
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isPmExclusive ? gs.inputPlaceholderPm : gs.inputPlaceholder}
            className="min-w-0 flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t.common.close}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] font-medium text-slate-600 hover:bg-slate-100"
          >
            {gs.escHint}
          </button>
        </div>

        {/* Search Results Body */}
        <div className="flex-1 overflow-y-auto scroll-thin p-3">
          {!query.trim() ? (
            <div className="px-4 py-10 text-center">
              <Search className="mx-auto h-7 w-7 text-slate-300" />
              <div className="mt-2.5 text-xs font-semibold text-slate-800">
                {gs.emptyPromptTitle}
              </div>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                {isPmExclusive ? gs.emptyPromptDescPm : gs.emptyPromptDesc}
              </p>
            </div>
          ) : hits.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <div className="text-xs font-semibold text-slate-800">{gs.noResultsTitle}</div>
              <p className="mt-1 text-xs text-slate-500">{gs.noResultsHint}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {grouped.map((sec) => (
                <div key={sec.id}>
                  <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {sec.label}
                  </div>
                  <div className="space-y-1">
                    {sec.items.map((item) => {
                      const isSelected = item.flatIdx === activeIndex;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onMouseEnter={() => setActiveIndex(item.flatIdx)}
                          onClick={() => {
                            onSelectResult(item.selection);
                            onClose();
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? 'border-blue-300 bg-blue-50/70'
                              : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <div className="mt-0.5 shrink-0">
                              {renderSectionIcon(item.selection)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${item.badgeClass}`}
                                >
                                  {item.kindLabel}
                                </span>
                                <span className="truncate text-xs font-semibold text-slate-900">
                                  {item.title}
                                </span>
                              </div>
                              {item.subtitle && (
                                <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {item.metaRight && (
                              <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                                {item.metaRight}
                              </span>
                            )}
                            <ArrowRight
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isSelected ? 'text-blue-700' : 'text-slate-300'
                              }`}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Keyboard Hints */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            <span>{gs.navHint}</span>
            <span>{gs.enterHint}</span>
          </div>
          {query.trim() && (
            <span className="font-mono font-medium text-slate-600 tabular-nums">
              {gs.resultsCount(hits.length)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});
