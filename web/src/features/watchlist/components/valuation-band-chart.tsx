"use client";

import { useMemo, useState } from "react";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import { LoadingSpinnerRing, TopLoadingBar } from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import { formatDecimal, formatPercentile, getValuationZoneMeta } from "../format";
import {
  type DailyQuoteSnapshot,
  generateDemoValuationHistory,
  type ValuationPoint,
  type ValuationZone,
} from "../mock-data";
import type { ChartAssetSeedInput } from "./interactive-market-chart";

type ValuationWindow = "3Y" | "5Y" | "10Y" | "ALL";
type ValuationMetricKey = "pe_ttm" | "pb";

const WINDOW_OPTIONS: SegmentedOption<ValuationWindow>[] = [
  { value: "3Y", label: "3年" },
  { value: "5Y", label: "5年" },
  { value: "10Y", label: "10年" },
  { value: "ALL", label: "全部" },
];

const METRIC_OPTIONS: SegmentedOption<ValuationMetricKey>[] = [
  { value: "pe_ttm", label: "PE(TTM)" },
  { value: "pb", label: "PB(市净率)" },
];

interface ValuationBandChartProps {
  seed: ChartAssetSeedInput & {
    peBaseRange?: [number, number];
    pbBaseRange?: [number, number];
  };
  latestQuote?: DailyQuoteSnapshot | null;
  externalPoints?: ValuationPoint[] | null;
  isLiveApi?: boolean;
  isLoading?: boolean;
  isFetching?: boolean;
  isSyncing?: boolean;
}

function filterPointsByWindow(
  points: ValuationPoint[],
  windowType: ValuationWindow,
): ValuationPoint[] {
  if (windowType === "ALL" || points.length === 0) return points;
  const years = windowType === "3Y" ? 3 : windowType === "5Y" ? 5 : 10;
  const latest = points[points.length - 1].trade_date;
  const latestYear = Number(latest.slice(0, 4));
  const cutoff = `${latestYear - years}${latest.slice(4)}`;
  return points.filter((p) => p.trade_date >= cutoff);
}

function calcPercentile(values: number[], current: number): number {
  if (values.length === 0) return 0.5;
  const le = values.filter((v) => v <= current).length;
  return le / values.length;
}

function calcQuantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[idx];
}

function resolveZone(pct: number): ValuationZone {
  if (pct < 0.2) return "UNDERVALUED";
  if (pct > 0.8) return "OVERVALUED";
  return "FAIR";
}

/**
 * 历史估值分位带与红绿灯卡片。
 *
 * 按 data-sync.md 真实边界标注有效起始年份（自 2018-01 逐日估值）。
 */
export function ValuationBandChart({
  seed,
  latestQuote,
  externalPoints,
  isLiveApi = false,
  isLoading = false,
  isFetching = false,
  isSyncing = false,
}: ValuationBandChartProps) {
  const chartTheme = useChartTheme();
  const [windowType, setWindowType] = useState<ValuationWindow>("5Y");
  const [metricKey, setMetricKey] = useState<ValuationMetricKey>("pe_ttm");

  const points = useMemo(() => {
    const mergeQuoteTail = (base: ValuationPoint[]) => {
      if (!latestQuote) return base;
      const qPe = latestQuote.pe_ttm ? Number(latestQuote.pe_ttm) : null;
      const qPb = latestQuote.pb ? Number(latestQuote.pb) : null;
      const next = [...base];
      const last = next[next.length - 1];
      if (!last || latestQuote.trade_date > last.trade_date) {
        next.push({
          trade_date: latestQuote.trade_date,
          pe_ttm: qPe !== null && Number.isFinite(qPe) ? qPe : null,
          pb: qPb !== null && Number.isFinite(qPb) ? qPb : null,
        });
      } else if (latestQuote.trade_date === last.trade_date) {
        next[next.length - 1] = {
          ...last,
          pe_ttm: qPe !== null && Number.isFinite(qPe) ? qPe : last.pe_ttm,
          pb: qPb !== null && Number.isFinite(qPb) ? qPb : last.pb,
        };
      }
      return next;
    };

    if (isLiveApi) {
      return filterPointsByWindow(mergeQuoteTail(externalPoints ?? []), windowType);
    }
    if (externalPoints && externalPoints.length > 0) {
      return filterPointsByWindow(mergeQuoteTail(externalPoints), windowType);
    }
    return generateDemoValuationHistory(seed, windowType);
  }, [externalPoints, isLiveApi, latestQuote, seed, windowType]);

  const latestVal = useMemo(() => {
    const tail = points[points.length - 1];
    if (!tail) return null;
    const raw = metricKey === "pe_ttm" ? tail.pe_ttm : tail.pb;
    return raw !== null && Number.isFinite(raw) ? raw : null;
  }, [metricKey, points]);

  const series = useMemo(() => {
    const valid = points
      .map((p) => ({
        date: p.trade_date,
        value: metricKey === "pe_ttm" ? p.pe_ttm : p.pb,
      }))
      .filter((p): p is { date: string; value: number } => p.value !== null && p.value > 0);

    if (valid.length === 0) return null;
    const nums = valid.map((v) => v.value);
    const sorted = [...nums].sort((a, b) => a - b);
    const isPositiveLatest = latestVal !== null && latestVal > 0;
    const pct = isPositiveLatest ? calcPercentile(nums, latestVal) : null;
    return {
      valid,
      current: latestVal,
      isPositiveLatest,
      pct,
      zone: pct !== null ? resolveZone(pct) : null,
      p20: calcQuantile(sorted, 0.2),
      p50: calcQuantile(sorted, 0.5),
      p80: calcQuantile(sorted, 0.8),
      min: sorted[0],
      max: sorted[sorted.length - 1],
    };
  }, [latestVal, metricKey, points]);

  // 仅有 0~1 个实时快照点且后台仍在同步历史估值时，应展示与 K 线一致的居中加载态而非孤立点/空态
  const hasHistorySeries = series !== null && series.valid.length >= 2;
  const showSpinner = isLiveApi && (isLoading || (isSyncing && !hasHistorySeries));

  if (!series || showSpinner) {
    return (
      <div className="surface-card relative flex h-full flex-col justify-between p-5">
        <TopLoadingBar active={Boolean(isLoading || isFetching || isSyncing)} />

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold">历史估值分位带</h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {showSpinner
                  ? "正在同步并计算自 2018 年起逐日估值历史样本..."
                  : "暂未积累到足够的日度历史估值样本，完成历史同步后将自动绘制"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                size="sm"
                options={METRIC_OPTIONS}
                value={metricKey}
                onChange={setMetricKey}
              />
              <SegmentedControl
                size="sm"
                options={WINDOW_OPTIONS}
                value={windowType}
                onChange={setWindowType}
              />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)] p-3">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">
                当前 {metricKey === "pe_ttm" ? "PE-TTM" : "PB"}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="num-tabular text-lg font-semibold text-[var(--text-primary)]">
                  {latestVal !== null ? `${formatDecimal(latestVal, 2)}x` : "--"}
                </span>
                {latestVal !== null && latestVal <= 0 ? (
                  <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                    亏损
                  </span>
                ) : null}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">窗口历史分位</div>
              <div className="num-tabular mt-0.5 text-lg font-semibold text-[var(--text-muted)]">
                --
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">低估 / 中位 / 高估线</div>
              <div className="num-tabular mt-1 text-xs text-[var(--text-muted)]">-- / -- / --</div>
            </div>
          </div>
        </div>

        <div className="relative mt-3 flex aspect-[540/210] w-full items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20">
          <div
            className="pointer-events-none absolute inset-x-4 top-5 bottom-6 flex flex-col justify-between opacity-45"
            aria-hidden="true"
          >
            <div className="border-t border-dashed border-amber-500/50" />
            <div className="border-t border-dashed border-[var(--hairline)]" />
            <div className="border-t border-dashed border-emerald-500/50" />
          </div>
          {showSpinner ? (
            <LoadingSpinnerRing label="正在加载历史估值分位..." />
          ) : (
            <span className="px-4 text-center text-xs text-[var(--text-muted)]">
              暂无可用的历史 {metricKey === "pe_ttm" ? "PE(TTM)" : "PB"} 样本数据
            </span>
          )}
        </div>
      </div>
    );
  }

  const zoneMeta = getValuationZoneMeta(series.zone);
  const svgW = 540;
  const svgH = 210;
  const padL = 10;
  const padR = 52;
  const padT = 16;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const span = Math.max(series.max - series.min, 0.01);
  const yMin = series.min - span * 0.08;
  const yMax = series.max + span * 0.08;
  const ySpan = yMax - yMin;

  const toX = (idx: number) =>
    series.valid.length <= 1 ? padL + plotW / 2 : padL + (idx / (series.valid.length - 1)) * plotW;
  const toY = (v: number) => padT + (1 - (v - yMin) / ySpan) * plotH;

  const linePath = series.valid
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${toX(idx).toFixed(1)},${toY(p.value).toFixed(1)}`)
    .join(" ");

  const lineColor = chartTheme.seriesColors[0] ?? "#2563eb";
  const lastPt = series.valid[series.valid.length - 1];

  return (
    <div className="surface-card relative flex flex-col justify-between p-5">
      <TopLoadingBar active={Boolean(isLoading || isFetching || isSyncing)} />

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center text-[15px] font-semibold">
              历史估值分位带
              <GlossaryTip termKey="valuation_band" size="xs" />
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              有效样本自 {series.valid[0].date} 起
              {series.current !== null && series.current <= 0
                ? "（当前为负值，不参与正值分位）"
                : "（不混入低频降采样点）"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              size="sm"
              options={METRIC_OPTIONS}
              value={metricKey}
              onChange={setMetricKey}
            />
            <SegmentedControl
              size="sm"
              options={WINDOW_OPTIONS}
              value={windowType}
              onChange={setWindowType}
            />
          </div>
        </div>

        {/* 估值核心数字 + 分位进度尺 */}
        <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)] p-3">
          <div>
            <div className="flex items-center text-[11px] text-[var(--text-muted)]">
              <span>当前 {metricKey === "pe_ttm" ? "PE-TTM" : "PB"}</span>
              <GlossaryTip termKey={metricKey === "pe_ttm" ? "pe_ttm" : "pb"} size="xs" />
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="num-tabular text-lg font-semibold">
                {series.current !== null ? `${formatDecimal(series.current, 2)}x` : "--"}
              </span>
              {series.current !== null && series.current <= 0 ? (
                <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  亏损
                </span>
              ) : null}
            </div>
          </div>
          <div>
            <div className="flex items-center text-[11px] text-[var(--text-muted)]">
              <span>窗口历史分位</span>
              <GlossaryTip termKey="valuation_percentile" size="xs" />
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="num-tabular text-lg font-semibold">
                {series.pct !== null ? formatPercentile(series.pct, 1) : "--"}
              </span>
              {zoneMeta ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${zoneMeta.badgeClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${zoneMeta.dotClass}`} />
                  {zoneMeta.label}
                </span>
              ) : series.current !== null && series.current <= 0 ? (
                <span className="text-[11px] text-[var(--text-muted)]">亏损无分位</span>
              ) : null}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-muted)]">低估 / 中位 / 高估线</div>
            <div className="num-tabular mt-1 text-xs text-[var(--text-secondary)]">
              {series.p20.toFixed(1)} / {series.p50.toFixed(1)} / {series.p80.toFixed(1)}
            </div>
          </div>
        </div>
      </div>

      {/* SVG 分位趋势图 */}
      <div
        className={cn("relative mt-3 transition-opacity duration-150", isLoading && "opacity-55")}
      >
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-auto w-full overflow-visible">
          {/* 低估区间浅绿带 (<20%) */}
          <rect
            x={padL}
            y={toY(series.p20)}
            width={plotW}
            height={Math.max(0, padT + plotH - toY(series.p20))}
            fill="#10b981"
            fillOpacity="0.06"
          />

          {/* 20% / 50% / 80% 水平虚线 */}
          {[
            { val: series.p80, label: `80% (${series.p80.toFixed(1)})`, color: "#f59e0b" },
            {
              val: series.p50,
              label: `50% (${series.p50.toFixed(1)})`,
              color: chartTheme.textMuted,
            },
            { val: series.p20, label: `20% (${series.p20.toFixed(1)})`, color: "#10b981" },
          ].map((band) => (
            <g key={band.label}>
              <line
                x1={padL}
                y1={toY(band.val)}
                x2={padL + plotW}
                y2={toY(band.val)}
                stroke={band.color}
                strokeWidth="1"
                strokeDasharray="3 4"
                opacity="0.7"
              />
              <text
                x={padL + plotW + 6}
                y={toY(band.val) + 3}
                fill={band.color}
                fontSize="10"
                fontFamily={chartTheme.monoFontFamily}
              >
                {band.val.toFixed(1)}
              </text>
            </g>
          ))}

          <path
            d={linePath}
            fill="none"
            stroke={lineColor}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {series.isPositiveLatest ? (
            <circle
              cx={toX(series.valid.length - 1)}
              cy={toY(lastPt.value)}
              r="3.5"
              fill={lineColor}
            />
          ) : null}

          <text
            x={padL}
            y={svgH - 6}
            fill={chartTheme.textMuted}
            fontSize="10"
            fontFamily={chartTheme.monoFontFamily}
          >
            {series.valid[0].date.slice(0, 7)}
          </text>
          <text
            x={padL + plotW}
            y={svgH - 6}
            textAnchor="end"
            fill={chartTheme.textMuted}
            fontSize="10"
            fontFamily={chartTheme.monoFontFamily}
          >
            {lastPt.date}
          </text>
        </svg>
        {isLoading ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <LoadingSpinnerRing size="sm" label="" />
          </div>
        ) : null}
      </div>
    </div>
  );
}
