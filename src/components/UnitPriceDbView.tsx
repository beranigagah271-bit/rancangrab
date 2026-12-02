import { AlertTriangle, Check, History, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';
import { NavigationControlBar } from './NavigationControlBar.tsx';
import type {
  AhspRecipe,
  ProjectSector,
  RabProject,
  ResourceCategory,
  UnitPriceItem,
  VendorProfile,
} from '../types/rab.ts';
import {
  PROJECT_SECTOR_OPTIONS,
  computeProjectSummary,
  formatCompactIDR,
  formatIDR,
  isApprovedRecord,
} from '../utils/calculations.ts';
import { DualControlStatusBadge } from './DualControlBadge.tsx';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import {
  sanitizeText,
  validateStrictNumber,
  validateUnitPriceInput,
} from '../utils/validation.ts';

interface UnitPriceDbViewProps {
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  projects: RabProject[];
  vendors?: VendorProfile[];
  canEdit?: boolean;
  onUpdateUnitPrice: (id: string, patch: Partial<UnitPriceItem> & { priceNote?: string }) => Promise<void>;
  onCreateUnitPrice: (
    item: Omit<UnitPriceItem, 'id' | 'updatedAt' | 'priceHistory'>,
  ) => Promise<void>;
  onEscalatePrices: (
    category: ResourceCategory | 'all',
    percent: number,
    note?: string,
  ) => Promise<void>;
}

export function UnitPriceDbView({
  unitPrices,
  ahspRecipes,
  projects,
  vendors = [],
  canEdit = true,
  onUpdateUnitPrice,
  onCreateUnitPrice,
  onEscalatePrices,
}: UnitPriceDbViewProps) {
  const { t, language } = useLanguage();
  const nav = useOptionalNavigation();
  const [categoryFilter, setCategoryFilter] = useState<'all' | ResourceCategory>('all');
  const [sectorFilter, setSectorFilter] = useState<'all' | ProjectSector>('all');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftPrice, setDraftPrice] = useState<number>(0);
  const [historyItem, setHistoryItem] = useState<UnitPriceItem | null>(null);

  useEffect(() => {
    const detail = nav?.location.detail;
    if (detail?.kind === 'price_history') {
      const found = unitPrices.find((u) => u.id === detail.id) || null;
      setHistoryItem(found);
    } else if (!detail) {
      setHistoryItem(null);
    }
  }, [nav?.location.detail, unitPrices]);

  const openHistoryModal = (item: UnitPriceItem) => {
    setHistoryItem(item);
    nav?.openDetail({
      kind: 'price_history',
      id: item.id,
      label: `${item.code} — ${item.name}`,
    });
  };

  const closeHistoryModal = () => {
    setHistoryItem(null);
    if (nav?.location.detail?.kind === 'price_history') {
      nav.closeDetail();
    }
  };

  // Escalation simulator state
  const [showEscalate, setShowEscalate] = useState(false);
  const [escCategory, setEscCategory] = useState<'all' | ResourceCategory>('material');
  const [escPercent, setEscPercent] = useState<number>(5);
  const [escNote, setEscNote] = useState(t.costEngineering.unitPrice.defaultEscNote);
  const [applyingEsc, setApplyingEsc] = useState(false);

  // Add new resource modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ResourceCategory>('material');
  const [newUnit, setNewUnit] = useState('kg');
  const [newPrice, setNewPrice] = useState<number>(0);
  const [newVendorId, setNewVendorId] = useState('');
  const [newSupplier, setNewSupplier] = useState('');
  const [newRegionNote, setNewRegionNote] = useState('');
  const [newSectors, setNewSectors] = useState<ProjectSector[]>(['construction']);
  const [viewError, setViewError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const vendorLookup = useMemo(() => {
    const byId = new Map<string, VendorProfile>();
    const byName = new Map<string, VendorProfile>();
    for (const v of vendors) {
      byId.set(v.id, v);
      byName.set(v.name.trim().toLowerCase(), v);
    }
    return { byId, byName };
  }, [vendors]);

  // Compute dependency impact for every approved unit price item (isolated from unapproved drafts)
  const impactMap = useMemo(() => {
    const map = new Map<string, { ahspCount: number; rabCount: number }>();
    const approvedAhsps = ahspRecipes.filter(isApprovedRecord);
    const approvedProjects = projects.filter(isApprovedRecord);
    for (const up of unitPrices) {
      if (!isApprovedRecord(up)) {
        map.set(up.id, { ahspCount: 0, rabCount: 0 });
        continue;
      }
      const linkedAhsps = approvedAhsps.filter((a) =>
        a.components.some((c) => c.unitPriceId === up.id),
      );
      const ahspIds = new Set(linkedAhsps.map((a) => a.id));
      let rabCount = 0;
      for (const proj of approvedProjects) {
        for (const div of proj.divisions) {
          for (const item of div.items) {
            if (item.sourceType === 'unit_price' && item.sourceId === up.id) {
              rabCount += 1;
            } else if (item.sourceType === 'ahsp' && item.sourceId && ahspIds.has(item.sourceId)) {
              rabCount += 1;
            }
          }
        }
      }
      map.set(up.id, { ahspCount: linkedAhsps.length, rabCount });
    }
    return map;
  }, [unitPrices, ahspRecipes, projects]);

  // Simulate portfolio RAB delta for Escalation preview (approved active portfolio only)
  const simulatedPortfolioDelta = useMemo(() => {
    if (!showEscalate || escPercent === 0) return 0;
    const factor = 1 + escPercent / 100;
    const simulatedUnits = unitPrices.map((u) =>
      isApprovedRecord(u) && (escCategory === 'all' || u.category === escCategory)
        ? { ...u, basePrice: Math.round(u.basePrice * factor) }
        : u,
    );
    let currentGrand = 0;
    let nextGrand = 0;
    for (const p of projects.filter(isApprovedRecord)) {
      currentGrand += computeProjectSummary(p, unitPrices, ahspRecipes, language).grandTotalBudget;
      nextGrand += computeProjectSummary(p, simulatedUnits, ahspRecipes, language).grandTotalBudget;
    }
    return nextGrand - currentGrand;
  }, [showEscalate, escCategory, escPercent, unitPrices, ahspRecipes, projects, language]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unitPrices.filter((u) => {
      if (categoryFilter !== 'all' && u.category !== categoryFilter) return false;
      if (sectorFilter !== 'all' && !u.sectorTags.includes(sectorFilter)) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.code.toLowerCase().includes(q) ||
        u.supplier.toLowerCase().includes(q)
      );
    });
  }, [unitPrices, categoryFilter, sectorFilter, search]);

  const handleSaveInline = async (item: UnitPriceItem) => {
    if (!canEdit) return;
    setViewError(null);
    try {
      const validPrice = validateStrictNumber(draftPrice, {
        label: t.costEngineering.unitPrice.inlinePriceLabel(item.name),
        min: 1,
        allowZero: false,
        integer: true,
        lang: language,
      });
      if (validPrice !== item.basePrice) {
        await onUpdateUnitPrice(item.id, {
          basePrice: validPrice,
          priceNote: t.costEngineering.unitPrice.inlinePriceNote,
        });
      }
      setEditingId(null);
    } catch (err) {
      setViewError(err instanceof Error ? err.message : t.costEngineering.unitPrice.errInlineUpdate);
    }
  };

  const handleApplyEscalation = async () => {
    if (!canEdit) return;
    setViewError(null);
    setApplyingEsc(true);
    try {
      const validPct = validateStrictNumber(escPercent, {
        label: t.costEngineering.unitPrice.pctChangeLabel,
        min: -90,
        max: 500,
        allowZero: false,
        lang: language,
      });
      const cleanNote =
        sanitizeText(escNote, 200, { lang: language }) ||
        t.costEngineering.unitPrice.fallbackEscNote;
      await onEscalatePrices(escCategory, validPct, cleanNote);
      setShowEscalate(false);
    } catch (err) {
      setViewError(err instanceof Error ? err.message : t.costEngineering.unitPrice.errEscalation);
    } finally {
      setApplyingEsc(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setModalError(null);
    const matchedVendor = newVendorId ? vendorLookup.byId.get(newVendorId) : undefined;
    try {
      const validated = validateUnitPriceInput(
        {
          code: newCode,
          name: newName,
          category: newCategory,
          unit: newUnit,
          basePrice: newPrice,
          supplier: newSupplier || matchedVendor?.name || '',
          vendorId: matchedVendor?.id || undefined,
          vendorName: matchedVendor?.name || undefined,
          regionNote: newRegionNote,
          sectorTags: newSectors.length > 0 ? newSectors : ['construction'],
        },
        language,
      );
      await onCreateUnitPrice(validated);
      setNewCode('');
      setNewName('');
      setNewPrice(0);
      setNewVendorId('');
      setNewSupplier('');
      setShowNewModal(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t.costEngineering.unitPrice.errCreate);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {t.costEngineering.unitPrice.title}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            {t.costEngineering.unitPrice.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <NavigationControlBar />
          {canEdit ? (
            <>
              <button
                type="button"
                onClick={() => setShowEscalate(!showEscalate)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {t.costEngineering.unitPrice.escalateBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setShowNewModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.costEngineering.unitPrice.addBtn}
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 shrink-0">
              {t.costEngineering.unitPrice.inquiryNotice}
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

      {/* Escalation Simulator Panel */}
      {showEscalate && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3 flex-1 min-w-0">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {t.costEngineering.unitPrice.targetCategory}
                </label>
                <select
                  value={escCategory}
                  onChange={(e) => setEscCategory(e.target.value as 'all' | ResourceCategory)}
                  className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                >
                  <option value="all">{t.costEngineering.unitPrice.allCategories}</option>
                  <option value="material">{t.domain.categories.material}</option>
                  <option value="upah">{t.domain.categories.upah}</option>
                  <option value="alat">{t.domain.categories.alat}</option>
                  <option value="jasa">{t.domain.categories.jasa}</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {t.costEngineering.unitPrice.pctChangeLabel}
                </label>
                <input
                  type="number"
                  step={0.5}
                  value={escPercent}
                  onChange={(e) => setEscPercent(Number(e.target.value) || 0)}
                  className="w-24 rounded-md border border-slate-200 px-3 py-2 text-right font-mono text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="min-w-0 flex-1 sm:min-w-[220px]">
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {t.costEngineering.unitPrice.historyNoteLabel}
                </label>
                <input
                  type="text"
                  value={escNote}
                  onChange={(e) => setEscNote(e.target.value)}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[11px] text-slate-500">
                  {t.costEngineering.unitPrice.portfolioImpactLabel}
                </div>
                <div
                  className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                    simulatedPortfolioDelta >= 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {simulatedPortfolioDelta >= 0 ? '+' : ''}
                  {formatCompactIDR(simulatedPortfolioDelta, language)}
                </div>
              </div>
              <button
                type="button"
                disabled={applyingEsc || escPercent === 0}
                onClick={handleApplyEscalation}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                {applyingEsc
                  ? t.costEngineering.unitPrice.applyingBtn
                  : t.costEngineering.unitPrice.applyToDbBtn}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
          {(
            [
              { id: 'all', label: t.costEngineering.unitPrice.tabAll },
              { id: 'material', label: t.costEngineering.unitPrice.tabMaterial },
              { id: 'upah', label: t.costEngineering.unitPrice.tabUpah },
              { id: 'alat', label: t.costEngineering.unitPrice.tabAlat },
              { id: 'jasa', label: t.costEngineering.unitPrice.tabJasa },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                categoryFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label={t.costEngineering.unitPrice.filterSectorAria}
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value as 'all' | ProjectSector)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="all">{t.costEngineering.unitPrice.allSectorsOpt}</option>
            {PROJECT_SECTOR_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {t.domain.sectors[opt.id]?.shortLabel || opt.shortLabel}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.costEngineering.unitPrice.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Master Catalog Table */}
      <CollapsibleSection
        title={t.costEngineering.unitPrice.tableSectionTitle}
        defaultOpen={true}
        collapseInCompact={false}
        summaryText={t.costEngineering.unitPrice.tableSectionSummary(
          filteredItems.length,
          unitPrices.length,
        )}
        bodyClassName="p-0"
      >
        <div className="max-h-[500px] overflow-x-auto overflow-y-auto scroll-thin">
          <table className="w-full min-w-[940px] border-collapse text-left text-xs text-slate-700">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="min-w-[96px] py-3 pl-5 pr-3">{t.costEngineering.unitPrice.colCode}</th>
                <th className="min-w-[230px] px-3 py-3">{t.costEngineering.unitPrice.colResourceAndSupplier}</th>
                <th className="min-w-[100px] px-3 py-3">{t.costEngineering.unitPrice.colCategory}</th>
                <th className="min-w-[72px] px-3 py-3 text-center">{t.costEngineering.unitPrice.colUnit}</th>
                <th className="min-w-[136px] px-3 py-3 text-right">{t.costEngineering.unitPrice.colBasePrice}</th>
                <th className="min-w-[124px] px-3 py-3">{t.costEngineering.unitPrice.colRabImpact}</th>
                <th className="min-w-[104px] px-3 py-3">{t.costEngineering.unitPrice.colUpdated}</th>
                <th className="min-w-[110px] py-3 pl-3 pr-5 text-right">{t.costEngineering.unitPrice.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((item) => {
                const isEditing = editingId === item.id;
                const impact = impactMap.get(item.id) || { ahspCount: 0, rabCount: 0 };
                const linkedVendor =
                  (item.vendorId && vendorLookup.byId.get(item.vendorId)) ||
                  (item.supplier
                    ? vendorLookup.byName.get(item.supplier.trim().toLowerCase())
                    : undefined);
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pl-5 pr-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="px-3 py-3 max-w-xs">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900">
                        <span
                          title={item.name}
                          className="line-clamp-2 leading-relaxed"
                        >
                          {item.name}
                        </span>
                        <DualControlStatusBadge status={item.approvalStatus} />
                      </div>
                      <div
                        title={`${item.supplier} · ${item.regionNote}`}
                        className="mt-0.5 truncate text-[11px] leading-relaxed text-slate-500"
                      >
                        {item.supplier} · {item.regionNote}
                      </div>
                      {linkedVendor && (
                        <div className="mt-1">
                          <span className="inline-flex items-center rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                            {t.costEngineering.unitPrice.linkedVendorBadge}: {linkedVendor.code} · {linkedVendor.name}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      {t.domain.categories[item.category]}
                    </td>
                    <td className="px-3 py-3 text-center font-mono text-slate-600 whitespace-nowrap">
                      {item.unit}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {canEdit && isEditing ? (
                        <input
                          type="number"
                          min={0}
                          autoFocus
                          value={draftPrice}
                          onChange={(e) => setDraftPrice(Number(e.target.value) || 0)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveInline(item);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-36 rounded border border-blue-600 px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:outline-none"
                        />
                      ) : canEdit ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setDraftPrice(item.basePrice);
                          }}
                          className="font-semibold text-slate-900 hover:text-blue-700"
                          title={t.costEngineering.unitPrice.clickToEditPrice}
                        >
                          {formatIDR(item.basePrice, language)}
                        </button>
                      ) : (
                        <span className="font-semibold text-slate-900">
                          {formatIDR(item.basePrice, language)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-[11px] text-slate-600 whitespace-nowrap">
                      {t.costEngineering.unitPrice.impactSummary(impact.ahspCount, impact.rabCount)}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {item.updatedAt}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      {canEdit && isEditing ? (
                        <button
                          type="button"
                          onClick={() => handleSaveInline(item)}
                          className="inline-flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-800"
                        >
                          <Check className="h-3 w-3" />
                          {t.common.save}
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-3">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(item.id);
                                setDraftPrice(item.basePrice);
                              }}
                              className="font-medium text-blue-700 hover:underline"
                            >
                              {t.costEngineering.unitPrice.editPriceBtn}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openHistoryModal(item)}
                            aria-label={t.costEngineering.unitPrice.priceHistoryAria(item.name)}
                            className="text-slate-400 hover:text-slate-700"
                          >
                            <History className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Price History Modal */}
      {historyItem && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeHistoryModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 pr-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  {t.costEngineering.unitPrice.historyModalTitle}
                </h3>
                <p className="truncate text-xs text-slate-500">
                  {historyItem.code} · {historyItem.name}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <NavigationControlBar compact onBackOverride={closeHistoryModal} />
                <button
                  type="button"
                  onClick={closeHistoryModal}
                  aria-label={t.common.close}
                  className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto scroll-thin p-5 text-xs">
              <div className="overflow-x-auto scroll-thin rounded-md border border-slate-200">
                <table className="w-full min-w-[440px] border-collapse text-left text-xs text-slate-700">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="min-w-[100px] px-3 py-2.5 text-left">
                        {t.costEngineering.unitPrice.colHistoryDate}
                      </th>
                      <th className="min-w-[130px] px-3 py-2.5 text-right">
                        {t.costEngineering.unitPrice.colHistoryPrice(historyItem.unit)}
                      </th>
                      <th className="min-w-[200px] px-3 py-2.5 text-left">
                        {t.costEngineering.unitPrice.colHistoryNote}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyItem.priceHistory.map((h, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2.5 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {h.date}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatIDR(h.price, language)}
                        </td>
                        <td className="max-w-[240px] px-3 py-2.5 text-slate-600">
                          <span title={h.note} className="line-clamp-2 leading-relaxed">
                            {h.note}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add New Unit Price Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {t.costEngineering.unitPrice.newModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
              {modalError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.unitPrice.fieldCode}
                  </label>
                  <input
                    type="text"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder={t.costEngineering.unitPrice.fieldCodePlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.unitPrice.fieldCategory}
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as ResourceCategory)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
                  >
                    {(Object.keys(t.domain.categories) as ResourceCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {t.domain.categories[k]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {t.costEngineering.unitPrice.fieldName}
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t.costEngineering.unitPrice.fieldNamePlaceholder}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.unitPrice.fieldUnit}
                  </label>
                  <input
                    type="text"
                    required
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder={t.costEngineering.unitPrice.fieldUnitPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.unitPrice.fieldBasePrice}
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={newPrice}
                    onChange={(e) => setNewPrice(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {vendors.length > 0 && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.unitPrice.fieldLinkedVendor}
                  </label>
                  <select
                    value={newVendorId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setNewVendorId(nextId);
                      const picked = nextId ? vendorLookup.byId.get(nextId) : undefined;
                      if (picked) {
                        setNewSupplier(picked.name);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="">{t.costEngineering.unitPrice.noLinkedVendorOption}</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.code} — {v.name} ({t.vendors.types[v.vendorType]})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.unitPrice.fieldSupplier}
                  </label>
                  <input
                    type="text"
                    value={newSupplier}
                    onChange={(e) => setNewSupplier(e.target.value)}
                    placeholder={t.costEngineering.unitPrice.fieldSupplierPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {t.costEngineering.unitPrice.fieldRegion}
                  </label>
                  <input
                    type="text"
                    value={newRegionNote}
                    onChange={(e) => setNewRegionNote(e.target.value)}
                    placeholder={t.costEngineering.unitPrice.fieldRegionPlaceholder}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <span className="mb-1.5 block font-medium text-slate-700">
                  {t.costEngineering.unitPrice.fieldSectors}
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PROJECT_SECTOR_OPTIONS.map((s) => {
                    const checked = newSectors.includes(s.id);
                    return (
                      <label key={s.id} className="inline-flex items-center gap-1.5 text-slate-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setNewSectors((prev) =>
                              checked ? prev.filter((x) => x !== s.id) : [...prev, s.id],
                            )
                          }
                          className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        {t.domain.sectors[s.id]?.label || s.label}
                      </label>
                    );
                  })}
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
                  {t.costEngineering.unitPrice.saveToCatalogBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
