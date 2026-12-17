import type { IntradayBar } from "../../mock-data";

export const CN_INTRADAY_SLOTS_PER_DAY = 241;

export interface IntradayGridLine {
  slot: number;
  emphasis?: "midday" | "day-boundary";
}

export interface IntradayAxisTick {
  slot: number;
  label: string;
  anchor: "start" | "middle" | "end";
  emphasis?: "midday" | "day-boundary";
}

export interface IntradayTimelineLayout {
  totalSlots: number;
  barSlots: number[];
  gridLines: IntradayGridLine[];
  axisTicks: IntradayAxisTick[];
  hasTrailingSpace: boolean;
}

/**
 * 将 A 股分时 bar_time（支持 "YYYY-MM-DD HH:MM" 与 "YYYY-MM-DD HH:MM:SS"）映射到当日 241 槽位（0..240）。
 * 09:30–11:30 映射为 0..120，剔除午休 90 分钟，13:01–15:00 映射为 121..240。
 */
export function parseCnIntradayMinuteSlot(barTime: string): number | null {
  const match = /\b(\d{2}):(\d{2})(?::\d{2})?$/.exec(barTime.trim());
  if (!match) return null;

  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh > 23 || mm > 59) return null;

  const mins = hh * 60 + mm;
  const morningOpen = 9 * 60 + 30;
  const morningClose = 11 * 60 + 30;
  const afternoonOpen = 13 * 60;
  const afternoonClose = 15 * 60;

  if (mins <= morningOpen) return 0;
  if (mins <= morningClose) return mins - morningOpen;
  if (mins <= afternoonOpen) return 120;
  if (mins <= afternoonClose) return 120 + (mins - afternoonOpen);
  return 240;
}

/**
 * 为 1D（241 槽全天预留）与 5D（按实际交易日分段，末日留白）构建分时 X 轴槽位映射布局。
 */
export function buildIntradayTimelineLayout(
  mode: "intraday_1d" | "intraday_5d",
  bars: IntradayBar[],
): IntradayTimelineLayout | null {
  if (bars.length === 0) return null;

  if (mode === "intraday_1d") {
    const barSlots = bars.map((b, idx) => {
      const parsed = parseCnIntradayMinuteSlot(b.bar_time);
      return parsed !== null ? parsed : Math.min(240, idx);
    });
    const lastSlot = barSlots[barSlots.length - 1] ?? 0;

    return {
      totalSlots: CN_INTRADAY_SLOTS_PER_DAY,
      barSlots,
      gridLines: [
        { slot: 0 },
        { slot: 60 },
        { slot: 120, emphasis: "midday" },
        { slot: 180 },
        { slot: 240 },
      ],
      axisTicks: [
        { slot: 0, label: "09:30", anchor: "start" },
        { slot: 60, label: "10:30", anchor: "middle" },
        { slot: 120, label: "11:30/13:00", anchor: "middle", emphasis: "midday" },
        { slot: 180, label: "14:00", anchor: "middle" },
        { slot: 240, label: "15:00", anchor: "end" },
      ],
      hasTrailingSpace: lastSlot < 238,
    };
  }

  const days: string[] = [];
  const dayIdxMap = new Map<string, number>();
  for (const bar of bars) {
    const dayStr = bar.bar_time.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayStr)) {
      return null;
    }
    if (!dayIdxMap.has(dayStr)) {
      dayIdxMap.set(dayStr, days.length);
      days.push(dayStr);
    }
  }

  if (days.length === 0) return null;

  const totalSlots = days.length * CN_INTRADAY_SLOTS_PER_DAY;
  const barSlots = bars.map((bar) => {
    const dayIdx = dayIdxMap.get(bar.bar_time.slice(0, 10)) ?? 0;
    const minuteSlot = parseCnIntradayMinuteSlot(bar.bar_time) ?? 0;
    return dayIdx * CN_INTRADAY_SLOTS_PER_DAY + minuteSlot;
  });
  const lastSlot = barSlots[barSlots.length - 1] ?? 0;

  const gridLines: IntradayGridLine[] = [];
  for (let d = 1; d < days.length; d += 1) {
    gridLines.push({ slot: d * CN_INTRADAY_SLOTS_PER_DAY, emphasis: "day-boundary" });
  }

  const axisTicks: IntradayAxisTick[] = days.map((day, dIdx) => ({
    slot: dIdx * CN_INTRADAY_SLOTS_PER_DAY + 120,
    label: day.slice(5),
    anchor: "middle",
  }));

  return {
    totalSlots,
    barSlots,
    gridLines,
    axisTicks,
    hasTrailingSpace: lastSlot < totalSlots - 3,
  };
}

/**
 * 根据光标在完整时间轴上的目标槽位，二分查找最近的有效分钟 bar 索引（空白区自动吸附至末点）。
 */
export function findNearestBarIndexForSlot(barSlots: number[], targetSlot: number): number {
  const len = barSlots.length;
  if (len <= 1) return 0;
  if (targetSlot <= barSlots[0]) return 0;
  if (targetSlot >= barSlots[len - 1]) return len - 1;

  let lo = 0;
  let hi = len - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const val = barSlots[mid];
    if (val === targetSlot) return mid;
    if (val < targetSlot) lo = mid + 1;
    else hi = mid - 1;
  }

  const right = Math.min(len - 1, lo);
  const left = Math.max(0, hi);
  return Math.abs(barSlots[left] - targetSlot) <= Math.abs(barSlots[right] - targetSlot)
    ? left
    : right;
}
