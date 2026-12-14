"use client";

import type { ECElementEvent, EChartsCoreOption } from "echarts";
import { ArrowLeft, Maximize2, Minimize2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { EChartsCanvas } from "@/components/charts/echarts-canvas";
import { LoadingSpinnerRing } from "@/components/ui/loading-feedback";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { cn } from "@/lib/utils";

import {
  useBackendAvailability,
  useIndustryConstituentsHeatmapQuery,
  useIndustryHeatmapQuery,
} from "../../api/hooks";
import { formatCompactAmount, formatSignedPct } from "../../format";

type IndustrySizeMode = "amount" | "count" | "equal";

const SIZE_OPTIONS: SegmentedOption<IndustrySizeMode>[] = [
  { value: "amount", label: "成交额" },
  { value: "count", label: "股票数" },
  { value: "equal", label: "等权" },
];

const DEMO_INDUSTRIES = [
  {
    board_name: "半导体",
    change_pct: "0.0342",
    amount: "98600000000",
    up_count: 118,
    down_count: 24,
    lead_stock_name: "中芯国际",
    lead_change_pct: "0.089",
  },
  {
    board_name: "银行",
    change_pct: "0.0118",
    amount: "41200000000",
    up_count: 36,
    down_count: 6,
    lead_stock_name: "招商银行",
    lead_change_pct: "0.024",
  },
  {
    board_name: "白酒",
    change_pct: "-0.0085",
    amount: "38500000000",
    up_count: 5,
    down_count: 15,
    lead_stock_name: "山西汾酒",
    lead_change_pct: "0.011",
  },
  {
    board_name: "消费电子",
    change_pct: "0.0215",
    amount: "65400000000",
    up_count: 72,
    down_count: 18,
    lead_stock_name: "立讯精密",
    lead_change_pct: "0.056",
  },
  {
    board_name: "电池",
    change_pct: "-0.0142",
    amount: "52100000000",
    up_count: 19,
    down_count: 54,
    lead_stock_name: "宁德时代",
    lead_change_pct: "0.008",
  },
  {
    board_name: "证券",
    change_pct: "0.0196",
    amount: "74300000000",
    up_count: 42,
    down_count: 7,
    lead_stock_name: "东方财富",
    lead_change_pct: "0.048",
  },
  {
    board_name: "电力",
    change_pct: "0.0045",
    amount: "29800000000",
    up_count: 51,
    down_count: 32,
    lead_stock_name: "长江电力",
    lead_change_pct: "0.016",
  },
  {
    board_name: "汽车整车",
    change_pct: "0.0168",
    amount: "44700000000",
    up_count: 17,
    down_count: 6,
    lead_stock_name: "比亚迪",
    lead_change_pct: "0.031",
  },
  {
    board_name: "化学制药",
    change_pct: "-0.0062",
    amount: "34200000000",
    up_count: 48,
    down_count: 92,
    lead_stock_name: "恒瑞医药",
    lead_change_pct: "0.018",
  },
  {
    board_name: "通信设备",
    change_pct: "0.0289",
    amount: "61900000000",
    up_count: 64,
    down_count: 19,
    lead_stock_name: "中际旭创",
    lead_change_pct: "0.072",
  },
  {
    board_name: "有色金属",
    change_pct: "-0.0195",
    amount: "48300000000",
    up_count: 22,
    down_count: 88,
    lead_stock_name: "紫金矿业",
    lead_change_pct: "-0.004",
  },
  {
    board_name: "软件开发",
    change_pct: "0.0241",
    amount: "71200000000",
    up_count: 109,
    down_count: 34,
    lead_stock_name: "金山办公",
    lead_change_pct: "0.064",
  },
];

function parseHex(hex: string): [number, number, number] {
  const c = hex.replace("#", "").trim();
  if (c.length === 6) {
    return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
  }
  return [100, 116, 139];
}

function heatColor(
  pct: number,
  upHex: string,
  downHex: string,
  isDark: boolean,
  maxAbs: number,
): string {
  const neutral: [number, number, number] = isDark ? [44, 52, 64] : [148, 163, 184];
  if (!Number.isFinite(pct) || Math.abs(pct) < 1e-6) {
    return `rgb(${neutral[0]},${neutral[1]},${neutral[2]})`;
  }
  const intensity = Math.min(1, Math.pow(Math.abs(pct) / maxAbs, 0.72));
  const tgt = parseHex(pct > 0 ? upHex : downHex);
  const t = 0.25 + intensity * 0.75;
  return `rgb(${Math.round(neutral[0] + (tgt[0] - neutral[0]) * t)},${Math.round(neutral[1] + (tgt[1] - neutral[1]) * t)},${Math.round(neutral[2] + (tgt[2] - neutral[2]) * t)})`;
}

/**
 * 全市场行业板块热力图（支持点击行业下钻查看成分股热力图，点击个股跳详情页）。
 */
export function MarketIndustryHeatmap() {
  const router = useRouter();
  const chartTheme = useChartTheme();
  const { isLiveApi } = useBackendAvailability();
  const [sizeMode, setSizeMode] = useState<IndustrySizeMode>("amount");
  const [selectedBoard, setSelectedBoard] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const industriesQuery = useIndustryHeatmapQuery(isLiveApi);
  const consQuery = useIndustryConstituentsHeatmapQuery(
    selectedBoard,
    isLiveApi && Boolean(selectedBoard),
  );

  const industryItems = useMemo(
    () => (isLiveApi ? (industriesQuery.data?.items ?? []) : DEMO_INDUSTRIES),
    [industriesQuery.data?.items, isLiveApi],
  );
  const stockItems = useMemo(() => consQuery.data?.items ?? [], [consQuery.data?.items]);

  const isLoading = selectedBoard
    ? isLiveApi && consQuery.isLoading && stockItems.length === 0
    : isLiveApi && industriesQuery.isLoading && industryItems.length === 0;

  const option = useMemo<EChartsCoreOption>(() => {
    const isDark = chartTheme.mode === "dark";
    const borderCol = isDark ? "#181d25" : "#ffffff";

    if (selectedBoard) {
      const nodes = stockItems.slice(0, 80).map((s) => {
        const pct = Number(s.change_pct);
        const mv = s.total_market_cap ? Number(s.total_market_cap) : 0;
        const amt = Number(s.amount);
        const val = mv > 0 ? mv : amt > 0 ? amt * 20 : 1e8;
        return {
          name: s.name,
          value: val,
          assetId: s.asset_id,
          symbol: s.symbol,
          close: s.close,
          pctText: formatSignedPct(s.change_pct),
          amountText: formatCompactAmount(s.amount),
          itemStyle: {
            color: heatColor(pct, chartTheme.upColor, chartTheme.downColor, isDark, 0.08),
            borderColor: borderCol,
          },
        };
      });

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
          formatter: (p: unknown) => {
            const d = (p as { data?: (typeof nodes)[number] }).data;
            if (!d) return "";
            return `<div style="font-weight:600;margin-bottom:4px">${d.name} <span style="opacity:0.65">${d.symbol}</span></div>
              <div>现价：${d.close}</div><div>涨跌幅：<b>${d.pctText}</b></div><div>成交额：${d.amountText}</div>`;
          },
        },
        series: [
          {
            type: "treemap",
            roam: false,
            nodeClick: false,
            breadcrumb: { show: false },
            left: 6,
            right: 6,
            top: 6,
            bottom: 6,
            label: {
              show: true,
              formatter: (p: unknown) => {
                const d = (p as { data?: (typeof nodes)[number] }).data;
                return d ? `{n|${d.name}}\n{p|${d.pctText}}` : "";
              },
              rich: {
                n: { fontSize: 11, fontWeight: 600, color: "#fff", lineHeight: 16 },
                p: {
                  fontSize: 10,
                  color: "rgba(255,255,255,0.92)",
                  fontFamily: chartTheme.monoFontFamily,
                  lineHeight: 14,
                },
              },
            },
            data: nodes,
          },
        ],
      };
    }

    const boardNodes = industryItems.map((b) => {
      const pct = Number(b.change_pct);
      const amt = Number(b.amount);
      const cnt = Math.max(1, b.up_count + b.down_count);
      const value = sizeMode === "equal" ? 1 : sizeMode === "count" ? cnt : amt > 0 ? amt : 1e8;
      return {
        name: b.board_name,
        value,
        boardName: b.board_name,
        pctText: formatSignedPct(b.change_pct),
        amountText: formatCompactAmount(b.amount),
        upCount: b.up_count,
        downCount: b.down_count,
        leadStock: b.lead_stock_name
          ? `${b.lead_stock_name}${b.lead_change_pct ? ` (${formatSignedPct(b.lead_change_pct)})` : ""}`
          : "--",
        itemStyle: {
          color: heatColor(pct, chartTheme.upColor, chartTheme.downColor, isDark, 0.045),
          borderColor: borderCol,
        },
      };
    });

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
        formatter: (p: unknown) => {
          const d = (p as { data?: (typeof boardNodes)[number] }).data;
          if (!d) return "";
          return `<div style="font-weight:600;margin-bottom:4px">${d.name}</div>
            <div>涨跌幅：<b>${d.pctText}</b></div>
            <div>成交额：${d.amountText}</div>
            <div>涨 / 跌家数：${d.upCount} / ${d.downCount}</div>
            <div>领涨股：${d.leadStock}</div>
            <div style="opacity:0.65;margin-top:3px;font-size:11px">点击下钻查看板块成分股</div>`;
        },
      },
      series: [
        {
          type: "treemap",
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          left: 6,
          right: 6,
          top: 6,
          bottom: 6,
          label: {
            show: true,
            formatter: (p: unknown) => {
              const d = (p as { data?: (typeof boardNodes)[number] }).data;
              return d ? `{n|${d.name}}\n{p|${d.pctText}}` : "";
            },
            rich: {
              n: {
                fontSize: 11,
                fontWeight: 600,
                color: "#fff",
                lineHeight: 16,
                textShadowBlur: 2,
                textShadowColor: "rgba(0,0,0,0.35)",
              },
              p: {
                fontSize: 10,
                color: "rgba(255,255,255,0.92)",
                fontFamily: chartTheme.monoFontFamily,
                lineHeight: 14,
                textShadowBlur: 2,
                textShadowColor: "rgba(0,0,0,0.35)",
              },
            },
          },
          data: boardNodes,
        },
      ],
    };
  }, [chartTheme, industryItems, selectedBoard, sizeMode, stockItems]);

  const handleClick = (params: ECElementEvent) => {
    const data = params.data as { boardName?: string; assetId?: string } | undefined;
    if (!selectedBoard && data?.boardName) {
      setSelectedBoard(data.boardName);
    } else if (selectedBoard && data?.assetId) {
      router.push(`/asset/${encodeURIComponent(data.assetId)}`);
    }
  };

  return (
    <div className="p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {selectedBoard ? (
            <button
              type="button"
              onClick={() => setSelectedBoard(null)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>返回全市场行业</span>
            </button>
          ) : (
            <>
              <span className="text-[11px] text-[var(--text-muted)]">方块面积</span>
              <SegmentedControl
                size="sm"
                options={SIZE_OPTIONS}
                value={sizeMode}
                onChange={setSizeMode}
              />
            </>
          )}
          <span className="text-[11px] text-[var(--text-muted)]">
            {selectedBoard
              ? `${selectedBoard} · 成分股（点击跳详情）`
              : `全市场 ${industryItems.length} 个行业板块 · 点击行业块下钻`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              selectedBoard ? void consQuery.refetch() : void industriesQuery.refetch()
            }
            className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            title="刷新全市场热力图"
          >
            <RefreshCw
              className={cn(
                "h-3 w-3",
                (industriesQuery.isFetching || consQuery.isFetching) && "animate-spin",
              )}
            />
            <span>刷新</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
            <span>{expanded ? "收起高度" : "展开大图"}</span>
          </button>
        </div>
      </div>

      {isLoading ? (
        <div
          className={cn(
            "flex items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/30",
            expanded ? "h-[520px]" : "h-[300px]",
          )}
        >
          <LoadingSpinnerRing
            label={selectedBoard ? `正在加载 ${selectedBoard} 成分股` : "正在加载全市场行业热力图"}
          />
        </div>
      ) : (selectedBoard ? stockItems.length === 0 : industryItems.length === 0) ? (
        <div className="flex h-[240px] items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20 text-xs text-[var(--text-muted)]">
          {selectedBoard
            ? `暂未获取到 ${selectedBoard} 成分股（上游通道冷却或非交易时段），请稍后重试`
            : "暂未获取到全市场行业板块快照，请点击右上角刷新重试"}
        </div>
      ) : (
        <div
          className={cn(
            "w-full overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20 transition-[height] duration-200",
            expanded ? "h-[520px]" : "h-[320px]",
          )}
        >
          <EChartsCanvas option={option} onChartClick={handleClick} />
        </div>
      )}
    </div>
  );
}
