"use client";

import { GlossaryTip } from "@/components/ui/glossary-tip";
import type { GlossaryTermKey } from "@/lib/glossary";
import { cn } from "@/lib/utils";

import {
  formatAssetPrice,
  formatCompactAmount,
  formatDecimal,
  formatSignedPct,
  getDeltaTextClass,
  getValuationZoneMeta,
} from "../../format";
import type {
  AssetSummary,
  DailyQuoteSnapshot,
  EtfProfile,
  RealtimeSnapshot,
  ValuationZone,
} from "../../mock-data";

interface AssetHeaderMetricsProps {
  asset: AssetSummary;
  quote: DailyQuoteSnapshot;
  realtimeSnapshot?: RealtimeSnapshot | null;
  etfProfile?: EtfProfile | null;
  peZone?: ValuationZone | null;
}

function formatCompactShares(val: string | null | undefined): string {
  if (!val) return "--";
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return "--";
  if (num >= 1e8) return `${(num / 1e8).toFixed(2)}亿份`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(1)}万份`;
  return `${num.toFixed(0)}份`;
}

/**
 * 标的详情页抬头右侧 5 列行情指标矩阵：按股票 / ETF / 指数自适应核心盘面与估值字段。
 */
export function AssetHeaderMetrics({
  asset,
  quote,
  realtimeSnapshot,
  etfProfile,
  peZone,
}: AssetHeaderMetricsProps) {
  const isEtf = asset.asset_type === "ETF";
  const isIndex = asset.asset_type === "INDEX";
  const peZoneMeta = getValuationZoneMeta(peZone);

  if (isEtf) {
    const premiumNum =
      realtimeSnapshot?.premium_rate !== null && realtimeSnapshot?.premium_rate !== undefined
        ? Number(realtimeSnapshot.premium_rate)
        : null;
    const statusText =
      etfProfile?.subscribe_status || etfProfile?.redeem_status
        ? `${etfProfile?.subscribe_status ?? "--"} / ${etfProfile?.redeem_status ?? "--"}`
        : null;

    return (
      <div className="num-tabular grid flex-1 grid-cols-2 gap-x-5 gap-y-2.5 text-xs sm:grid-cols-3 md:grid-cols-5 lg:max-w-[680px]">
        <div className="space-y-0.5">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            <span>IOPV 实时估值</span>
            <GlossaryTip termKey="iopv" size="xs" />
          </div>
          <div className="font-semibold text-[var(--text-primary)]">
            {realtimeSnapshot?.iopv ? formatAssetPrice(realtimeSnapshot.iopv, "ETF") : "--"}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            <span>折溢价率</span>
            <GlossaryTip termKey="premium_rate" size="xs" />
          </div>
          <div className={cn("font-semibold", getDeltaTextClass(premiumNum))}>
            {premiumNum !== null ? formatSignedPct(premiumNum, true, 2) : "--"}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            <span>基金规模</span>
            <GlossaryTip termKey="fund_scale_shares" size="xs" />
          </div>
          <div className="font-semibold text-[var(--text-primary)]">
            {realtimeSnapshot?.fund_scale
              ? formatCompactAmount(realtimeSnapshot.fund_scale)
              : quote.total_market_cap
                ? formatCompactAmount(quote.total_market_cap)
                : "--"}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="text-[11px] text-[var(--text-muted)]">基金总份额</div>
          <div className="font-semibold text-[var(--text-primary)]">
            {formatCompactShares(realtimeSnapshot?.fund_shares)}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            <span>官方单位净值</span>
            <GlossaryTip termKey="unit_nav" size="xs" />
          </div>
          <div className="flex items-baseline gap-1 font-semibold text-[var(--text-primary)]">
            <span>{etfProfile?.unit_nav ? formatDecimal(etfProfile.unit_nav, 4) : "--"}</span>
            {etfProfile?.nav_change_pct ? (
              <span className={cn("text-[10px]", getDeltaTextClass(etfProfile.nav_change_pct))}>
                {formatSignedPct(etfProfile.nav_change_pct, true, 2)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="text-[11px] text-[var(--text-muted)]">今开 / 最高 / 最低</div>
          <div className="font-semibold text-[var(--text-primary)]">
            {formatAssetPrice(quote.open, "ETF")}
            <span className="text-[var(--text-muted)]"> · </span>
            {formatAssetPrice(quote.high, "ETF")}
            <span className="text-[var(--text-muted)]"> / </span>
            {formatAssetPrice(quote.low, "ETF")}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="text-[11px] text-[var(--text-muted)]">成交额</div>
          <div className="font-semibold text-[var(--text-primary)]">
            {formatCompactAmount(quote.amount)}
          </div>
        </div>

        {realtimeSnapshot?.volume_ratio ? (
          <div className="space-y-0.5">
            <div className="flex items-center text-[11px] text-[var(--text-muted)]">
              <span>量比</span>
              <GlossaryTip termKey="volume_ratio" size="xs" />
            </div>
            <div className="font-semibold text-[var(--text-primary)]">
              {formatDecimal(realtimeSnapshot.volume_ratio, 2)}
            </div>
          </div>
        ) : null}

        {realtimeSnapshot?.amplitude ? (
          <div className="space-y-0.5">
            <div className="flex items-center text-[11px] text-[var(--text-muted)]">
              <span>振幅</span>
              <GlossaryTip termKey="amplitude" size="xs" />
            </div>
            <div className="font-semibold text-[var(--text-primary)]">
              {formatSignedPct(realtimeSnapshot.amplitude, false, 2)}
            </div>
          </div>
        ) : null}

        {statusText ? (
          <div className="space-y-0.5">
            <div className="text-[11px] text-[var(--text-muted)]">申购 / 赎回</div>
            <div className="font-semibold text-[var(--text-primary)]">{statusText}</div>
          </div>
        ) : realtimeSnapshot?.limit_up || realtimeSnapshot?.limit_down ? (
          <div className="space-y-0.5">
            <div className="text-[11px] text-[var(--text-muted)]">涨 / 跌停</div>
            <div className="font-semibold whitespace-nowrap">
              <span className="text-[var(--up)]">
                {realtimeSnapshot.limit_up
                  ? formatAssetPrice(realtimeSnapshot.limit_up, "ETF")
                  : "--"}
              </span>
              <span className="text-[var(--text-muted)]"> / </span>
              <span className="text-[var(--down)]">
                {realtimeSnapshot.limit_down
                  ? formatAssetPrice(realtimeSnapshot.limit_down, "ETF")
                  : "--"}
              </span>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="num-tabular grid flex-1 grid-cols-2 gap-x-5 gap-y-2.5 text-xs sm:grid-cols-3 md:grid-cols-5 lg:max-w-[680px]">
      {(
        [
          { label: "今开", val: formatAssetPrice(quote.open, asset.asset_type) },
          { label: "最高", val: formatAssetPrice(quote.high, asset.asset_type) },
          { label: "最低", val: formatAssetPrice(quote.low, asset.asset_type) },
          { label: "成交额", val: formatCompactAmount(quote.amount) },
          quote.total_market_cap
            ? {
                label: "总市值",
                val: formatCompactAmount(quote.total_market_cap),
                termKey: "market_cap" as GlossaryTermKey,
              }
            : null,
          realtimeSnapshot?.circulating_market_cap
            ? {
                label: "流通市值",
                val: formatCompactAmount(realtimeSnapshot.circulating_market_cap),
              }
            : null,
          realtimeSnapshot?.volume_ratio
            ? {
                label: "量比",
                val: formatDecimal(realtimeSnapshot.volume_ratio, 2),
                termKey: "volume_ratio" as GlossaryTermKey,
              }
            : null,
          realtimeSnapshot?.amplitude
            ? {
                label: "振幅",
                val: formatSignedPct(realtimeSnapshot.amplitude, false, 2),
                termKey: "amplitude" as GlossaryTermKey,
              }
            : null,
        ] as Array<{ label: string; val: string; termKey?: GlossaryTermKey } | null>
      )
        .filter((item): item is { label: string; val: string; termKey?: GlossaryTermKey } =>
          Boolean(item),
        )
        .map((item) => (
          <div key={item.label} className="space-y-0.5">
            <div className="flex items-center text-[11px] text-[var(--text-muted)]">
              <span>{item.label}</span>
              {item.termKey ? <GlossaryTip termKey={item.termKey} size="xs" /> : null}
            </div>
            <div className="font-semibold text-[var(--text-primary)]">{item.val}</div>
          </div>
        ))}
      {!isIndex && (realtimeSnapshot?.limit_up || realtimeSnapshot?.limit_down) ? (
        <div className="space-y-0.5">
          <div className="text-[11px] text-[var(--text-muted)]">涨 / 跌停</div>
          <div className="font-semibold whitespace-nowrap">
            <span className="text-[var(--up)]">
              {realtimeSnapshot.limit_up
                ? formatAssetPrice(realtimeSnapshot.limit_up, asset.asset_type)
                : "--"}
            </span>
            <span className="text-[var(--text-muted)]"> / </span>
            <span className="text-[var(--down)]">
              {realtimeSnapshot.limit_down
                ? formatAssetPrice(realtimeSnapshot.limit_down, asset.asset_type)
                : "--"}
            </span>
          </div>
        </div>
      ) : null}
      {quote.pe_ttm ? (
        <div className="space-y-0.5">
          <div className="flex items-center text-[11px] text-[var(--text-muted)]">
            <span>PE-TTM</span>
            <GlossaryTip termKey="pe_ttm" size="xs" />
          </div>
          <div className="flex items-center gap-1 font-semibold text-[var(--text-primary)]">
            <span>{formatDecimal(quote.pe_ttm, 2)}x</span>
            {peZoneMeta ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                  peZoneMeta.badgeClass,
                )}
              >
                {peZoneMeta.label}
              </span>
            ) : Number(quote.pe_ttm) <= 0 ? (
              <span className="rounded-full bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                亏损
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
