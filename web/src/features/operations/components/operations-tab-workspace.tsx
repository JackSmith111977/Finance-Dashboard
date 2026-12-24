"use client";

import { useMemo, useState } from "react";

import { AssetConstituentsCard } from "@/features/watchlist/components/asset-detail/asset-constituents-card";
import type { AssetType } from "@/features/watchlist/mock-data";

import {
  useDividendsQuery,
  useRevenueBreakdownQuery,
  useTriggerOperationsSyncMutation,
} from "../api/hooks";
import type { RevenueCategoryType } from "../api/operations-api";
import { getDemoDividends, getDemoRevenueBreakdown } from "../mock-operations";
import { DividendsCard } from "./dividends-card";
import { RevenueBreakdownCard } from "./revenue-breakdown-card";

interface OperationsTabWorkspaceProps {
  assetId: string;
  assetType: AssetType;
  isLiveApi: boolean;
}

/**
 * 标的详情页「经营与分红」/「分红与跟踪」Tab 顶层编排工作台（聚焦主营构成、历年分红与 TTM 股息率反哺）。
 */
export function OperationsTabWorkspace({
  assetId,
  assetType,
  isLiveApi,
}: OperationsTabWorkspaceProps) {
  const isStock = assetType === "STOCK";
  const isEtf = assetType === "ETF";

  const [categoryType, setCategoryType] = useState<RevenueCategoryType>("PRODUCT");
  const [selectedDate, setSelectedDate] = useState<string | undefined>(undefined);

  const revQuery = useRevenueBreakdownQuery(
    assetId,
    categoryType,
    selectedDate,
    isLiveApi && isStock,
  );
  const divQuery = useDividendsQuery(assetId, isLiveApi && (isStock || isEtf));
  const syncMutation = useTriggerOperationsSyncMutation(assetId);

  const revenueData = useMemo(
    () =>
      isLiveApi
        ? (revQuery.data ?? null)
        : isStock
          ? getDemoRevenueBreakdown(assetId, categoryType)
          : null,
    [assetId, categoryType, isLiveApi, isStock, revQuery.data],
  );
  const dividendsData = useMemo(
    () =>
      isLiveApi
        ? (divQuery.data ?? null)
        : isStock || isEtf
          ? getDemoDividends(assetId, isEtf)
          : null,
    [assetId, divQuery.data, isEtf, isLiveApi, isStock],
  );

  if (!isStock && !isEtf) {
    return (
      <section className="surface-card p-[var(--card-padding)] text-center text-xs text-[var(--text-muted)]">
        当前标的类型（{assetType}）不适用主营构成与历史分红视图。
      </section>
    );
  }

  return (
    <div className="space-y-[var(--grid-gap)]">
      {isStock ? (
        <>
          <RevenueBreakdownCard
            data={revenueData}
            categoryType={categoryType}
            selectedDate={selectedDate}
            isLiveApi={isLiveApi}
            isLoading={isLiveApi && revQuery.isLoading}
            isFetching={isLiveApi && revQuery.isFetching}
            isSyncPending={syncMutation.isPending}
            onChangeCategory={setCategoryType}
            onChangeDate={setSelectedDate}
            onSync={() => syncMutation.mutate({ scope: "revenue_breakdown" })}
          />
          <DividendsCard
            data={dividendsData}
            isEtf={false}
            isLiveApi={isLiveApi}
            isLoading={isLiveApi && divQuery.isLoading}
            isFetching={isLiveApi && divQuery.isFetching}
            isSyncPending={syncMutation.isPending}
            onSync={() => syncMutation.mutate({ scope: "dividends" })}
          />
        </>
      ) : (
        <>
          <DividendsCard
            data={dividendsData}
            isEtf
            isLiveApi={isLiveApi}
            isLoading={isLiveApi && divQuery.isLoading}
            isFetching={isLiveApi && divQuery.isFetching}
            isSyncPending={syncMutation.isPending}
            onSync={() => syncMutation.mutate({ scope: "dividends" })}
          />
          <AssetConstituentsCard assetId={assetId} assetType={assetType} isLiveApi={isLiveApi} />
        </>
      )}
    </div>
  );
}
