"use client";

import { useMemo } from "react";

import type { AssetIntradayResponse, AssetKlineResponse } from "@/lib/api/client";

import { adaptIntradayResponse, adaptKlineBars } from "../../api/adapters";
import {
  useAssetIntradayQuery,
  useAssetKlineQuery,
  useBackendAvailability,
  useBoardIntradayQuery,
  useBoardKlineQuery,
} from "../../api/hooks";
import {
  DEMO_ASSET_SEEDS,
  findAssetSeed,
  generateDemoDailyBars,
  generateDemoIntradayBars,
  type IntradayBar,
  type KlineBar,
  resampleKlineBars,
} from "../../mock-data";
import type { CompareTargetSpec } from "./chart-compare-popover";
import type { AdjustMode, ChartMode, CompareOverlayItem } from "./types";

/**
 * 计算两个等长归一化收益序列的皮尔逊相关系数 r（有效样本 >= 5 时返回）。
 */
export function calcPearsonCorrelation(
  a: Array<number | null>,
  b: Array<number | null>,
): number | null {
  const xs: number[] = [];
  const ys: number[] = [];
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const va = a[i];
    const vb = b[i];
    if (va !== null && vb !== null && Number.isFinite(va) && Number.isFinite(vb)) {
      xs.push(va);
      ys.push(vb);
    }
  }
  const n = xs.length;
  if (n < 5) return null;

  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = ys.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  if (denom <= 1e-12) return null;
  return Math.max(-1, Math.min(1, cov / denom));
}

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

function alignIntradayBars(
  mainBars: IntradayBar[],
  compBars: IntradayBar[],
  compPrevClose: number,
  is5D: boolean,
): Array<number | null> {
  if (mainBars.length === 0 || compBars.length === 0) return mainBars.map(() => null);
  const timeKey = (barTime: string) => (is5D ? barTime.slice(5, 16) : barTime.slice(11, 16));
  const byTime = new Map<string, number>();
  for (const b of compBars) {
    byTime.set(timeKey(b.bar_time), b.close);
  }
  let baseClose: number | null = compPrevClose > 0 ? compPrevClose : null;
  const out: Array<number | null> = [];
  for (const mb of mainBars) {
    const val = byTime.get(timeKey(mb.bar_time));
    if (val === undefined || val <= 0) {
      out.push(null);
      continue;
    }
    if (baseClose === null) baseClose = val;
    out.push((val - baseClose) / baseClose);
  }
  return out;
}

function lastValidPct(values: Array<number | null>): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) return v;
  }
  return null;
}

function getDemoFallbackSeed(spec: CompareTargetSpec) {
  if (spec.kind === "asset") return findAssetSeed(spec.assetId);
  return (
    DEMO_ASSET_SEEDS.find((s) => s.asset.industry_name === spec.boardName) ?? DEMO_ASSET_SEEDS[0]
  );
}

/**
 * 最多拉取 2 个对比标的/行业板块的 K 线或分时序列并与主图可见窗口对齐，输出归一化曲线与相关性。
 */
export function useChartCompareData(params: {
  targets: CompareTargetSpec[];
  mainVisibleBars: KlineBar[];
  mainIntradayBars: IntradayBar[];
  mainIntradayPrevClose: number | null;
  mode: ChartMode;
  adjust: AdjustMode;
  enabled: boolean;
  pollInterval?: number | false;
}): {
  mainComparePct: Array<number | null> | null;
  compareOverlays: CompareOverlayItem[];
} {
  const {
    targets,
    mainVisibleBars,
    mainIntradayBars,
    mainIntradayPrevClose,
    mode,
    adjust,
    enabled,
    pollInterval = false,
  } = params;
  const { isLiveApi } = useBackendAvailability();
  const isIntraday = mode === "intraday_1d" || mode === "intraday_5d";
  const is5D = mode === "intraday_5d";
  const intradayRange: "1D" | "5D" = is5D ? "5D" : "1D";
  const period: "1D" | "1W" | "1M" = mode === "1W" || mode === "1M" ? mode : "1D";

  const t0 = targets[0];
  const t1 = targets[1];

  const kAsset0 = useAssetKlineQuery(
    t0?.assetId ?? "",
    { period, adjust, include_intraday: true },
    enabled && isLiveApi && !isIntraday && t0?.kind === "asset",
    { refetchInterval: pollInterval },
  );
  const kBoard0 = useBoardKlineQuery(
    t0?.boardName ?? "",
    period,
    enabled && isLiveApi && !isIntraday && t0?.kind === "board",
    { refetchInterval: pollInterval },
  );
  const iAsset0 = useAssetIntradayQuery(
    t0?.assetId ?? "",
    { range: intradayRange, period: 1 },
    enabled && isLiveApi && isIntraday && t0?.kind === "asset",
    { refetchInterval: pollInterval },
  );
  const iBoard0 = useBoardIntradayQuery(
    t0?.boardName ?? "",
    intradayRange,
    enabled && isLiveApi && isIntraday && t0?.kind === "board",
    { refetchInterval: pollInterval },
  );

  const kAsset1 = useAssetKlineQuery(
    t1?.assetId ?? "",
    { period, adjust, include_intraday: true },
    enabled && isLiveApi && !isIntraday && t1?.kind === "asset",
    { refetchInterval: pollInterval },
  );
  const kBoard1 = useBoardKlineQuery(
    t1?.boardName ?? "",
    period,
    enabled && isLiveApi && !isIntraday && t1?.kind === "board",
    { refetchInterval: pollInterval },
  );
  const iAsset1 = useAssetIntradayQuery(
    t1?.assetId ?? "",
    { range: intradayRange, period: 1 },
    enabled && isLiveApi && isIntraday && t1?.kind === "asset",
    { refetchInterval: pollInterval },
  );
  const iBoard1 = useBoardIntradayQuery(
    t1?.boardName ?? "",
    intradayRange,
    enabled && isLiveApi && isIntraday && t1?.kind === "board",
    { refetchInterval: pollInterval },
  );

  return useMemo(() => {
    const hasMain = isIntraday ? mainIntradayBars.length > 0 : mainVisibleBars.length > 0;
    if (!enabled || targets.length === 0 || !hasMain) {
      return { mainComparePct: null, compareOverlays: [] };
    }

    const mainComparePct: Array<number | null> = isIntraday
      ? (() => {
          const base =
            mainIntradayPrevClose && mainIntradayPrevClose > 0
              ? mainIntradayPrevClose
              : (mainIntradayBars[0]?.close ?? 0);
          return base > 0
            ? mainIntradayBars.map((b) => (b.close - base) / base)
            : mainIntradayBars.map(() => null);
        })()
      : (() => {
          const base = mainVisibleBars[0]?.close ?? 0;
          return base > 0
            ? mainVisibleBars.map((b) => (b.close - base) / base)
            : mainVisibleBars.map(() => null);
        })();

    const resolveKlineBars = (
      spec: CompareTargetSpec,
      kData: AssetKlineResponse | undefined,
    ): KlineBar[] => {
      if (isLiveApi) return kData ? adaptKlineBars(kData) : [];
      const seed = getDemoFallbackSeed(spec);
      return seed ? resampleKlineBars(generateDemoDailyBars(seed, adjust), period) : [];
    };

    const resolveIntraday = (
      spec: CompareTargetSpec,
      iData: AssetIntradayResponse | undefined,
    ): { prevClose: number; bars: IntradayBar[] } => {
      if (isLiveApi) return iData ? adaptIntradayResponse(iData) : { prevClose: 0, bars: [] };
      const seed = getDemoFallbackSeed(spec);
      return seed ? generateDemoIntradayBars(seed, intradayRange) : { prevClose: 0, bars: [] };
    };

    const buildOverlay = (
      spec: CompareTargetSpec,
      kQuery: { data?: AssetKlineResponse; isFetching: boolean },
      iQuery: { data?: AssetIntradayResponse; isFetching: boolean },
    ): CompareOverlayItem => {
      const pctValues = isIntraday
        ? (() => {
            const resolved = resolveIntraday(spec, iQuery.data);
            return alignIntradayBars(mainIntradayBars, resolved.bars, resolved.prevClose, is5D);
          })()
        : alignCompareBars(mainVisibleBars, resolveKlineBars(spec, kQuery.data));

      return {
        assetId: spec.assetId,
        kind: spec.kind,
        name: spec.name,
        symbol: spec.symbol,
        color: spec.color,
        pctValues,
        correlation: calcPearsonCorrelation(mainComparePct, pctValues),
        latestPct: lastValidPct(pctValues),
        isLoading: isLiveApi && (isIntraday ? iQuery.isFetching : kQuery.isFetching),
      };
    };

    const overlays: CompareOverlayItem[] = [];
    if (t0) {
      overlays.push(
        buildOverlay(
          t0,
          t0.kind === "board" ? kBoard0 : kAsset0,
          t0.kind === "board" ? iBoard0 : iAsset0,
        ),
      );
    }
    if (t1) {
      overlays.push(
        buildOverlay(
          t1,
          t1.kind === "board" ? kBoard1 : kAsset1,
          t1.kind === "board" ? iBoard1 : iAsset1,
        ),
      );
    }

    return { mainComparePct, compareOverlays: overlays };
  }, [
    adjust,
    enabled,
    iAsset0,
    iAsset1,
    iBoard0,
    iBoard1,
    intradayRange,
    is5D,
    isIntraday,
    isLiveApi,
    kAsset0,
    kAsset1,
    kBoard0,
    kBoard1,
    mainIntradayBars,
    mainIntradayPrevClose,
    mainVisibleBars,
    period,
    t0,
    t1,
    targets.length,
  ]);
}
