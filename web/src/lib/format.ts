/**
 * 金融数值统一格式化工具集。
 *
 * NOTE: 后端统一以基准单位（元/美元）返回金额，前端仅在此处集中完成展示格式化。
 */

/**
 * 格式化带正负号的涨跌幅百分比。
 *
 * @param value 涨跌幅数值（例如 3.45 表示 +3.45%）
 * @param digits 保留小数位数，默认 2 位
 */
export function formatSignedPercent(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "--";
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(digits)}%`;
}

/**
 * 格式化普通金额为千分位文本。
 *
 * @param value 金额数值
 * @param currency 货币符号前缀，默认为空
 * @param digits 小数位数，默认 2 位
 */
export function formatCurrency(value: number, currency = "", digits = 2): string {
  if (!Number.isFinite(value)) return "--";
  const formatted = new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  return currency ? `${currency}${formatted}` : formatted;
}

/**
 * 根据涨跌方向返回对应的语义颜色 CSS 变量表达式。
 *
 * @param value 涨跌值
 */
export function getTrendColorClass(value: number): string {
  if (value > 0) return "text-[var(--up)]";
  if (value < 0) return "text-[var(--down)]";
  return "text-[var(--flat)]";
}
