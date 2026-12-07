"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CheckCircle2, Database, Layers, RefreshCw, ShieldAlert } from "lucide-react";
import Link from "next/link";

import { fetchHealth } from "@/lib/api/client";
import { useChartTheme } from "@/lib/charts/use-chart-theme";
import { formatCurrency, formatSignedPercent, getTrendColorClass } from "@/lib/format";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/use-preferences-store";
import { findSkinById } from "@/styles/skins/presets";

const SAMPLE_QUOTES = [
  {
    assetId: "CN_STOCK:600519",
    symbol: "600519",
    name: "贵州茅台",
    price: 1528.4,
    changePct: 2.34,
  },
  {
    assetId: "CN_ETF:510300",
    symbol: "510300",
    name: "沪深300ETF",
    price: 3.982,
    changePct: -0.85,
  },
  {
    assetId: "CN_INDEX:000300",
    symbol: "000300",
    name: "沪深300指数",
    price: 3942.16,
    changePct: 0.0,
  },
];

export default function DashboardPage() {
  const skinId = usePreferencesStore((state) => state.skinId);
  const customSkins = usePreferencesStore((state) => state.customSkins);
  const colorScheme = usePreferencesStore((state) => state.colorScheme);
  const density = usePreferencesStore((state) => state.density);

  const activeSkin = findSkinById(skinId, customSkins);
  const chartTheme = useChartTheme();

  const {
    data: health,
    isLoading,
    isError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ["system-health"],
    queryFn: fetchHealth,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
            Workspace · 01
          </div>
          <h1 className="mt-1 text-2xl font-medium tracking-[-0.02em]">工作台驾驶舱</h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            全栈底座连通探活 · 实时多皮肤 Design Tokens 与图表主题联动预览。
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            href="/settings"
            style={{
              borderRadius: "var(--radius-control)",
              transitionDuration: "var(--duration-fast)",
              transitionTimingFunction: "var(--ease-out-expo)",
            }}
            className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface)] px-4 py-2 text-[13px] font-medium text-[var(--text-primary)] shadow-[var(--shadow-s)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            <span>切换皮肤与外观</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </Link>

          <button
            type="button"
            onClick={() => void refetch()}
            style={{
              borderRadius: "var(--radius-control)",
              transitionDuration: "var(--duration-fast)",
              transitionTimingFunction: "var(--ease-out-expo)",
            }}
            className="inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-[var(--accent-foreground)] shadow-[var(--shadow-s)] transition-opacity hover:opacity-90"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
            <span>刷新探活</span>
          </button>
        </div>
      </div>

      <div className="grid md:grid-cols-3" style={{ gap: "var(--grid-gap)" }}>
        <section className="surface-card" style={{ padding: "var(--card-padding)" }}>
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]">
            <span>API 网关与服务</span>
            {isError ? (
              <ShieldAlert className="h-4 w-4 text-rose-500" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            )}
          </div>
          <div className="num-tabular mt-3 text-[28px] leading-[1.05] font-medium tracking-[-0.02em]">
            {isLoading ? "探测中" : isError ? "离线" : `v${health?.version ?? "0.1.0"}`}
          </div>
          <p className="mt-2 border-t border-dashed border-[var(--hairline)] pt-2 text-xs text-[var(--text-muted)]">
            {isError
              ? "未检测到 /api/v1/health 响应"
              : health?.status === "ok"
                ? "状态正常 (ok)"
                : "降级运行 (degraded)"}
          </p>
        </section>

        <section className="surface-card" style={{ padding: "var(--card-padding)" }}>
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]">
            <span>PostgreSQL 存储层</span>
            <Database className="h-4 w-4 text-[var(--text-secondary)]" />
          </div>
          <div className="mt-3 text-[28px] leading-[1.05] font-medium tracking-[-0.02em]">
            {health?.database === "ok" ? "已连接" : "待启动"}
          </div>
          <p className="mt-2 border-t border-dashed border-[var(--hairline)] pt-2 text-xs text-[var(--text-muted)]">
            {health?.database === "ok"
              ? "Docker PostgreSQL 16 实例正常"
              : "运行 docker compose up -d 后执行迁移"}
          </p>
        </section>

        <section className="surface-card" style={{ padding: "var(--card-padding)" }}>
          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-muted)]">
            <span>双 Schema 初始化</span>
            <Layers className="h-4 w-4 text-[var(--text-secondary)]" />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {(["market", "workspace"] as const).map((schemaName) => {
              const ready = health?.schemas?.includes(schemaName) ?? false;
              return (
                <span
                  key={schemaName}
                  className={cn(
                    "font-mono-code rounded-full border px-3 py-1 text-xs font-medium",
                    ready
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                      : "border-[var(--hairline)] bg-[var(--surface-muted)] text-[var(--text-muted)]",
                  )}
                >
                  {schemaName} {ready ? "✓" : "待迁移"}
                </span>
              );
            })}
          </div>
          <p className="mt-2.5 border-t border-dashed border-[var(--hairline)] pt-2 text-xs text-[var(--text-muted)]">
            客观数据 (market) 与个人资产 (workspace) 物理隔离
          </p>
        </section>
      </div>

      <section className="surface-card" style={{ padding: "var(--card-padding)" }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold">视觉系统与金融排版实时预览</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              当前皮肤：
              <span className="font-medium text-[var(--text-primary)]">{activeSkin.name}</span>（
              {chartTheme.mode === "dark" ? "深色" : "浅色"}） · 涨跌习惯：
              {colorScheme === "cn" ? "红涨绿跌" : "绿涨红跌"} · 密度：
              {density === "compact" ? "紧凑" : "舒适"}
            </p>
          </div>

          <div className="flex items-center gap-1.5" title="当前皮肤图表序列调色板">
            {chartTheme.seriesColors.map((hex) => (
              <span
                key={hex}
                className="h-3.5 w-3.5 rounded-full border border-[var(--hairline)]"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-[var(--radius-s)] border border-[var(--hairline)]">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--hairline)] bg-[var(--surface-muted)] text-xs text-[var(--text-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Global ID / 代码</th>
                <th className="px-4 py-2.5 font-medium">标的简称</th>
                <th className="px-4 py-2.5 text-right font-medium">演示价格</th>
                <th className="px-4 py-2.5 text-right font-medium">涨跌幅</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hairline)]">
              {SAMPLE_QUOTES.map((item) => {
                const isUp = item.changePct > 0;
                const isDown = item.changePct < 0;
                return (
                  <tr
                    key={item.symbol}
                    style={{
                      height: "var(--row-height)",
                      transitionDuration: "var(--duration-fast)",
                      transitionTimingFunction: "var(--ease-out-expo)",
                    }}
                    className="transition-colors hover:bg-[var(--surface-muted)]"
                  >
                    <td className="px-4">
                      <span className="num-tabular font-mono-code font-medium">{item.symbol}</span>
                      <span className="font-mono-code ml-2 hidden text-[11px] text-[var(--text-muted)] sm:inline">
                        {item.assetId}
                      </span>
                    </td>
                    <td className="px-4 text-[var(--text-secondary)]">{item.name}</td>
                    <td className="num-tabular px-4 text-right font-medium">
                      {formatCurrency(item.price, "¥", item.price < 10 ? 3 : 2)}
                    </td>
                    <td className="num-tabular px-4 text-right">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
                          getTrendColorClass(item.changePct),
                        )}
                        style={{
                          backgroundColor: isUp
                            ? "var(--up-soft)"
                            : isDown
                              ? "var(--down-soft)"
                              : "var(--surface-muted)",
                        }}
                      >
                        {formatSignedPercent(item.changePct)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
