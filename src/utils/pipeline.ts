import type { SupportedLanguage } from '../locales/index.ts';
import type {
  AhspRecipe,
  PipelineDeal,
  PipelineStage,
  RabProject,
  UnitPriceItem,
} from '../types/rab.ts';
import { computeProjectSummary } from './calculations.ts';

export const PIPELINE_STAGES: PipelineStage[] = [
  'lead',
  'survey_quotation',
  'negotiation',
  'won',
  'lost',
];

export type PipelineDeadlineUrgency = 'overdue' | 'due_soon' | 'normal';

export interface EnrichedPipelineDeal {
  deal: PipelineDeal;
  linkedProject?: RabProject;
  liveRabTotal: number | null;
  effectiveValue: number;
  weightedValue: number;
  daysToDeadline: number;
  deadlineUrgency: PipelineDeadlineUrgency;
}

export interface PipelineForecastMetrics {
  totalDeals: number;
  activeDealsCount: number;
  wonDealsCount: number;
  lostDealsCount: number;
  totalActivePipelineValue: number;
  weightedRevenueForecast: number;
  wonContractValue: number;
  winRatePercent: number;
  nearDeadlineCount: number;
  overdueCount: number;
}

const NEAR_DEADLINE_DAYS = 14;

export function parseLocalDateDaysDiff(targetIso: string, nowDate = new Date()): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) return 999;
  const [y, m, d] = targetIso.split('-').map(Number);
  const targetUtc = Date.UTC(y, m - 1, d);
  const todayUtc = Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

export function getDealDeadlineUrgency(
  stage: PipelineStage,
  targetClosingDate: string,
  nowDate = new Date(),
): { daysToDeadline: number; urgency: PipelineDeadlineUrgency } {
  const days = parseLocalDateDaysDiff(targetClosingDate, nowDate);
  if (stage === 'won' || stage === 'lost') {
    return { daysToDeadline: days, urgency: 'normal' };
  }
  if (days < 0) return { daysToDeadline: days, urgency: 'overdue' };
  if (days <= NEAR_DEADLINE_DAYS) return { daysToDeadline: days, urgency: 'due_soon' };
  return { daysToDeadline: days, urgency: 'normal' };
}

export function computeLiveRabValue(
  project: RabProject | undefined,
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  language: SupportedLanguage = 'id',
): number | null {
  if (!project) return null;
  try {
    const summary = computeProjectSummary(project, unitPrices, ahspRecipes, language);
    return Math.round(summary.grandTotalBudget);
  } catch {
    return null;
  }
}

export function enrichPipelineDeals(
  deals: PipelineDeal[],
  projects: RabProject[],
  unitPrices: UnitPriceItem[],
  ahspRecipes: AhspRecipe[],
  language: SupportedLanguage = 'id',
  nowDate = new Date(),
): {
  enrichedDeals: EnrichedPipelineDeal[];
  metrics: PipelineForecastMetrics;
  urgentDeals: EnrichedPipelineDeal[];
} {
  const projectMap = new Map<string, RabProject>();
  for (const p of projects) {
    projectMap.set(p.id, p);
  }

  const enrichedDeals: EnrichedPipelineDeal[] = deals.map((deal) => {
    const linkedId = deal.wonConvertedProjectId || deal.linkedRabProjectId;
    const linkedProject = linkedId ? projectMap.get(linkedId) : undefined;
    const liveRabTotal = computeLiveRabValue(linkedProject, unitPrices, ahspRecipes, language);
    const effectiveValue =
      liveRabTotal !== null && liveRabTotal > 0 ? liveRabTotal : Math.round(deal.estimatedValue || 0);
    const prob = deal.stage === 'won' ? 100 : deal.stage === 'lost' ? 0 : Math.min(100, Math.max(0, deal.winProbability || 0));
    const weightedValue = Math.round((effectiveValue * prob) / 100);
    const { daysToDeadline, urgency } = getDealDeadlineUrgency(
      deal.stage,
      deal.targetClosingDate,
      nowDate,
    );

    return {
      deal,
      linkedProject,
      liveRabTotal,
      effectiveValue,
      weightedValue,
      daysToDeadline,
      deadlineUrgency: urgency,
    };
  });

  let activeDealsCount = 0;
  let wonDealsCount = 0;
  let lostDealsCount = 0;
  let totalActivePipelineValue = 0;
  let weightedRevenueForecast = 0;
  let wonContractValue = 0;
  let nearDeadlineCount = 0;
  let overdueCount = 0;

  for (const item of enrichedDeals) {
    const st = item.deal.stage;
    if (st === 'won') {
      wonDealsCount++;
      wonContractValue += item.effectiveValue;
    } else if (st === 'lost') {
      lostDealsCount++;
    } else {
      activeDealsCount++;
      totalActivePipelineValue += item.effectiveValue;
      weightedRevenueForecast += item.weightedValue;
      if (item.deadlineUrgency === 'overdue') {
        overdueCount++;
        nearDeadlineCount++;
      } else if (item.deadlineUrgency === 'due_soon') {
        nearDeadlineCount++;
      }
    }
  }

  const closedTotal = wonDealsCount + lostDealsCount;
  const winRatePercent =
    closedTotal > 0 ? Math.round((wonDealsCount / closedTotal) * 1000) / 10 : 0;

  const urgentDeals = enrichedDeals
    .filter((d) => d.deadlineUrgency === 'overdue' || d.deadlineUrgency === 'due_soon')
    .sort((a, b) => a.daysToDeadline - b.daysToDeadline);

  return {
    enrichedDeals,
    metrics: {
      totalDeals: deals.length,
      activeDealsCount,
      wonDealsCount,
      lostDealsCount,
      totalActivePipelineValue,
      weightedRevenueForecast,
      wonContractValue,
      winRatePercent,
      nearDeadlineCount,
      overdueCount,
    },
    urgentDeals,
  };
}
