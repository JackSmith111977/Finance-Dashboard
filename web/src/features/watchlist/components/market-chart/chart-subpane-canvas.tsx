"use client";

import { ChevronDown, ChevronUp } from "lucide-react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import type { ChartThemeConfig } from "@/lib/charts/use-chart-theme";
import type { GlossaryTermKey } from "@/lib/glossary";
import { cn } from "@/lib/utils";

import type { KlineBar } from "../../mock-data";
import type { KdjResult, MacdResult, RsiResult } from "./technical-indicators";
import { CHART_GEOMETRY, type SubpaneIndicator } from "./types";

interface ChartSubpaneCanvasProps {
  chartTheme: ChartThemeConfig;
  indicator: SubpaneIndicator;
  showVolume: boolean;
  isIndex: boolean;
  isMinuteKline: boolean;
  visibleBars: KlineBar[];
  macd: MacdResult;
  rsi: RsiResult;
  kdj: KdjResult;
  barsCount: number;
  activeIdx: number;
  hoverIdx: number | null;
  idxToX: (idx: number) => number;
  onToggleVolume: () => void;
  onChangeIndicator: (next: SubpaneIndicator) => void;
}

const SUBPANE_H = 108;
const SUB_TOP = 12;
const SUB_BOTTOM = 96;
const SUB_PLOT_H = SUB_BOTTOM - SUB_TOP;

const SUBPANE_BUTTONS: Array<{ value: Exclude<SubpaneIndicator, "NONE">; label: string }> = [
  { value: "MACD", label: "MACD" },
  { value: "RSI", label: "RSI" },
  { value: "KDJ", label: "KDJ" },
  { value: "TURNOVER", label: "换手率" },
];

const SUBPANE_GLOSSARY: Partial<Record<SubpaneIndicator, GlossaryTermKey>> = {
  MACD: "macd",
  RSI: "rsi",
  KDJ: "kdj",
  TURNOVER: "turnover_rate",
};

function buildPath(
  values: Array<number | null>,
  idxToX: (idx: number) => number,
  valToY: (v: number) => number,
): string {
  let d = "";
  let started = false;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v === null || !Number.isFinite(v)) {
      started = false;
      continue;
    }
    const x = idxToX(i).toFixed(1);
    const y = valToY(v).toFixed(1);
    d += started ? ` L ${x} ${y}` : ` M ${x} ${y}`;
    started = true;
  }
  return d.trim();
}

function fmtVal(v: number | null | undefined, digits = 2): string {
  return v !== null && v !== undefined && Number.isFinite(v) ? v.toFixed(digits) : "--";
}

/**
 * 常驻技术副图容器（左侧与主图绘图区 100% 垂直对齐，右侧 164px 独立承载副图指标与 VOL 切换控件）。
 */
export function ChartSubpaneCanvas({
  chartTheme,
  indicator,
  showVolume,
  isIndex,
  isMinuteKline,
  visibleBars,
  macd,
  rsi,
  kdj,
  barsCount,
  activeIdx,
  hoverIdx,
  idxToX,
  onToggleVolume,
  onChangeIndicator,
}: ChartSubpaneCanvasProps) {
  if (barsCount === 0) return null;

  const { svgW, padL, plotW } = CHART_GEOMETRY;
  const barW = Math.max(1.5, Math.min(10, (plotW / Math.max(barsCount, 1)) * 0.56));
  const turnoverRates = visibleBars.map((b) =>
    b.turnover_rate !== null && b.turnover_rate !== undefined ? b.turnover_rate * 100 : null,
  );

  let minV = 0;
  let maxV = 100;
  let ticks: number[] = [80, 50, 20];

  if (indicator === "MACD") {
    const vals = [...macd.dif, ...macd.dea, ...macd.hist].filter(
      (v): v is number => v !== null && Number.isFinite(v),
    );
    const absMax = vals.length > 0 ? Math.max(...vals.map((v) => Math.abs(v)), 0.01) * 1.15 : 1;
    minV = -absMax;
    maxV = absMax;
    ticks = [absMax, 0, -absMax];
  } else if (indicator === "KDJ") {
    const vals = [...kdj.k, ...kdj.d, ...kdj.j].filter(
      (v): v is number => v !== null && Number.isFinite(v),
    );
    minV = Math.min(0, ...(vals.length ? vals : [0]));
    maxV = Math.max(100, ...(vals.length ? vals : [100]));
    ticks = [80, 50, 20];
  } else if (indicator === "TURNOVER") {
    const vals = turnoverRates.filter((v): v is number => v !== null && Number.isFinite(v));
    minV = 0;
    maxV = vals.length > 0 ? Math.max(...vals, 0.5) * 1.15 : 5;
    ticks = [maxV, maxV / 2, 0];
  }

  const span = Math.max(maxV - minV, 1e-6);
  const valToY = (v: number) => SUB_TOP + (1 - (v - minV) / span) * SUB_PLOT_H;
  const zeroY = valToY(0);

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-[var(--hairline)] pt-2 lg:flex-row lg:items-start lg:gap-3">
      <div className="flex min-w-0 flex-1 items-start gap-2 sm:gap-3">
        {/* 与主图左侧纵轴滚轮（AxisDensityWheel w-10）及 gap-2 sm:gap-3 严格同构，保证全断点下主副图 SVG 像素级垂直对齐 */}
        <div className="w-10 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {indicator === "NONE" ? (
            <div className="flex items-center justify-between rounded-lg bg-[var(--surface-muted)]/40 px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
              <span>技术副图已收起</span>
              <button
                type="button"
                onClick={() => onChangeIndicator("MACD")}
                className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>展开 MACD</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <>
              <div className="font-mono-code mb-1 flex flex-wrap items-center gap-2 px-1 text-[11px]">
                <span className="inline-flex items-center font-sans font-semibold text-[var(--text-secondary)]">
                  {indicator === "TURNOVER" ? "换手率" : indicator}
                  {SUBPANE_GLOSSARY[indicator] ? (
                    <GlossaryTip termKey={SUBPANE_GLOSSARY[indicator]!} size="xs" />
                  ) : null}
                </span>
                {indicator === "MACD" ? (
                  <>
                    <span className="text-[#3b82f6]">DIF {fmtVal(macd.dif[activeIdx], 3)}</span>
                    <span className="text-[#f59e0b]">DEA {fmtVal(macd.dea[activeIdx], 3)}</span>
                    <span className="text-[var(--text-secondary)]">
                      柱 {fmtVal(macd.hist[activeIdx], 3)}
                    </span>
                  </>
                ) : indicator === "RSI" ? (
                  <>
                    <span className="text-[#3b82f6]">RSI6 {fmtVal(rsi.rsi6[activeIdx], 1)}</span>
                    <span className="text-[#f59e0b]">RSI12 {fmtVal(rsi.rsi12[activeIdx], 1)}</span>
                    <span className="text-[#8b5cf6]">RSI24 {fmtVal(rsi.rsi24[activeIdx], 1)}</span>
                  </>
                ) : indicator === "KDJ" ? (
                  <>
                    <span className="text-[#3b82f6]">K {fmtVal(kdj.k[activeIdx], 1)}</span>
                    <span className="text-[#f59e0b]">D {fmtVal(kdj.d[activeIdx], 1)}</span>
                    <span className="text-[#ec4899]">J {fmtVal(kdj.j[activeIdx], 1)}</span>
                  </>
                ) : (
                  <span className="text-[var(--text-secondary)]">
                    {isIndex ? "指数无换手率" : `${fmtVal(turnoverRates[activeIdx], 2)}%`}
                  </span>
                )}
              </div>

              <svg viewBox={`0 0 ${svgW} ${SUBPANE_H}`} className="h-auto w-full overflow-visible">
                {ticks.map((t, i) => {
                  const y = valToY(t);
                  return (
                    <g key={`sub_tick_${i}`}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={padL + plotW}
                        y2={y}
                        stroke={chartTheme.splitLineColor}
                        strokeWidth="1"
                        strokeDasharray="3 4"
                        opacity="0.7"
                      />
                      <text
                        x={padL + plotW + 8}
                        y={y + 3}
                        fill={chartTheme.textMuted}
                        fontSize="10"
                        fontFamily={chartTheme.monoFontFamily}
                      >
                        {indicator === "TURNOVER"
                          ? `${t.toFixed(1)}%`
                          : t.toFixed(indicator === "MACD" ? 2 : 0)}
                      </text>
                    </g>
                  );
                })}

                {indicator === "MACD" ? (
                  <>
                    {macd.hist.map((h, idx) => {
                      if (h === null) return null;
                      const x = idxToX(idx) - barW / 2;
                      const yVal = valToY(h);
                      return (
                        <rect
                          key={`mh_${idx}`}
                          x={x}
                          y={Math.min(zeroY, yVal)}
                          width={barW}
                          height={Math.max(1, Math.abs(yVal - zeroY))}
                          fill={h >= 0 ? chartTheme.upColor : chartTheme.downColor}
                          opacity="0.65"
                        />
                      );
                    })}
                    <path
                      d={buildPath(macd.dif, idxToX, valToY)}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth="1.4"
                    />
                    <path
                      d={buildPath(macd.dea, idxToX, valToY)}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="1.4"
                    />
                  </>
                ) : indicator === "RSI" ? (
                  <>
                    <path
                      d={buildPath(rsi.rsi6, idxToX, valToY)}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth="1.4"
                    />
                    <path
                      d={buildPath(rsi.rsi12, idxToX, valToY)}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="1.3"
                    />
                    <path
                      d={buildPath(rsi.rsi24, idxToX, valToY)}
                      fill="none"
                      stroke="#8b5cf6"
                      strokeWidth="1.2"
                    />
                  </>
                ) : indicator === "KDJ" ? (
                  <>
                    <path
                      d={buildPath(kdj.k, idxToX, valToY)}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth="1.4"
                    />
                    <path
                      d={buildPath(kdj.d, idxToX, valToY)}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="1.3"
                    />
                    <path
                      d={buildPath(kdj.j, idxToX, valToY)}
                      fill="none"
                      stroke="#ec4899"
                      strokeWidth="1.2"
                    />
                  </>
                ) : (
                  turnoverRates.map((r, idx) => {
                    if (r === null) return null;
                    const x = idxToX(idx) - barW / 2;
                    const yVal = valToY(r);
                    return (
                      <rect
                        key={`tr_${idx}`}
                        x={x}
                        y={yVal}
                        width={barW}
                        height={Math.max(1, SUB_BOTTOM - yVal)}
                        fill={chartTheme.seriesColors[0] ?? "#3b82f6"}
                        opacity={idx === hoverIdx ? "0.95" : "0.55"}
                      />
                    );
                  })
                )}

                {hoverIdx !== null && hoverIdx >= 0 && hoverIdx < barsCount ? (
                  <line
                    x1={idxToX(hoverIdx)}
                    y1={SUB_TOP}
                    x2={idxToX(hoverIdx)}
                    y2={SUB_BOTTOM}
                    stroke={chartTheme.textMuted}
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    className="pointer-events-none"
                  />
                ) : null}
              </svg>
            </>
          )}
        </div>
      </div>

      {/* 右侧 164px 副图控件区（与主图右侧图例栏严格垂直对齐） */}
      <aside
        aria-label="副图指标控件"
        className="flex shrink-0 flex-wrap items-center gap-1.5 lg:w-[164px] lg:flex-col lg:items-stretch lg:border-l lg:border-[var(--hairline)] lg:pl-2.5"
      >
        <div className="hidden px-1 pb-0.5 text-[10px] font-medium tracking-wider text-[var(--text-muted)] lg:block">
          副图控件
        </div>
        <button
          type="button"
          onClick={onToggleVolume}
          className={cn(
            "rounded-lg border px-2 py-1 text-left text-[11px] font-medium transition-colors",
            showVolume
              ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--text-primary)]"
              : "border-transparent bg-[var(--surface-muted)]/40 text-[var(--text-muted)] hover:text-[var(--text-primary)]",
          )}
        >
          成交量 VOL
        </button>

        <div className="grid grid-cols-2 gap-1">
          {SUBPANE_BUTTONS.map((btn) => {
            if (btn.value === "TURNOVER" && (isIndex || isMinuteKline)) return null;
            const active = indicator === btn.value;
            return (
              <button
                key={btn.value}
                type="button"
                onClick={() => onChangeIndicator(active ? "NONE" : btn.value)}
                className={cn(
                  "rounded-lg border px-2 py-1 text-center text-[11px] font-medium transition-colors",
                  active
                    ? "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-primary)] shadow-[var(--shadow-s)]"
                    : "border-transparent bg-[var(--surface-muted)]/40 text-[var(--text-muted)] hover:text-[var(--text-primary)]",
                )}
              >
                {btn.label}
              </button>
            );
          })}
        </div>

        {indicator !== "NONE" ? (
          <button
            type="button"
            onClick={() => onChangeIndicator("NONE")}
            className="inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[10px] text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          >
            <ChevronUp className="h-3 w-3" />
            <span>收起技术副图</span>
          </button>
        ) : null}
      </aside>
    </div>
  );
}
