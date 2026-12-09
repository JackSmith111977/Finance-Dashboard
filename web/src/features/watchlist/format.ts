import type { AssetType, ValuationZone } from "./mock-data";

/** 格式化价格或估值倍数（自动兜底空值）。 */
export function formatDecimal(val: string | number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || val === "") return "--";
  const num = Number(val);
  if (Number.isNaN(num)) return "--";
  return num.toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** 按资产类型格式化现价（ETF 保留 3 位小数，其余 2 位）。 */
export function formatAssetPrice(
  val: string | number | null | undefined,
  assetType: AssetType,
): string {
  return formatDecimal(val, assetType === "ETF" ? 3 : 2);
}

/** 将小数比例（如 0.0325）格式化为带符号百分比字符串（+3.25%）。 */
export function formatSignedPct(
  val: string | number | null | undefined,
  withSign = true,
  digits = 2,
): string {
  if (val === null || val === undefined || val === "") return "--";
  const num = Number(val);
  if (Number.isNaN(num)) return "--";
  const pct = num * 100;
  const sign = withSign && pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(digits)}%`;
}

/** 将小数分位（0~1）格式化为无符号百分位字符串（14.2%）。 */
export function formatPercentile(val: string | number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || val === "") return "--";
  const num = Number(val);
  if (Number.isNaN(num)) return "--";
  return `${(num * 100).toFixed(digits)}%`;
}

/** 将基准单位元金额自动格式化为“万亿 / 亿 / 万”。 */
export function formatCompactAmount(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "--";
  const num = Number(val);
  if (Number.isNaN(num)) return "--";
  const abs = Math.abs(num);
  if (abs >= 1e12) return `${(num / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${(num / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(num / 1e4).toFixed(1)}万`;
  return num.toFixed(0);
}

/** 根据数值正负返回涨跌语义文字颜色类名（自动绑定 CSS Token）。 */
export function getDeltaTextClass(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "text-[var(--text-muted)]";
  const num = Number(val);
  if (Number.isNaN(num) || num === 0) return "text-[var(--flat)]";
  return num > 0 ? "text-[var(--up)]" : "text-[var(--down)]";
}

/** 根据数值正负返回涨跌胶囊背景 + 文字色类名。 */
export function getDeltaBadgeClass(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") {
    return "bg-[var(--surface-muted)] text-[var(--text-muted)]";
  }
  const num = Number(val);
  if (Number.isNaN(num) || num === 0) {
    return "bg-[var(--surface-muted)] text-[var(--flat)]";
  }
  return num > 0
    ? "bg-[var(--up-soft)] text-[var(--up)]"
    : "bg-[var(--down-soft)] text-[var(--down)]";
}

/** 估值红绿灯区间样式与中文标签。 */
export function getValuationZoneMeta(zone: ValuationZone | null | undefined): {
  label: string;
  dotClass: string;
  badgeClass: string;
} | null {
  switch (zone) {
    case "UNDERVALUED":
    case "HIGH_YIELD":
      return {
        label: zone === "HIGH_YIELD" ? "高息" : "低估",
        dotClass: "bg-emerald-500",
        badgeClass: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
      };
    case "FAIR":
      return {
        label: "适中",
        dotClass: "bg-slate-400",
        badgeClass: "bg-[var(--surface-muted)] text-[var(--text-secondary)]",
      };
    case "OVERVALUED":
    case "LOW_YIELD":
      return {
        label: zone === "LOW_YIELD" ? "低息" : "高估",
        dotClass: "bg-amber-500",
        badgeClass: "bg-amber-500/12 text-amber-600 dark:text-amber-400",
      };
    default:
      return null;
  }
}

export function getAssetTypeLabel(assetType: AssetType): string {
  switch (assetType) {
    case "STOCK":
      return "股票";
    case "ETF":
      return "ETF";
    case "INDEX":
      return "指数";
  }
}
