import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { AuthUser, UserAccountStatus, UserRole } from '../types/rab.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';

interface DualControlUserViewProps {
  mode: 'maker' | 'checker';
  currentUser: AuthUser;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onPendingCountChange?: (count: number) => void;
  onQueueMutated?: () => void;
}

export function DualControlUserView({
  mode,
  currentUser,
  apiFetch,
  onPendingCountChange,
  onQueueMutated,
}: DualControlUserViewProps) {
  const { t } = useLanguage();
  const STATUS_BADGE: Record<UserAccountStatus, { label: string; badgeClass: string }> = {
    pending_approval: {
      label: t.common.pendingApproval,
      badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    },
    active: {
      label: t.dualControl.userView.activeApprovedLabel,
      badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    },
    rejected: {
      label: t.common.rejected,
      badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
    },
  };
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Maker form state (Administrator)
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<UserRole>('Estimator');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);

  // Checker review state (Estimator)
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/auth/users');
      const data = (await res.json()) as {
        users?: AuthUser[];
        pendingCount?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || t.dualControl.userView.loadUsersError);
      }
      const list = data.users || [];
      setUsers(list);
      onPendingCountChange?.(list.filter((u) => u.status === 'pending_approval').length);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.dualControl.userView.loadUsersError);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, onPendingCountChange, t.dualControl.userView.loadUsersError]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreatePendingUser = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedName = fullName.trim();
    const trimmedUser = username.trim().toLowerCase();
    if (trimmedName.length < 2) {
      setErrorMsg(t.dualControl.userView.nameRequiredError);
      return;
    }
    if (trimmedUser.length < 3) {
      setErrorMsg(t.dualControl.userView.usernameMinError);
      return;
    }
    if (password.length < 6) {
      setErrorMsg(t.dualControl.userView.passwordMinError);
      return;
    }

    setCreating(true);
    try {
      const res = await apiFetch('/api/auth/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: trimmedName,
          username: trimmedUser,
          role,
          password,
        }),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || t.dualControl.userView.createUserError);
      }
      const next = [...users, data.user];
      setUsers(next);
      onPendingCountChange?.(next.filter((u) => u.status === 'pending_approval').length);
      onQueueMutated?.();
      setFullName('');
      setUsername('');
      setPassword('');
      setRole('Estimator');
      setSuccessMsg(
        t.dualControl.userView.createUserSuccess(
          data.user.username,
          t.domain.userRoles[data.user.role] || data.user.role,
        ),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.dualControl.userView.createUserError);
    } finally {
      setCreating(false);
    }
  };

  const handleReviewUser = async (targetUser: AuthUser, decision: 'approve' | 'reject') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setReviewingId(targetUser.id);
    try {
      const note = notesById[targetUser.id]?.trim() || undefined;
      const res = await apiFetch(`/api/auth/users/${targetUser.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, note }),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || t.dualControl.userView.reviewUserError);
      }
      const next = users.map((u) => (u.id === targetUser.id ? data.user! : u));
      setUsers(next);
      onPendingCountChange?.(next.filter((u) => u.status === 'pending_approval').length);
      onQueueMutated?.();
      setNotesById((prev) => {
        const clone = { ...prev };
        delete clone[targetUser.id];
        return clone;
      });
      setSuccessMsg(
        decision === 'approve'
          ? t.dualControl.userView.approveUserSuccess(data.user.username)
          : t.dualControl.userView.rejectUserSuccess(data.user.username),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.dualControl.userView.reviewUserError);
    } finally {
      setReviewingId(null);
    }
  };

  const handleDeleteUser = async (target: AuthUser) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch(`/api/auth/users/${target.id}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || t.dualControl.userView.deleteError);
      }
      const next = users.filter((u) => u.id !== target.id);
      setUsers(next);
      onPendingCountChange?.(next.filter((u) => u.status === 'pending_approval').length);
      onQueueMutated?.();
      setSuccessMsg(t.dualControl.userView.deleteSuccess(target.username));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t.dualControl.userView.deleteError);
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending_approval');
  const activeUsers = users.filter((u) => u.status === 'active');
  const rejectedUsers = users.filter((u) => u.status === 'rejected');

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-700">
              <ShieldCheck className="h-4 w-4" />
              <span>
                {mode === 'maker'
                  ? t.dualControl.userView.makerEyebrow
                  : t.dualControl.userView.checkerEyebrow}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
              {mode === 'maker'
                ? t.dualControl.userView.makerTitle
                : t.dualControl.userView.checkerTitle}
            </h1>
            <p className="text-xs leading-relaxed text-slate-600">
              {mode === 'maker'
                ? t.dualControl.userView.makerSubtitle
                : t.dualControl.userView.checkerSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.common.reload}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span className="truncate" title={t.dualControl.userView.kpiTotalRegistered}>
              {t.dualControl.userView.kpiTotalRegistered}
            </span>
            <Users className="h-4 w-4 shrink-0 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {users.length}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-amber-200 bg-amber-50/40 p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-amber-800">
            <span className="truncate" title={t.dualControl.userView.kpiPendingApproval}>
              {t.dualControl.userView.kpiPendingApproval}
            </span>
            <Clock className="h-4 w-4 shrink-0 text-amber-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-900">
            {pendingUsers.length}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-emerald-800">
            <span className="truncate" title={t.dualControl.userView.kpiActiveAccounts}>
              {t.dualControl.userView.kpiActiveAccounts}
            </span>
            <UserCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-900">
            {activeUsers.length}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-rose-200 bg-rose-50/40 p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-rose-800">
            <span className="truncate" title={t.dualControl.userView.kpiRejected}>
              {t.dualControl.userView.kpiRejected}
            </span>
            <UserX className="h-4 w-4 shrink-0 text-rose-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-900">
            {rejectedUsers.length}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
        >
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* MAKER PANEL: ADMIN USER CREATION FORM */}
      {mode === 'maker' && (
        <CollapsibleSection
          title={t.dualControl.userView.makerFormTitle}
          subtitle={t.dualControl.userView.makerFormSubtitle}
          icon={<UserPlus className="h-4 w-4" />}
          summaryText={t.dualControl.userView.makerFormSummary}
          defaultOpen={true}
          collapseInCompact={true}
          bodyClassName="p-5"
        >
          <form onSubmit={handleCreatePendingUser} className="space-y-4">

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="maker-fullname"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.dualControl.userView.fullNameLabel}
              </label>
              <input
                id="maker-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t.dualControl.userView.fullNamePlaceholder}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="maker-username"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.dualControl.userView.usernameLabel}
              </label>
              <input
                id="maker-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t.dualControl.userView.usernamePlaceholder}
                autoCapitalize="none"
                spellCheck={false}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="maker-role"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.dualControl.userView.roleLabel}
              </label>
              <select
                id="maker-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                <option value="Estimator">{t.dualControl.userView.roleEstimatorOpt}</option>
                <option value="Project Manager">{t.dualControl.userView.rolePmOpt}</option>
                <option value="HR">{t.dualControl.userView.roleHrOpt}</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="maker-password"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                {t.dualControl.userView.tempPasswordLabel}
              </label>
              <input
                id="maker-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.dualControl.userView.tempPasswordPlaceholder}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {creating ? t.dualControl.userView.submittingMakerBtn : t.dualControl.userView.submitMakerBtn}
            </button>
          </div>
          </form>
        </CollapsibleSection>
      )}

      {/* CHECKER PANEL: ESTIMATOR APPROVAL QUEUE */}
      {mode === 'checker' && (
        <CollapsibleSection
          title={t.dualControl.userView.checkerQueueTitle(pendingUsers.length)}
          subtitle={t.dualControl.userView.checkerQueueSubtitle}
          icon={<Clock className="h-4 w-4 text-amber-600" />}
          summaryText={t.dualControl.userView.checkerQueueSummary(pendingUsers.length)}
          defaultOpen={true}
          collapseInCompact={false}
        >
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {t.dualControl.userView.loadingQueue}
            </div>
          ) : pendingUsers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {t.dualControl.userView.emptyCheckerQueue}
            </div>
          ) : (
            <div className="max-h-[360px] divide-y divide-slate-200 overflow-y-auto scroll-thin">
              {pendingUsers.map((pending) => {
                const isBusy = reviewingId === pending.id;
                const makerBy = pending.createdByUsername
                  ? `${pending.createdByName || t.domain.userRoles.Administrator} (@${pending.createdByUsername})`
                  : t.domain.userRoles.Administrator;
                return (
                  <div
                    key={pending.id}
                    className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="max-w-xs truncate text-sm font-semibold text-slate-900"
                          title={pending.fullName}
                        >
                          {pending.fullName}
                        </span>
                        <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                          @{pending.username}
                        </span>
                        <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
                          {t.dualControl.userView.targetRoleLabel}:{' '}
                          {t.domain.userRoles[pending.role] || pending.role}
                        </span>
                        <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          {t.common.pendingApproval}
                        </span>
                      </div>
                      <div className="text-xs leading-relaxed text-slate-500">
                        {t.dualControl.userView.submittedAtBy(pending.createdAt, makerBy)}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={notesById[pending.id] || ''}
                        onChange={(e) =>
                          setNotesById((prev) => ({ ...prev, [pending.id]: e.target.value }))
                        }
                        placeholder={t.dualControl.userView.reviewNotePlaceholder}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:w-56"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReviewUser(pending, 'approve')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t.dualControl.userView.approveBtn}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReviewUser(pending, 'reject')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-60 whitespace-nowrap"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {t.dualControl.userView.rejectBtn}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CollapsibleSection>
      )}

      {/* ALL USERS & DUAL CONTROL AUDIT TABLE */}
      <CollapsibleSection
        title={
          mode === 'maker'
            ? t.dualControl.userView.directoryTitle(users.length)
            : t.dualControl.userView.directorySubtitle
        }
        icon={<Users className="h-4 w-4" />}
        summaryText={t.dualControl.userView.directorySummary(users.length, activeUsers.length)}
        defaultOpen={true}
        collapseInCompact={mode === 'checker'}
      >
        <div className="max-h-[440px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="min-w-[190px] px-4 py-3">{t.dualControl.userView.colUser}</th>
                <th className="min-w-[125px] px-4 py-3">{t.dualControl.userView.colRole}</th>
                <th className="min-w-[130px] px-4 py-3">{t.dualControl.userView.colStatus}</th>
                <th className="min-w-[260px] px-4 py-3">{t.dualControl.userView.colAuditTrail}</th>
                {mode === 'maker' && (
                  <th className="min-w-[92px] px-4 py-3 text-right">{t.dualControl.userView.colAction}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={mode === 'maker' ? 5 : 4} className="px-4 py-6 text-center text-slate-500">
                    {t.dualControl.userView.loadingUsersTable}
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={mode === 'maker' ? 5 : 4} className="px-4 py-6 text-center text-slate-500">
                    {t.dualControl.userView.emptyUsersTable}
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const statusMeta = STATUS_BADGE[u.status || 'active'];
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="max-w-[220px] px-4 py-3">
                        <div
                          className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                          title={u.fullName}
                        >
                          {u.fullName}
                        </div>
                        <div
                          className="truncate font-mono text-[11px] text-slate-500"
                          title={`@${u.username}`}
                        >
                          @{u.username}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700 whitespace-nowrap">
                        {t.domain.userRoles[u.role] || u.role}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="max-w-md px-4 py-3 text-[11px] leading-relaxed text-slate-600 space-y-0.5">
                        <div>
                          {t.dualControl.userView.createdLabel}:{' '}
                          <span className="font-mono tabular-nums">{u.createdAt}</span>
                          {u.createdByUsername
                            ? ` · ${t.dualControl.userView.makerPrefix}: @${u.createdByUsername}`
                            : ` (${t.dualControl.userView.systemDefaultAccount})`}
                        </div>
                        {u.reviewedByUsername && (
                          <div className="break-words text-slate-700">
                            {t.dualControl.userView.checkerPrefix}:{' '}
                            <span className="font-medium">@{u.reviewedByUsername}</span>
                            {u.reviewedAt ? ` (${u.reviewedAt.slice(0, 10)})` : ''}
                            {u.reviewNote ? ` · "${u.reviewNote}"` : ''}
                          </div>
                        )}
                      </td>
                      {mode === 'maker' && (
                        <td className="px-4 py-3 text-right">
                          {isSelf ? (
                            <span className="text-[11px] text-slate-400">
                              {t.dualControl.userView.activeSessionLabel}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleDeleteUser(u)}
                              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {t.common.delete}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
    </div>
  );
}
