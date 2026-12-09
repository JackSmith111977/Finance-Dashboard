"use client";

import {
  formatAssetPrice,
  formatCompactAmount,
  formatSignedPct,
  getDeltaTextClass,
} from "../../format";
import type { AssetType, IntradayBar, KlineBar } from "../../mock-data";
import type { AdjustMode, KlineCursorInspection } from "./types";

interface ChartHudReadoutProps {
  assetType: AssetType;
  decimals: number;
  isIntraday: boolean;
  adjust: AdjustMode;
  intradayData: { prevClose: number; bars: IntradayBar[] } | null;
  activeIntradayBar?: IntradayBar;
  activeKlineBar?: KlineBar;
  klineCursorInspection: KlineCursorInspection | null;
  hasTargetPrices: boolean;
}

/**
 * 图表顶部十字准星实时 OHLCV / 分时读数与复权口径提示条。
 */
export function ChartHudReadout({
  assetType,
  decimals,
  isIntraday,
  adjust,
  intradayData,
  activeIntradayBar,
  activeKlineBar,
  klineCursorInspection,
  hasTargetPrices,
}: ChartHudReadoutProps) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
      {isIntraday && activeIntradayBar && intradayData ? (
        <div className="num-tabular flex flex-wrap items-center gap-4 text-[var(--text-secondary)]">
          <span className="font-mono-code font-medium text-[var(--text-primary)]">
            {activeIntradayBar.bar_time}
          </span>
          <span>
            现价{" "}
            <strong className="text-[var(--text-primary)]">
              {formatAssetPrice(activeIntradayBar.close, assetType)}
            </strong>
          </span>
          <span>
            较昨收{" "}
            <strong
              className={getDeltaTextClass(
                (activeIntradayBar.close - intradayData.prevClose) / intradayData.prevClose,
              )}
            >
              {formatSignedPct(
                (activeIntradayBar.close - intradayData.prevClose) / intradayData.prevClose,
              )}
            </strong>
          </span>
          {activeIntradayBar.avg_price !== null ? (
            <span>
              均价{" "}
              <strong style={{ color: "#f59e0b" }}>
                {formatAssetPrice(activeIntradayBar.avg_price, assetType)}
              </strong>
            </span>
          ) : null}
          <span>
            成交量{" "}
            <strong className="text-[var(--text-primary)]">
              {formatCompactAmount(activeIntradayBar.volume)}股
            </strong>
          </span>
        </div>
      ) : activeKlineBar ? (
        <div className="num-tabular flex flex-wrap items-center gap-4 text-[var(--text-secondary)]">
          <span className="font-mono-code font-medium text-[var(--text-primary)]">
            {activeKlineBar.trade_date}
          </span>
          {klineCursorInspection ? (
            <span>
              定位{" "}
              <strong className="text-[var(--text-primary)]">
                {klineCursorInspection.clampedPrice.toFixed(decimals)}
              </strong>
            </span>
          ) : null}
          <span>
            开{" "}
            <strong className="text-[var(--text-primary)]">
              {activeKlineBar.open.toFixed(decimals)}
            </strong>
          </span>
          <span>
            高{" "}
            <strong className="text-[var(--text-primary)]">
              {activeKlineBar.high.toFixed(decimals)}
            </strong>
          </span>
          <span>
            低{" "}
            <strong className="text-[var(--text-primary)]">
              {activeKlineBar.low.toFixed(decimals)}
            </strong>
          </span>
          <span>
            收{" "}
            <strong className={getDeltaTextClass(activeKlineBar.change_pct)}>
              {activeKlineBar.close.toFixed(decimals)} ({formatSignedPct(activeKlineBar.change_pct)}
              )
            </strong>
          </span>
          <span>
            成交额{" "}
            <strong className="text-[var(--text-primary)]">
              {formatCompactAmount(activeKlineBar.amount)}
            </strong>
          </span>
        </div>
      ) : null}

      {!isIntraday && adjust === "hfq" && hasTargetPrices ? (
        <span className="text-[11px] text-[var(--text-muted)]">
          后复权口径不叠加未复权目标价标线
        </span>
      ) : null}
    </div>
  );
}
