"use client";

import type { ECElementEvent, EChartsCoreOption } from "echarts";
import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { LoadingSpinnerRing } from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useChartTheme } from "@/lib/charts/use-chart-theme";

import type { AdaptedWatchlistRowItem } from "../../api/adapters";
import { formatAssetPrice, formatCompactAmount, formatSignedPct } from "../../format";
import type { WatchlistGroup } from "../../mock-data";

type GroupByMode = "industry" | "group" | "flat";
type SizeMetric = "market_cap" | "amount" | "equal";
type ColorMetric = "change_pct" | "ret_5d" | "ret_20d" | "ret_ytd";

const GROUP_BY_OPTIONS: SegmentedOption<GroupByMode>[] = [
  { value: "industry", label: "按行业" },
  { value: "group", label: "按分组" },
  { value: "flat", label: "平铺" },
];

const SIZE_OPTIONS: SegmentedOption<SizeMetric>[] = [
  { value: "market_cap", label: "总市值" },
  { value: "amount", label: "成交额" },
  { value: "equal", label: "等权" },
];

const COLOR_OPTIONS: SegmentedOption<ColorMetric>[] = [
  { value: "change_pct", label: "当日" },
  { value: "ret_5d", label: "5日" },
  { value: "ret_20d", label: "20日" },
  { value: "ret_ytd", label: "年初至今" },
];

interface WatchlistHeatmapProps {
  rows: AdaptedWatchlistRowItem[];
  groups: WatchlistGroup[];
  activeGroupId: number | null;
  isLoading?: boolean;
  onSelectAsset: (assetId: string) => void;
}

interface HeatmapLeafNode {
  name: string;
  value: number;
  assetId: string;
  symbol: string;
  industry: string;
  closeText: string;
  pctValue: number | null;
  pctText: string;
  sizeText: string;
  itemStyle: { color: string; borderColor: string };
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [100, 116, 139];
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped);
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped);
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
  return `rgb(${r}, ${g}, ${bl})`;
}

function resolveHeatColor(
  pct: number | null,
  upColor: string,
  downColor: string,
  isDark: boolean,
  scaleMax: number,
): string {
  const neutral: [number, number, number] = isDark ? [44, 52, 64] : [148, 163, 184];
  if (pct === null || !Number.isFinite(pct) || Math.abs(pct) < 1e-6) {
    return `rgb(${neutral[0]}, ${neutral[1]}, ${neutral[2]})`;
  }
  const intensity = Math.min(1, Math.pow(Math.abs(pct) / scaleMax, 0.72));
  const target = parseHexColor(pct > 0 ? upColor : downColor);
  return mixRgb(neutral, target, 0.25 + intensity * 0.75);
}

function getColorMetricValue(item: AdaptedWatchlistRowItem, metric: ColorMetric): number | null {
  if (metric === "change_pct") {
    const num = Number(item.row.quote.change_pct);
    return Number.isFinite(num) ? num : null;
  }
  const raw = item.row.metrics[metric]?.value;
  if (raw === null || raw === undefined) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function getSizeMetricValue(item: AdaptedWatchlistRowItem, metric: SizeMetric): number {
  if (metric === "equal") return 1;
  if (metric === "amount") {
    const amt = Number(item.row.quote.amount);
    return Number.isFinite(amt) && amt > 0 ? amt : 1e7;
  }
  const cap = item.row.quote.total_market_cap ? Number(item.row.quote.total_market_cap) : NaN;
  if (Number.isFinite(cap) && cap > 0) return cap;
  const amt = Number(item.row.quote.amount);
  return Number.isFinite(amt) && amt > 0 ? amt * 25 : 5e9;
}

/**
 * 自选分组热力图视图（支持按行业 / 按自选分组 / 平铺三类切分与市值/成交额/等权面积切换）。
 */
export function WatchlistHeatmap({
  rows,
  groups,
  activeGroupId,
  isLoading = false,
  onSelectAsset,
}: WatchlistHeatmapProps) {
  const chartTheme = useChartTheme();
  const [groupBy, setGroupBy] = useState<GroupByMode>("industry");
  const [sizeMetric, setSizeMetric] = useState<SizeMetric>("market_cap");
  const [colorMetric, setColorMetric] = useState<ColorMetric>("change_pct");

  const assetToGroupName = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      for (const aid of g.asset_ids) {
        if (!map.has(aid)) map.set(aid, g.name);
      }
    }
    return map;
  }, [groups]);

  const effectiveGroupBy: GroupByMode =
    groupBy === "group" && activeGroupId !== null ? "industry" : groupBy;

  const option = useMemo<EChartsCoreOption>(() => {
    const isDark = chartTheme.mode === "dark";
    const scaleMax = colorMetric === "change_pct" ? 0.08 : colorMetric === "ret_5d" ? 0.15 : 0.35;
    const borderCol = isDark ? "#181d25" : "#ffffff";

    const leaves: Array<{ groupName: string; node: HeatmapLeafNode }> = rows.map((item) => {
      const { asset, quote } = item.row;
      const pct = getColorMetricValue(item, colorMetric);
      const sizeVal = getSizeMetricValue(item, sizeMetric);
      const industryLabel =
        asset.industry_name?.trim() ||
        (asset.asset_type === "ETF"
          ? "ETF 基金"
          : asset.asset_type === "INDEX"
            ? "市场指数"
            : "其他行业");

      const groupLabel =
        effectiveGroupBy === "industry"
          ? industryLabel
          : effectiveGroupBy === "group"
            ? (assetToGroupName.get(asset.asset_id) ?? "默认自选")
            : "自选池";

      return {
        groupName: groupLabel,
        node: {
          name: asset.name,
          value: sizeVal,
          assetId: asset.asset_id,
          symbol: asset.symbol,
          industry: industryLabel,
          closeText: formatAssetPrice(quote.close, asset.asset_type),
          pctValue: pct,
          pctText: pct !== null ? formatSignedPct(String(pct)) : "--",
          sizeText:
            sizeMetric === "market_cap" && quote.total_market_cap
              ? `市值 ${formatCompactAmount(quote.total_market_cap)}`
              : sizeMetric === "amount"
                ? `成交额 ${formatCompactAmount(quote.amount)}`
                : "等权",
          itemStyle: {
            color: resolveHeatColor(
              pct,
              chartTheme.upColor,
              chartTheme.downColor,
              isDark,
              scaleMax,
            ),
            borderColor: borderCol,
          },
        },
      };
    });

    const treeData =
      effectiveGroupBy === "flat"
        ? leaves.map((l) => l.node)
        : Array.from(
            leaves.reduce((acc, item) => {
              const bucket = acc.get(item.groupName) ?? [];
              bucket.push(item.node);
              acc.set(item.groupName, bucket);
              return acc;
            }, new Map<string, HeatmapLeafNode[]>()),
          ).map(([name, children]) => ({
            name,
            children,
          }));

    return {
      backgroundColor: "transparent",
      tooltip: {
        confine: true,
        backgroundColor: chartTheme.tooltipBackground,
        borderColor: chartTheme.tooltipBorderColor,
        borderWidth: 1,
        textStyle: {
          color: chartTheme.textPrimary,
          fontFamily: chartTheme.fontFamily,
          fontSize: 12,
        },
        formatter: (params: unknown) => {
          const p = params as { data?: Partial<HeatmapLeafNode> & { children?: unknown[] } };
          const d = p.data;
          if (!d || d.children) {
            return `<div style="font-weight:600">${d?.name ?? ""}</div>`;
          }
          return [
            `<div style="font-weight:600;margin-bottom:4px">${d.name} <span style="opacity:0.65;font-family:${chartTheme.monoFontFamily}">${d.symbol}</span></div>`,
            `<div style="display:flex;justify-content:space-between;gap:14px"><span style="opacity:0.7">行业</span><span>${d.industry}</span></div>`,
            `<div style="display:flex;justify-content:space-between;gap:14px"><span style="opacity:0.7">现价</span><span style="font-family:${chartTheme.monoFontFamily}">${d.closeText}</span></div>`,
            `<div style="display:flex;justify-content:space-between;gap:14px"><span style="opacity:0.7">涨跌幅</span><span style="font-family:${chartTheme.monoFontFamily};font-weight:600">${d.pctText}</span></div>`,
            `<div style="display:flex;justify-content:space-between;gap:14px"><span style="opacity:0.7">面积权重</span><span>${d.sizeText}</span></div>`,
          ].join("");
        },
      },
      series: [
        {
          type: "treemap",
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          left: 8,
          right: 8,
          top: 8,
          bottom: 8,
          squareRatio: 0.72,
          upperLabel: {
            show: effectiveGroupBy !== "flat",
            height: 22,
            color: chartTheme.textPrimary,
            backgroundColor: isDark ? "rgba(24,29,37,0.88)" : "rgba(248,250,252,0.92)",
            fontSize: 11,
            fontWeight: 600,
            padding: [2, 6],
          },
          itemStyle: {
            borderColor: borderCol,
            borderWidth: 2,
            gapWidth: effectiveGroupBy === "flat" ? 2 : 3,
          },
          levels:
            effectiveGroupBy === "flat"
              ? []
              : [
                  {
                    itemStyle: {
                      borderColor: isDark ? "#2d3748" : "#cbd5e1",
                      borderWidth: 2,
                      gapWidth: 4,
                    },
                  },
                  {
                    itemStyle: {
                      borderColor: borderCol,
                      borderWidth: 1.5,
                      gapWidth: 2,
                    },
                  },
                ],
          label: {
            show: true,
            position: "inside",
            color: "#ffffff",
            fontFamily: chartTheme.fontFamily,
            formatter: (params: unknown) => {
              const p = params as { data?: Partial<HeatmapLeafNode> };
              const d = p.data;
              if (!d?.assetId) return d?.name ?? "";
              return `{name|${d.name}}\n{pct|${d.pctText}}`;
            },
            rich: {
              name: {
                fontSize: 12,
                fontWeight: 600,
                color: "#ffffff",
                lineHeight: 17,
                textShadowBlur: 2,
                textShadowColor: "rgba(0,0,0,0.35)",
              },
              pct: {
                fontSize: 11,
                fontWeight: 500,
                fontFamily: chartTheme.monoFontFamily,
                color: "rgba(255,255,255,0.92)",
                lineHeight: 16,
                textShadowBlur: 2,
                textShadowColor: "rgba(0,0,0,0.35)",
              },
            },
          },
          data: treeData,
        },
      ],
    };
  }, [assetToGroupName, chartTheme, colorMetric, effectiveGroupBy, rows, sizeMetric]);

  const handleChartClick = (params: ECElementEvent) => {
    const data = params.data as Partial<HeatmapLeafNode> | undefined;
    if (data?.assetId) {
      onSelectAsset(data.assetId);
    }
  };

  return (
    <div className="p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-[var(--text-muted)]">切分</span>
          <SegmentedControl
            size="sm"
            options={
              activeGroupId !== null
                ? GROUP_BY_OPTIONS.filter((o) => o.value !== "group")
                : GROUP_BY_OPTIONS
            }
            value={effectiveGroupBy}
            onChange={setGroupBy}
          />

          <span className="ml-1 text-[11px] text-[var(--text-muted)]">面积</span>
          <SegmentedControl
            size="sm"
            options={SIZE_OPTIONS}
            value={sizeMetric}
            onChange={setSizeMetric}
          />

          <span className="ml-1 text-[11px] text-[var(--text-muted)]">着色</span>
          <SegmentedControl
            size="sm"
            options={COLOR_OPTIONS}
            value={colorMetric}
            onChange={setColorMetric}
          />
        </div>

        <span className="text-[11px] text-[var(--text-muted)]">
          点击方块直达标的详情 · 共 {rows.length} 只
        </span>
      </div>

      {isLoading ? (
        <div className="flex h-[440px] items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/30">
          <LoadingSpinnerRing label="正在加载自选热力图" />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex h-[320px] items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20 text-sm text-[var(--text-muted)]">
          当前分组或筛选条件下暂无标的
        </div>
      ) : (
        <div className="h-[460px] w-full overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20">
          <EChartsCanvas option={option} onChartClick={handleChartClick} />
        </div>
      )}
    </div>
  );
}
