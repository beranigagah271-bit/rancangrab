import { AlertTriangle, Calculator, Layers, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  AhspComponent,
  AhspRecipe,
  ProjectSector,
  RabProject,
  UnitPriceItem,
  UserRole,
  VendorProfile,
} from '../types/rab.ts';
import {
  PROJECT_SECTOR_OPTIONS,
  computeAhspUnitPrice,
  formatIDR,
  isApprovedRecord,
} from '../utils/calculations.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import { DualControlStatusBadge } from './DualControlBadge.tsx';
import { validateAhspInput, validateStrictNumber } from '../utils/validation.ts';

interface AhspBuilderViewProps {
  ahspRecipes: AhspRecipe[];
  unitPrices: UnitPriceItem[];
  projects: RabProject[];
  vendors?: VendorProfile[];
  regionalIndex: number;
  userRole?: UserRole;
  onCreateAhsp: (recipe: Omit<AhspRecipe, 'id'>) => Promise<AhspRecipe>;
  onUpdateAhsp: (recipe: AhspRecipe) => Promise<void>;
  onDeleteAhsp: (id: string) => Promise<void>;
}

export function AhspBuilderView({
  ahspRecipes,
  unitPrices,
  projects,
  vendors = [],
  regionalIndex,
  userRole,
  onCreateAhsp,
  onUpdateAhsp,
  onDeleteAhsp,
}: AhspBuilderViewProps) {
  const { t, language } = useLanguage();
  const nav = useOptionalNavigation();
  const canEdit = !userRole || userRole === 'Administrator';
  const canDelete = !userRole || userRole === 'Administrator';
  const [sectorFilter, setSectorFilter] = useState<'all' | ProjectSector>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(ahspRecipes[0]?.id || '');
  const [showNewModal, setShowNewModal] = useState(false);

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'ahsp_recipe') {
      setSelectedId(detail.id);
    }
  }, [nav?.location.detail]);
  const [viewError, setViewError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newSector, setNewSector] = useState<ProjectSector>('construction');
  const [newUnit, setNewUnit] = useState('m3');
  const [newOverhead, setNewOverhead] = useState(10);

  const approvedUnitPrices = useMemo(
    () => unitPrices.filter(isApprovedRecord),
    [unitPrices],
  );

  const [addCompId, setAddCompId] = useState(
    unitPrices.find(isApprovedRecord)?.id || unitPrices[0]?.id || '',
  );
  const [addCompCoef, setAddCompCoef] = useState<number>(1);

  const unitPriceMap = useMemo(
    () => new Map(unitPrices.map((u) => [u.id, u])),
    [unitPrices],
  );

  const vendorLookup = useMemo(() => {
    const byId = new Map<string, VendorProfile>();
    const byName = new Map<string, VendorProfile>();
    for (const v of vendors) {
      byId.set(v.id, v);
      byName.set(v.name.trim().toLowerCase(), v);
    }
    return { byId, byName };
  }, [vendors]);

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ahspRecipes.filter((r) => {
      if (sectorFilter !== 'all' && r.sector !== sectorFilter) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q);
    });
  }, [ahspRecipes, sectorFilter, search]);

  const activeRecipe =
    ahspRecipes.find((r) => r.id === selectedId) || filteredRecipes[0] || ahspRecipes[0];

  const activeLinkedVendorCount = useMemo(() => {
    if (!activeRecipe) return 0;
    const matchedVendorKeys = new Set<string>();
    for (const comp of activeRecipe.components) {
      const up = unitPriceMap.get(comp.unitPriceId);
      if (!up) continue;
      const vendor =
        (up.vendorId && vendorLookup.byId.get(up.vendorId)) ||
        (up.supplier ? vendorLookup.byName.get(up.supplier.trim().toLowerCase()) : undefined);
      if (vendor) {
        matchedVendorKeys.add(vendor.id);
      }
    }
    return matchedVendorKeys.size;
  }, [activeRecipe, unitPriceMap, vendorLookup]);

  const usageCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of projects.filter(isApprovedRecord)) {
      for (const div of p.divisions) {
        for (const item of div.items) {
          if (item.sourceType === 'ahsp' && item.sourceId) {
            counts.set(item.sourceId, (counts.get(item.sourceId) || 0) + 1);
          }
        }
      }
    }
    return counts;
  }, [projects]);

  const activeCalc = activeRecipe
    ? computeAhspUnitPrice(activeRecipe, unitPriceMap, regionalIndex)
    : null;

  const handleCreateRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setModalError(null);
    try {
      const validated = validateAhspInput(
        {
          code: newCode,
          name: newName,
          sector: newSector,
          outputUnit: newUnit,
          overheadPercent: newOverhead,
          notes: t.costEngineering.ahsp.defaultCustomNote,
          components: [],
        },
        language,
      );
      const created = await onCreateAhsp(validated);
      setSelectedId(created.id);
      setNewCode('');
      setNewName('');
      setShowNewModal(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t.costEngineering.ahsp.errCreate);
    }
  };

  const handleAddComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !activeRecipe || !addCompId) return;
    setViewError(null);
    try {
      const validCoef = validateStrictNumber(addCompCoef, {
        label: t.costEngineering.ahsp.coefValidationLabel,
        min: 0.0001,
        max: 100_000,
        allowZero: false,
        lang: language,
      });
      const exists = activeRecipe.components.some((c) => c.unitPriceId === addCompId);
      const nextComponents: AhspComponent[] = exists
        ? activeRecipe.components.map((c) =>
            c.unitPriceId === addCompId ? { ...c, coefficient: c.coefficient + validCoef } : c,
          )
        : [...activeRecipe.components, { unitPriceId: addCompId, coefficient: validCoef }];

      await onUpdateAhsp({
        ...activeRecipe,
        components: nextComponents,
      });
    } catch (err) {
      setViewError(err instanceof Error ? err.message : t.costEngineering.ahsp.errAddComp);
    }
  };

  const handleUpdateCoefficient = async (unitPriceId: string, coefficient: number) => {
    if (!canEdit || !activeRecipe) return;
    setViewError(null);
    try {
      const validCoef = validateStrictNumber(coefficient, {
        label: t.costEngineering.ahsp.coefValidationLabel,
        min: 0.0001,
        max: 100_000,
        allowZero: false,
        lang: language,
      });
      await onUpdateAhsp({
        ...activeRecipe,
        components: activeRecipe.components.map((c) =>
          c.unitPriceId === unitPriceId ? { ...c, coefficient: validCoef } : c,
        ),
      });
    } catch (err) {
      setViewError(err instanceof Error ? err.message : t.costEngineering.ahsp.errUpdateCoef);
    }
  };

  const handleRemoveComponent = async (unitPriceId: string) => {
    if (!canEdit || !activeRecipe) return;
    setViewError(null);
    try {
      await onUpdateAhsp({
        ...activeRecipe,
        components: activeRecipe.components.filter((c) => c.unitPriceId !== unitPriceId),
      });
    } catch (err) {
      setViewError(err instanceof Error ? err.message : t.costEngineering.ahsp.errRemoveComp);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {t.costEngineering.ahsp.title}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {t.costEngineering.ahsp.subtitle(regionalIndex.toFixed(2))}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <NavigationControlBar />
          {canEdit ? (
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setShowNewModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              {t.costEngineering.ahsp.createBtn}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 shrink-0">
              {t.costEngineering.ahsp.inquiryNotice}
            </span>
          )}
        </div>
      </div>

      {viewError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {viewError}
          </span>
          <button
            type="button"
            onClick={() => setViewError(null)}
            className="rounded p-0.5 text-red-500 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left List of AHSP Recipes */}
        <CollapsibleSection
          title={t.costEngineering.ahsp.listTitle}
          icon={<Layers className="h-4 w-4" />}
          summaryText={t.costEngineering.ahsp.listSummary(filteredRecipes.length)}
          defaultOpen={true}
          collapseInCompact={false}
          className="lg:col-span-5"
        >
          <div className="border-b border-slate-200 p-3.5 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.costEngineering.ahsp.searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 py-2 pl-8 pr-3 text-xs focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="ahsp-sector-filter" className="sr-only">
                {t.costEngineering.ahsp.filterSectorAria}
              </label>
              <select
                id="ahsp-sector-filter"
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value as 'all' | ProjectSector)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
              >
                <option value="all">{t.costEngineering.ahsp.allSectorsOpt(ahspRecipes.length)}</option>
                {PROJECT_SECTOR_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {t.domain.sectors[opt.id]?.label || opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto scroll-thin">
            {filteredRecipes.map((rec) => {
              const calc = computeAhspUnitPrice(rec, unitPriceMap, regionalIndex);
              const isSelected = activeRecipe?.id === rec.id;
              const usedCount = usageCountMap.get(rec.id) || 0;
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(rec.id);
                    nav?.openDetail(
                      {
                        kind: 'ahsp_recipe',
                        id: rec.id,
                        label: `${rec.code} — ${rec.name}`,
                      },
                      { replace: nav.location.detail?.kind === 'ahsp_recipe' },
                    );
                  }}
                  className={`block w-full px-4 py-3 text-left transition-colors ${
                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-mono font-semibold text-blue-700">{rec.code}</span>
                    <span>
                      {t.domain.sectors[rec.sector]?.label || rec.sector} ·{' '}
                      {t.costEngineering.ahsp.usedCount(usedCount)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <span title={rec.name} className="line-clamp-2 leading-relaxed">
                      {rec.name}
                    </span>
                    <DualControlStatusBadge status={rec.approvalStatus} />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-xs tabular-nums">
                    <span className="text-slate-500">
                      {t.costEngineering.ahsp.compSummary(rec.components.length, rec.overheadPercent)}
                    </span>
                    <span className="font-semibold text-slate-900 whitespace-nowrap">
                      {formatIDR(calc.totalWithOverhead, language)} / {rec.outputUnit}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </CollapsibleSection>

        {/* Right Detail Editor */}
        <CollapsibleSection
          title={
            activeRecipe
              ? `${activeRecipe.code} · ${activeRecipe.name}`
              : t.costEngineering.ahsp.detailDefaultTitle
          }
          icon={<Calculator className="h-4 w-4" />}
          summaryText={
            activeRecipe && activeCalc
              ? `HSP ${formatIDR(activeCalc.totalWithOverhead, language)} / ${activeRecipe.outputUnit}`
              : undefined
          }
          defaultOpen={true}
          collapseInCompact={false}
          className="lg:col-span-7"
        >
          {!activeRecipe || !activeCalc ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {t.costEngineering.ahsp.selectPrompt}
            </div>
          ) : (
            <div className="p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="min-w-0 basis-full sm:basis-auto sm:min-w-[220px] flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-blue-700">
                      {activeRecipe.code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{t.domain.sectors[activeRecipe.sector]?.label || activeRecipe.sector}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t.costEngineering.ahsp.outputUnitLabel(activeRecipe.outputUnit)}</span>
                    {activeLinkedVendorCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                          {t.costEngineering.ahsp.linkedVendorsSummary(activeLinkedVendorCount)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">{activeRecipe.name}</h2>
                    <DualControlStatusBadge status={activeRecipe.approvalStatus} />
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{activeRecipe.notes}</p>
                </div>

                <div className="flex items-end gap-3 shrink-0">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {t.costEngineering.ahsp.overheadProfitLabel}
                    </label>
                    <input
                      type="number"
                      disabled={!canEdit}
                      min={0}
                      max={40}
                      step={0.5}
                      value={activeRecipe.overheadPercent}
                      onChange={(e) =>
                        onUpdateAhsp({
                          ...activeRecipe,
                          overheadPercent: Math.min(40, Math.max(0, Number(e.target.value) || 0)),
                        }).catch((err) =>
                          setViewError(
                            err instanceof Error
                              ? err.message
                              : t.costEngineering.ahsp.errUpdateOverhead,
                          ),
                        )
                      }
                      className="w-24 rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                    />
                  </div>
                  {canDelete && (usageCountMap.get(activeRecipe.id) || 0) === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onDeleteAhsp(activeRecipe.id).catch((err) =>
                          setViewError(
                            err instanceof Error ? err.message : t.costEngineering.ahsp.errDeleteRecipe,
                          ),
                        )
                      }
                      aria-label={t.costEngineering.ahsp.deleteAria}
                      className="rounded-md border border-slate-200 p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Coefficient Breakdown Table */}
              <div className="max-h-[380px] overflow-x-auto overflow-y-auto scroll-thin rounded-md border border-slate-200">
                <table className="w-full min-w-[660px] border-collapse text-left text-xs text-slate-700">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[200px] py-2.5 pl-4 pr-3 text-left">
                        {t.costEngineering.ahsp.colCodeAndResource}
                      </th>
                      <th className="min-w-[100px] px-3 py-2.5 text-left">
                        {t.costEngineering.ahsp.colCategory}
                      </th>
                      <th className="min-w-[116px] px-3 py-2.5 text-right">
                        {t.costEngineering.ahsp.colCoefficient}
                      </th>
                      <th className="min-w-[125px] px-3 py-2.5 text-right">
                        {t.costEngineering.ahsp.colIkwUnitPrice}
                      </th>
                      <th className="min-w-[125px] px-3 py-2.5 text-right">
                        {t.costEngineering.ahsp.colSubtotal}
                      </th>
                      <th className="min-w-[44px] py-2.5 pl-2 pr-4 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeRecipe.components.map((comp) => {
                      const up = unitPriceMap.get(comp.unitPriceId);
                      if (!up) return null;
                      const unitRate = up.basePrice * regionalIndex;
                      const subtotal = comp.coefficient * unitRate;
                      const linkedVendor =
                        (up.vendorId && vendorLookup.byId.get(up.vendorId)) ||
                        (up.supplier
                          ? vendorLookup.byName.get(up.supplier.trim().toLowerCase())
                          : undefined);
                      return (
                        <tr key={comp.unitPriceId} className="hover:bg-slate-50/60">
                          <td className="max-w-xs py-2.5 pl-4 pr-3">
                            <div
                              title={up.name}
                              className="line-clamp-2 font-medium leading-relaxed text-slate-900"
                            >
                              {up.name}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {up.code} · {up.unit}
                            </div>
                            {(linkedVendor || up.supplier) && (
                              <div
                                className="mt-0.5 truncate text-[11px] text-sky-700"
                                title={linkedVendor ? `${linkedVendor.code} · ${linkedVendor.name}` : up.supplier}
                              >
                                {t.costEngineering.ahsp.vendorSourcePrefix}{' '}
                                {linkedVendor ? `${linkedVendor.code} · ${linkedVendor.name}` : up.supplier}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                            {t.domain.categories[up.category]}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {canEdit ? (
                              <input
                                type="number"
                                min={0.0001}
                                step="any"
                                value={comp.coefficient}
                                onChange={(e) =>
                                  handleUpdateCoefficient(
                                    comp.unitPriceId,
                                    Number(e.target.value) || 0,
                                  )
                                }
                                className="w-24 rounded border border-slate-200 px-2 py-1 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
                              />
                            ) : (
                              <span className="font-mono tabular-nums text-slate-800">
                                {comp.coefficient}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {formatIDR(unitRate, language)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatIDR(subtotal, language)}
                          </td>
                          <td className="py-2.5 pl-2 pr-4 text-right">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleRemoveComponent(comp.unitPriceId)}
                                aria-label={t.costEngineering.ahsp.removeCompAria(up.name)}
                                className="text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Add Component Form */}
              {canEdit && (
                <form
                  onSubmit={handleAddComponent}
                  className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs"
                >
                  <div className="min-w-0 flex-1 sm:min-w-[240px]">
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {t.costEngineering.ahsp.addCompLabel}
                    </label>
                    <select
                      value={addCompId}
                      onChange={(e) => setAddCompId(e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                    >
                      {approvedUnitPrices.map((u) => (
                        <option key={u.id} value={u.id}>
                          [{u.code}] {u.name} ({formatIDR(u.basePrice, language)}/{u.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      {t.costEngineering.ahsp.coefLabel}
                    </label>
                    <input
                      type="number"
                      min={0.0001}
                      step="any"
                      value={addCompCoef}
                      onChange={(e) => setAddCompCoef(Number(e.target.value) || 0)}
                      className="w-24 rounded-md border border-slate-200 bg-white px-3 py-2 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-md bg-slate-900 px-3.5 py-2 font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    {t.costEngineering.ahsp.addCompBtn}
                  </button>
                </form>
              )}

              {/* AHSP Summary Footer */}
              <div className="border-t border-slate-200 pt-4 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>{t.costEngineering.ahsp.directSubtotalLabel}</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(activeCalc.directPrice, language)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t.costEngineering.ahsp.overheadFooterLabel(activeRecipe.overheadPercent)}</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(activeCalc.totalWithOverhead - activeCalc.directPrice, language)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
                  <span>{t.costEngineering.ahsp.hspFooterLabel(activeRecipe.outputUnit)}</span>
                  <span className="font-mono text-base text-blue-700 tabular-nums whitespace-nowrap">
                    {formatIDR(activeCalc.totalWithOverhead, language)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </CollapsibleSection>
      </div>

      {/* Modal New AHSP Recipe */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {t.costEngineering.ahsp.newModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRecipe} className="space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
              {modalError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.ahsp.fieldCode}
                  </label>
                  <input
                    type="text"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder={t.costEngineering.ahsp.fieldCodePlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.ahsp.fieldSector}
                  </label>
                  <select
                    value={newSector}
                    onChange={(e) => setNewSector(e.target.value as ProjectSector)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
                  >
                    {PROJECT_SECTOR_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {t.domain.sectors[opt.id]?.label || opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {t.costEngineering.ahsp.fieldName}
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t.costEngineering.ahsp.fieldNamePlaceholder}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.ahsp.fieldOutputUnit}
                  </label>
                  <input
                    type="text"
                    required
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder={t.costEngineering.ahsp.fieldOutputUnitPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.ahsp.fieldOverhead}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={newOverhead}
                    onChange={(e) => setNewOverhead(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800"
                >
                  {t.costEngineering.ahsp.saveRecipeBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
