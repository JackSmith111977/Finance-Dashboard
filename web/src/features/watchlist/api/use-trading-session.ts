"use client";

import { useEffect, useState } from "react";

import { isCnMarketTradingSession } from "@/lib/api/cache-policy";

/** 个股详情页盘中自动轮询周期（严格大于后端 25s 内存缓存 TTL，避免错峰双倍延迟）。 */
export const DETAIL_INTRADAY_POLL_MS = 30_000;

/**
 * 响应式感知当前是否处于 A 股交易时段（周一至周五 09:15–11:35 / 12:55–15:05）。
 * 初始恒为 false 以保证 SSR 与首屏客户端水合一致，挂载后再同步真实时段并在后台周期重算。
 */
export function useCnMarketTradingSession(checkIntervalMs = 30_000): boolean {
  const [isTrading, setIsTrading] = useState(false);

  useEffect(() => {
    const syncSession = () => {
      setIsTrading(isCnMarketTradingSession());
    };

    syncSession();
    const timer = window.setInterval(syncSession, checkIntervalMs);
    const onVisibilityChange = () => {
      if (!document.hidden) {
        syncSession();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [checkIntervalMs]);

  return isTrading;
}
