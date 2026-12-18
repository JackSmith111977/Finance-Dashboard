/**
 * 财报展示专用数值与报告期格式化工具（严禁做财务指标派生计算，仅做展示单位转换）。
 */

export type FinancialScope = "TTM" | "FY" | "SINGLE_Q";

/**
 * 将后端定点小数字符串或数字安全转为 JS number 供 ECharts / 展示层格式化。
 */
export function toFiniteNum(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(num) ? num : null;
}

/**
 * 将基准单位「元」格式化为中文易读单位（万亿 / 亿 / 万 / 元）。
 */
export function formatCnAmount(raw: string | number | null | undefined, decimals = 2): string {
  const num = toFiniteNum(raw);
  if (num === null) return "—";
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num);
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(decimals)}万亿`;
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(decimals)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(decimals)}万`;
  return `${sign}${abs.toFixed(decimals)}元`;
}

/**
 * 格式化小数比例为百分比字符串（如 0.253000 -> "25.30%"）。
 */
export function formatRatioPct(
  raw: string | number | null | undefined,
  opts?: { signed?: boolean; decimals?: number },
): string {
  const num = toFiniteNum(raw);
  if (num === null) return "—";
  const pct = num * 100;
  const decimals = opts?.decimals ?? 2;
  const sign = opts?.signed && pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(decimals)}%`;
}

/**
 * 格式化倍数类指标（如权益乘数、周转率、现金短债比）。
 */
export function formatMultiple(
  raw: string | number | null | undefined,
  suffix = "x",
  decimals = 2,
): string {
  const num = toFiniteNum(raw);
  if (num === null) return "—";
  return `${num.toFixed(decimals)}${suffix}`;
}

/**
 * 格式化周转天数（如 42.5 天）。
 */
export function formatDays(raw: string | number | null | undefined): string {
  const num = toFiniteNum(raw);
  if (num === null) return "—";
  return `${num.toFixed(1)} 天`;
}

/**
 * 将 report_date + report_type 转为紧凑中文报告期标签（如 "2025 年报" / "2025 Q3"）。
 */
export function formatReportPeriodLabel(
  reportDate: string | null | undefined,
  reportType?: string | null,
): string {
  if (!reportDate) return "—";
  const year = reportDate.slice(0, 4);
  if (reportType === "FY" || reportDate.endsWith("-12-31")) return `${year} 年报`;
  if (reportType === "Q3" || reportDate.endsWith("-09-30")) return `${year} Q3`;
  if (reportType === "H1" || reportDate.endsWith("-06-30")) return `${year} 中报`;
  if (reportType === "Q1" || reportDate.endsWith("-03-31")) return `${year} Q1`;
  return reportDate;
}

export interface HealthGradeMeta {
  label: string;
  badgeClass: string;
  ringColor: string;
}

/**
 * 映射财务体检等级到中文标签与语义色类。
 */
export function getHealthGradeMeta(
  grade: "STRONG" | "NEUTRAL" | "CAUTION" | "RISK" | null | undefined,
): HealthGradeMeta {
  switch (grade) {
    case "STRONG":
      return {
        label: "稳健优质",
        badgeClass:
          "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        ringColor: "#10b981",
      };
    case "NEUTRAL":
      return {
        label: "中性平稳",
        badgeClass: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
        ringColor: "#0ea5e9",
      };
    case "CAUTION":
      return {
        label: "存在隐忧",
        badgeClass: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300",
        ringColor: "#f59e0b",
      };
    case "RISK":
      return {
        label: "高危预警",
        badgeClass: "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300",
        ringColor: "#ef4444",
      };
    default:
      return {
        label: "待评估",
        badgeClass: "border-[var(--hairline)] bg-[var(--surface-muted)] text-[var(--text-muted)]",
        ringColor: "#64748b",
      };
  }
}
