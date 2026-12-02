import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, MapPin, Search, ShieldCheck, User } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { AuditLogEntry, UserRole } from '../types/rab.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';

interface AuditHistoryViewProps {
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

function formatTimestampParts(
  iso: string,
  intlLocale: string,
): { dateStr: string; timeStr: string } {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return { dateStr: iso, timeStr: '' };
  }
  const dateStr = dt.toLocaleDateString(intlLocale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = dt.toLocaleTimeString(intlLocale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return { dateStr, timeStr };
}

export function AuditHistoryView({ apiFetch }: AuditHistoryViewProps) {
  const { t, intlLocale } = useLanguage();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'dual_control' | 'auth' | 'project_rab' | 'pricing' | 'accounting' | 'pipeline' | 'hr'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/audit-logs');
      if (!res.ok) throw new Error(t.dashboard.auditHistory.errLoad);
      const data = (await res.json()) as { logs: AuditLogEntry[] };
      setLogs(data.logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.dashboard.auditHistory.errLoad);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, t.dashboard.auditHistory.errLoad]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const metrics = useMemo(() => {
    const total = logs.length;
    const adminCount = logs.filter((l) => l.role === 'Administrator' || l.username === 'admin').length;
    const estimatorCount = logs.filter((l) => l.role === 'Estimator' || l.username === 'estimator').length;
    const editCount = logs.filter(
      (l) => l.category === 'project_rab' || l.category === 'ahsp' || l.category === 'unit_price',
    ).length;
    return { total, adminCount, estimatorCount, editCount };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (roleFilter !== 'all' && entry.role !== roleFilter) return false;
      if (categoryFilter === 'dual_control' && entry.category !== 'dual_control') return false;
      if (categoryFilter === 'auth' && entry.category !== 'auth' && entry.category !== 'account') {
        return false;
      }
      if (categoryFilter === 'project_rab' && entry.category !== 'project_rab') return false;
      if (categoryFilter === 'accounting' && entry.category !== 'accounting') return false;
      if (categoryFilter === 'pipeline' && entry.category !== 'pipeline') return false;
      if (categoryFilter === 'hr' && entry.category !== 'hr') return false;
      if (
        categoryFilter === 'pricing' &&
        entry.category !== 'unit_price' &&
        entry.category !== 'ahsp'
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        entry.username,
        entry.fullName,
        entry.role,
        entry.action,
        entry.targetName,
        entry.location,
        entry.ipAddress,
        entry.device,
        entry.dualControlRequestId || '',
        entry.makerUsername || '',
        entry.makerFullName || '',
        entry.checkerUsername || '',
        entry.checkerFullName || '',
        ...entry.changes.flatMap((c) => [c.field, c.before || '', c.after || '']),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [logs, roleFilter, categoryFilter, searchQuery]);

  const toggleExpand = (id: string) => {
    setExpandedRows((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {t.dashboard.auditHistory.title}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.dashboard.auditHistory.subtitle}</p>
        </div>

        <div className="shrink-0 self-start sm:self-auto">
          <NavigationControlBar onExtraRefresh={loadLogs} externalRefreshing={loading} />
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 bg-white p-4">
          <div
            className="truncate text-xs font-medium text-slate-500"
            title={t.dashboard.auditHistory.kpiTotalTitle}
          >
            {t.dashboard.auditHistory.kpiTotalTitle}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.total}
          </div>
          <div
            className="mt-1 truncate text-xs text-slate-500"
            title={t.dashboard.auditHistory.kpiTotalSub}
          >
            {t.dashboard.auditHistory.kpiTotalSub}
          </div>
        </div>
        <div className="min-w-0 bg-white p-4">
          <div
            className="truncate text-xs font-medium text-slate-500"
            title={t.dashboard.auditHistory.kpiAdminTitle}
          >
            {t.dashboard.auditHistory.kpiAdminTitle}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-blue-700">
            {metrics.adminCount}
          </div>
          <div
            className="mt-1 truncate text-xs text-slate-500"
            title={t.dashboard.auditHistory.kpiAdminSub}
          >
            {t.dashboard.auditHistory.kpiAdminSub}
          </div>
        </div>
        <div className="min-w-0 bg-white p-4">
          <div
            className="truncate text-xs font-medium text-slate-500"
            title={t.dashboard.auditHistory.kpiEstimatorTitle}
          >
            {t.dashboard.auditHistory.kpiEstimatorTitle}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
            {metrics.estimatorCount}
          </div>
          <div
            className="mt-1 truncate text-xs text-slate-500"
            title={t.dashboard.auditHistory.kpiEstimatorSub}
          >
            {t.dashboard.auditHistory.kpiEstimatorSub}
          </div>
        </div>
        <div className="min-w-0 bg-white p-4">
          <div
            className="truncate text-xs font-medium text-slate-500"
            title={t.dashboard.auditHistory.kpiEditTitle}
          >
            {t.dashboard.auditHistory.kpiEditTitle}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {metrics.editCount}
          </div>
          <div
            className="mt-1 truncate text-xs text-slate-500"
            title={t.dashboard.auditHistory.kpiEditSub}
          >
            {t.dashboard.auditHistory.kpiEditSub}
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <CollapsibleSection
        title={t.dashboard.auditHistory.filterTitle}
        icon={<Search className="h-4 w-4" />}
        summaryText={t.dashboard.auditHistory.filterSummary(filteredLogs.length, logs.length)}
        defaultOpen={true}
        collapseInCompact={true}
        bodyClassName="p-4 space-y-3"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.dashboard.auditHistory.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Role segmented filter */}
            <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: t.dashboard.auditHistory.roleAll },
                  { id: 'Administrator', label: t.dashboard.auditHistory.roleAdmin },
                  { id: 'Estimator', label: t.dashboard.auditHistory.roleEstimator },
                  { id: 'Project Manager', label: t.dashboard.auditHistory.rolePm },
                  { id: 'HR', label: t.dashboard.auditHistory.roleHr },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    roleFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Category segmented filter */}
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: t.dashboard.auditHistory.catAll },
                  { id: 'pipeline', label: t.dashboard.auditHistory.catPipeline },
                  { id: 'dual_control', label: t.dashboard.auditHistory.catDualControl },
                  { id: 'auth', label: t.dashboard.auditHistory.catAuth },
                  { id: 'project_rab', label: t.dashboard.auditHistory.catRab },
                  { id: 'pricing', label: t.dashboard.auditHistory.catPricing },
                  { id: 'accounting', label: t.dashboard.auditHistory.catAccounting },
                  { id: 'hr', label: t.dashboard.auditHistory.catHr },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    categoryFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </CollapsibleSection>

      {/* Audit Log Table */}
      <CollapsibleSection
        title={t.dashboard.auditHistory.tableTitle}
        icon={<ShieldCheck className="h-4 w-4" />}
        summaryText={t.dashboard.auditHistory.tableSummary(filteredLogs.length)}
        defaultOpen={true}
        collapseInCompact={false}
      >
        {error ? (
          <div className="p-8 text-center">
            <p className="text-xs font-medium text-red-700">{error}</p>
            <button
              type="button"
              onClick={loadLogs}
              className="mt-3 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              {t.common.retry}
            </button>
          </div>
        ) : loading && logs.length === 0 ? (
          <div className="space-y-3 p-6">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">{t.dashboard.auditHistory.emptyTitle}</p>
            <p className="mt-1 text-xs text-slate-500">{t.dashboard.auditHistory.emptyDesc}</p>
          </div>
        ) : (
          <div className="max-h-[500px] overflow-x-auto overflow-y-auto scroll-thin">
            <table className="w-full min-w-[980px] border-collapse text-left text-xs text-slate-700">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="min-w-[125px] px-4 py-3 whitespace-nowrap">
                    {t.dashboard.auditHistory.colTime}
                  </th>
                  <th className="min-w-[180px] px-4 py-3 whitespace-nowrap">
                    {t.dashboard.auditHistory.colUserRole}
                  </th>
                  <th className="min-w-[210px] px-4 py-3 whitespace-nowrap">
                    {t.dashboard.auditHistory.colLocationDevice}
                  </th>
                  <th className="min-w-[220px] px-4 py-3 whitespace-nowrap">
                    {t.dashboard.auditHistory.colActivityTarget}
                  </th>
                  <th className="min-w-[280px] px-4 py-3">
                    {t.dashboard.auditHistory.colEditedDetails}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 align-top">
                {filteredLogs.map((entry) => {
                  const { dateStr, timeStr } = formatTimestampParts(entry.timestamp, intlLocale);
                  const isExpanded = Boolean(expandedRows[entry.id]);
                  const visibleChanges = isExpanded ? entry.changes : entry.changes.slice(0, 3);
                  const hiddenCount = entry.changes.length - visibleChanges.length;

                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      {/* Waktu */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono font-medium tabular-nums text-slate-900">
                          <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{dateStr}</span>
                        </div>
                        <div className="mt-0.5 pl-5 font-mono tabular-nums text-slate-500">
                          {timeStr}
                        </div>
                      </td>

                      {/* Pengguna (Siapa) */}
                      <td className="max-w-[220px] px-4 py-3.5 whitespace-nowrap">
                        <div className="flex min-w-0 items-center gap-1.5 font-medium text-slate-900">
                          {entry.role === 'Administrator' ? (
                            <ShieldCheck className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                          ) : (
                            <User className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                          )}
                          <span className="truncate" title={entry.fullName}>
                            {entry.fullName}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate pl-5 text-slate-500">
                          <span className="font-mono text-slate-700">@{entry.username}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              entry.role === 'Administrator'
                                ? 'font-medium text-blue-700'
                                : 'font-medium text-emerald-700'
                            }
                          >
                            {t.domain.userRoles[entry.role] || entry.role}
                          </span>
                        </div>
                      </td>

                      {/* Tempat & Perangkat */}
                      <td className="min-w-[210px] max-w-[260px] px-4 py-3.5">
                        <div className="flex items-start gap-1.5 text-slate-900">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="line-clamp-2 leading-relaxed" title={entry.location}>
                            {entry.location}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate pl-5 text-slate-500" title={`IP ${entry.ipAddress} · ${entry.device}`}>
                          <span className="font-mono tabular-nums">IP {entry.ipAddress}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{entry.device}</span>
                        </div>
                      </td>

                      {/* Aktivitas & Target */}
                      <td className="min-w-[220px] max-w-xs px-4 py-3.5">
                        <div
                          className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                          title={entry.action}
                        >
                          {entry.action}
                        </div>
                        <div
                          className="mt-0.5 line-clamp-2 leading-relaxed text-slate-600"
                          title={entry.targetName}
                        >
                          {entry.targetName}
                        </div>
                        <div className="mt-0.5 truncate text-slate-400">
                          {t.dashboard.auditHistory.categories[entry.category]}
                          {entry.dualControlRequestId ? ` · ${entry.dualControlRequestId}` : ''}
                        </div>
                        {(entry.makerUsername || entry.checkerUsername) && (
                          <div className="mt-1.5 space-y-0.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] leading-relaxed text-slate-700">
                            {entry.makerUsername && (
                              <div>
                                <span className="font-semibold text-amber-800">{t.common.maker}:</span>{' '}
                                {entry.makerFullName} (
                                <span className="font-mono">@{entry.makerUsername}</span>)
                                {entry.makerSubmittedAt
                                  ? ` · ${formatTimestampParts(entry.makerSubmittedAt, intlLocale).dateStr} ${formatTimestampParts(entry.makerSubmittedAt, intlLocale).timeStr}`
                                  : ''}
                              </div>
                            )}
                            {entry.checkerUsername && (
                              <div>
                                <span className="font-semibold text-emerald-800">{t.common.checker}:</span>{' '}
                                {entry.checkerFullName} (
                                <span className="font-mono">@{entry.checkerUsername}</span>)
                                {entry.checkerReviewedAt
                                  ? ` · ${formatTimestampParts(entry.checkerReviewedAt, intlLocale).dateStr} ${formatTimestampParts(entry.checkerReviewedAt, intlLocale).timeStr}`
                                  : ''}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Detail Perubahan */}
                      <td className="px-4 py-3.5 min-w-[280px]">
                        {entry.changes.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="space-y-1.5">
                            {visibleChanges.map((ch, idx) => (
                              <div key={idx} className="leading-relaxed text-slate-700">
                                <span className="font-medium text-slate-900">{ch.field}: </span>
                                {ch.before && ch.after ? (
                                  <span>
                                    <span className="text-slate-500 line-through">{ch.before}</span>
                                    <span className="mx-1.5 text-slate-400">→</span>
                                    <span className="font-medium text-slate-900">{ch.after}</span>
                                  </span>
                                ) : ch.after ? (
                                  <span className="text-slate-800">{ch.after}</span>
                                ) : (
                                  <span className="text-red-700">{ch.before}</span>
                                )}
                              </div>
                            ))}
                            {hiddenCount > 0 && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(entry.id)}
                                className="text-xs font-medium text-blue-700 hover:underline"
                              >
                                {t.dashboard.auditHistory.showMoreChanges(hiddenCount)}
                              </button>
                            )}
                            {isExpanded && entry.changes.length > 3 && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(entry.id)}
                                className="text-xs font-medium text-slate-500 hover:underline"
                              >
                                {t.dashboard.auditHistory.collapseChanges}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}
