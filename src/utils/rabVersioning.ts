import type {
  AhspRecipe,
  AuthUser,
  RabLineItem,
  RabProject,
  RabRevisionSnapshot,
  RabRevisionSource,
  UnitPriceItem,
  UserRole,
  WbsDivision,
} from '../types/rab.ts';
import { computeProjectSummary } from './calculations.ts';

export function formatRevisionCode(revNumber: number): string {
  const safe = Math.max(1, Math.round(revNumber));
  return `Rev.${String(safe).padStart(2, '0')}`;
}

export function getLatestRevisionCode(project?: RabProject | null): string {
  const revs = project?.revisions;
  if (!revs || revs.length === 0) return 'Draft';
  const latest = revs.reduce((max, r) => (r.revisionNumber > max.revisionNumber ? r : max), revs[0]);
  return latest.revisionCode;
}

function deepCloneDivisions(divisions: WbsDivision[]): WbsDivision[] {
  return divisions.map((d) => ({
    ...d,
    items: d.items.map((it) => ({ ...it })),
  }));
}

export function buildRabRevisionSnapshot(params: {
  project: RabProject;
  unitPrices: UnitPriceItem[];
  ahspRecipes: AhspRecipe[];
  revisionNumber: number;
  user: Pick<AuthUser, 'id' | 'username' | 'fullName' | 'role'>;
  reason: string;
  source: RabRevisionSource;
  dualControlRequestId?: string;
  createdAt?: string;
}): RabRevisionSnapshot {
  const { project, unitPrices, ahspRecipes, revisionNumber, user, reason, source, dualControlRequestId } = params;
  const summary = computeProjectSummary(project, unitPrices, ahspRecipes, 'id');
  const frozenItemMetrics: Record<string, { unitPrice: number; totalBudget: number }> = {};
  let itemCount = 0;
  for (const cDiv of summary.divisions) {
    for (const ci of cDiv.items) {
      itemCount += 1;
      frozenItemMetrics[ci.item.id] = {
        unitPrice: Math.round(ci.resolvedUnitPrice),
        totalBudget: Math.round(ci.totalBudget),
      };
    }
  }

  return {
    id: `rev-${revisionNumber}-${Date.now()}`,
    revisionNumber,
    revisionCode: formatRevisionCode(revisionNumber),
    createdAt: params.createdAt || new Date().toISOString(),
    createdByUserId: user.id,
    createdByUsername: user.username,
    createdByName: user.fullName,
    createdByRole: user.role,
    reason: reason.trim() || formatRevisionCode(revisionNumber),
    source,
    ...(dualControlRequestId ? { dualControlRequestId } : {}),
    subtotalBudget: Math.round(summary.subtotalBudget),
    taxAmount: Math.round(summary.taxAmount),
    grandTotalBudget: Math.round(summary.grandTotalBudget),
    divisionCount: project.divisions.length,
    itemCount,
    frozenItemMetrics,
    snapshot: {
      code: project.code,
      name: project.name,
      sector: project.sector,
      ...(project.subType ? { subType: project.subType } : {}),
      client: project.client,
      location: project.location,
      regionalIndex: project.regionalIndex,
      taxPercent: project.taxPercent,
      defaultOverheadPercent: project.defaultOverheadPercent,
      status: project.status,
      startDate: project.startDate,
      endDate: project.endDate,
      divisions: deepCloneDivisions(project.divisions),
    },
  };
}

export function projectToComparableSnapshot(
  project: RabProject,
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  activeRevisionCode = 'ACTIVE',
): RabRevisionSnapshot {
  const actor: { id: string; username: string; fullName: string; role: UserRole } = {
    id: project.estimatorApproval?.approvedByUserId || 'system',
    username: project.estimatorApproval?.approvedByUsername || 'active',
    fullName: project.estimatorApproval?.approvedByName || project.name,
    role: project.estimatorApproval?.approvedByRole || 'Administrator',
  };
  const snap = buildRabRevisionSnapshot({
    project,
    unitPrices,
    ahspRecipes,
    revisionNumber: (project.revisions?.length || 0) + 1,
    user: actor,
    reason: activeRevisionCode,
    source: 'baseline',
    createdAt: project.updatedAt ? `${project.updatedAt.slice(0, 10)}T00:00:00.000Z` : new Date().toISOString(),
  });
  return {
    ...snap,
    id: '__active__',
    revisionCode: activeRevisionCode,
  };
}

export type RabItemDiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export interface RabItemComparisonRow {
  key: string;
  status: RabItemDiffStatus;
  divisionCode: string;
  divisionName: string;
  itemCode: string;
  descriptionBefore: string;
  descriptionAfter: string;
  unitBefore: string;
  unitAfter: string;
  volumeBefore: number;
  volumeAfter: number;
  volumeDelta: number;
  unitPriceBefore: number;
  unitPriceAfter: number;
  unitPriceDelta: number;
  totalBefore: number;
  totalAfter: number;
  totalDelta: number;
  volumeChanged: boolean;
  unitPriceChanged: boolean;
}

export interface RabRevisionComparisonResult {
  baseRevision: RabRevisionSnapshot;
  targetRevision: RabRevisionSnapshot;
  subtotalBefore: number;
  subtotalAfter: number;
  subtotalDelta: number;
  taxBefore: number;
  taxAfter: number;
  taxDelta: number;
  grandTotalBefore: number;
  grandTotalAfter: number;
  grandTotalDelta: number;
  grandTotalDeltaPct: number;
  ikwChanged: boolean;
  taxPercentChanged: boolean;
  overheadChanged: boolean;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  unchangedCount: number;
  volumeChangedCount: number;
  unitPriceChangedCount: number;
  rows: RabItemComparisonRow[];
}

function buildItemMetricLookup(
  rev: RabRevisionSnapshot,
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
): Map<
  string,
  {
    divisionCode: string;
    divisionName: string;
    item: RabLineItem;
    unitPrice: number;
    totalBudget: number;
    matchKey: string;
  }
> {
  const syntheticProject: RabProject = {
    id: rev.id,
    code: rev.snapshot.code,
    name: rev.snapshot.name,
    sector: rev.snapshot.sector,
    subType: rev.snapshot.subType,
    client: rev.snapshot.client,
    location: rev.snapshot.location,
    regionalIndex: rev.snapshot.regionalIndex,
    taxPercent: rev.snapshot.taxPercent,
    defaultOverheadPercent: rev.snapshot.defaultOverheadPercent,
    status: rev.snapshot.status,
    startDate: rev.snapshot.startDate,
    endDate: rev.snapshot.endDate,
    divisions: rev.snapshot.divisions,
    sCurve: [],
    updatedAt: rev.createdAt.slice(0, 10),
  };
  const summary = computeProjectSummary(syntheticProject, unitPrices, ahspRecipes, 'id');
  const map = new Map<
    string,
    {
      divisionCode: string;
      divisionName: string;
      item: RabLineItem;
      unitPrice: number;
      totalBudget: number;
      matchKey: string;
    }
  >();

  for (const div of summary.divisions) {
    for (const ci of div.items) {
      const frozen = rev.frozenItemMetrics?.[ci.item.id];
      const unitPrice = frozen ? frozen.unitPrice : Math.round(ci.resolvedUnitPrice);
      const totalBudget = frozen ? frozen.totalBudget : Math.round(ci.totalBudget);
      const matchKey = ci.item.id || `${div.division.code}::${ci.item.code}::${ci.item.description}`;
      map.set(matchKey, {
        divisionCode: div.division.code,
        divisionName: div.division.name,
        item: ci.item,
        unitPrice,
        totalBudget,
        matchKey,
      });
    }
  }
  return map;
}

export function compareRabRevisions(
  baseRevision: RabRevisionSnapshot,
  targetRevision: RabRevisionSnapshot,
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
): RabRevisionComparisonResult {
  const baseMap = buildItemMetricLookup(baseRevision, unitPrices, ahspRecipes);
  const targetMap = buildItemMetricLookup(targetRevision, unitPrices, ahspRecipes);

  const rows: RabItemComparisonRow[] = [];
  const seenKeys = new Set<string>();

  for (const [key, b] of baseMap.entries()) {
    seenKeys.add(key);
    const t = targetMap.get(key);
    if (!t) {
      rows.push({
        key,
        status: 'removed',
        divisionCode: b.divisionCode,
        divisionName: b.divisionName,
        itemCode: b.item.code,
        descriptionBefore: b.item.description,
        descriptionAfter: '-',
        unitBefore: b.item.unit,
        unitAfter: '-',
        volumeBefore: b.item.volume,
        volumeAfter: 0,
        volumeDelta: -b.item.volume,
        unitPriceBefore: b.unitPrice,
        unitPriceAfter: 0,
        unitPriceDelta: -b.unitPrice,
        totalBefore: b.totalBudget,
        totalAfter: 0,
        totalDelta: -b.totalBudget,
        volumeChanged: b.item.volume !== 0,
        unitPriceChanged: b.unitPrice !== 0,
      });
      continue;
    }

    const volumeDelta = Number((t.item.volume - b.item.volume).toFixed(4));
    const unitPriceDelta = Math.round(t.unitPrice - b.unitPrice);
    const totalDelta = Math.round(t.totalBudget - b.totalBudget);
    const volumeChanged = Math.abs(volumeDelta) > 0.0001;
    const unitPriceChanged = Math.abs(unitPriceDelta) >= 1;
    const descChanged =
      b.item.description !== t.item.description ||
      b.item.unit !== t.item.unit ||
      b.item.code !== t.item.code;
    const modified = volumeChanged || unitPriceChanged || descChanged || Math.abs(totalDelta) >= 1;

    rows.push({
      key,
      status: modified ? 'modified' : 'unchanged',
      divisionCode: t.divisionCode,
      divisionName: t.divisionName,
      itemCode: t.item.code,
      descriptionBefore: b.item.description,
      descriptionAfter: t.item.description,
      unitBefore: b.item.unit,
      unitAfter: t.item.unit,
      volumeBefore: b.item.volume,
      volumeAfter: t.item.volume,
      volumeDelta,
      unitPriceBefore: b.unitPrice,
      unitPriceAfter: t.unitPrice,
      unitPriceDelta,
      totalBefore: b.totalBudget,
      totalAfter: t.totalBudget,
      totalDelta,
      volumeChanged,
      unitPriceChanged,
    });
  }

  for (const [key, t] of targetMap.entries()) {
    if (seenKeys.has(key)) continue;
    rows.push({
      key,
      status: 'added',
      divisionCode: t.divisionCode,
      divisionName: t.divisionName,
      itemCode: t.item.code,
      descriptionBefore: '-',
      descriptionAfter: t.item.description,
      unitBefore: '-',
      unitAfter: t.item.unit,
      volumeBefore: 0,
      volumeAfter: t.item.volume,
      volumeDelta: t.item.volume,
      unitPriceBefore: 0,
      unitPriceAfter: t.unitPrice,
      unitPriceDelta: t.unitPrice,
      totalBefore: 0,
      totalAfter: t.totalBudget,
      totalDelta: t.totalBudget,
      volumeChanged: t.item.volume !== 0,
      unitPriceChanged: t.unitPrice !== 0,
    });
  }

  const subtotalBefore = Math.round(baseRevision.subtotalBudget);
  const subtotalAfter = Math.round(targetRevision.subtotalBudget);
  const taxBefore = Math.round(baseRevision.taxAmount);
  const taxAfter = Math.round(targetRevision.taxAmount);
  const grandTotalBefore = Math.round(baseRevision.grandTotalBudget);
  const grandTotalAfter = Math.round(targetRevision.grandTotalBudget);
  const grandTotalDelta = grandTotalAfter - grandTotalBefore;
  const grandTotalDeltaPct =
    grandTotalBefore > 0 ? (grandTotalDelta / grandTotalBefore) * 100 : grandTotalAfter > 0 ? 100 : 0;

  return {
    baseRevision,
    targetRevision,
    subtotalBefore,
    subtotalAfter,
    subtotalDelta: subtotalAfter - subtotalBefore,
    taxBefore,
    taxAfter,
    taxDelta: taxAfter - taxBefore,
    grandTotalBefore,
    grandTotalAfter,
    grandTotalDelta,
    grandTotalDeltaPct,
    ikwChanged: baseRevision.snapshot.regionalIndex !== targetRevision.snapshot.regionalIndex,
    taxPercentChanged: baseRevision.snapshot.taxPercent !== targetRevision.snapshot.taxPercent,
    overheadChanged:
      baseRevision.snapshot.defaultOverheadPercent !== targetRevision.snapshot.defaultOverheadPercent,
    addedCount: rows.filter((r) => r.status === 'added').length,
    removedCount: rows.filter((r) => r.status === 'removed').length,
    modifiedCount: rows.filter((r) => r.status === 'modified').length,
    unchangedCount: rows.filter((r) => r.status === 'unchanged').length,
    volumeChangedCount: rows.filter((r) => r.volumeChanged).length,
    unitPriceChangedCount: rows.filter((r) => r.unitPriceChanged).length,
    rows,
  };
}
