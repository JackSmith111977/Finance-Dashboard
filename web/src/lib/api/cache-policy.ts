/**
 * 前端分级缓存策略（按实时性重要程度区分 A 股盘中 vs 盘后/周末窗口）：
 * - L1 强实时：分时走势、运维面板
 * - L2 准实时：自选主表、大盘概览、单标的首屏详情
 * - L3 盘后静态：复权 K 线序列、历史估值分位带
 * - L4 低频元信息：分组清单、指标目录、标的检索、买卖记录（由写操作精确失效）
 */

export interface CacheStaleTimes {
  intraday: number;
  watchlist: number;
  overview: number;
  assetDetail: number;
  kline: number;
  staticMeta: number;
  health: number;
  gcTime: number;
}

const ONE_MINUTE = 60_000;
const GC_TIME_MS = 60 * ONE_MINUTE;

function getShanghaiParts(now: Date): { weekday: number; minutesOfDay: number } {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const weekdayStr = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minuteStr = parts.find((p) => p.type === "minute")?.value ?? "00";

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekday = weekdayMap[weekdayStr] ?? 1;
  const hour = Number(hourStr) % 24;
  const minute = Number(minuteStr);
  return { weekday, minutesOfDay: hour * 60 + minute };
}

/**
 * 判断当前是否处于 A 股盘中交易窗口（周一至周五 09:15-11:35 / 12:55-15:05）。
 */
export function isCnMarketTradingSession(now: Date = new Date()): boolean {
  const { weekday, minutesOfDay } = getShanghaiParts(now);
  if (weekday === 0 || weekday === 6) return false;
  const inMorning = minutesOfDay >= 9 * 60 + 15 && minutesOfDay <= 11 * 60 + 35;
  const inAfternoon = minutesOfDay >= 12 * 60 + 55 && minutesOfDay <= 15 * 60 + 5;
  return inMorning || inAfternoon;
}

/**
 * 根据当前交易时段返回 4 级数据过期时长（staleTime）与内存保留时间（gcTime）。
 */
export function getCacheStaleTimes(now: Date = new Date()): CacheStaleTimes {
  const trading = isCnMarketTradingSession(now);
  if (trading) {
    return {
      intraday: 30_000,
      watchlist: ONE_MINUTE,
      overview: ONE_MINUTE,
      assetDetail: ONE_MINUTE,
      kline: 5 * ONE_MINUTE,
      staticMeta: 15 * ONE_MINUTE,
      health: 5 * ONE_MINUTE,
      gcTime: GC_TIME_MS,
    };
  }
  return {
    intraday: 10 * ONE_MINUTE,
    watchlist: 15 * ONE_MINUTE,
    overview: 15 * ONE_MINUTE,
    assetDetail: 15 * ONE_MINUTE,
    kline: 30 * ONE_MINUTE,
    staticMeta: 30 * ONE_MINUTE,
    health: 5 * ONE_MINUTE,
    gcTime: GC_TIME_MS,
  };
}
