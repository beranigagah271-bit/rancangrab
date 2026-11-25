import { memo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ExpenseCategorySummary, PeriodLedgerRow } from '../utils/accounting.ts';
import { formatCompactIDR, formatIDR } from '../utils/calculations.ts';

interface IncomeExpenseChartProps {
  rows: PeriodLedgerRow[];
}

export const IncomeExpenseChart = memo(function IncomeExpenseChart({ rows }: IncomeExpenseChartProps) {
  const { t, language } = useLanguage();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (rows.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
        {t.accountingExtra.charts.emptyPeriodChart}
      </div>
    );
  }

  const displayRows = rows.slice(-8);
  const maxVal = Math.max(
    1,
    ...displayRows.flatMap((r) => [
      r.incomeBudget,
      r.incomeRealized,
      r.expenseBudget,
      r.expenseRealized,
    ]),
  );

  const svgWidth = 760;
  const svgHeight = 290;
  const margin = { top: 20, right: 20, bottom: 48, left: 74 };
  const plotW = svgWidth - margin.left - margin.right;
  const plotH = svgHeight - margin.top - margin.bottom;

  const slotW = plotW / displayRows.length;
  const barW = Math.min(20, Math.max(10, slotW * 0.19));

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const hovered = hoveredIdx !== null ? displayRows[hoveredIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-600" />
            <span className="font-medium text-slate-700">
              {t.accountingExtra.charts.legendIncomeActual}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs bg-emerald-200 border border-emerald-400" />
            <span className="text-slate-600">{t.accountingExtra.charts.legendIncomeBudget}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs bg-rose-600" />
            <span className="font-medium text-slate-700">
              {t.accountingExtra.charts.legendExpenseActual}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs bg-rose-200 border border-rose-400" />
            <span className="text-slate-600">{t.accountingExtra.charts.legendExpenseBudget}</span>
          </div>
        </div>

        {hovered && (
          <div className="font-mono text-[11px] text-slate-700 tabular-nums">
            <span className="font-semibold text-slate-900">{hovered.periodLabel}</span> ·{' '}
            {t.accountingExtra.charts.inShort}{' '}
            <span className="text-emerald-700 font-semibold whitespace-nowrap">
              {formatCompactIDR(hovered.incomeRealized, language)}
            </span>{' '}
            · {t.accountingExtra.charts.outShort}{' '}
            <span className="text-rose-700 font-semibold whitespace-nowrap">
              {formatCompactIDR(hovered.expenseRealized, language)}
            </span>
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-auto w-full min-w-[540px]"
          role="img"
          aria-label={t.accountingExtra.charts.chartAriaLabel}
        >
          {ticks.map((tick) => {
            const val = maxVal * tick;
            const y = margin.top + plotH - tick * plotH;
            return (
              <g key={tick}>
                <line
                  x1={margin.left}
                  y1={y}
                  x2={svgWidth - margin.right}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                />
                <text
                  x={margin.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10"
                  fill="#64748b"
                  fontFamily="JetBrains Mono, monospace"
                  className="tabular-nums"
                >
                  {formatCompactIDR(val, language).replace(/^Rp\s*|^IDR\s*/, '')}
                </text>
              </g>
            );
          })}

          {displayRows.map((row, idx) => {
            const centerX = margin.left + idx * slotW + slotW / 2;
            const hIncB = (row.incomeBudget / maxVal) * plotH;
            const hIncR = (row.incomeRealized / maxVal) * plotH;
            const hExpB = (row.expenseBudget / maxVal) * plotH;
            const hExpR = (row.expenseRealized / maxVal) * plotH;

            const startX = centerX - barW * 2 - 4;
            const baseY = margin.top + plotH;

            return (
              <g
                key={row.periodKey}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {hoveredIdx === idx && (
                  <rect
                    x={margin.left + idx * slotW + 2}
                    y={margin.top}
                    width={slotW - 4}
                    height={plotH}
                    rx={4}
                    fill="#f8fafc"
                  />
                )}
                {/* Anggaran Pemasukan */}
                <rect
                  x={startX}
                  y={baseY - hIncB}
                  width={barW}
                  height={Math.max(1, hIncB)}
                  rx={2}
                  fill="#a7f3d0"
                  stroke="#34d399"
                />
                {/* Realisasi Pemasukan */}
                <rect
                  x={startX + barW + 1}
                  y={baseY - hIncR}
                  width={barW}
                  height={Math.max(1, hIncR)}
                  rx={2}
                  fill="#059669"
                />
                {/* Anggaran Pengeluaran */}
                <rect
                  x={startX + barW * 2 + 6}
                  y={baseY - hExpB}
                  width={barW}
                  height={Math.max(1, hExpB)}
                  rx={2}
                  fill="#fecdd3"
                  stroke="#fb7185"
                />
                {/* Realisasi Pengeluaran */}
                <rect
                  x={startX + barW * 3 + 7}
                  y={baseY - hExpR}
                  width={barW}
                  height={Math.max(1, hExpR)}
                  rx={2}
                  fill="#e11d48"
                />
                <text
                  x={centerX}
                  y={baseY + 18}
                  textAnchor="middle"
                  fontSize="10"
                  fill={hoveredIdx === idx ? '#0f172a' : '#475569'}
                  fontWeight={hoveredIdx === idx ? '600' : '500'}
                >
                  {row.periodLabel.length > 14
                    ? `${row.periodLabel.slice(0, 12)}…`
                    : row.periodLabel}
                </text>
                <text
                  x={centerX}
                  y={baseY + 32}
                  textAnchor="middle"
                  fontSize="9"
                  fill={row.netOperationalCashflow >= 0 ? '#047857' : '#be123c'}
                  fontFamily="JetBrains Mono, monospace"
                  className="tabular-nums"
                >
                  {row.netOperationalCashflow >= 0 ? '+' : ''}
                  {formatCompactIDR(row.netOperationalCashflow, language).replace(/^Rp\s*|^IDR\s*/, '')}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
});

interface ExpenseCategoryChartProps {
  categories: ExpenseCategorySummary[];
}

export const ExpenseCategoryChart = memo(function ExpenseCategoryChart({
  categories,
}: ExpenseCategoryChartProps) {
  const { t, language } = useLanguage();
  const maxVal = Math.max(1, ...categories.flatMap((c) => [c.budget, c.realized]));

  return (
    <div className="space-y-3">
      {categories.map((cat) => {
        const budgetWidth = Math.min(100, (cat.budget / maxVal) * 100);
        const realizedWidth = Math.min(100, (cat.realized / maxVal) * 100);
        const isOver = cat.status === 'Melebihi Anggaran';
        const isWarn = cat.status === 'Waspada (>=90%)';

        return (
          <div key={cat.category} className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-800">{cat.label}</span>
              <span className="font-sans text-[11px] tabular-nums text-slate-600 whitespace-nowrap">
                {t.accountingExtra.charts.realizedPrefix}{' '}
                <strong className={isOver ? 'text-rose-700' : 'text-slate-900'}>
                  {formatIDR(cat.realized, language)}
                </strong>{' '}
                / {t.accountingExtra.charts.ceilingPrefix} {formatIDR(cat.budget, language)}{' '}
                <span
                  className={
                    isOver
                      ? 'font-semibold text-rose-700'
                      : isWarn
                        ? 'font-semibold text-amber-700'
                        : 'font-medium text-emerald-700'
                  }
                >
                  ({cat.utilizationPercent.toFixed(0)}%)
                </span>
              </span>
            </div>
            <div className="relative h-2.5 w-full overflow-hidden rounded bg-slate-100">
              <div
                className="absolute inset-y-0 left-0 rounded bg-slate-300/80"
                style={{ width: `${budgetWidth}%` }}
                title={`${t.accountingExtra.charts.budgetTooltip} ${formatIDR(cat.budget, language)}`}
              />
              <div
                className={`absolute inset-y-0 left-0 rounded ${
                  isOver ? 'bg-rose-600' : isWarn ? 'bg-amber-500' : 'bg-blue-700'
                }`}
                style={{ width: `${realizedWidth}%` }}
                title={`${t.accountingExtra.charts.realizedTooltip} ${formatIDR(cat.realized, language)}`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
});
