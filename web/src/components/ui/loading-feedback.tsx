"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * 延迟加载防闪烁 Hook：仅在持续加载超过 `delayMs`（默认 200ms）时才暴露指示器，
 * 避免本地缓存或高响应接口下的瞬时视觉闪烁。
 */
export function useDelayedLoading(active: boolean, delayMs = 200): boolean {
  const [delayedVisible, setDelayedVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        setDelayedVisible(active);
      },
      active ? delayMs : 0,
    );
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);

  return active && delayedVisible;
}

/**
 * 卡片顶部 2px 极细不定长光束加载条（Studio Minimal）：
 * 自带顶部圆角裁切，避免给含有弹层/下拉菜单的卡片强加 overflow-hidden。
 */
export function TopLoadingBar({ active, className }: { active: boolean; className?: string }) {
  if (!active) return null;

  return (
    <div
      role="progressbar"
      aria-busy="true"
      aria-label="正在获取最新数据"
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px] overflow-hidden rounded-t-[var(--radius-card)] bg-[var(--surface-muted)]/60",
        className,
      )}
    >
      <div className="loading-beam-primary" />
      <div className="loading-beam-secondary" />
    </div>
  );
}

/**
 * 居中动态加载圆环（用于 K 线图、分位图等主体画布级异步加载状态）。
 */
export function LoadingSpinnerRing({
  label = "正在加载最新数据...",
  size = "md",
  className,
}: {
  label?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const iconCls = size === "sm" ? "h-5 w-5" : "h-7 w-7";
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("flex flex-col items-center justify-center gap-2.5 text-center", className)}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={cn("animate-spin text-[var(--accent)]", iconCls)}
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeOpacity="0.16"
          strokeWidth="2.25"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="2.25"
          strokeLinecap="round"
        />
      </svg>
      {label ? <span className="text-xs text-[var(--text-muted)]">{label}</span> : null}
    </div>
  );
}

/**
 * 低对比度单向扫光骨架占位块，用于冷启动首屏 1:1 对齐占位（零 CLS）。
 */
export function ShimmerBlock({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("shimmer-surface rounded-md", className)} />;
}

/**
 * 后台同步/实时拉取呼吸圆点状态胶囊。
 */
export function SyncStatusPill({
  label = "后台同步中",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]",
        className,
      )}
    >
      <span className="sync-breathe-dot inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
      <span>{label}</span>
    </span>
  );
}

/**
 * 轻量细弧旋转器（14px, strokeWidth 1.75），用于搜索框/按钮局部行内异步反馈。
 */
export function InlineSpinner({
  className,
  label = "加载中",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <svg
      role="status"
      aria-label={label}
      viewBox="0 0 16 16"
      fill="none"
      className={cn("h-3.5 w-3.5 shrink-0 animate-spin text-[var(--text-muted)]", className)}
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.75" />
      <path
        d="M14 8a6 6 0 0 0-6-6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
