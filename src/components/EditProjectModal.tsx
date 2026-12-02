import { AlertTriangle, Copy, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ProjectSector, ProjectStatus, RabProject } from '../types/rab.ts';
import { validateProjectInput } from '../utils/validation.ts';

interface EditProjectModalProps {
  project: RabProject;
  canDelete: boolean;
  canDuplicate?: boolean;
  canSave?: boolean;
  onClose: () => void;
  onSaveProject: (updated: RabProject) => Promise<void>;
  onDuplicateProject: (project: RabProject) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onOpenIdentityDocs?: () => void;
}

export function EditProjectModal({
  project,
  canDelete,
  canDuplicate = true,
  canSave = true,
  onClose,
  onSaveProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenIdentityDocs,
}: EditProjectModalProps) {
  const { t, language } = useLanguage();
  const ep = t.modals.editProject;
  const sectorEntries = Object.entries(t.domain.sectors) as Array<
    [ProjectSector, { label: string; shortLabel: string; scopeHint: string }]
  >;

  const [code, setCode] = useState(project.code);
  const [name, setName] = useState(project.name);
  const [sector, setSector] = useState<ProjectSector>(project.sector);
  const [subType, setSubType] = useState(project.subType || '');
  const [client, setClient] = useState(project.client);
  const [location, setLocation] = useState(project.location);
  const [projectPicName, setProjectPicName] = useState(project.projectPicName || '');
  const [fieldPicName, setFieldPicName] = useState(project.fieldPicName || '');
  const [officePhone, setOfficePhone] = useState(project.officePhone || '');
  const [mobilePhone, setMobilePhone] = useState(project.mobilePhone || '');
  const [officeAddress, setOfficeAddress] = useState(project.officeAddress || '');
  const [regionalIndex, setRegionalIndex] = useState(project.regionalIndex);
  const [taxPercent, setTaxPercent] = useState(project.taxPercent);
  const [defaultOverheadPercent, setDefaultOverheadPercent] = useState(
    project.defaultOverheadPercent,
  );
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [startDate, setStartDate] = useState(project.startDate);
  const [endDate, setEndDate] = useState(project.endDate);

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setError(null);
    setSaving(true);
    try {
      const validated = validateProjectInput(
        {
          ...project,
          code,
          name,
          sector,
          subType: subType || undefined,
          client: client || t.validation.defaultClient,
          location: location || t.validation.defaultLocation,
          projectPicName: projectPicName || undefined,
          fieldPicName: fieldPicName || undefined,
          officePhone: officePhone || undefined,
          mobilePhone: mobilePhone || undefined,
          officeAddress: officeAddress || undefined,
          regionalIndex,
          taxPercent,
          defaultOverheadPercent,
          status,
          startDate,
          endDate,
        },
        language,
      );
      await onSaveProject({
        ...project,
        ...validated,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : ep.errUpdate);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!canDuplicate) return;
    setError(null);
    setSaving(true);
    try {
      await onDuplicateProject(project);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : ep.errDuplicate);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!canDelete) return;
    setError(null);
    setSaving(true);
    try {
      await onDeleteProject(project.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : ep.errDelete);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{ep.title}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{ep.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.codeLabel}</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.nameLabel}</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.sectorLabel}</label>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value as ProjectSector)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
              >
                {sectorEntries.map(([sectorId, opt]) => (
                  <option key={sectorId} value={sectorId}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.subTypeLabel}</label>
              <input
                type="text"
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                placeholder={ep.subTypePlaceholder}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.clientLabel}</label>
              <input
                type="text"
                value={client}
                onChange={(e) => setClient(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.locationLabel}</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">{ep.picBoxTitle}</span>
              {onOpenIdentityDocs && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenIdentityDocs();
                  }}
                  className="text-[11px] font-medium text-blue-700 hover:underline"
                >
                  {ep.attachIdDocsBtn(
                    (project.documents || []).filter((d) => d.category === 'dokumen_identitas').length,
                  )}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.picProjLabel}</label>
                <input
                  type="text"
                  value={projectPicName}
                  onChange={(e) => setProjectPicName(e.target.value)}
                  placeholder={ep.picProjPlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.picFieldLabel}</label>
                <input
                  type="text"
                  value={fieldPicName}
                  onChange={(e) => setFieldPicName(e.target.value)}
                  placeholder={ep.picFieldPlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.officePhoneLabel}</label>
                <input
                  type="tel"
                  value={officePhone}
                  onChange={(e) => setOfficePhone(e.target.value)}
                  placeholder={ep.officePhonePlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.mobilePhoneLabel}</label>
                <input
                  type="tel"
                  value={mobilePhone}
                  onChange={(e) => setMobilePhone(e.target.value)}
                  placeholder={ep.mobilePhonePlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.officeAddressLabel}</label>
              <input
                type="text"
                value={officeAddress}
                onChange={(e) => setOfficeAddress(e.target.value)}
                placeholder={ep.officeAddressPlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.ikwLabel}</label>
              <input
                type="number"
                min={0.5}
                max={2.5}
                step={0.01}
                value={regionalIndex}
                onChange={(e) => setRegionalIndex(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.taxLabel}</label>
              <input
                type="number"
                min={0}
                max={25}
                step={0.5}
                value={taxPercent}
                onChange={(e) => setTaxPercent(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.overheadLabel}</label>
              <input
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={defaultOverheadPercent}
                onChange={(e) => setDefaultOverheadPercent(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.statusLabel}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
              >
                <option value="Perencanaan">{t.domain.projectStatuses.Perencanaan}</option>
                <option value="Review">{t.domain.projectStatuses.Review}</option>
                <option value="Berjalan">{t.domain.projectStatuses.Berjalan}</option>
                <option value="Selesai">{t.domain.projectStatuses.Selesai}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.startDateLabel}</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{ep.endDateLabel}</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              {canDuplicate && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDuplicate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {ep.duplicateBtn}
                </button>
              )}

              {canDelete && (
                confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDelete}
                      className="rounded-lg bg-red-600 px-3 py-2 font-medium text-white hover:bg-red-700"
                    >
                      {ep.confirmDeleteBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-slate-200 px-2.5 py-2 text-slate-600 hover:bg-slate-50"
                    >
                      {t.common.cancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {ep.deleteBtn}
                  </button>
                )
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                {canSave ? t.common.cancel : t.common.close}
              </button>
              {canSave && (
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {saving ? t.common.saving : ep.saveChangesBtn}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
