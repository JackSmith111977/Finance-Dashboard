"use client";

import Link from "next/link";

import { cn } from "@/lib/utils";

import {
  formatAssetPrice,
  formatCompactAmount,
  formatDecimal,
  formatPercentile,
  formatSignedPct,
  getDeltaBadgeClass,
  getDeltaTextClass,
  getValuationZoneMeta,
} from "../../format";
import { DEMO_METRIC_CATALOG, type MetricCatalogItem, type WatchlistRow } from "../../mock-data";
import { MiniSparkline } from "../mini-sparkline";

export interface WatchlistColumnDef {
  id: string;
  label: string;
  minWidth: number;
  sortable: boolean;
  category?: MetricCatalogItem["category"];
}

export const WATCHLIST_COLUMN_DEFS: Record<string, WatchlistColumnDef> = {
  sparkline: { id: "sparkline", label: "当日分时", minWidth: 96, sortable: false },
  close: { id: "close", label: "最新价", minWidth: 78, sortable: true },
  change_pct: { id: "change_pct", label: "涨跌幅", minWidth: 86, sortable: true },
  amount: { id: "amount", label: "成交额", minWidth: 84, sortable: true },
  pe_ttm: { id: "pe_ttm", label: "PE-TTM", minWidth: 78, sortable: true },
  ...Object.fromEntries(
    DEMO_METRIC_CATALOG.map((m) => [
      m.id,
      {
        id: m.id,
        label: m.name,
        minWidth:
          m.category === "VALUATION"
            ? 128
            : m.id === "pos_52w"
              ? 112
              : m.id === "mdd_1y" || m.id === "ma20_bias" || m.id === "buy_gap_pct"
                ? 98
                : 88,
        sortable: true,
        category: m.category,
      },
    ]),
  ),
};

export function getRowSortNumeric(row: WatchlistRow, sortBy: string): number | null {
  switch (sortBy) {
    case "close":
      return Number(row.quote.close);
    case "change_pct":
      return Number(row.quote.change_pct);
    case "amount":
      return Number(row.quote.amount);
    case "pe_ttm":
      return row.quote.pe_ttm !== null ? Number(row.quote.pe_ttm) : null;
    default: {
      const m = row.metrics[sortBy]?.value;
      return m !== null && m !== undefined ? Number(m) : null;
    }
  }
}

/** 统一渲染自选表可排序/动态裁剪的数据单元格。 */
export function renderWatchlistCell(
  col: WatchlistColumnDef,
  row: WatchlistRow,
  sparkline: number[],
) {
  const { asset, quote, metrics } = row;
  const pctNum = Number(quote.change_pct);

  if (col.id === "sparkline") {
    return (
      <td key={col.id} className="px-2 py-2 text-center">
        <Link
          href={`/asset/${encodeURIComponent(asset.asset_id)}`}
          className="mx-auto block w-16 sm:w-20"
          title={`查看 ${asset.name} 详细行情与分时`}
        >
          <MiniSparkline
            values={sparkline}
            prevClose={Number(quote.prev_close)}
            isPositive={pctNum >= 0}
            className="h-7 w-full overflow-visible"
          />
        </Link>
      </td>
    );
  }

  if (col.id === "close") {
    return (
      <td
        key={col.id}
        className="num-tabular px-2.5 py-2 text-right font-semibold whitespace-nowrap"
      >
        {formatAssetPrice(quote.close, asset.asset_type)}
      </td>
    );
  }

  if (col.id === "change_pct") {
    return (
      <td key={col.id} className="num-tabular px-2.5 py-2 text-right whitespace-nowrap">
        <span
          className={cn(
            "inline-block rounded-full px-2 py-0.5 text-xs font-medium",
            getDeltaBadgeClass(quote.change_pct),
          )}
        >
          {formatSignedPct(quote.change_pct)}
        </span>
      </td>
    );
  }

  if (col.id === "amount") {
    return (
      <td
        key={col.id}
        className="num-tabular px-2.5 py-2 text-right whitespace-nowrap text-[var(--text-secondary)]"
      >
        {formatCompactAmount(quote.amount)}
      </td>
    );
  }

  if (col.id === "pe_ttm") {
    return (
      <td
        key={col.id}
        className="num-tabular px-2.5 py-2 text-right whitespace-nowrap text-[var(--text-secondary)]"
      >
        {quote.pe_ttm ? `${formatDecimal(quote.pe_ttm, 1)}x` : "--"}
      </td>
    );
  }

  const item = metrics[col.id];
  const valStr = item?.value ?? null;

  if (col.category === "VALUATION") {
    const zoneMeta = getValuationZoneMeta(item?.zone);
    return (
      <td key={col.id} className="num-tabular px-2.5 py-2 text-right whitespace-nowrap">
        {valStr !== null ? (
          <div className="inline-flex items-center justify-end gap-1.5">
            <span>{formatPercentile(valStr, 1)}</span>
            {zoneMeta ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                  zoneMeta.badgeClass,
                )}
              >
                {zoneMeta.label}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">--</span>
        )}
      </td>
    );
  }

  if (col.id === "pos_52w") {
    const pct = valStr !== null ? Math.max(0, Math.min(1, Number(valStr))) : null;
    return (
      <td key={col.id} className="num-tabular px-2.5 py-2 text-right whitespace-nowrap">
        {pct !== null ? (
          <div className="inline-flex items-center justify-end gap-1.5">
            <div className="h-1.5 w-10 overflow-hidden rounded-full bg-[var(--surface-muted)]">
              <div
                style={{ width: `${pct * 100}%` }}
                className="h-full rounded-full bg-[var(--accent)]"
              />
            </div>
            <span className="text-xs text-[var(--text-secondary)]">
              {formatPercentile(valStr, 0)}
            </span>
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">--</span>
        )}
      </td>
    );
  }

  if (col.id === "buy_gap_pct") {
    const gapNum = valStr !== null ? Number(valStr) : null;
    const inHitZone = gapNum !== null && gapNum <= 0;
    return (
      <td key={col.id} className="num-tabular px-2.5 py-2 text-right whitespace-nowrap">
        {gapNum !== null ? (
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              inHitZone
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "text-[var(--text-secondary)]",
            )}
          >
            {formatSignedPct(gapNum)}
          </span>
        ) : (
          <span className="text-[var(--text-muted)]">--</span>
        )}
      </td>
    );
  }

  return (
    <td
      key={col.id}
      className={cn(
        "num-tabular px-2.5 py-2 text-right font-medium whitespace-nowrap",
        col.category === "RETURN" ? getDeltaTextClass(valStr) : "text-[var(--text-secondary)]",
      )}
    >
      {formatSignedPct(valStr)}
    </td>
  );
}
