"use client";

import { LoadingSpinnerRing, ShimmerBlock, TopLoadingBar } from "@/components/ui/loading-feedback";

/**
 * 财报可视化体检看板 1:1 对齐骨架屏（复用全站 ShimmerBlock + LoadingSpinnerRing，零 CLS 跳变）。
 */
export function FinancialDashboardSkeleton({ syncing = false }: { syncing?: boolean }) {
  return (
    <div className="space-y-4">
      {/* 1. 30 秒体检卡片骨架 */}
      <section className="surface-card relative p-[var(--card-padding)]">
        <TopLoadingBar active={syncing} />
        <div className="mb-3 flex items-center justify-between gap-2">
          <ShimmerBlock className="h-5 w-48" />
          <ShimmerBlock className="h-7 w-28 rounded-full" />
        </div>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="relative flex h-60 items-center justify-center rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/30 lg:col-span-5">
            <LoadingSpinnerRing
              label={syncing ? "正在拉取多通道财报并计算五维体检..." : "正在加载五维体检雷达..."}
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:col-span-7">
            {Array.from({ length: 6 }).map((_, idx) => (
              <ShimmerBlock key={idx} className="h-16 w-full rounded-[var(--radius-card)]" />
            ))}
          </div>
        </div>
        <ShimmerBlock className="mt-3 h-9 w-full rounded-[var(--radius-s)]" />
      </section>

      {/* 2. 盈利与桑基双栏骨架 */}
      <section className="grid gap-4 lg:grid-cols-12">
        {[0, 1].map((col) => (
          <div key={col} className="surface-card relative p-[var(--card-padding)] lg:col-span-6">
            <TopLoadingBar active={syncing} />
            <div className="mb-3 flex items-center justify-between">
              <ShimmerBlock className="h-5 w-36" />
              <ShimmerBlock className="h-7 w-32 rounded-full" />
            </div>
            <div className="flex h-72 items-center justify-center rounded-[var(--radius-card)] border border-[var(--hairline)] bg-[var(--surface-muted)]/25">
              <LoadingSpinnerRing size="sm" label="正在准备财务图表..." />
            </div>
            <ShimmerBlock className="mt-3 h-9 w-full rounded-[var(--radius-s)]" />
          </div>
        ))}
      </section>

      {/* 3. 全宽资产负债双环骨架 */}
      <section className="surface-card relative p-[var(--card-padding)]">
        <TopLoadingBar active={syncing} />
        <div className="mb-4 flex items-center justify-between">
          <ShimmerBlock className="h-5 w-52" />
          <ShimmerBlock className="h-7 w-40 rounded-full" />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <ShimmerBlock className="h-52 w-full rounded-[var(--radius-card)]" />
          <ShimmerBlock className="h-52 w-full rounded-[var(--radius-card)]" />
        </div>
        <ShimmerBlock className="mt-4 h-16 w-full rounded-[var(--radius-card)]" />
      </section>
    </div>
  );
}

/**
 * 原始三表骨架屏（彻底替代裸 Spinner）。
 */
export function FinancialStatementsSkeleton() {
  return (
    <div className="space-y-2.5">
      <ShimmerBlock className="h-10 w-full rounded-[var(--radius-s)]" />
      {Array.from({ length: 8 }).map((_, idx) => (
        <ShimmerBlock key={idx} className="h-11 w-full rounded-[var(--radius-xs)]" />
      ))}
    </div>
  );
}
