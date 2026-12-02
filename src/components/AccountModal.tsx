import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  KeyRound,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type {
  AuthUser,
  BackupRestoreResult,
  EcosystemBackupPayload,
  UserRole,
} from '../types/rab.ts';

export type AccountModalTab = 'password' | 'users' | 'backup';

interface AccountModalProps {
  currentUser: AuthUser;
  authToken: string;
  defaultTab?: AccountModalTab;
  onBackupRestored?: (result: BackupRestoreResult) => void;
  onClose: () => void;
  onSessionInvalid: () => void;
}

export function AccountModal({
  currentUser,
  authToken,
  defaultTab = 'password',
  onBackupRestored,
  onClose,
  onSessionInvalid,
}: AccountModalProps) {
  const { t } = useLanguage();
  const am = t.accountingExtra.accountModal;
  const isAdmin = currentUser.role === 'Administrator';
  const [activeTab, setActiveTab] = useState<AccountModalTab>(
    isAdmin ? defaultTab : 'password',
  );

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // Admin user management state
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('Estimator');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  // Admin Backup & Restore JSON state
  const [exportingBackup, setExportingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupSuccess, setBackupSuccess] = useState<string | null>(null);
  const [selectedBackupFileName, setSelectedBackupFileName] = useState<string>('');
  const [parsedBackup, setParsedBackup] = useState<EcosystemBackupPayload | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setActiveTab(isAdmin ? defaultTab : 'password');
  }, [defaultTab, isAdmin]);

  useEffect(() => {
    if (!isAdmin || activeTab !== 'users') return;
    let cancelled = false;
    setLoadingUsers(true);
    setUsersError(null);
    fetch('/api/auth/users', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onSessionInvalid();
          return;
        }
        const data = (await res.json()) as { users?: AuthUser[]; error?: string };
        if (!res.ok) throw new Error(data.error || am.errLoadUsers);
        if (!cancelled) setUsers(data.users || []);
      })
      .catch((err) => {
        if (!cancelled) setUsersError(err instanceof Error ? err.message : am.errLoadUsers);
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, activeTab, authToken, onSessionInvalid, am.errLoadUsers]);

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword || !newPassword) {
      setPwError(t.login.errRequiredCredentials);
      return;
    }
    if (newPassword.length < 6) {
      setPwError(am.errPwMin6);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError(am.errPwMismatch);
      return;
    }

    setPwSaving(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (res.status === 401) {
        onSessionInvalid();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error || am.errPwChangeFailed);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwSuccess(am.pwChangedSuccess);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : am.errPwChangeFailed);
    } finally {
      setPwSaving(false);
    }
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    setUsersError(null);
    const trimmedName = newFullName.trim();
    const trimmedUsername = newUsername.trim().toLowerCase();
    if (!trimmedName || trimmedUsername.length < 3 || newUserPassword.length < 6) {
      setUsersError(am.errAddUser);
      return;
    }
    setCreatingUser(true);
    try {
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          username: trimmedUsername,
          fullName: trimmedName,
          role: newRole,
          password: newUserPassword,
        }),
      });
      if (res.status === 401) {
        onSessionInvalid();
        return;
      }
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok) throw new Error(data.error || am.errAddUser);
      if (data.user) {
        setUsers((prev) => [...prev, data.user!]);
      }
      setNewUsername('');
      setNewFullName('');
      setNewUserPassword('');
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : am.errAddUser);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (id: string) => {
    setUsersError(null);
    try {
      const res = await fetch(`/api/auth/users/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        onSessionInvalid();
        return;
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || am.errDeleteUser);
      setUsers((prev) => prev.filter((u) => u.id !== id));
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : am.errDeleteUser);
    }
  };

  const handleExportBackupJson = async () => {
    setBackupError(null);
    setBackupSuccess(null);
    setExportingBackup(true);
    try {
      const res = await fetch('/api/backup/export', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        onSessionInvalid();
        return;
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || am.exportFailed);
      }
      const text = await res.text();
      const parsed = JSON.parse(text) as EcosystemBackupPayload;
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const dateTag = new Date().toISOString().slice(0, 10);
      const link = document.createElement('a');
      link.href = url;
      link.download = `BACKUP_ECOSYSTEM_${dateTag}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setBackupSuccess(
        am.backupExportSuccessDetailed(
          parsed.modules.rabDatabase.projects.length,
          parsed.modules.accounting.initialCapitals.length +
            parsed.modules.accounting.incomes.length +
            parsed.modules.accounting.expenses.length,
          parsed.modules.loanLedger?.loans.length ?? 0,
        ),
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : am.exportFailed);
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSelectBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setBackupError(null);
    setBackupSuccess(null);
    setParsedBackup(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedBackupFileName('');
      return;
    }
    setSelectedBackupFileName(file.name);

    try {
      const text = await file.text();
      const json = JSON.parse(text) as Partial<EcosystemBackupPayload>;
      if (
        json.format !== 'rancangrab-ecosystem-backup' ||
        json.schemaVersion !== 1 ||
        !json.modules?.rabDatabase ||
        !json.modules?.accounting ||
        typeof json.integrityChecksum !== 'string'
      ) {
        throw new Error(am.errBackupInvalidStructure);
      }
      setParsedBackup(json as EcosystemBackupPayload);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : am.errReadBackupFile);
      setParsedBackup(null);
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!parsedBackup) return;
    setBackupError(null);
    setBackupSuccess(null);
    setRestoringBackup(true);
    try {
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(parsedBackup),
      });
      if (res.status === 401) {
        onSessionInvalid();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | (BackupRestoreResult & { error?: string })
        | null;
      if (!res.ok || !data?.dbState) {
        throw new Error(data?.error || am.restoreFailed);
      }

      onBackupRestored?.(data);
      setBackupSuccess(
        am.backupRestoreSuccessDetailed(
          data.projectsCount,
          data.unitPricesCount,
          data.ahspRecipesCount,
          data.capitalsCount,
          data.incomesCount,
          data.expensesCount,
          data.loanFacilitiesCount,
        ),
      );
      setParsedBackup(null);
      setSelectedBackupFileName('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : am.restoreFailed);
    } finally {
      setRestoringBackup(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="account-modal-title" className="text-base font-semibold text-slate-900">
              {am.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {currentUser.fullName} · <span className="font-mono">@{currentUser.username}</span> ·{' '}
              {t.domain.userRoles[currentUser.role] || currentUser.role}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={am.closeAria}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto scroll-thin p-6">
          {isAdmin && (
            <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'password'}
                onClick={() => setActiveTab('password')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'password'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {am.tabPassword}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'users'}
                onClick={() => setActiveTab('users')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'users'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                {am.tabUsers}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'backup'}
                onClick={() => setActiveTab('backup')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'backup'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileJson className="h-3.5 w-3.5" />
                {am.tabBackup}
              </button>
            </div>
          )}

          {activeTab === 'password' && (
            <form onSubmit={handleChangePassword} className="space-y-4">
              {pwError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {pwError}
                </div>
              )}
              {pwSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{pwSuccess}</span>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <ShieldCheck className="h-4 w-4 text-blue-700" />
                  {am.accessHeading(t.domain.userRoles[currentUser.role] || currentUser.role)}
                </div>
                {currentUser.role === 'Administrator' ? (
                  <p className="leading-relaxed">{am.roleDescAdmin}</p>
                ) : currentUser.role === 'HR' ? (
                  <p className="leading-relaxed">{am.roleDescHr}</p>
                ) : currentUser.role === 'Estimator' ? (
                  <p className="leading-relaxed">{am.roleDescEstimator}</p>
                ) : (
                  <p className="leading-relaxed">{am.roleDescPm}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="pw-current"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  {am.currentPwLabel}
                </label>
                <input
                  id="pw-current"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={am.currentPwPlaceholder}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pw-new"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    {am.newPwLabel}
                  </label>
                  <input
                    id="pw-new"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={am.newPwPlaceholder}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="pw-confirm"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    {am.confirmPwLabel}
                  </label>
                  <input
                    id="pw-confirm"
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder={am.confirmPwPlaceholder}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.close}
                </button>
                <button
                  type="submit"
                  disabled={pwSaving}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {pwSaving ? t.common.saving : am.savePwBtn}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'users' && isAdmin && (
            <div className="space-y-5">
              {usersError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {usersError}
                </div>
              )}

              <form
                onSubmit={handleAddUser}
                className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900">
                    {am.addUserTitle}
                  </div>
                  <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                    {am.userFormBadge}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  {am.usersPolicyNotice}
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder={am.fullNamePlaceholder}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder={am.usernamePlaceholder}
                    autoCapitalize="none"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="Estimator">{am.roleEstimatorLabel}</option>
                    <option value="Project Manager">{am.rolePmLabel}</option>
                    <option value="HR">{am.roleHrLabel}</option>
                  </select>
                  <input
                    type="password"
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    placeholder={am.passwordMinPlaceholder}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingUser}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {creatingUser ? am.submittingUserBtn : am.submitUserBtn}
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto scroll-thin rounded-lg border border-slate-200">
                <table className="min-w-[540px] w-full border-collapse text-left text-xs text-slate-700">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="min-w-[180px] px-3.5 py-2.5">{am.colNameUsername}</th>
                      <th className="min-w-[130px] px-3.5 py-2.5">{am.colRole}</th>
                      <th className="min-w-[120px] px-3.5 py-2.5">{am.colStatus}</th>
                      <th className="min-w-[90px] px-3.5 py-2.5 text-right">{am.colAction}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {loadingUsers ? (
                      <tr>
                        <td colSpan={4} className="px-3.5 py-4 text-center text-slate-500">
                          {am.loadingUsers}
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isSelf = u.id === currentUser.id;
                        const statusLabel =
                          u.status === 'pending_approval'
                            ? am.statusPendingApproval
                            : u.status === 'rejected'
                              ? am.statusRejected
                              : am.statusActive;
                        const statusClass =
                          u.status === 'pending_approval'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : u.status === 'rejected'
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700';
                        return (
                          <tr key={u.id} className="hover:bg-slate-50">
                            <td className="max-w-[200px] px-3.5 py-2.5">
                              <div
                                className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                                title={u.fullName}
                              >
                                {u.fullName}
                              </div>
                              <div
                                className="truncate font-mono text-slate-500"
                                title={`@${u.username}`}
                              >
                                @{u.username}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                              {t.domain.userRoles[u.role] || u.role}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span
                                className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${statusClass}`}
                              >
                                {statusLabel}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              {isSelf ? (
                                <span className="text-slate-400">{am.activeLabel}</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u.id)}
                                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-red-600 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {t.common.delete}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'backup' && isAdmin && (
            <div className="space-y-5">
              {backupError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{backupError}</span>
                </div>
              )}

              {backupSuccess && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{backupSuccess}</span>
                </div>
              )}

              {/* Export Section */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-slate-900">
                      {am.backupSection1Title}
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-600">
                      {am.backupSection1Desc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportBackupJson}
                    disabled={exportingBackup}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exportingBackup ? am.preparingJsonBtn : am.downloadBackupJsonBtn}
                  </button>
                </div>
              </div>

              {/* Import / Restore Section */}
              <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold text-slate-900">
                    {am.backupSection2Title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600">
                    {am.backupSection2Desc}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleSelectBackupFile}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:px-3.5 file:py-2 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
                  />
                </div>

                {parsedBackup && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-blue-200/70 pb-2">
                      <div className="text-xs font-semibold text-slate-900">
                        {am.backupPreviewTitle(selectedBackupFileName)}
                      </div>
                      <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                        {parsedBackup.exportedAt.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div>
                        <div className="text-[11px] text-slate-500">{am.projRabMetric}</div>
                        <div className="font-mono font-semibold tabular-nums text-slate-900">
                          {parsedBackup.modules.rabDatabase.projects.length}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">{am.hsdAhspMetric}</div>
                        <div className="font-mono font-semibold tabular-nums text-slate-900">
                          {parsedBackup.modules.rabDatabase.unitPrices.length} /{' '}
                          {parsedBackup.modules.rabDatabase.ahspRecipes.length}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">{am.accountingTrxMetric}</div>
                        <div className="font-mono font-semibold tabular-nums text-slate-900">
                          {parsedBackup.modules.accounting.initialCapitals.length +
                            parsedBackup.modules.accounting.incomes.length +
                            parsedBackup.modules.accounting.expenses.length}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">{am.loanFacilityMetric}</div>
                        <div className="font-mono font-semibold tabular-nums text-slate-900">
                          {parsedBackup.modules.loanLedger?.loans?.length || 0}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-600">
                      {am.exportedByLabel}{' '}
                      <span className="font-medium text-slate-900">
                        {parsedBackup.exportedBy?.fullName || '-'} (@
                        {parsedBackup.exportedBy?.username || '-'})
                      </span>{' '}
                      · {am.checksumLabel}{' '}
                      <span className="font-mono">
                        {parsedBackup.integrityChecksum.slice(0, 16)}...
                      </span>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleConfirmRestoreBackup}
                        disabled={restoringBackup}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {restoringBackup ? am.restoringAndSyncBtn : am.restoreAndSyncBtn}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* RBAC Matrix Reference */}
              <div className="overflow-x-auto scroll-thin rounded-lg border border-slate-200">
                <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800">
                  {am.rbacMatrixTitle}
                </div>
                <table className="min-w-[540px] w-full border-collapse text-left text-xs text-slate-700">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="min-w-[140px] px-3.5 py-2">{am.rbacColRole}</th>
                      <th className="min-w-[340px] px-3.5 py-2">{am.rbacColAuthority}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-slate-700">
                    <tr>
                      <td className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {t.domain.userRoles.Administrator}
                      </td>
                      <td className="px-3.5 py-2 leading-relaxed">{am.rbacAdminFull}</td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {t.domain.userRoles.Estimator}
                      </td>
                      <td className="px-3.5 py-2 leading-relaxed">{am.rbacEstimatorFull}</td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {t.domain.userRoles['Project Manager']}
                      </td>
                      <td className="px-3.5 py-2 leading-relaxed">{am.rbacPmFull}</td>
                    </tr>
                    <tr>
                      <td className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {t.domain.userRoles.HR}
                      </td>
                      <td className="px-3.5 py-2 leading-relaxed">{am.rbacHrFull}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

