import { getIntlLocale, locales, type SupportedLanguage } from '../locales/index.ts';
import type {
  AhspRecipe,
  DocumentCategory,
  DualControlStatus,
  ProjectSector,
  RabLineItem,
  RabProject,
  ResourceCategory,
  UnitPriceItem,
  WbsDivision,
} from '../types/rab.ts';

export function isApprovedRecord(
  item?: { approvalStatus?: DualControlStatus; isPipelineDraft?: boolean } | null,
): boolean {
  if (!item) return false;
  if (item.isPipelineDraft) return false;
  return !item.approvalStatus || item.approvalStatus === 'approved';
}

export const SECTOR_LABELS: Record<ProjectSector, string> = {
  construction: 'Konstruksi Gedung & Sipil',
  infrastructure: 'Infrastruktur & Jalan',
  mining: 'Pertambangan (Mining)',
  epc_energy: 'Energi, Migas & EPC',
  procurement: 'Pengadaan Barang & Jasa',
  it_digital: 'TI & Sistem Digital',
  maintenance: 'Pemeliharaan & O&M',
  agriculture: 'Pertanian & Agribisnis',
  export_import: 'Ekspor, Impor & Logistik',
  livestock: 'Peternakan & Budidaya',
};

export const PROJECT_SECTOR_OPTIONS: {
  id: ProjectSector;
  label: string;
  shortLabel: string;
  scopeHint: string;
}[] = [
  {
    id: 'construction',
    label: 'Konstruksi Gedung & Sipil',
    shortLabel: 'Konstruksi',
    scopeHint: 'Struktur beton, baja, arsitektur & MEP',
  },
  {
    id: 'infrastructure',
    label: 'Infrastruktur & Jalan',
    shortLabel: 'Infrastruktur',
    scopeHint: 'Perkerasan aspal, jembatan, drainase & irigasi',
  },
  {
    id: 'mining',
    label: 'Pertambangan (Mining)',
    shortLabel: 'Mining',
    scopeHint: 'Land clearing, blasting, OB stripping & hauling',
  },
  {
    id: 'epc_energy',
    label: 'Energi, Migas & EPC',
    shortLabel: 'Energi & EPC',
    scopeHint: 'Gardu listrik, kabel MV/HV, perpipaan & utilitas',
  },
  {
    id: 'procurement',
    label: 'Pengadaan Barang & Jasa',
    shortLabel: 'Pengadaan (PBJ)',
    scopeHint: 'Pengadaan unit perangkat, logistik & instalasi',
  },
  {
    id: 'it_digital',
    label: 'TI & Sistem Digital',
    shortLabel: 'TI & Digital',
    scopeHint: 'Pengembangan sistem, lisensi, jaringan & integrasi',
  },
  {
    id: 'maintenance',
    label: 'Pemeliharaan & O&M',
    shortLabel: 'Pemeliharaan',
    scopeHint: 'Renovasi berkala, servis fasilitas & kalibrasi',
  },
  {
    id: 'agriculture',
    label: 'Pertanian & Agribisnis',
    shortLabel: 'Pertanian',
    scopeHint: 'Olah lahan, bibit, pupuk, irigasi tetes & alsintan',
  },
  {
    id: 'export_import',
    label: 'Ekspor, Impor & Logistik',
    shortLabel: 'Ekspor & Impor',
    scopeHint: 'Ocean/air freight, kepabeanan PPJK, kontainer & asuransi',
  },
  {
    id: 'livestock',
    label: 'Peternakan & Budidaya',
    shortLabel: 'Peternakan',
    scopeHint: 'Kandang biosekuriti, bibit ternak, pakan, vaksin & medis',
  },
];

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  rab_softcopy: 'RAB / BoQ Softcopy',
  kontrak_spk: 'Kontrak / SPK',
  persetujuan_anggaran: 'Persetujuan Anggaran',
  bukti_pengkreditan: 'Bukti Pengkreditan / Pencairan',
  gambar_teknis: 'Gambar Teknis / DED',
  kurva_s_jadwal: 'Kurva-S & Jadwal',
  bast_berita_acara: 'BAST / Berita Acara',
  dokumen_identitas: 'Dokumen Identitas (KTP/NPWP/Surat Tugas)',
  dokumen_pendukung: 'Dokumen Pendukung',
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const CATEGORY_LABELS: Record<ResourceCategory, string> = {
  material: 'Material & Bahan',
  upah: 'Upah Tenaga Kerja',
  alat: 'Alat Berat & Peralatan',
  jasa: 'Barang Jadi & Jasa',
};

export interface CategoryBreakdown {
  material: number;
  upah: number;
  alat: number;
  jasa: number;
}

export interface ComputedLineItem {
  item: RabLineItem;
  resolvedUnitPrice: number;
  baseDirectUnitPrice: number;
  totalBudget: number;
  earnedValue: number;
  costVariance: number; // EV - AC (positive = under budget / hemat, negative = overrun)
  variancePercent: number;
  budgetStatus: 'Sesuai Anggaran' | 'Waspada Deviasi' | 'Melebihi Pagu';
  sourceLabel: string;
  categoryShare: CategoryBreakdown;
}

export interface ComputedDivision {
  division: WbsDivision;
  items: ComputedLineItem[];
  totalBudget: number;
  totalEarnedValue: number;
  totalActualCost: number;
  costVariance: number;
  physicalProgressPercent: number;
  budgetUtilizationPercent: number;
  budgetStatus: 'Sesuai Anggaran' | 'Waspada Deviasi' | 'Melebihi Pagu';
  categoryShare: CategoryBreakdown;
}

export interface ComputedProjectSummary {
  project: RabProject;
  divisions: ComputedDivision[];
  subtotalBudget: number;
  taxAmount: number;
  grandTotalBudget: number;
  totalEarnedValue: number;
  totalActualCost: number;
  costVariance: number;
  physicalProgressPercent: number;
  financialAbsorptionPercent: number;
  cpi: number; // Cost Performance Index = EV / AC
  spi: number; // Schedule Performance Index = EV / PV
  plannedValueNow: number;
  eac: number; // Estimate at Completion = Subtotal / CPI (with PPN)
  vac: number; // Variance at Completion = GrandTotal - EAC
  categoryShare: CategoryBreakdown;
}

export function formatIDR(amount: number, lang: SupportedLanguage = 'id'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat(getIntlLocale(lang), {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatCompactIDR(amount: number, lang: SupportedLanguage = 'id'): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  const fmt = (val: number, digits: number) =>
    lang === 'en' ? val.toFixed(digits) : val.toFixed(digits).replace('.', ',');
  if (abs >= 1_000_000_000_000) {
    return `${sign}Rp ${fmt(abs / 1_000_000_000_000, 2)} T`;
  }
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${fmt(abs / 1_000_000_000, 2)} ${lang === 'en' ? 'B' : 'M'}`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${fmt(abs / 1_000_000, 1)} ${lang === 'en' ? 'M' : 'Jt'}`;
  }
  return formatIDR(amount, lang);
}

export function formatNumber(val: number, decimals = 2, lang: SupportedLanguage = 'id'): string {
  if (!Number.isFinite(val)) return '0';
  return new Intl.NumberFormat(getIntlLocale(lang), {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function computeAhspUnitPrice(
  recipe: AhspRecipe,
  unitPriceMap: Map<string, UnitPriceItem>,
  regionalIndex = 1,
): {
  directPrice: number;
  totalWithOverhead: number;
  breakdown: CategoryBreakdown;
} {
  const breakdown: CategoryBreakdown = { material: 0, upah: 0, alat: 0, jasa: 0 };
  for (const comp of recipe.components) {
    const up = unitPriceMap.get(comp.unitPriceId);
    if (!up) continue;
    const lineCost = comp.coefficient * up.basePrice * regionalIndex;
    breakdown[up.category] += lineCost;
  }
  const directPrice = breakdown.material + breakdown.upah + breakdown.alat + breakdown.jasa;
  const overheadMultiplier = 1 + (recipe.overheadPercent || 0) / 100;
  return {
    directPrice,
    totalWithOverhead: directPrice * overheadMultiplier,
    breakdown: {
      material: breakdown.material * overheadMultiplier,
      upah: breakdown.upah * overheadMultiplier,
      alat: breakdown.alat * overheadMultiplier,
      jasa: breakdown.jasa * overheadMultiplier,
    },
  };
}

function resolveBudgetStatus(
  earnedValue: number,
  actualCost: number,
  totalBudget: number,
): 'Sesuai Anggaran' | 'Waspada Deviasi' | 'Melebihi Pagu' {
  if (actualCost > totalBudget && totalBudget > 0) {
    return 'Melebihi Pagu';
  }
  if (actualCost === 0 && earnedValue === 0) {
    return 'Sesuai Anggaran';
  }
  // If AC exceeds EV by more than 5%
  if (earnedValue > 0 && actualCost > earnedValue * 1.05) {
    return 'Waspada Deviasi';
  }
  if (earnedValue === 0 && actualCost > 0) {
    return 'Waspada Deviasi';
  }
  return 'Sesuai Anggaran';
}

export function computeLineItem(
  item: RabLineItem,
  unitPriceMap: Map<string, UnitPriceItem>,
  ahspMap: Map<string, AhspRecipe>,
  regionalIndex: number,
  lang: SupportedLanguage = 'id',
): ComputedLineItem {
  let baseDirectUnitPrice = 0;
  let resolvedUnitPrice = 0;
  let sourceLabel = locales[lang].costEngineering.rab.methodCustom;
  const shareRatios: CategoryBreakdown = { material: 0, upah: 0, alat: 0, jasa: 0 };

  if (item.sourceType === 'unit_price' && item.sourceId) {
    const up = unitPriceMap.get(item.sourceId);
    if (up) {
      baseDirectUnitPrice = up.basePrice * regionalIndex;
      resolvedUnitPrice = baseDirectUnitPrice * (1 + (item.overheadPercent || 0) / 100);
      sourceLabel = `HSD · ${up.code}`;
      shareRatios[up.category] = 1;
    }
  } else if (item.sourceType === 'ahsp' && item.sourceId) {
    const recipe = ahspMap.get(item.sourceId);
    if (recipe) {
      const ahspRes = computeAhspUnitPrice(recipe, unitPriceMap, regionalIndex);
      baseDirectUnitPrice = ahspRes.totalWithOverhead;
      resolvedUnitPrice = baseDirectUnitPrice * (1 + (item.overheadPercent || 0) / 100);
      sourceLabel = `AHSP · ${recipe.code}`;
      const denom = ahspRes.totalWithOverhead || 1;
      shareRatios.material = ahspRes.breakdown.material / denom;
      shareRatios.upah = ahspRes.breakdown.upah / denom;
      shareRatios.alat = ahspRes.breakdown.alat / denom;
      shareRatios.jasa = ahspRes.breakdown.jasa / denom;
    }
  } else {
    baseDirectUnitPrice = item.customUnitPrice || 0;
    resolvedUnitPrice = baseDirectUnitPrice * (1 + (item.overheadPercent || 0) / 100);
    const cat = item.categoryOverride || 'jasa';
    shareRatios[cat] = 1;
  }

  const totalBudget = item.volume * resolvedUnitPrice;
  const earnedValue = totalBudget * (Math.min(100, Math.max(0, item.physicalProgress)) / 100);
  const costVariance = earnedValue - item.actualCost;
  const variancePercent = earnedValue > 0 ? (costVariance / earnedValue) * 100 : 0;

  return {
    item,
    resolvedUnitPrice,
    baseDirectUnitPrice,
    totalBudget,
    earnedValue,
    costVariance,
    variancePercent,
    budgetStatus: resolveBudgetStatus(earnedValue, item.actualCost, totalBudget),
    sourceLabel,
    categoryShare: {
      material: totalBudget * shareRatios.material,
      upah: totalBudget * shareRatios.upah,
      alat: totalBudget * shareRatios.alat,
      jasa: totalBudget * shareRatios.jasa,
    },
  };
}

export function computeProjectSummary(
  project: RabProject,
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  lang: SupportedLanguage = 'id',
): ComputedProjectSummary {
  const unitPriceMap = new Map(unitPrices.filter(isApprovedRecord).map((u) => [u.id, u]));
  const ahspMap = new Map(ahspRecipes.filter(isApprovedRecord).map((a) => [a.id, a]));

  const divisions: ComputedDivision[] = project.divisions.map((div) => {
    const computedItems = div.items.map((item) =>
      computeLineItem(item, unitPriceMap, ahspMap, project.regionalIndex, lang),
    );
    const totalBudget = computedItems.reduce((acc, i) => acc + i.totalBudget, 0);
    const totalEarnedValue = computedItems.reduce((acc, i) => acc + i.earnedValue, 0);
    const totalActualCost = computedItems.reduce((acc, i) => acc + i.item.actualCost, 0);
    const costVariance = totalEarnedValue - totalActualCost;
    const physicalProgressPercent =
      totalBudget > 0 ? (totalEarnedValue / totalBudget) * 100 : 0;
    const budgetUtilizationPercent =
      totalBudget > 0 ? (totalActualCost / totalBudget) * 100 : 0;

    const categoryShare = computedItems.reduce<CategoryBreakdown>(
      (acc, i) => ({
        material: acc.material + i.categoryShare.material,
        upah: acc.upah + i.categoryShare.upah,
        alat: acc.alat + i.categoryShare.alat,
        jasa: acc.jasa + i.categoryShare.jasa,
      }),
      { material: 0, upah: 0, alat: 0, jasa: 0 },
    );

    return {
      division: div,
      items: computedItems,
      totalBudget,
      totalEarnedValue,
      totalActualCost,
      costVariance,
      physicalProgressPercent,
      budgetUtilizationPercent,
      budgetStatus: resolveBudgetStatus(totalEarnedValue, totalActualCost, totalBudget),
      categoryShare,
    };
  });

  const subtotalBudget = divisions.reduce((acc, d) => acc + d.totalBudget, 0);
  const taxAmount = subtotalBudget * ((project.taxPercent || 0) / 100);
  const grandTotalBudget = subtotalBudget + taxAmount;

  const totalEarnedValue = divisions.reduce((acc, d) => acc + d.totalEarnedValue, 0);
  const totalActualCost = divisions.reduce((acc, d) => acc + d.totalActualCost, 0);
  const costVariance = totalEarnedValue - totalActualCost;
  const physicalProgressPercent =
    subtotalBudget > 0 ? (totalEarnedValue / subtotalBudget) * 100 : 0;
  const financialAbsorptionPercent =
    subtotalBudget > 0 ? (totalActualCost / subtotalBudget) * 100 : 0;

  // Planned value based on latest active S-Curve period with earned/actual > 0, or max planned
  const activePeriods = project.sCurve.filter((p) => p.earnedPercent > 0 || p.actualCost > 0);
  const latestActive =
    activePeriods.length > 0
      ? activePeriods[activePeriods.length - 1]
      : project.sCurve[0];
  const plannedValueNow = latestActive
    ? subtotalBudget * (latestActive.plannedPercent / 100)
    : 0;

  const cpi = totalActualCost > 0 ? totalEarnedValue / totalActualCost : 1;
  const spi = plannedValueNow > 0 ? totalEarnedValue / plannedValueNow : 1;

  const safeCpi = cpi > 0.2 ? cpi : 1;
  const eacSubtotal = subtotalBudget / safeCpi;
  const eac = eacSubtotal * (1 + (project.taxPercent || 0) / 100);
  const vac = grandTotalBudget - eac;

  const categoryShare = divisions.reduce<CategoryBreakdown>(
    (acc, d) => ({
      material: acc.material + d.categoryShare.material,
      upah: acc.upah + d.categoryShare.upah,
      alat: acc.alat + d.categoryShare.alat,
      jasa: acc.jasa + d.categoryShare.jasa,
    }),
    { material: 0, upah: 0, alat: 0, jasa: 0 },
  );

  return {
    project,
    divisions,
    subtotalBudget,
    taxAmount,
    grandTotalBudget,
    totalEarnedValue,
    totalActualCost,
    costVariance,
    physicalProgressPercent,
    financialAbsorptionPercent,
    cpi,
    spi,
    plannedValueNow,
    eac,
    vac,
    categoryShare,
  };
}

export function exportProjectRabToCsv(
  summary: ComputedProjectSummary,
  lang: SupportedLanguage = 'id',
): string {
  const t = locales[lang];
  const isEn = lang === 'en';
  const rows: string[][] = [
    [isEn ? 'COST BUDGET PLAN (RAB)' : 'RANCANGAN ANGGARAN BIAYA (RAB)'],
    [t.projectManagement.planning.codeLabel, summary.project.code],
    [t.modals.editProject.nameLabel, summary.project.name],
    [t.projectManagement.overview.colSector, t.domain.sectors[summary.project.sector].label],
    [t.projectManagement.planning.clientLabel, summary.project.client],
    [t.projectManagement.planning.locationLabel, summary.project.location],
    [t.projectManagement.planning.ikwLabel, String(summary.project.regionalIndex)],
    [],
    isEn
      ? [
          'Code',
          'Division / Work Description',
          'Price Source',
          'Unit',
          'Volume',
          'Unit Price (IDR)',
          'Total Price (IDR)',
          'Physical Progress (%)',
          'Actual Cost (IDR)',
          'Variance Status',
        ]
      : [
          'Kode',
          'Divisi / Uraian Pekerjaan',
          'Sumber Harga',
          'Satuan',
          'Volume',
          'Harga Satuan (IDR)',
          'Jumlah Harga (IDR)',
          'Progres Fisik (%)',
          'Realisasi Biaya (IDR)',
          'Status Varians',
        ],
  ];

  for (const div of summary.divisions) {
    rows.push([
      div.division.code,
      div.division.name.toUpperCase(),
      '',
      '',
      '',
      '',
      String(Math.round(div.totalBudget)),
      div.physicalProgressPercent.toFixed(1),
      String(Math.round(div.totalActualCost)),
      t.domain.budgetStatuses[div.budgetStatus] || div.budgetStatus,
    ]);
    for (const ci of div.items) {
      rows.push([
        ci.item.code,
        ci.item.description,
        ci.sourceLabel,
        ci.item.unit,
        String(ci.item.volume),
        String(Math.round(ci.resolvedUnitPrice)),
        String(Math.round(ci.totalBudget)),
        ci.item.physicalProgress.toFixed(1),
        String(Math.round(ci.item.actualCost)),
        t.domain.budgetStatuses[ci.budgetStatus] || ci.budgetStatus,
      ]);
    }
  }

  rows.push([]);
  rows.push([
    '',
    isEn ? 'WORK SUBTOTAL' : 'SUBTOTAL ANGGARAN PEKERJAAN',
    '',
    '',
    '',
    '',
    String(Math.round(summary.subtotalBudget)),
  ]);
  rows.push([
    '',
    t.costEngineering.rab.vatLabel(summary.project.taxPercent),
    '',
    '',
    '',
    '',
    String(Math.round(summary.taxAmount)),
  ]);
  rows.push([
    '',
    isEn ? 'GRAND TOTAL RAB (INCL. VAT)' : 'TOTAL NILAI RAB (TERMASUK PPN)',
    '',
    '',
    '',
    '',
    String(Math.round(summary.grandTotalBudget)),
  ]);

  return rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          return s.includes(',') || s.includes('"') || s.includes('\n')
            ? `"${s.replace(/"/g, '""')}"`
            : s;
        })
        .join(','),
    )
    .join('\n');
}

export interface CompileCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface CompileCheckResult {
  isCompiledReady: boolean;
  totalDivisions: number;
  totalItems: number;
  invalidItemCodes: string[];
  checks: CompileCheckItem[];
}

export function evaluateProjectCompileReadiness(
  summary: ComputedProjectSummary,
  lang: SupportedLanguage = 'id',
): CompileCheckResult {
  const t = locales[lang];
  const isEn = lang === 'en';
  const { project } = summary;
  const allItems = summary.divisions.flatMap((d) => d.items);
  const totalDivisions = summary.divisions.length;
  const totalItems = allItems.length;

  const invalidItemCodes = allItems
    .filter((ci) => ci.item.volume <= 0 || ci.resolvedUnitPrice <= 0)
    .map((ci) => ci.item.code || ci.item.description);

  const hasStructure = totalDivisions > 0 && totalItems > 0;
  const allPricingValid = hasStructure && invalidItemCodes.length === 0;
  const totalCalculated = summary.grandTotalBudget > 0;
  const isFinalOrReviewStatus =
    project.status === 'Review' ||
    project.status === 'Selesai' ||
    project.status === 'Berjalan';

  const docs = project.documents || [];
  const secureDocsCount = docs.filter(
    (d) => d.securityStatus === 'verified_compiled' || d.securityStatus === 'locked',
  ).length;

  const localizedStage = t.domain.projectStatuses[project.status] || project.status;

  const checks: CompileCheckItem[] = [
    {
      id: 'structure',
      label: isEn ? 'WBS Structure & RAB Items' : 'Struktur WBS & Item RAB',
      passed: hasStructure,
      detail: hasStructure
        ? isEn
          ? `${totalDivisions} WBS divisions · ${totalItems} compiled work items`
          : `${totalDivisions} divisi WBS · ${totalItems} item pekerjaan terkompilasi`
        : isEn
          ? 'No WBS divisions or work items in this RAB yet'
          : 'Belum ada divisi atau item pekerjaan pada RAB',
    },
    {
      id: 'pricing',
      label: isEn ? 'Volume & Unit Price Validation' : 'Validasi Volume & Harga Satuan',
      passed: allPricingValid,
      detail: !hasStructure
        ? isEn
          ? 'Awaiting work item entries'
          : 'Menunggu pengisian item pekerjaan'
        : invalidItemCodes.length === 0
          ? isEn
            ? 'All items have valid volumes & unit prices (> Rp 0)'
            : 'Seluruh item memiliki volume & harga satuan valid (> Rp 0)'
          : isEn
            ? `${invalidItemCodes.length} items have zero volume/price (${invalidItemCodes.slice(0, 3).join(', ')})`
            : `${invalidItemCodes.length} item memiliki volume/harga 0 (${invalidItemCodes.slice(0, 3).join(', ')})`,
    },
    {
      id: 'totals',
      label: isEn
        ? 'Contract Compilation (IKW, Overhead & VAT)'
        : 'Kompilasi Kontrak (IKW, Overhead & PPN)',
      passed: totalCalculated,
      detail: totalCalculated
        ? isEn
          ? `Compiled RAB total: ${formatIDR(summary.grandTotalBudget, lang)} (IKW ${project.regionalIndex.toFixed(2)}x · VAT ${project.taxPercent}%)`
          : `Total RAB terkompilasi: ${formatIDR(summary.grandTotalBudget, lang)} (IKW ${project.regionalIndex.toFixed(2)}x · PPN ${project.taxPercent}%)`
        : isEn
          ? 'Total contract value is still Rp 0'
          : 'Total nilai kontrak masih Rp 0',
    },
    {
      id: 'stage',
      label: isEn ? 'Project Stage Readiness' : 'Kesiapan Tahapan Proyek',
      passed: isFinalOrReviewStatus,
      detail: isFinalOrReviewStatus
        ? isEn
          ? `Current project stage: ${localizedStage}`
          : `Status proyek saat ini: ${localizedStage}`
        : isEn
          ? 'Project is still in Planning stage (can be finalized during Approval)'
          : 'Proyek masih berstatus Perencanaan (dapat difinalisasi saat Approve)',
    },
    {
      id: 'documents',
      label: isEn
        ? 'Document Softcopy Control (Secure & Compile)'
        : 'Kontrol Softcopy Dokumen (Secure & Compile)',
      passed: secureDocsCount > 0,
      detail:
        docs.length === 0
          ? isEn
            ? 'No softcopy documents attached yet (upload in Project Management)'
            : 'Belum ada softcopy dokumen terlampir (unggah di menu Project Management)'
          : isEn
            ? `${docs.length} softcopy attachments · ${secureDocsCount} SHA-256 verified/locked`
            : `${docs.length} lampiran softcopy · ${secureDocsCount} terverifikasi/terkunci SHA-256`,
    },
  ];

  return {
    isCompiledReady: hasStructure && allPricingValid && totalCalculated,
    totalDivisions,
    totalItems,
    invalidItemCodes,
    checks,
  };
}

export type ProjectAlertSeverity = 'critical' | 'warning';

export type ProjectAlertType =
  | 'schedule_critical'
  | 'schedule_spi_lag'
  | 'budget_low_10'
  | 'budget_overrun';

export interface ProjectAlertCause {
  kindLabel: string;
  code: string;
  title: string;
  detail: string;
  resourceType?: string;
}

export interface ProjectAlert {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  severity: ProjectAlertSeverity;
  alertType: ProjectAlertType;
  alertTypeLabel: string;
  headline: string;
  summaryMetric: string;
  causes: ProjectAlertCause[];
  targetView: 'pm_progress' | 'pm_financial' | 'rab';
}

function getDominantCategoryLabel(
  share: CategoryBreakdown,
  lang: SupportedLanguage = 'id',
): string {
  const entries: { key: ResourceCategory; val: number }[] = [
    { key: 'material', val: share.material },
    { key: 'upah', val: share.upah },
    { key: 'alat', val: share.alat },
    { key: 'jasa', val: share.jasa },
  ];
  entries.sort((a, b) => b.val - a.val);
  const top = entries[0];
  return top && top.val > 0
    ? locales[lang].domain.categories[top.key]
    : lang === 'en'
      ? 'General'
      : 'Umum';
}

function diffDaysFromToday(dateStr: string | undefined, refDate: Date): number | null {
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const todayMidnight = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  return Math.round((parsed.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24));
}

export function computeProjectAlerts(
  summary: ComputedProjectSummary,
  refDate = new Date(),
  lang: SupportedLanguage = 'id',
): ProjectAlert[] {
  const isEn = lang === 'en';
  const { project } = summary;
  const alerts: ProjectAlert[] = [];
  const isFinished = project.status === 'Selesai' || summary.physicalProgressPercent >= 99.9;
  const daysRemaining = diffDaysFromToday(project.endDate, refDate);

  if (!isFinished) {
    const overdueDivs = summary.divisions
      .map((div) => ({
        div,
        divDaysLeft: diffDaysFromToday(div.division.plannedEndDate, refDate),
      }))
      .filter(
        ({ div, divDaysLeft }) =>
          div.physicalProgressPercent < 99.9 &&
          divDaysLeft !== null &&
          divDaysLeft <= 5,
      );

    const hasProjectDeadlineRisk = daysRemaining !== null && daysRemaining <= 14;

    if (hasProjectDeadlineRisk || overdueDivs.length > 0) {
      const isProjectOverdue = daysRemaining !== null && daysRemaining < 0;
      const isFiveDayCritical =
        (daysRemaining !== null && daysRemaining <= 5 && summary.physicalProgressPercent < 95) ||
        overdueDivs.some(({ divDaysLeft }) => divDaysLeft !== null && divDaysLeft <= 5);

      const severity: ProjectAlertSeverity =
        isProjectOverdue || isFiveDayCritical ? 'critical' : 'warning';

      const laggingItems = summary.divisions
        .flatMap((d) =>
          d.items
            .filter((ci) => ci.item.physicalProgress < 100)
            .map((ci) => ({
              divCode: d.division.code,
              divName: d.division.name,
              ci,
              gap: 100 - ci.item.physicalProgress,
            })),
        )
        .sort((a, b) => b.gap - a.gap || b.ci.totalBudget - a.ci.totalBudget);

      const causes: ProjectAlertCause[] = [];

      for (const { div, divDaysLeft } of overdueDivs.slice(0, 4)) {
        const divTimeMsg =
          divDaysLeft !== null && divDaysLeft < 0
            ? isEn
              ? `overdue by ${Math.abs(divDaysLeft)} days (due ${div.division.plannedEndDate})`
              : `terlambat ${Math.abs(divDaysLeft)} hari (tenggat ${div.division.plannedEndDate})`
            : isEn
              ? `${divDaysLeft} days remaining (due ${div.division.plannedEndDate})`
              : `sisa ${divDaysLeft} hari (tenggat ${div.division.plannedEndDate})`;
        causes.push({
          kindLabel: isEn ? 'Delayed Division Schedule' : 'Jadwal Divisi Terhambat',
          code: div.division.code,
          title: div.division.name,
          detail: isEn
            ? `Progress is only ${div.physicalProgressPercent.toFixed(1)}% with ${divTimeMsg}`
            : `Progres baru ${div.physicalProgressPercent.toFixed(1)}% sementara ${divTimeMsg}`,
          resourceType: `${isEn ? 'Dominant' : 'Dominan'}: ${getDominantCategoryLabel(div.categoryShare, lang)}`,
        });
      }

      for (const entry of laggingItems.slice(0, 5)) {
        causes.push({
          kindLabel: isEn ? 'Incomplete Work Item' : 'Item Pekerjaan Belum Rampung',
          code: `${entry.divCode} · ${entry.ci.item.code}`,
          title: entry.ci.item.description,
          detail: isEn
            ? `Progress ${entry.ci.item.physicalProgress.toFixed(1)}% (${entry.gap.toFixed(1)}% remaining · ${entry.ci.sourceLabel})`
            : `Progres ${entry.ci.item.physicalProgress.toFixed(1)}% (sisa pekerjaan ${entry.gap.toFixed(1)}% · ${entry.ci.sourceLabel})`,
          resourceType: `${isEn ? 'Type' : 'Jenis'}: ${getDominantCategoryLabel(entry.ci.categoryShare, lang)}`,
        });
      }

      let headline = '';
      if (daysRemaining !== null && daysRemaining < 0) {
        headline = isEn
          ? `Work is ${Math.abs(daysRemaining)} days past deadline (${project.endDate}), physical progress at ${summary.physicalProgressPercent.toFixed(1)}%`
          : `Pekerjaan melewati tenggat ${Math.abs(daysRemaining)} hari (${project.endDate}), progres fisik baru ${summary.physicalProgressPercent.toFixed(1)}%`;
      } else if (daysRemaining !== null && daysRemaining <= 14) {
        headline = isEn
          ? `${daysRemaining} days left until deadline (${project.endDate}), physical progress at ${summary.physicalProgressPercent.toFixed(1)}%`
          : `Waktu pengerjaan tinggal ${daysRemaining} hari (${project.endDate}), progres fisik masih ${summary.physicalProgressPercent.toFixed(1)}%`;
      } else {
        headline = isEn
          ? `${overdueDivs.length} divisions past/approaching target date (≤ 5 days), project progress ${summary.physicalProgressPercent.toFixed(1)}%`
          : `${overdueDivs.length} divisi melewati/mendekati target selesai (≤ 5 hari), progres proyek ${summary.physicalProgressPercent.toFixed(1)}%`;
      }

      alerts.push({
        id: `alert-sched-${project.id}`,
        projectId: project.id,
        projectCode: project.code,
        projectName: project.name,
        severity,
        alertType: 'schedule_critical',
        alertTypeLabel: isEn
          ? 'Schedule Overdue / Deadline Risk'
          : 'Pekerjaan Tidak Tepat Waktu / Risiko Tenggat',
        headline,
        summaryMetric:
          daysRemaining !== null
            ? daysRemaining < 0
              ? isEn
                ? `Overdue ${Math.abs(daysRemaining)} days · Progress ${summary.physicalProgressPercent.toFixed(1)}%`
                : `Terlambat ${Math.abs(daysRemaining)} hari · Progres ${summary.physicalProgressPercent.toFixed(1)}%`
              : isEn
                ? `${daysRemaining} days left · Progress ${summary.physicalProgressPercent.toFixed(1)}%`
                : `Tinggal ${daysRemaining} hari · Progres ${summary.physicalProgressPercent.toFixed(1)}%`
            : `${isEn ? 'Progress' : 'Progres'} ${summary.physicalProgressPercent.toFixed(1)}%`,
        causes,
        targetView: 'pm_progress',
      });
    }

    if (summary.plannedValueNow > 0 && summary.spi < 0.95) {
      const plannedPct = (summary.plannedValueNow / (summary.subtotalBudget || 1)) * 100;
      const lagPct = Math.max(0, plannedPct - summary.physicalProgressPercent);
      const laggingDivs = [...summary.divisions]
        .filter((d) => d.physicalProgressPercent < plannedPct)
        .sort((a, b) => a.physicalProgressPercent - b.physicalProgressPercent)
        .slice(0, 4);

      const causes: ProjectAlertCause[] = laggingDivs.map((d) => ({
        kindLabel: isEn ? 'Division Behind S-Curve Plan' : 'Divisi di Bawah Rencana Kurva-S',
        code: d.division.code,
        title: d.division.name,
        detail: isEn
          ? `Actual progress ${d.physicalProgressPercent.toFixed(1)}% vs planned ${plannedPct.toFixed(1)}% · Ceiling ${formatCompactIDR(d.totalBudget, lang)}`
          : `Progres aktual ${d.physicalProgressPercent.toFixed(1)}% vs rencana ${plannedPct.toFixed(1)}% · Pagu ${formatCompactIDR(d.totalBudget, lang)}`,
        resourceType: `${isEn ? 'Dominant type' : 'Jenis dominan'}: ${getDominantCategoryLabel(d.categoryShare, lang)}`,
      }));

      if (causes.length === 0) {
        causes.push({
          kindLabel: isEn ? 'Overall S-Curve Deviation' : 'Deviasi Kurva-S Keseluruhan',
          code: project.code,
          title: isEn ? 'Physical Realization vs Planned Value' : 'Realisasi Fisik vs Planned Value',
          detail: isEn
            ? `Realized ${summary.physicalProgressPercent.toFixed(1)}% trails planned ${plannedPct.toFixed(1)}% by ${lagPct.toFixed(1)}%`
            : `Realisasi ${summary.physicalProgressPercent.toFixed(1)}% tertinggal ${lagPct.toFixed(1)}% dari rencana ${plannedPct.toFixed(1)}%`,
          resourceType: isEn ? 'Type: S-Curve Schedule' : 'Jenis: Jadwal Kurva-S',
        });
      }

      alerts.push({
        id: `alert-spi-${project.id}`,
        projectId: project.id,
        projectCode: project.code,
        projectName: project.name,
        severity: summary.spi < 0.85 ? 'critical' : 'warning',
        alertType: 'schedule_spi_lag',
        alertTypeLabel: isEn
          ? 'S-Curve Schedule Delay (SPI < 0.95)'
          : 'Keterlambatan Progres Kurva-S (SPI < 0.95)',
        headline: isEn
          ? `Physical progress ${summary.physicalProgressPercent.toFixed(1)}% trails target ${plannedPct.toFixed(1)}% by ${lagPct.toFixed(1)}% (SPI ${summary.spi.toFixed(2)})`
          : `Progres fisik ${summary.physicalProgressPercent.toFixed(1)}% tertinggal ${lagPct.toFixed(1)}% dari target rencana ${plannedPct.toFixed(1)}% (SPI ${summary.spi.toFixed(2)})`,
        summaryMetric: isEn
          ? `SPI ${summary.spi.toFixed(2)} · Variance -${lagPct.toFixed(1)}%`
          : `SPI ${summary.spi.toFixed(2)} · Deviasi -${lagPct.toFixed(1)}%`,
        causes,
        targetView: 'pm_progress',
      });
    }
  }

  const overrunDivs = summary.divisions.filter(
    (d) => d.totalBudget > 0 && d.totalActualCost > d.totalBudget,
  );
  const overrunItems = summary.divisions.flatMap((d) =>
    d.items
      .filter((ci) => ci.totalBudget > 0 && ci.item.actualCost > ci.totalBudget)
      .map((ci) => ({ div: d.division, ci })),
  );
  const isProjectOverrun =
    summary.subtotalBudget > 0 && summary.totalActualCost > summary.subtotalBudget;

  if (isProjectOverrun || overrunDivs.length > 0 || overrunItems.length > 0) {
    const causes: ProjectAlertCause[] = [];

    for (const d of overrunDivs.slice(0, 3)) {
      const overAmt = d.totalActualCost - d.totalBudget;
      causes.push({
        kindLabel: isEn ? 'Division Exceeds Ceiling' : 'Divisi Melebihi Pagu',
        code: d.division.code,
        title: d.division.name,
        detail: isEn
          ? `Actual ${formatIDR(d.totalActualCost, lang)} exceeds ceiling ${formatIDR(d.totalBudget, lang)} (+${formatCompactIDR(overAmt, lang)})`
          : `Realisasi ${formatIDR(d.totalActualCost, lang)} melebihi pagu ${formatIDR(d.totalBudget, lang)} (+${formatCompactIDR(overAmt, lang)})`,
        resourceType: `${isEn ? 'Cost type' : 'Jenis biaya'}: ${getDominantCategoryLabel(d.categoryShare, lang)}`,
      });
    }

    for (const { div, ci } of overrunItems.slice(0, 5)) {
      const overAmt = ci.item.actualCost - ci.totalBudget;
      causes.push({
        kindLabel: isEn ? 'WBS Item Cost Overrun' : 'Item WBS Overrun Biaya',
        code: `${div.code} · ${ci.item.code}`,
        title: ci.item.description,
        detail: isEn
          ? `Actual ${formatIDR(ci.item.actualCost, lang)} vs Ceiling ${formatIDR(ci.totalBudget, lang)} (Overrun ${formatCompactIDR(overAmt, lang)} · ${ci.sourceLabel})`
          : `Realisasi ${formatIDR(ci.item.actualCost, lang)} vs Pagu ${formatIDR(ci.totalBudget, lang)} (Overrun ${formatCompactIDR(overAmt, lang)} · ${ci.sourceLabel})`,
        resourceType: `${isEn ? 'Type' : 'Jenis'}: ${getDominantCategoryLabel(ci.categoryShare, lang)}`,
      });
    }

    const overrunValue = Math.max(0, summary.totalActualCost - summary.subtotalBudget);
    alerts.push({
      id: `alert-overrun-${project.id}`,
      projectId: project.id,
      projectCode: project.code,
      projectName: project.name,
      severity: 'critical',
      alertType: 'budget_overrun',
      alertTypeLabel: isEn
        ? 'Cost Overrun (Exceeds Budget Ceiling)'
        : 'Overrun Biaya (Melebihi Pagu Anggaran)',
      headline: isProjectOverrun
        ? isEn
          ? `Project actual costs exceed budget ceiling by ${formatIDR(overrunValue, lang)} (Absorption ${summary.financialAbsorptionPercent.toFixed(1)}%)`
          : `Realisasi biaya proyek melebihi pagu sebesar ${formatIDR(overrunValue, lang)} (Serapan ${summary.financialAbsorptionPercent.toFixed(1)}%)`
        : isEn
          ? `${overrunItems.length || overrunDivs.length} work items have exceeded budget ceilings while the project is still active`
          : `Terdapat ${overrunItems.length || overrunDivs.length} pos pekerjaan melebihi pagu anggaran meskipun proyek belum selesai`,
      summaryMetric: isEn
        ? `Absorption ${summary.financialAbsorptionPercent.toFixed(1)}% · ${overrunItems.length} overrun items`
        : `Serapan ${summary.financialAbsorptionPercent.toFixed(1)}% · ${overrunItems.length} item overrun`,
      causes,
      targetView: 'pm_financial',
    });
  }

  const projectRemainingPct =
    summary.subtotalBudget > 0
      ? ((summary.subtotalBudget - summary.totalActualCost) / summary.subtotalBudget) * 100
      : 100;
  const isProjectLowBudget10 =
    !isFinished &&
    summary.subtotalBudget > 0 &&
    projectRemainingPct >= 0 &&
    projectRemainingPct <= 10;

  const lowBudgetDivs = summary.divisions.filter((d) => {
    if (d.totalBudget <= 0 || d.physicalProgressPercent >= 99.9) return false;
    const remPct = ((d.totalBudget - d.totalActualCost) / d.totalBudget) * 100;
    return remPct >= 0 && remPct <= 10;
  });

  const lowBudgetItems = summary.divisions.flatMap((d) =>
    d.items
      .filter((ci) => {
        if (ci.totalBudget <= 0 || ci.item.physicalProgress >= 100) return false;
        const remPct = ((ci.totalBudget - ci.item.actualCost) / ci.totalBudget) * 100;
        return remPct >= 0 && remPct <= 10;
      })
      .map((ci) => ({
        div: d.division,
        ci,
        remPct: ((ci.totalBudget - ci.item.actualCost) / ci.totalBudget) * 100,
        remAmt: ci.totalBudget - ci.item.actualCost,
      })),
  );

  if (isProjectLowBudget10 || lowBudgetDivs.length > 0 || lowBudgetItems.length > 0) {
    const causes: ProjectAlertCause[] = [];

    for (const d of lowBudgetDivs.slice(0, 3)) {
      const remAmt = d.totalBudget - d.totalActualCost;
      const remPct = ((d.totalBudget - d.totalActualCost) / d.totalBudget) * 100;
      causes.push({
        kindLabel: isEn ? 'Division Budget Remaining ≤ 10%' : 'Sisa Anggaran Divisi ≤ 10%',
        code: d.division.code,
        title: d.division.name,
        detail: isEn
          ? `Remaining budget ${remPct.toFixed(1)}% (${formatIDR(remAmt, lang)}), while physical progress is ${d.physicalProgressPercent.toFixed(1)}%`
          : `Sisa anggaran tinggal ${remPct.toFixed(1)}% (${formatIDR(remAmt, lang)}), sedangkan progres fisik masih ${d.physicalProgressPercent.toFixed(1)}%`,
        resourceType: `${isEn ? 'Dominant type' : 'Jenis dominan'}: ${getDominantCategoryLabel(d.categoryShare, lang)}`,
      });
    }

    for (const entry of lowBudgetItems.slice(0, 5)) {
      causes.push({
        kindLabel: isEn ? 'WBS Item Budget ≤ 10% Left' : 'Item WBS Sisa Anggaran ≤ 10%',
        code: `${entry.div.code} · ${entry.ci.item.code}`,
        title: entry.ci.item.description,
        detail: isEn
          ? `Remaining funds ${entry.remPct.toFixed(1)}% (${formatIDR(entry.remAmt, lang)}), progress only ${entry.ci.item.physicalProgress.toFixed(1)}% (${entry.ci.sourceLabel})`
          : `Sisa dana ${entry.remPct.toFixed(1)}% (${formatIDR(entry.remAmt, lang)}), progres pekerjaan baru ${entry.ci.item.physicalProgress.toFixed(1)}% (${entry.ci.sourceLabel})`,
        resourceType: `${isEn ? 'Type' : 'Jenis'}: ${getDominantCategoryLabel(entry.ci.categoryShare, lang)}`,
      });
    }

    if (causes.length === 0 && isProjectLowBudget10) {
      const remAmt = summary.subtotalBudget - summary.totalActualCost;
      causes.push({
        kindLabel: isEn ? 'Project Budget Remaining ≤ 10%' : 'Sisa Pagu Proyek ≤ 10%',
        code: project.code,
        title: project.name,
        detail: isEn
          ? `Remaining ceiling ${projectRemainingPct.toFixed(1)}% (${formatIDR(remAmt, lang)}) with ${summary.physicalProgressPercent.toFixed(1)}% physical progress`
          : `Sisa pagu tinggal ${projectRemainingPct.toFixed(1)}% (${formatIDR(remAmt, lang)}) dengan progres fisik ${summary.physicalProgressPercent.toFixed(1)}%`,
        resourceType: `${isEn ? 'Dominant type' : 'Jenis dominan'}: ${getDominantCategoryLabel(summary.categoryShare, lang)}`,
      });
    }

    const projectRemAmt = Math.max(0, summary.subtotalBudget - summary.totalActualCost);
    const minItemRemPct =
      lowBudgetItems.length > 0 ? Math.min(...lowBudgetItems.map((x) => x.remPct)) : projectRemainingPct;
    const severity: ProjectAlertSeverity =
      (isProjectLowBudget10 && summary.physicalProgressPercent < 90) || minItemRemPct <= 5
        ? 'critical'
        : 'warning';

    alerts.push({
      id: `alert-budget10-${project.id}`,
      projectId: project.id,
      projectCode: project.code,
      projectName: project.name,
      severity,
      alertType: 'budget_low_10',
      alertTypeLabel: isEn ? 'Remaining Budget ≤ 10%' : 'Sisa Anggaran Tinggal ≤ 10%',
      headline: isProjectLowBudget10
        ? isEn
          ? `Project budget remaining is ${projectRemainingPct.toFixed(1)}% (${formatIDR(projectRemAmt, lang)}), physical progress at ${summary.physicalProgressPercent.toFixed(1)}%`
          : `Anggaran proyek tinggal ${projectRemainingPct.toFixed(1)}% (${formatIDR(projectRemAmt, lang)}), progres fisik masih ${summary.physicalProgressPercent.toFixed(1)}%`
        : isEn
          ? `${lowBudgetItems.length || lowBudgetDivs.length} work items have ≤ 10% budget left before reaching 100% completion`
          : `${lowBudgetItems.length || lowBudgetDivs.length} pos pekerjaan memiliki sisa anggaran ≤ 10% sebelum progres selesai 100%`,
      summaryMetric: isProjectLowBudget10
        ? isEn
          ? `Remaining ${projectRemainingPct.toFixed(1)}% · Progress ${summary.physicalProgressPercent.toFixed(1)}%`
          : `Sisa Dana ${projectRemainingPct.toFixed(1)}% · Progres ${summary.physicalProgressPercent.toFixed(1)}%`
        : isEn
          ? `Lowest Rem. ${minItemRemPct.toFixed(1)}% · ${lowBudgetItems.length} items`
          : `Sisa Terkecil ${minItemRemPct.toFixed(1)}% · ${lowBudgetItems.length} item`,
      causes,
      targetView: 'pm_financial',
    });
  }

  return alerts;
}

export function computePortfolioAlerts(
  summaries: ComputedProjectSummary[],
  refDate = new Date(),
  lang: SupportedLanguage = 'id',
): ProjectAlert[] {
  const all = summaries.flatMap((s) => computeProjectAlerts(s, refDate, lang));
  return all.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return a.projectCode.localeCompare(b.projectCode);
  });
}

export function syncProjectSCurveWithWbs(
  project: RabProject,
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
): RabProject {
  if (!project.sCurve || project.sCurve.length === 0) return project;
  const summary = computeProjectSummary(project, unitPrices, ahspRecipes);
  const targetEarned = Number(summary.physicalProgressPercent.toFixed(1));
  const targetActual = Math.round(summary.totalActualCost);

  // Pick the latest period that already has earned/actual > 0, or last period if project is Selesai, else index 0
  let targetIdx = 0;
  if (project.status === 'Selesai') {
    targetIdx = project.sCurve.length - 1;
  } else {
    for (let i = project.sCurve.length - 1; i >= 0; i--) {
      if (project.sCurve[i].earnedPercent > 0 || project.sCurve[i].actualCost > 0) {
        targetIdx = i;
        break;
      }
    }
  }

  const nextSCurve = project.sCurve.map((p, idx) =>
    idx === targetIdx
      ? {
          ...p,
          earnedPercent: targetEarned,
          actualCost: targetActual,
        }
      : p,
  );

  return {
    ...project,
    sCurve: nextSCurve,
  };
}

export function applyTargetProgressToProjectWbs(
  project: RabProject,
  targetProgressPercent: number,
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  preferredPeriodId?: string,
): {
  updatedProject: RabProject;
  previousProgressPercent: number;
  appliedProgressPercent: number;
  targetPeriodId: string;
  targetPeriodLabel: string;
} {
  const clampedTarget = Math.round(Math.min(100, Math.max(0, targetProgressPercent)) * 10) / 10;
  const beforeSummary = computeProjectSummary(project, unitPrices, ahspRecipes);
  const currentPercent =
    beforeSummary.subtotalBudget > 0
      ? Math.round(beforeSummary.physicalProgressPercent * 10) / 10
      : Math.round(
          (project.sCurve.filter((p) => p.earnedPercent > 0).slice(-1)[0]?.earnedPercent ?? 0) * 10,
        ) / 10;

  let nextDivisions = project.divisions;
  if (beforeSummary.subtotalBudget > 0 && project.divisions.length > 0) {
    if (clampedTarget <= 0) {
      nextDivisions = project.divisions.map((div) => ({
        ...div,
        items: div.items.map((item) => ({ ...item, physicalProgress: 0 })),
      }));
    } else if (clampedTarget >= 100) {
      nextDivisions = project.divisions.map((div) => ({
        ...div,
        items: div.items.map((item) => ({ ...item, physicalProgress: 100 })),
      }));
    } else if (clampedTarget > beforeSummary.physicalProgressPercent) {
      const targetEv = beforeSummary.subtotalBudget * (clampedTarget / 100);
      const deltaEv = Math.max(0, targetEv - beforeSummary.totalEarnedValue);
      const remBudget = Math.max(0, beforeSummary.subtotalBudget - beforeSummary.totalEarnedValue);
      const alpha = remBudget > 0 ? Math.min(1, deltaEv / remBudget) : 0;
      nextDivisions = project.divisions.map((div) => ({
        ...div,
        items: div.items.map((item) => {
          const nextProg = item.physicalProgress + (100 - item.physicalProgress) * alpha;
          return {
            ...item,
            physicalProgress: Math.round(Math.min(100, Math.max(0, nextProg)) * 10) / 10,
          };
        }),
      }));
    } else if (clampedTarget < beforeSummary.physicalProgressPercent) {
      const scale =
        beforeSummary.physicalProgressPercent > 0
          ? clampedTarget / beforeSummary.physicalProgressPercent
          : 0;
      nextDivisions = project.divisions.map((div) => ({
        ...div,
        items: div.items.map((item) => ({
          ...item,
          physicalProgress: Math.round(Math.min(100, Math.max(0, item.physicalProgress * scale)) * 10) / 10,
        })),
      }));
    }
  }

  const withUpdatedWbs: RabProject = {
    ...project,
    divisions: nextDivisions,
  };
  const afterSummary = computeProjectSummary(withUpdatedWbs, unitPrices, ahspRecipes);
  const appliedProgressPercent =
    afterSummary.subtotalBudget > 0
      ? Math.round(afterSummary.physicalProgressPercent * 10) / 10
      : clampedTarget;
  const totalActual = Math.round(afterSummary.totalActualCost);

  let nextSCurve = [...(project.sCurve || [])];
  if (nextSCurve.length === 0) {
    const newPeriodId = `sc-daily-${Date.now()}`;
    nextSCurve = [
      {
        id: newPeriodId,
        periodLabel: 'P1',
        plannedPercent: appliedProgressPercent,
        earnedPercent: appliedProgressPercent,
        actualCost: totalActual,
      },
    ];
    return {
      updatedProject: {
        ...withUpdatedWbs,
        sCurve: nextSCurve,
      },
      previousProgressPercent: currentPercent,
      appliedProgressPercent,
      targetPeriodId: newPeriodId,
      targetPeriodLabel: 'P1',
    };
  }

  let targetIdx = -1;
  if (preferredPeriodId) {
    targetIdx = nextSCurve.findIndex((p) => p.id === preferredPeriodId);
  }
  if (targetIdx === -1) {
    if (project.status === 'Selesai') {
      targetIdx = nextSCurve.length - 1;
    } else {
      for (let i = nextSCurve.length - 1; i >= 0; i--) {
        if (nextSCurve[i].earnedPercent > 0 || nextSCurve[i].actualCost > 0) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx === -1) targetIdx = 0;
    }
  }

  const targetPeriod = nextSCurve[targetIdx];
  nextSCurve = nextSCurve.map((p, idx) =>
    idx === targetIdx
      ? {
          ...p,
          earnedPercent: appliedProgressPercent,
          ...(afterSummary.subtotalBudget > 0 ? { actualCost: totalActual } : {}),
        }
      : p,
  );

  return {
    updatedProject: {
      ...withUpdatedWbs,
      sCurve: nextSCurve,
    },
    previousProgressPercent: currentPercent,
    appliedProgressPercent,
    targetPeriodId: targetPeriod.id,
    targetPeriodLabel: targetPeriod.periodLabel,
  };
}

