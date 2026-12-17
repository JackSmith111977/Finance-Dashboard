"use client";

import Link from "next/link";

import { InlineSpinner } from "@/components/ui/loading-feedback";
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

export interface WatchlistCellRenderOptions {
  hasQuote?: boolean;
  isSparklineLoading?: boolean;
  sparklineTotalSlots?: number;
}

/** 统一渲染自选表可排序/动态裁剪的数据单元格。 */
export function renderWatchlistCell(
  col: WatchlistColumnDef,
  row: WatchlistRow,
  sparkline: number[],
  options?: WatchlistCellRenderOptions,
) {
  const { asset, quote, metrics } = row;
  const pctNum = Number(quote.change_pct);
  const hasQuote = options?.hasQuote ?? true;
  const isSparklineLoading = options?.isSparklineLoading ?? false;

  if (col.id === "sparkline") {
    return (
      <td key={col.id} className="px-2 py-2 text-center">
        <Link
          href={`/asset/${encodeURIComponent(asset.asset_id)}`}
          className="mx-auto flex h-7 w-16 items-center justify-center sm:w-20"
          title={`查看 ${asset.name} 详细行情与分时`}
        >
          {isSparklineLoading && sparkline.length < 2 ? (
            <InlineSpinner className="h-3.5 w-3.5" label={`加载 ${asset.name} 分时`} />
          ) : sparkline.length >= 2 ? (
            <MiniSparkline
              values={sparkline}
              prevClose={Number(quote.prev_close)}
              isPositive={pctNum >= 0}
              totalSlots={options?.sparklineTotalSlots}
              className="h-7 w-full overflow-visible"
            />
          ) : (
            <svg viewBox="0 0 132 38" className="h-7 w-full" aria-hidden="true">
              <line
                x1="0"
                y1="19"
                x2="132"
                y2="19"
                stroke="var(--tick)"
                strokeWidth="1.2"
                strokeDasharray="3 4"
              />
            </svg>
          )}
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
        {hasQuote ? (
          formatAssetPrice(quote.close, asset.asset_type)
        ) : (
          <InlineSpinner className="ml-auto h-3 w-3" label="加载最新价" />
        )}
      </td>
    );
  }

  if (col.id === "change_pct") {
    return (
      <td key={col.id} className="num-tabular px-2.5 py-2 text-right whitespace-nowrap">
        {hasQuote ? (
          <span
            className={cn(
              "inline-block rounded-full px-2 py-0.5 text-xs font-medium",
              getDeltaBadgeClass(quote.change_pct),
            )}
          >
            {formatSignedPct(quote.change_pct)}
          </span>
        ) : (
          <InlineSpinner className="ml-auto h-3 w-3" label="加载涨跌幅" />
        )}
      </td>
    );
  }

  if (col.id === "amount") {
    return (
      <td
        key={col.id}
        className="num-tabular px-2.5 py-2 text-right whitespace-nowrap text-[var(--text-secondary)]"
      >
        {hasQuote ? (
          formatCompactAmount(quote.amount)
        ) : (
          <InlineSpinner className="ml-auto h-3 w-3" label="加载成交额" />
        )}
      </td>
    );
  }

  if (col.id === "pe_ttm") {
    return (
      <td
        key={col.id}
        className="num-tabular px-2.5 py-2 text-right whitespace-nowrap text-[var(--text-secondary)]"
      >
        {!hasQuote ? (
          <InlineSpinner className="ml-auto h-3 w-3" label="加载 PE" />
        ) : quote.pe_ttm ? (
          `${formatDecimal(quote.pe_ttm, 1)}x`
        ) : (
          "--"
        )}
      </td>
    );
  }

  const item = metrics[col.id];
  const valStr = item?.value ?? null;

  if (!hasQuote && valStr === null) {
    return (
      <td key={col.id} className="px-2.5 py-2 text-right whitespace-nowrap">
        <InlineSpinner className="ml-auto h-3 w-3" label={`加载 ${col.label}`} />
      </td>
    );
  }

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

  if (col.id === "amplitude_1d") {
    return (
      <td
        key={col.id}
        className="num-tabular px-2.5 py-2 text-right whitespace-nowrap text-[var(--text-secondary)]"
      >
        {valStr !== null ? formatPercentile(valStr, 2) : "--"}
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
