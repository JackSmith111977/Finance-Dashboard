"use client";

import type { ECElementEvent, ECharts, EChartsCoreOption } from "echarts";
import * as echarts from "echarts";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

interface EChartsCanvasProps {
  option: EChartsCoreOption;
  className?: string;
  style?: React.CSSProperties;
  notMerge?: boolean;
  onChartClick?: (params: ECElementEvent) => void;
}

/**
 * 全站通用 Apache ECharts 响应式画布组件。
 *
 * 自动处理实例初始化、ResizeObserver 尺寸自适应、配置增量刷新与卸载销毁。
 */
export function EChartsCanvas({
  option,
  className,
  style,
  notMerge = true,
  onChartClick,
}: EChartsCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const clickHandlerRef = useRef(onChartClick);
  clickHandlerRef.current = onChartClick;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    instanceRef.current = chart;

    const handleClick = (params: ECElementEvent) => {
      clickHandlerRef.current?.(params);
    };
    chart.on("click", handleClick);

    const resizeObserver = new ResizeObserver(() => {
      if (instanceRef.current && !instanceRef.current.isDisposed()) {
        instanceRef.current.resize();
      }
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      chart.off("click", handleClick);
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || chart.isDisposed()) return;
    chart.setOption(option, { notMerge, lazyUpdate: true });
  }, [option, notMerge]);

  return <div ref={containerRef} className={cn("h-full w-full", className)} style={style} />;
}
