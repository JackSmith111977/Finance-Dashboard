"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BellRing, NotebookPen } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useFloatingContextStore } from "@/components/layout/floating-context-store";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import {
  LoadingSpinnerRing,
  ShimmerBlock,
  SyncStatusPill,
  TopLoadingBar,
} from "@/components/ui/loading-feedback";
import type { SegmentedOption } from "@/components/ui/segmented-control";
import { ApiError } from "@/lib/api/client";
import { WATCHLIST_METRIC_TO_GLOSSARY } from "@/lib/glossary";
import { cn } from "@/lib/utils";

import {
  adaptDetailResponse,
  adaptKlineBars,
  adaptKlineToValuationPoints,
  adaptTradeRecord,
  adaptWatchlistGroup,
  serializeAlertRulesForApi,
} from "../api/adapters";
import {
  useAssetDetailQuery,
  useAssetKlineQuery,
  useAssetTradesQuery,
  useBackendAvailability,
  useCreateTradeMutation,
  useDeleteTradeMutation,
  useSetAssetGroupsMutation,
  useUpdateAssetMetaMutation,
  useUpdateTradeMutation,
  useWatchlistsQuery,
} from "../api/hooks";
import { DETAIL_INTRADAY_POLL_MS, useCnMarketTradingSession } from "../api/use-trading-session";
import { formatAssetPrice, formatPercentile, formatSignedPct, getDeltaTextClass } from "../format";
import {
  buildWatchlistRow,
  DEMO_METRIC_CATALOG,
  findAssetSeed,
  generateDemoDailyBars,
  type PriceLevelItem,
  type TradeRecord,
  type UserAssetMeta,
} from "../mock-data";
import { type TradeRecordInput, useWatchlistDemoStore } from "../use-watchlist-demo-store";
import { FinancialsTabWorkspace } from "../../financials/components/financials-tab-workspace";
import { OperationsTabWorkspace } from "../../operations/components/operations-tab-workspace";
import { AssetConstituentsCard } from "./asset-detail/asset-constituents-card";
import { AssetWatchlistSwitcher } from "./asset-detail/asset-watchlist-switcher";
import { AssetDetailHeader, type DetailTab } from "./asset-detail-header";
import { AssetMetaDrawer } from "./asset-meta-drawer";
import { DraggableTagStrip } from "./asset-tag-strip";
import { InteractiveMarketChart } from "./interactive-market-chart";
import { AssetTradeRecordsCard } from "./trades/asset-trade-records-card";
import { TradeRecordModal } from "./trades/trade-record-modal";
import { ValuationBandChart } from "./valuation-band-chart";

interface TradeModalState {
  open: boolean;
  editing: TradeRecord | null;
  presetDate?: string | null;
  presetPrice?: string | null;
}

interface AssetDetailWorkspaceProps {
  assetId: string;
}

/**
 * 标的详细页工作台（自动支持后端实时联调与离线演示回退，涵盖复权 K 线、分时、估值分位与三层买卖校验）。
 */
export function AssetDetailWorkspace({ assetId }: AssetDetailWorkspaceProps) {
  const {
    groups: demoGroups,
    userAssetMeta,
    tradeRecords: demoTradeRecords,
    setAssetGroups: setDemoAssetGroups,
    updateAssetMeta: updateDemoAssetMeta,
    addTradeRecord: addDemoTradeRecord,
    updateTradeRecord: updateDemoTradeRecord,
    deleteTradeRecord: deleteDemoTradeRecord,
  } = useWatchlistDemoStore();

  const queryClient = useQueryClient();
  const { isLiveApi } = useBackendAvailability();
  const isTradingSession = useCnMarketTradingSession();
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const pollInterval =
    isLiveApi && autoRefreshEnabled && isTradingSession ? DETAIL_INTRADAY_POLL_MS : false;

  const detailQuery = useAssetDetailQuery(assetId, "5Y", isLiveApi, {
    refetchInterval: pollInterval,
  });
  const liveGroupsQuery = useWatchlistsQuery(isLiveApi);

  const setAssetGroupsMutation = useSetAssetGroupsMutation();
  const updateAssetMetaMutation = useUpdateAssetMetaMutation();
  const createTradeMutation = useCreateTradeMutation(assetId);
  const updateTradeMutation = useUpdateTradeMutation(assetId);
  const deleteTradeMutation = useDeleteTradeMutation(assetId);

  const [activeTab, setActiveTab] = useState<DetailTab>("market");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [headerAnchorEl, setHeaderAnchorEl] = useState<HTMLDivElement | null>(null);
  const [tradeModal, setTradeModal] = useState<TradeModalState>({
    open: false,
    editing: null,
  });

  const setFloatingAsset = useFloatingContextStore((s) => s.setAsset);
  const setFloatingVisible = useFloatingContextStore((s) => s.setVisible);
  const clearFloatingContext = useFloatingContextStore((s) => s.clear);

  const demoSeed = findAssetSeed(assetId);
  const liveDetail = useMemo(
    () => (isLiveApi && detailQuery.data ? adaptDetailResponse(detailQuery.data) : null),
    [detailQuery.data, isLiveApi],
  );

  const guessedEtf = /^(51|56|58|159)\d{3}\./.test(assetId);
  const isEtfAsset = liveDetail
    ? liveDetail.asset.asset_type === "ETF"
    : demoSeed?.asset.asset_type === "ETF" || guessedEtf;
  const isIndexAsset = liveDetail
    ? liveDetail.asset.asset_type === "INDEX"
    : demoSeed?.asset.asset_type === "INDEX";

  const liveTradesQuery = useAssetTradesQuery(assetId, isLiveApi && !isIndexAsset);
  const liveValuationKlineQuery = useAssetKlineQuery(
    assetId,
    {
      period: "1D",
      adjust: "none",
      include_valuation: !isEtfAsset,
      include_intraday: true,
    },
    isLiveApi,
  );

  const demoUnadjustedBars = useMemo(
    () => (demoSeed && !isLiveApi ? generateDemoDailyBars(demoSeed, "none") : []),
    [demoSeed, isLiveApi],
  );

  const unadjustedDailyBars = useMemo(() => {
    if (isLiveApi && liveValuationKlineQuery.data) {
      return adaptKlineBars(liveValuationKlineQuery.data);
    }
    return demoUnadjustedBars;
  }, [demoUnadjustedBars, isLiveApi, liveValuationKlineQuery.data]);

  const liveValuationPoints = useMemo(() => {
    if (!isLiveApi || isEtfAsset || !liveValuationKlineQuery.data) return null;
    return adaptKlineToValuationPoints(liveValuationKlineQuery.data);
  }, [isEtfAsset, isLiveApi, liveValuationKlineQuery.data]);

  const floatingAssetMeta = liveDetail?.asset ?? (!isLiveApi ? demoSeed?.asset : null) ?? null;
  const floatingQuoteMeta = liveDetail?.quote ?? (!isLiveApi ? demoSeed?.quote : null) ?? null;

  useEffect(() => {
    if (!floatingAssetMeta || !floatingQuoteMeta) {
      setFloatingAsset(null);
      return;
    }
    setFloatingAsset({
      assetId: floatingAssetMeta.asset_id,
      symbol: floatingAssetMeta.symbol,
      name: floatingAssetMeta.name,
      priceText: formatAssetPrice(floatingQuoteMeta.close, floatingAssetMeta.asset_type),
      changePctText: formatSignedPct(floatingQuoteMeta.change_pct),
      changePctNum:
        floatingQuoteMeta.change_pct !== null && floatingQuoteMeta.change_pct !== undefined
          ? Number(floatingQuoteMeta.change_pct)
          : null,
    });
  }, [floatingAssetMeta, floatingQuoteMeta, setFloatingAsset]);

  useEffect(() => {
    return () => {
      clearFloatingContext();
    };
  }, [clearFloatingContext]);

  useEffect(() => {
    if (!headerAnchorEl) {
      setFloatingVisible(false);
      return;
    }
    const scrollRoot = document.querySelector<HTMLElement>('[data-app-scroll-container="true"]');
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setFloatingVisible(!entry.isIntersecting);
      },
      {
        root: scrollRoot ?? null,
        rootMargin: "-64px 0px 0px 0px",
        threshold: 0,
      },
    );
    observer.observe(headerAnchorEl);
    return () => {
      observer.disconnect();
      setFloatingVisible(false);
    };
  }, [headerAnchorEl, setFloatingVisible]);

  if (isLiveApi && detailQuery.isLoading) {
    return (
      <div className="space-y-4">
        {/* 头部 1:1 骨架 */}
        <section className="surface-card relative space-y-4 p-5">
          <TopLoadingBar active />
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <ShimmerBlock className="h-6 w-28" />
                <ShimmerBlock className="h-4 w-16 rounded-full" />
              </div>
              <ShimmerBlock className="h-3.5 w-44" />
            </div>
            <div className="flex items-center gap-2">
              <ShimmerBlock className="h-8 w-20 rounded-full" />
              <ShimmerBlock className="h-8 w-20 rounded-full" />
            </div>
          </div>
          <div className="flex flex-wrap items-baseline gap-4 border-t border-[var(--hairline)] pt-4">
            <ShimmerBlock className="h-8 w-28" />
            <ShimmerBlock className="h-5 w-16 rounded-full" />
            <ShimmerBlock className="h-4 w-36" />
          </div>
        </section>

        {/* 主图 1:1 骨架 + 加载圆圈 */}
        <section className="surface-card relative p-5">
          <TopLoadingBar active />
          <div className="flex items-center justify-between gap-3">
            <ShimmerBlock className="h-8 w-64 rounded-full" />
            <ShimmerBlock className="h-8 w-36 rounded-full" />
          </div>
          <ShimmerBlock className="mt-3 h-5 w-80" />
          <div className="mt-3 flex aspect-[900/380] w-full items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20">
            <LoadingSpinnerRing label="正在加载 K 线数据..." />
          </div>
        </section>

        {/* 底部双栏估值/指标 1:1 骨架 */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="surface-card relative p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <ShimmerBlock className="h-5 w-32" />
              <ShimmerBlock className="h-7 w-40 rounded-full" />
            </div>
            <div className="mt-4 flex aspect-[540/210] w-full items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)]/20">
              <LoadingSpinnerRing label="正在加载历史估值分位..." />
            </div>
          </div>
          <div className="surface-card p-5 lg:col-span-5">
            <ShimmerBlock className="h-5 w-32" />
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {Array.from({ length: 8 }).map((_, idx) => (
                <ShimmerBlock key={idx} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if ((isLiveApi && !liveDetail) || (!isLiveApi && !demoSeed)) {
    return (
      <div className="surface-card space-y-4 p-8 text-center">
        <h1 className="text-lg font-semibold">未找到标的：{assetId}</h1>
        <p className="text-xs text-[var(--text-muted)]">
          {isLiveApi && detailQuery.error instanceof ApiError
            ? detailQuery.error.formatWithTrace()
            : "请确认标的代码或使用左上角全局搜索查找支持标的。"}
        </p>
        <div>
          <Link
            href="/watchlist"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-4 py-1.5 text-xs font-medium hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回自选观测
          </Link>
        </div>
      </div>
    );
  }

  const demoRow = demoSeed ? buildWatchlistRow(demoSeed, userAssetMeta[assetId]) : null;
  const resolved = liveDetail ?? {
    asset: demoRow!.asset,
    quote: demoRow!.quote,
    meta: demoRow!.meta,
    metrics: demoRow!.metrics,
    triggered_alerts: demoRow!.triggered_alerts,
    watchlist_ids: demoGroups.filter((g) => g.asset_ids.includes(assetId)).map((g) => g.id),
    freshness: null,
    realtime_snapshot: null,
    etf_profile: null,
  };

  const { asset, quote, meta, metrics, triggered_alerts, watchlist_ids: memberGroupIds } = resolved;
  const groups =
    isLiveApi && liveGroupsQuery.data
      ? (liveGroupsQuery.data.items ?? []).map((g) => adaptWatchlistGroup(g))
      : demoGroups;

  const assetTrades =
    isLiveApi && liveTradesQuery.data
      ? (liveTradesQuery.data.items ?? []).map(adaptTradeRecord)
      : (demoTradeRecords[assetId] ?? []);

  const chartSeed = demoSeed ?? { asset, quote, baseMetrics: metrics };

  const isStock = asset.asset_type === "STOCK";
  const isEtf = asset.asset_type === "ETF";
  const isIndex = asset.asset_type === "INDEX";

  const tabOptions: SegmentedOption<DetailTab>[] = [
    { value: "market", label: "行情与估值" },
    ...(isStock ? [{ value: "financials" as const, label: "财报分析", badge: "Slice 2" }] : []),
    { value: "operations", label: isEtf ? "分红与跟踪" : "经营与分红", badge: "Slice 2" },
    { value: "notes", label: "研究与复盘", badge: "Slice 3" },
  ];
  const resolvedTab: DetailTab = activeTab === "financials" && !isStock ? "market" : activeTab;

  const perfMetricIds = [
    "ret_5d",
    "ret_20d",
    "ret_60d",
    "ret_ytd",
    "ret_1y",
    "pos_52w",
    "mdd_1y",
    "ma20_bias",
  ];
  const perfItems = perfMetricIds
    .map((id) => {
      const def = DEMO_METRIC_CATALOG.find((m) => m.id === id);
      if (!def) return null;
      return { def, item: metrics[id] };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const openNewTradeModal = (presetDate?: string | null, presetPrice?: string | null) => {
    setTradeModal({
      open: true,
      editing: null,
      presetDate: presetDate ?? null,
      presetPrice: presetPrice ?? null,
    });
  };

  const handleQuickAddFromChart = (presetDate: string, presetPrice: string) => {
    const unadjBar = unadjustedDailyBars.find((bar) => bar.trade_date === presetDate);
    const resolvedPrice = unadjBar ? unadjBar.close.toFixed(isEtf ? 3 : 2) : presetPrice;
    openNewTradeModal(presetDate, resolvedPrice);
  };

  const handleSaveGroups = async (targetGroupIds: number[]) => {
    setActionError(null);
    if (!isLiveApi) {
      setDemoAssetGroups(assetId, targetGroupIds);
      return;
    }
    try {
      await setAssetGroupsMutation.mutateAsync({
        assetId,
        currentGroupIds: memberGroupIds,
        targetGroupIds,
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.formatWithTrace() : "更新所属分组失败");
    }
  };

  const handleSaveMeta = async (_id: string, nextMeta: UserAssetMeta) => {
    setActionError(null);
    if (!isLiveApi) {
      updateDemoAssetMeta(assetId, nextMeta);
      return;
    }
    try {
      await updateAssetMetaMutation.mutateAsync({
        assetId,
        body: {
          tags: nextMeta.tags,
          note: nextMeta.note,
          target_buy_price: nextMeta.target_buy_price || null,
          target_sell_price: nextMeta.target_sell_price || null,
          alert_rules: serializeAlertRulesForApi(nextMeta.alert_rules),
        },
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.formatWithTrace() : "保存观测设定失败");
    }
  };

  const handleSavePriceLevels = async (nextLevels: PriceLevelItem[]) => {
    setActionError(null);
    if (!isLiveApi) {
      updateDemoAssetMeta(assetId, { ...meta, price_levels: nextLevels });
      return;
    }
    try {
      await updateAssetMetaMutation.mutateAsync({
        assetId,
        body: {
          price_levels: nextLevels.map((lvl) => ({
            id: lvl.id,
            price: lvl.price,
            label: lvl.label,
            kind: lvl.kind,
            color: lvl.color,
          })),
        },
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.formatWithTrace() : "保存水平参考线失败");
    }
  };

  const handleSaveTrade = async (
    input: TradeRecordInput,
    editingId?: string,
    confirmOutOfRange?: boolean,
  ) => {
    if (!isLiveApi) {
      if (editingId) updateDemoTradeRecord(assetId, editingId, input);
      else addDemoTradeRecord(assetId, input);
      return;
    }
    if (editingId) {
      await updateTradeMutation.mutateAsync({
        tradeId: Number(editingId),
        body: {
          side: input.side,
          trade_date: input.trade_date,
          price: input.price,
          quantity: input.quantity,
          fee: input.fee,
          note: input.note,
          confirm_out_of_range: Boolean(confirmOutOfRange),
        },
      });
    } else {
      await createTradeMutation.mutateAsync({
        side: input.side,
        trade_date: input.trade_date,
        price: input.price,
        quantity: input.quantity,
        fee: input.fee,
        note: input.note,
        confirm_out_of_range: Boolean(confirmOutOfRange),
      });
    }
  };

  const handleDeleteTrade = async (tradeId: string) => {
    setActionError(null);
    if (!isLiveApi) {
      deleteDemoTradeRecord(assetId, tradeId);
      return;
    }
    try {
      await deleteTradeMutation.mutateAsync(Number(tradeId));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.formatWithTrace() : "删除买卖记录失败");
    }
  };

  const renderMarketSection = (
    <div className="space-y-4">
      <InteractiveMarketChart
        key={assetId}
        seed={chartSeed}
        realtimeSnapshot={resolved.realtime_snapshot}
        targetBuyPrice={meta.target_buy_price}
        targetSellPrice={meta.target_sell_price}
        priceLevels={meta.price_levels ?? []}
        trades={assetTrades}
        pollInterval={pollInterval}
        isParentSyncing={
          resolved.freshness?.sync_status === "SYNCING" || (isLiveApi && detailQuery.isLoading)
        }
        onUpdatePriceLevels={(nextLevels) => {
          void handleSavePriceLevels(nextLevels);
        }}
        onQuickAddTrade={handleQuickAddFromChart}
        onEditTrade={(record) => setTradeModal({ open: true, editing: record })}
        onDeleteTrade={(tradeId) => {
          void handleDeleteTrade(tradeId);
        }}
      />

      {!isIndex ? (
        <AssetTradeRecordsCard
          assetType={asset.asset_type}
          records={assetTrades}
          onAdd={() => openNewTradeModal()}
          onEdit={(record) => setTradeModal({ open: true, editing: record })}
          onDelete={(tradeId) => {
            void handleDeleteTrade(tradeId);
          }}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className={cn("lg:col-span-7", isEtf && "lg:relative")}>
          {!isEtf ? (
            <ValuationBandChart
              key={assetId}
              seed={chartSeed}
              latestQuote={quote}
              externalPoints={liveValuationPoints}
              isLiveApi={isLiveApi}
              isLoading={isLiveApi && liveValuationKlineQuery.isLoading}
              isFetching={isLiveApi && liveValuationKlineQuery.isFetching}
              isSyncing={
                isLiveApi &&
                (resolved.freshness?.sync_status === "SYNCING" ||
                  liveValuationKlineQuery.data?.freshness?.sync_status === "SYNCING")
              }
            />
          ) : (
            <div className="h-[480px] lg:absolute lg:inset-0 lg:h-auto">
              <AssetConstituentsCard
                assetId={assetId}
                assetType={asset.asset_type}
                isLiveApi={isLiveApi}
                className="h-full"
              />
            </div>
          )}
        </div>

        <div className="surface-card flex flex-col justify-between p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">区间表现与观测锚点</h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
              >
                编辑设定
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
              {perfItems.map(({ def, item }) => {
                const val = item?.value ?? null;
                const glossaryKey = WATCHLIST_METRIC_TO_GLOSSARY[def.id];
                const formatted =
                  def.id === "pos_52w" ? formatPercentile(val, 1) : formatSignedPct(val);
                return (
                  <div
                    key={def.id}
                    className="rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)]/70 px-3 py-2"
                  >
                    <div className="flex items-center text-[11px] text-[var(--text-muted)]">
                      <span>{def.name}</span>
                      {glossaryKey ? <GlossaryTip termKey={glossaryKey} size="xs" /> : null}
                    </div>
                    <div
                      className={cn(
                        "num-tabular mt-0.5 text-sm font-semibold",
                        def.id === "pos_52w"
                          ? "text-[var(--text-primary)]"
                          : getDeltaTextClass(val),
                      )}
                    >
                      {formatted}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 space-y-2.5 border-t border-[var(--hairline)] pt-3.5 text-xs">
              <div className="flex flex-col gap-2">
                <div className="min-w-0">
                  {meta.tags.length > 0 ? (
                    <DraggableTagStrip tags={meta.tags} className="max-w-full" />
                  ) : (
                    <span className="text-[var(--text-muted)]">暂无标签</span>
                  )}
                </div>

                <div className="num-tabular flex items-center gap-3 text-[11px]">
                  <span>
                    买价锚：
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {meta.target_buy_price
                        ? formatAssetPrice(meta.target_buy_price, asset.asset_type)
                        : "--"}
                    </strong>
                  </span>
                  <span>
                    卖价锚：
                    <strong className="text-amber-600 dark:text-amber-400">
                      {meta.target_sell_price
                        ? formatAssetPrice(meta.target_sell_price, asset.asset_type)
                        : "--"}
                    </strong>
                  </span>
                </div>
              </div>

              <p className="rounded-lg border border-dashed border-[var(--hairline)] px-3 py-2 text-[var(--text-secondary)]">
                {meta.note ?? "暂未填写关注备忘（点击右上角“观测设定”即可跨分组保存）。"}
              </p>

              {triggered_alerts.length > 0 ? (
                <div className="space-y-1">
                  {triggered_alerts.map((alert, idx) => (
                    <div
                      key={`${alert.metric}_${idx}`}
                      className="flex items-center justify-between rounded-lg bg-amber-500/12 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300"
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <BellRing className="h-3 w-3" />
                        {alert.label}
                      </span>
                      <span className="num-tabular">
                        现值 {alert.actual} / 阈值 {alert.threshold}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {isIndex ? (
        <AssetConstituentsCard
          assetId={assetId}
          assetType={asset.asset_type}
          isLiveApi={isLiveApi}
          className="h-[480px]"
        />
      ) : null}
    </div>
  );

  const renderPlaceholderCard = (
    title: string,
    sliceBadge: string,
    desc: string,
    icon: React.ReactNode,
  ) => (
    <div className="surface-card flex items-start gap-3 p-5">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] text-[var(--text-secondary)]">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">{title}</h3>
          <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
            {sliceBadge}
          </span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">{desc}</p>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {resolved.freshness?.sync_status === "SYNCING" ? (
        <div className="relative flex flex-wrap items-center justify-between gap-2 overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--surface-muted)] px-4 py-2 text-xs text-[var(--text-secondary)]">
          <TopLoadingBar active />
          <div className="flex items-center gap-2">
            <SyncStatusPill label="后台补齐中" />
            <span>该标的历史日线正在后台同步，系统将在数秒后自动刷新完整数据。</span>
          </div>
        </div>
      ) : resolved.freshness?.sync_status === "DEFERRED" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
          <span>
            该标的近期日线拉取触发退避冷却（剩余约 {resolved.freshness.retry_after_sec ?? 60}{" "}
            秒），已暂停自动轮询以免阻塞页面。
          </span>
          <Link href="/data-ops" className="font-medium underline hover:opacity-80">
            前往数据中心运维 →
          </Link>
        </div>
      ) : null}

      {actionError ? (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/12 px-4 py-2 text-xs font-medium text-rose-600 dark:text-rose-400">
          {actionError}
        </div>
      ) : null}

      <div ref={setHeaderAnchorEl}>
        <AssetDetailHeader
          asset={asset}
          quote={quote}
          realtimeSnapshot={resolved.realtime_snapshot}
          etfProfile={resolved.etf_profile}
          peZone={metrics.pe_ttm_pct_5y?.zone}
          groups={groups}
          memberGroupIds={memberGroupIds}
          tradeCount={assetTrades.length}
          tabOptions={tabOptions}
          resolvedTab={resolvedTab}
          isRefreshing={
            isLiveApi &&
            (detailQuery.isFetching ||
              liveValuationKlineQuery.isFetching ||
              liveTradesQuery.isFetching)
          }
          isLiveApi={isLiveApi}
          isTradingSession={isTradingSession}
          autoRefreshEnabled={autoRefreshEnabled}
          asOfTime={
            resolved.realtime_snapshot?.as_of_time ?? resolved.freshness?.as_of_time ?? null
          }
          onChangeTab={setActiveTab}
          onSaveGroups={(ids) => {
            void handleSaveGroups(ids);
          }}
          onToggleAutoRefresh={() => setAutoRefreshEnabled((v) => !v)}
          onRefresh={() => {
            if (!isLiveApi) return;
            void Promise.all([
              queryClient.invalidateQueries({ queryKey: ["asset-detail", assetId] }),
              queryClient.invalidateQueries({ queryKey: ["asset-kline", assetId] }),
              queryClient.invalidateQueries({ queryKey: ["asset-intraday", assetId] }),
              queryClient.invalidateQueries({ queryKey: ["asset-trades", assetId] }),
              queryClient.invalidateQueries({ queryKey: ["asset-constituents", assetId] }),
              queryClient.invalidateQueries({ queryKey: ["asset-financials", assetId] }),
              queryClient.invalidateQueries({ queryKey: ["asset-operations", assetId] }),
            ]);
          }}
          onOpenMetaDrawer={() => setDrawerOpen(true)}
          onOpenAddTrade={() => openNewTradeModal()}
          topNavExtra={
            <AssetWatchlistSwitcher
              currentAssetId={assetId}
              groups={groups}
              memberGroupIds={memberGroupIds}
              isLiveApi={isLiveApi}
              disabledShortcuts={drawerOpen || tradeModal.open}
            />
          }
        />
      </div>

      {resolvedTab === "market" ? renderMarketSection : null}
      {resolvedTab === "financials" ? (
        <FinancialsTabWorkspace
          assetId={assetId}
          assetName={asset.name}
          reportTemplate={asset.report_template}
          isLiveApi={isLiveApi}
        />
      ) : null}
      {resolvedTab === "operations" ? (
        <OperationsTabWorkspace
          assetId={assetId}
          assetType={asset.asset_type}
          isLiveApi={isLiveApi}
        />
      ) : null}
      {resolvedTab === "notes"
        ? renderPlaceholderCard(
            "长篇投研笔记与买卖点复盘",
            "Slice 3 规划",
            "将支持撰写结构化投资逻辑并记录 MCP AI 研报摘要，同时把组合持仓与交易流水叠加回放到 K 线买卖点上。",
            <NotebookPen className="h-4 w-4" />,
          )
        : null}

      <AssetMetaDrawer
        open={drawerOpen}
        asset={asset}
        quote={quote}
        meta={meta}
        onClose={() => setDrawerOpen(false)}
        onSave={(id, nextMeta) => {
          void handleSaveMeta(id, nextMeta);
        }}
      />

      {tradeModal.open ? (
        <TradeRecordModal
          key={tradeModal.editing?.id ?? `${tradeModal.presetDate ?? "new"}`}
          asset={asset}
          dailyBars={unadjustedDailyBars}
          defaultDate={quote.trade_date}
          defaultPrice={String(Number(quote.close))}
          editingRecord={tradeModal.editing}
          presetDate={tradeModal.presetDate}
          presetPrice={tradeModal.presetPrice}
          onClose={() => setTradeModal({ open: false, editing: null })}
          onSave={handleSaveTrade}
        />
      ) : null}
    </div>
  );
}
