"use client";

import type { KlineBar } from "../../mock-data";
import type { CandleTradeGroup } from "./trade-markers";
import { CHART_GEOMETRY } from "./types";

interface ChartTradeMarkersOverlayProps {
  klineBars: KlineBar[];
  tradeMarkersMap: Map<number, CandleTradeGroup>;
  selectedBarDate: string | null;
  priceToY: (p: number) => number;
  idxToX: (idx: number) => number;
  onSelectGroup: (group: CandleTradeGroup, event: React.MouseEvent<SVGGElement>) => void;
}

/**
 * 在 K 线主图上叠加买卖操作徽章（买入锚定柱底 B / B×N，卖出锚定柱顶 S / S×N）。
 */
export function ChartTradeMarkersOverlay({
  klineBars,
  tradeMarkersMap,
  selectedBarDate,
  priceToY,
  idxToX,
  onSelectGroup,
}: ChartTradeMarkersOverlayProps) {
  if (tradeMarkersMap.size === 0) return null;
  const { padL, plotW, priceTop, priceBottom } = CHART_GEOMETRY;

  return (
    <g>
      {Array.from(tradeMarkersMap.values()).map((group) => {
        const bar = klineBars[group.barIdx];
        if (!bar) return null;
        const x = idxToX(group.barIdx);
        const isSelected = selectedBarDate === group.barDate;

        const hasBuy = group.buys.length > 0;
        const hasSell = group.sells.length > 0;

        const buyLabel = group.buys.length > 1 ? `B×${group.buys.length}` : "B";
        const sellLabel = group.sells.length > 1 ? `S×${group.sells.length}` : "S";
        const buyW = group.buys.length > 1 ? 30 : 18;
        const sellW = group.sells.length > 1 ? 30 : 18;

        const yHigh = priceToY(bar.high);
        const yLow = priceToY(bar.low);
        const sellY = Math.max(
          priceTop + 10,
          Math.min(priceBottom - (hasBuy ? 30 : 12), yHigh - 15),
        );
        const buyY = Math.max(
          priceTop + (hasSell ? 30 : 12),
          Math.min(priceBottom - 10, yLow + 15),
        );

        const clampX = (w: number) => Math.max(padL + w / 2, Math.min(padL + plotW - w / 2, x));
        const bx = clampX(buyW);
        const sx = clampX(sellW);

        return (
          <g key={`tm_${group.barDate}`}>
            {hasSell ? (
              <g
                className="cursor-pointer"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectGroup(group, e);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectGroup(group, e);
                }}
              >
                <polygon
                  points={`${sx - 3.5},${sellY + 7.5} ${sx + 3.5},${sellY + 7.5} ${sx},${sellY + 12}`}
                  fill="#ea580c"
                />
                <rect
                  x={sx - sellW / 2}
                  y={sellY - 8}
                  width={sellW}
                  height={16}
                  rx={4}
                  fill="#ea580c"
                  stroke={isSelected ? "#ffffff" : "rgba(0,0,0,0.18)"}
                  strokeWidth={isSelected ? 1.8 : 0.8}
                />
                <text
                  x={sx}
                  y={sellY + 3.5}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="9.5"
                  fontWeight="700"
                >
                  {sellLabel}
                </text>
              </g>
            ) : null}

            {hasBuy ? (
              <g
                className="cursor-pointer"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectGroup(group, e);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectGroup(group, e);
                }}
              >
                <polygon
                  points={`${bx - 3.5},${buyY - 7.5} ${bx + 3.5},${buyY - 7.5} ${bx},${buyY - 12}`}
                  fill="#059669"
                />
                <rect
                  x={bx - buyW / 2}
                  y={buyY - 8}
                  width={buyW}
                  height={16}
                  rx={4}
                  fill="#059669"
                  stroke={isSelected ? "#ffffff" : "rgba(0,0,0,0.18)"}
                  strokeWidth={isSelected ? 1.8 : 0.8}
                />
                <text
                  x={bx}
                  y={buyY + 3.5}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="9.5"
                  fontWeight="700"
                >
                  {buyLabel}
                </text>
              </g>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}
