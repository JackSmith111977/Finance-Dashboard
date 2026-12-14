"use client";

import { useMemo } from "react";

import type { AssetKlineResponse } from "@/lib/api/client";

import { adaptKlineBars } from "../../api/adapters";
import { useAssetKlineQuery, useBackendAvailability } from "../../api/hooks";
import {
  findAssetSeed,
  generateDemoDailyBars,
  type KlineBar,
  resampleKlineBars,
} from "../../mock-data";
import type { CompareTargetSpec } from "./chart-compare-popover";
import type { AdjustMode, ChartMode, CompareOverlayItem } from "./types";

function alignCompareBars(mainBars: KlineBar[], compBars: KlineBar[]): Array<number | null> {
  if (mainBars.length === 0 || compBars.length === 0) return mainBars.map(() => null);
  const byDate = new Map<string, number>();
  for (const b of compBars) {
    byDate.set(b.trade_date, b.close);
  }
  let baseClose: number | null = null;
  const out: Array<number | null> = [];
  for (const mb of mainBars) {
    const val = byDate.get(mb.trade_date);
    if (val === undefined || val <= 0) {
      out.push(null);
      continue;
    }
    if (baseClose === null) baseClose = val;
    out.push((val - baseClose) / baseClose);
  }
  return out;
}

/**
 * 最多拉取 2 个对比标的 K 线并与主图可见窗口日期对齐，输出归一化涨跌幅曲线。
 */
export function useChartCompareData(params: {
  targets: CompareTargetSpec[];
  mainVisibleBars: KlineBar[];
  mode: ChartMode;
  adjust: AdjustMode;
  enabled: boolean;
}): {
  mainComparePct: Array<number | null> | null;
  compareOverlays: CompareOverlayItem[];
} {
  const { targets, mainVisibleBars, mode, adjust, enabled } = params;
  const { isLiveApi } = useBackendAvailability();
  const period = mode === "1W" || mode === "1M" ? mode : "1D";

  const t0 = targets[0];
  const t1 = targets[1];

  const q0 = useAssetKlineQuery(
    t0?.assetId ?? "",
    { period, adjust, include_intraday: true },
    enabled && isLiveApi && Boolean(t0),
  );
  const q1 = useAssetKlineQuery(
    t1?.assetId ?? "",
    { period, adjust, include_intraday: true },
    enabled && isLiveApi && Boolean(t1),
  );

  return useMemo(() => {
    if (!enabled || targets.length === 0 || mainVisibleBars.length === 0) {
      return { mainComparePct: null, compareOverlays: [] };
    }

    const mainBase = mainVisibleBars[0]?.close ?? 0;
    const mainComparePct =
      mainBase > 0
        ? mainVisibleBars.map((b) => (b.close - mainBase) / mainBase)
        : mainVisibleBars.map(() => null);

    const resolveBars = (
      spec: CompareTargetSpec,
      queryData: AssetKlineResponse | undefined,
    ): KlineBar[] => {
      if (isLiveApi && queryData) return adaptKlineBars(queryData);
      const seed = findAssetSeed(spec.assetId);
      if (!seed) return [];
      return resampleKlineBars(generateDemoDailyBars(seed, adjust), period);
    };

    const overlays: CompareOverlayItem[] = [];
    if (t0) {
      overlays.push({
        assetId: t0.assetId,
        name: t0.name,
        symbol: t0.symbol,
        color: t0.color,
        pctValues: alignCompareBars(mainVisibleBars, resolveBars(t0, q0.data)),
      });
    }
    if (t1) {
      overlays.push({
        assetId: t1.assetId,
        name: t1.name,
        symbol: t1.symbol,
        color: t1.color,
        pctValues: alignCompareBars(mainVisibleBars, resolveBars(t1, q1.data)),
      });
    }

    return { mainComparePct, compareOverlays: overlays };
  }, [
    adjust,
    enabled,
    isLiveApi,
    mainVisibleBars,
    period,
    q0.data,
    q1.data,
    t0,
    t1,
    targets.length,
  ]);
}
