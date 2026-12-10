import type { AssetType, KlineBar, TradeSide } from "../../mock-data";

export type TradeValidationLevel = "OK" | "NO_BAR" | "SOFT_WARN" | "HARD_BLOCK";

export interface TradeValidationResult {
  level: TradeValidationLevel;
  bar: KlineBar | null;
  isWeekend: boolean;
  message: string | null;
}

/** 返回本地时区的今日日期（YYYY-MM-DD）。 */
export function getLocalTodayDate(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** 判断 YYYY-MM-DD 是否为周六或周日。 */
export function isWeekendDate(dateStr: string): boolean {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return false;
  const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
  return dow === 0 || dow === 6;
}

/** 计算当日未复权参考均价（优先使用成交额/成交量，其次取开收均值）。 */
export function getBarEstimatedAvgPrice(bar: KlineBar): number {
  if (bar.volume > 0 && bar.amount > 0) {
    const vwap = bar.amount / bar.volume;
    if (Number.isFinite(vwap) && vwap > 0) return vwap;
  }
  return (bar.open + bar.close) / 2;
}

/**
 * 基于当日未复权日线 [low, high] 对买卖记录执行分层校验（方案 1：软校验二次确认 + 极端偏离硬拦截）。
 */
export function evaluateTradePrice(params: {
  dateVal: string;
  priceStr: string;
  dailyBarMap: Map<string, KlineBar>;
  maxDate: string;
  decimals: number;
}): TradeValidationResult {
  const { dateVal, priceStr, dailyBarMap, maxDate, decimals } = params;
  const trimmedDate = dateVal.trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    return {
      level: "HARD_BLOCK",
      bar: null,
      isWeekend: false,
      message: "请选择有效的交易日期（YYYY-MM-DD）",
    };
  }

  if (trimmedDate > maxDate) {
    return {
      level: "HARD_BLOCK",
      bar: null,
      isWeekend: isWeekendDate(trimmedDate),
      message: `交易日期不能晚于今天（${maxDate}）`,
    };
  }

  const bar = dailyBarMap.get(trimmedDate) ?? null;
  const weekend = isWeekendDate(trimmedDate);
  const trimmedPrice = priceStr.trim();

  if (!trimmedPrice) {
    return {
      level: bar ? "OK" : "NO_BAR",
      bar,
      isWeekend: weekend,
      message: null,
    };
  }

  const priceNum = Number(trimmedPrice);
  if (!Number.isFinite(priceNum) || priceNum <= 0) {
    return {
      level: "HARD_BLOCK",
      bar,
      isWeekend: weekend,
      message: "成交价必须为大于 0 的有效数字",
    };
  }

  if (!bar) {
    return {
      level: "NO_BAR",
      bar: null,
      isWeekend: weekend,
      message: weekend
        ? "所选为周末非交易日，暂无当日日线参考，已降级为仅校验价格 > 0"
        : "本地暂无该日未复权日线行情，已降级为仅校验价格 > 0",
    };
  }

  const rangeText = `${bar.low.toFixed(decimals)} ~ ${bar.high.toFixed(decimals)}`;
  if (priceNum < bar.low * 0.5 || priceNum > bar.high * 2.0) {
    return {
      level: "HARD_BLOCK",
      bar,
      isWeekend: weekend,
      message: `成交价偏离当日未复权区间（${rangeText}）超过 50% / 2 倍，疑似输错小数位，已拦截保存`,
    };
  }

  if (priceNum < bar.low || priceNum > bar.high) {
    const devRatio =
      priceNum < bar.low
        ? ((priceNum - bar.low) / bar.low) * 100
        : ((priceNum - bar.high) / bar.high) * 100;
    const devText = `${devRatio >= 0 ? "+" : ""}${devRatio.toFixed(2)}%`;
    return {
      level: "SOFT_WARN",
      bar,
      isWeekend: weekend,
      message: `超出当日未复权区间（${rangeText}，偏离边界 ${devText}）。请核对是否为未复权真实成交价，或勾选下方确认`,
    };
  }

  return {
    level: "OK",
    bar,
    isWeekend: weekend,
    message: null,
  };
}

/** A 股股票/ETF 买入非 100 整数倍时的温和提示（不阻止提交）。 */
export function getLotSizeHint(
  assetType: AssetType,
  side: TradeSide,
  quantityStr: string,
): string | null {
  if (side !== "BUY" || (assetType !== "STOCK" && assetType !== "ETF")) return null;
  const trimmed = quantityStr.trim();
  if (!trimmed) return null;
  const qty = Number(trimmed);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  if (qty % 100 !== 0) {
    return "提示：A 股/ETF 常规场内买入为 100 股（1 手）整数倍，当前为零股数量（可正常保存）";
  }
  return null;
}
