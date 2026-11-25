import { memo, useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ProgressPeriod } from '../types/rab.ts';
import { formatCompactIDR, formatIDR } from '../utils/calculations.ts';

interface SCurveChartProps {
  periods: ProgressPeriod[];
  subtotalBudget: number;
}

export const SCurveChart = memo(function SCurveChart({
  periods,
  subtotalBudget,
}: SCurveChartProps) {
  const { t, language } = useLanguage();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [mode, setMode] = useState<'idr' | 'percent'>('idr');

  if (periods.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center border border-dashed border-slate-200 rounded-lg text-sm text-slate-500">
        {t.dashboard.sCurveChart.empty}
      </div>
    );
  }

  const width = 760;
  const height = 290;
  const padLeft = 74;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 38;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const points = periods.map((p, idx) => {
    const pvIdr = (subtotalBudget * p.plannedPercent) / 100;
    const evIdr = (subtotalBudget * p.earnedPercent) / 100;
    const acIdr = p.actualCost;
    const hasActual = p.earnedPercent > 0 || p.actualCost > 0;
    return {
      idx,
      label: p.periodLabel,
      pvPct: p.plannedPercent,
      evPct: p.earnedPercent,
      acPct: subtotalBudget > 0 ? (p.actualCost / subtotalBudget) * 100 : 0,
      pvIdr,
      evIdr,
      acIdr,
      hasActual,
    };
  });

  const maxVal =
    mode === 'percent'
      ? Math.max(
          100,
          ...points.map((pt) => Math.max(pt.pvPct, pt.hasActual ? pt.evPct : 0, pt.hasActual ? pt.acPct : 0)),
        )
      : Math.max(
          subtotalBudget || 1,
          ...points.map((pt) => Math.max(pt.pvIdr, pt.hasActual ? pt.evIdr : 0, pt.hasActual ? pt.acIdr : 0)),
        );

  const yMax = mode === 'percent' ? Math.ceil(maxVal / 20) * 20 : maxVal * 1.05;

  const getX = (idx: number) =>
    points.length === 1
      ? padLeft + chartW / 2
      : padLeft + (idx / (points.length - 1)) * chartW;

  const getY = (val: number) => {
    const ratio = Math.min(1, Math.max(0, val / (yMax || 1)));
    return padTop + chartH - ratio * chartH;
  };

  const buildPath = (coords: { x: number; y: number }[]) => {
    if (coords.length === 0) return '';
    return coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  };

  const pvCoords = points.map((pt) => ({
    x: getX(pt.idx),
    y: getY(mode === 'percent' ? pt.pvPct : pt.pvIdr),
  }));

  const actualPoints = points.filter((pt) => pt.hasActual);
  const evCoords = actualPoints.map((pt) => ({
    x: getX(pt.idx),
    y: getY(mode === 'percent' ? pt.evPct : pt.evIdr),
  }));
  const acCoords = actualPoints.map((pt) => ({
    x: getX(pt.idx),
    y: getY(mode === 'percent' ? pt.acPct : pt.acIdr),
  }));

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const hovered = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-slate-500" />
            <span>{t.dashboard.sCurveChart.legendPv}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-5 bg-blue-700" />
            <span>{t.dashboard.sCurveChart.legendEv}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-0.5 w-5 bg-amber-600" />
            <span>{t.dashboard.sCurveChart.legendAc}</span>
          </div>
        </div>

        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setMode('idr')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'idr'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.dashboard.sCurveChart.modeIdr}
          </button>
          <button
            type="button"
            onClick={() => setMode('percent')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'percent'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.dashboard.sCurveChart.modePercent}
          </button>
        </div>
      </div>

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[540px] select-none"
          role="img"
          aria-label={t.dashboard.sCurveChart.ariaLabel}
        >
          {/* Horizontal grid lines */}
          {gridTicks.map((tick) => {
            const val = yMax * tick;
            const y = getY(val);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono tabular-nums"
                >
                  {mode === 'percent' ? `${Math.round(val)}%` : formatCompactIDR(val, language)}
                </text>
              </g>
            );
          })}

          {/* Area under EV curve */}
          {evCoords.length > 1 && (
            <path
              d={`${buildPath(evCoords)} L ${evCoords[evCoords.length - 1].x.toFixed(1)} ${(
                padTop + chartH
              ).toFixed(1)} L ${evCoords[0].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`}
              fill="#1d4ed8"
              fillOpacity="0.06"
            />
          )}

          {/* Planned Value (PV) dashed line */}
          <path
            d={buildPath(pvCoords)}
            fill="none"
            stroke="#64748b"
            strokeWidth="2"
            strokeDasharray="5 4"
          />

          {/* Actual Cost (AC) line */}
          {acCoords.length > 0 && (
            <path
              d={buildPath(acCoords)}
              fill="none"
              stroke="#d97706"
              strokeWidth="2.25"
            />
          )}

          {/* Earned Value (EV) line */}
          {evCoords.length > 0 && (
            <path
              d={buildPath(evCoords)}
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="2.5"
            />
          )}

          {/* Hovered vertical guide */}
          {hovered && (
            <line
              x1={getX(hovered.idx)}
              y1={padTop}
              x2={getX(hovered.idx)}
              y2={padTop + chartH}
              stroke="#94a3b8"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Data nodes + X-axis labels + invisible hover columns */}
          {points.map((pt) => {
            const x = getX(pt.idx);
            const pvY = getY(mode === 'percent' ? pt.pvPct : pt.pvIdr);
            const evY = getY(mode === 'percent' ? pt.evPct : pt.evIdr);
            const acY = getY(mode === 'percent' ? pt.acPct : pt.acIdr);
            const colWidth = points.length > 1 ? chartW / (points.length - 1) : chartW;

            return (
              <g key={pt.idx}>
                <text
                  x={x}
                  y={height - 12}
                  textAnchor="middle"
                  className={`text-[11px] font-mono ${
                    hoveredIdx === pt.idx ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                  }`}
                >
                  {pt.label}
                </text>

                <circle
                  cx={x}
                  cy={pvY}
                  r={hoveredIdx === pt.idx ? 4.5 : 3}
                  fill="#ffffff"
                  stroke="#64748b"
                  strokeWidth="2"
                />

                {pt.hasActual && (
                  <>
                    <circle
                      cx={x}
                      cy={acY}
                      r={hoveredIdx === pt.idx ? 4.5 : 3}
                      fill="#ffffff"
                      stroke="#d97706"
                      strokeWidth="2"
                    />
                    <circle
                      cx={x}
                      cy={evY}
                      r={hoveredIdx === pt.idx ? 5 : 3.5}
                      fill="#1d4ed8"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                  </>
                )}

                <rect
                  x={x - colWidth / 2}
                  y={padTop}
                  width={colWidth}
                  height={chartH + 20}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(pt.idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <div className="font-semibold text-slate-900">
              {t.dashboard.sCurveChart.periodPrefix} {hovered.label}
            </div>
            <div className="flex flex-wrap items-center gap-5 font-mono tabular-nums">
              <div>
                <span className="font-sans text-slate-500">{t.dashboard.sCurveChart.plannedPv} </span>
                <span className="font-semibold text-slate-800 whitespace-nowrap">
                  {formatIDR(hovered.pvIdr, language)} ({hovered.pvPct.toFixed(1)}%)
                </span>
              </div>
              <div>
                <span className="font-sans text-slate-500">{t.dashboard.sCurveChart.earnedEv} </span>
                <span className="font-semibold text-blue-700 whitespace-nowrap">
                  {hovered.hasActual
                    ? `${formatIDR(hovered.evIdr, language)} (${hovered.evPct.toFixed(1)}%)`
                    : t.dashboard.sCurveChart.notReported}
                </span>
              </div>
              <div>
                <span className="font-sans text-slate-500">{t.dashboard.sCurveChart.actualAc} </span>
                <span className="font-semibold text-amber-700 whitespace-nowrap">
                  {hovered.hasActual
                    ? `${formatIDR(hovered.acIdr, language)} (${hovered.acPct.toFixed(1)}%)`
                    : t.dashboard.sCurveChart.notReported}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
