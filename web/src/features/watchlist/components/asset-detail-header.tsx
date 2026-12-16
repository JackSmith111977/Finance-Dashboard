"use client";

import {
  ArrowLeft,
  ArrowLeftRight,
  BookmarkCheck,
  Check,
  FolderPlus,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

import {
  formatAssetPrice,
  formatSignedPct,
  getAssetTypeLabel,
  getDeltaBadgeClass,
  getDeltaTextClass,
} from "../format";
import type {
  AssetSummary,
  DailyQuoteSnapshot,
  EtfProfile,
  RealtimeSnapshot,
  ValuationZone,
  WatchlistGroup,
} from "../mock-data";
import { AssetHeaderMetrics } from "./asset-detail/asset-header-metrics";

export type DetailTab = "market" | "financials" | "operations" | "notes";

export function getReportTemplateLabel(tpl: string): string {
  switch (tpl) {
    case "GENERAL":
      return "一般工商企业模板";
    case "BANK":
      return "商业银行模板";
    case "INSURANCE":
      return "保险机构模板";
    case "SECURITIES":
      return "证券公司模板";
    default:
      return "无财报模板";
  }
}

interface AssetDetailHeaderProps {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot;
  realtimeSnapshot?: RealtimeSnapshot | null;
  etfProfile?: EtfProfile | null;
  peZone?: ValuationZone | null;
  groups: WatchlistGroup[];
  memberGroupIds: number[];
  tradeCount: number;
  tabOptions: SegmentedOption<DetailTab>[];
  resolvedTab: DetailTab;
  isRefreshing?: boolean;
  onChangeTab: (tab: DetailTab) => void;
  onSaveGroups: (targetGroupIds: number[]) => void;
  onRefresh?: () => void;
  onOpenMetaDrawer: () => void;
  onOpenAddTrade: () => void;
}

/**
 * 标的详情页顶部固定身份抬头、分组操作、记一笔买卖入口与实时行情快览。
 */
export function AssetDetailHeader({
  asset,
  quote,
  realtimeSnapshot,
  etfProfile,
  peZone,
  groups,
  memberGroupIds,
  tradeCount,
  tabOptions,
  resolvedTab,
  isRefreshing = false,
  onChangeTab,
  onSaveGroups,
  onRefresh,
  onOpenMetaDrawer,
  onOpenAddTrade,
}: AssetDetailHeaderProps) {
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [draftGroupIds, setDraftGroupIds] = useState<number[]>([]);

  const isStock = asset.asset_type === "STOCK";
  const isIndex = asset.asset_type === "INDEX";
  const priceChange = Number(quote.close) - Number(quote.prev_close);

  return (
    <section className="surface-card p-5">
      {/* 第一行：左侧身份信息 + 右侧操作按钮 */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <Link
            href="/watchlist"
            className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回自选观测</span>
          </Link>

          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-2xl font-medium tracking-tight">{asset.name}</h1>
            <span className="font-mono-code rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
              {asset.exchange}:{asset.symbol}
            </span>
            <span className="rounded-full border border-[var(--hairline)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
              {getAssetTypeLabel(asset.asset_type)}
            </span>
            {asset.industry_name ? (
              <span className="rounded-full border border-[var(--hairline)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {asset.industry_name}
              </span>
            ) : null}
            {isStock ? (
              <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                {getReportTemplateLabel(asset.report_template)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="relative flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              if (groupMenuOpen) {
                setGroupMenuOpen(false);
              } else {
                setDraftGroupIds(memberGroupIds);
                setGroupMenuOpen(true);
              }
            }}
            style={{ borderRadius: "var(--radius-control)" }}
            className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-[var(--shadow-s)]"
          >
            {memberGroupIds.length > 0 ? (
              <>
                <BookmarkCheck className="h-3.5 w-3.5" />
                <span>已加入 {memberGroupIds.length} 个分组</span>
              </>
            ) : (
              <>
                <FolderPlus className="h-3.5 w-3.5" />
                <span>加入自选分组</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenMetaDrawer}
            style={{ borderRadius: "var(--radius-control)" }}
            className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface-muted)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>观测锚点与提醒设定</span>
          </button>

          {!isIndex ? (
            <button
              type="button"
              onClick={onOpenAddTrade}
              style={{ borderRadius: "var(--radius-control)" }}
              className="inline-flex items-center gap-1.5 border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>记一笔买卖{tradeCount > 0 ? ` (${tradeCount})` : ""}</span>
            </button>
          ) : null}

          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="强制穿透缓存刷新当前标的全部行情与图表"
              style={{ borderRadius: "var(--radius-control)" }}
              className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-60"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
              <span>刷新</span>
            </button>
          ) : null}

          {groupMenuOpen ? (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setGroupMenuOpen(false)}
                aria-hidden="true"
              />
              <div
                style={{ boxShadow: "var(--shadow-floating)" }}
                className="absolute top-10 right-0 z-30 w-64 rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-3"
              >
                <div className="mb-2 flex items-center justify-between px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>{memberGroupIds.length === 0 ? "先选择要加入的分组" : "选择所属分组"}</span>
                  <button
                    type="button"
                    onClick={() => setGroupMenuOpen(false)}
                    className="font-normal text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    取消
                  </button>
                </div>
                <div className="max-h-56 space-y-1 overflow-y-auto">
                  {groups.map((g) => {
                    const checked = draftGroupIds.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() =>
                          setDraftGroupIds((prev) =>
                            prev.includes(g.id)
                              ? prev.filter((id) => id !== g.id)
                              : [...prev, g.id],
                          )
                        }
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--surface-muted)]"
                      >
                        <span>{g.name}</span>
                        {checked ? (
                          <Check className="h-3.5 w-3.5 text-[var(--text-primary)]" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--hairline)] pt-2">
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {memberGroupIds.length === 0 && draftGroupIds.length === 0
                      ? "请至少勾选 1 个分组"
                      : `已选 ${draftGroupIds.length} 个分组`}
                  </span>
                  <button
                    type="button"
                    disabled={memberGroupIds.length === 0 && draftGroupIds.length === 0}
                    onClick={() => {
                      onSaveGroups(draftGroupIds);
                      setGroupMenuOpen(false);
                    }}
                    className="rounded-lg bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-[var(--accent-foreground)] transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {memberGroupIds.length === 0 ? "确认加入" : "保存分组"}
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>

      {/* 第二行：左侧大号现价 + 右侧紧凑行情指标矩阵 */}
      <div className="mt-4 flex flex-col gap-4 border-t border-[var(--hairline)] pt-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0 space-y-1.5">
          <div className="flex items-baseline gap-3">
            <span
              className={cn(
                "num-tabular text-[32px] leading-none font-medium tracking-tight",
                getDeltaTextClass(quote.change_pct),
              )}
            >
              {formatAssetPrice(quote.close, asset.asset_type)}
            </span>
            <div className="num-tabular flex items-center gap-1.5 text-sm font-medium">
              <span className={getDeltaTextClass(priceChange)}>
                {priceChange > 0 ? "+" : ""}
                {formatAssetPrice(priceChange, asset.asset_type)}
              </span>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                  getDeltaBadgeClass(quote.change_pct),
                )}
              >
                {formatSignedPct(quote.change_pct)}
              </span>
            </div>
          </div>

          <div className="text-[11px] text-[var(--text-muted)]">
            已收盘 · 交易日 {quote.trade_date}（单位：{asset.currency}）
          </div>
        </div>

        <AssetHeaderMetrics
          asset={asset}
          quote={quote}
          realtimeSnapshot={realtimeSnapshot}
          etfProfile={etfProfile}
          peZone={peZone}
        />
      </div>

      {/* 第三行：底部子视图切换 Tab */}
      <div className="mt-4 border-t border-[var(--hairline)] pt-3.5">
        <SegmentedControl options={tabOptions} value={resolvedTab} onChange={onChangeTab} />
      </div>
    </section>
  );
}
