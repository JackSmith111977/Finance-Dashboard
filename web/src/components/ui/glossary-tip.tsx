"use client";

import { HelpCircle, Pin, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";

import { GLOSSARY_CATEGORY_META, GLOSSARY_TERMS, type GlossaryTermKey } from "@/lib/glossary";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/use-preferences-store";

const CARD_WIDTH = 296;
const VIEWPORT_PADDING = 12;
const VERTICAL_GAP = 8;
const HOVER_OPEN_DELAY_MS = 180;
const HOVER_CLOSE_DELAY_MS = 140;

interface PopoverCoords {
  top: number;
  left: number;
  placement: "top" | "bottom";
}

export interface GlossaryTipProps {
  termKey: GlossaryTermKey;
  /** 是否忽略全局开关强制展示（用于配置页演示等场景） */
  alwaysShow?: boolean;
  /** 图标尺寸，默认 sm (14px)，紧凑表头或小字可选 xs (12px) */
  size?: "xs" | "sm";
  className?: string;
}

/**
 * 全站统一金融/统计指标百科提示：
 * - Hover 延迟 180ms 展开，移入浮卡不关闭；点击固定/取消固定，点外部或 Esc 关闭
 * - 通过 React Portal 渲染至 document.body，自动避让视口边界，不被 overflow-hidden 裁剪
 * - 响应系统配置中的 showGlossaryTips 开关
 */
export function GlossaryTip({
  termKey,
  alwaysShow = false,
  size = "sm",
  className,
}: GlossaryTipProps) {
  const showGlossaryTips = usePreferencesStore((state) => state.showGlossaryTips);
  const entry = GLOSSARY_TERMS[termKey];

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closePopover = useCallback(() => {
    clearTimers();
    setOpen(false);
    setPinned(false);
  }, [clearTimers]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const cardHeight = cardRef.current?.offsetHeight ?? 210;
    const cardWidth = cardRef.current?.offsetWidth ?? CARD_WIDTH;

    const spaceAbove = rect.top - VIEWPORT_PADDING;
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING;

    const placement: "top" | "bottom" =
      spaceAbove >= cardHeight + VERTICAL_GAP || spaceAbove >= spaceBelow ? "top" : "bottom";

    const rawTop =
      placement === "top" ? rect.top - cardHeight - VERTICAL_GAP : rect.bottom + VERTICAL_GAP;
    const clampedTop = Math.min(
      Math.max(rawTop, VIEWPORT_PADDING),
      Math.max(VIEWPORT_PADDING, window.innerHeight - cardHeight - VIEWPORT_PADDING),
    );

    const idealLeft = rect.left + rect.width / 2 - cardWidth / 2;
    const clampedLeft = Math.min(
      Math.max(idealLeft, VIEWPORT_PADDING),
      Math.max(VIEWPORT_PADDING, window.innerWidth - cardWidth - VIEWPORT_PADDING),
    );

    setCoords({ top: clampedTop, left: clampedLeft, placement });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleReposition = () => updatePosition();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closePopover();
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || cardRef.current?.contains(target)) {
        return;
      }
      closePopover();
    };

    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [closePopover, open, updatePosition]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  if (!entry || (!showGlossaryTips && !alwaysShow)) {
    return null;
  }

  const categoryMeta = GLOSSARY_CATEGORY_META[entry.category];

  const handleMouseEnter = () => {
    clearTimers();
    if (open) return;
    openTimerRef.current = window.setTimeout(() => {
      setOpen(true);
    }, HOVER_OPEN_DELAY_MS);
  };

  const handleMouseLeave = () => {
    if (pinned) return;
    clearTimers();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  };

  const handleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    // 阻断冒泡，防止触发表头排序或外层可点击卡片跳转
    event.preventDefault();
    event.stopPropagation();
    clearTimers();
    if (pinned && open) {
      setPinned(false);
      setOpen(false);
    } else {
      setPinned(true);
      setOpen(true);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`查看「${entry.title}」指标百科`}
        aria-expanded={open}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        className={cn(
          "ml-1 inline-flex shrink-0 items-center justify-center rounded-full align-middle text-[var(--text-muted)] transition-[opacity,color] hover:text-[var(--text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] focus-visible:outline-none",
          open ? "text-[var(--text-primary)] opacity-100" : "opacity-45 hover:opacity-100",
          size === "xs" ? "h-3.5 w-3.5" : "h-4 w-4",
          className,
        )}
      >
        <HelpCircle className={size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5"} />
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={cardRef}
              role="tooltip"
              onMouseEnter={() => clearTimers()}
              onMouseLeave={handleMouseLeave}
              onClick={(event) => event.stopPropagation()}
              style={{
                top: coords ? `${coords.top}px` : "-9999px",
                left: coords ? `${coords.left}px` : "-9999px",
                width: `${CARD_WIDTH}px`,
                borderRadius: "var(--radius-card)",
                boxShadow: "var(--shadow-floating)",
                visibility: coords ? "visible" : "hidden",
              }}
              className="fixed z-[70] border border-[var(--hairline)] bg-[var(--surface-elevated)] p-3.5 text-left text-[11.5px] leading-relaxed text-[var(--text-secondary)] backdrop-blur-md"
            >
              {/* 1. 标题 + 分类徽章 + 固定关闭钮 */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[12.5px] leading-snug font-semibold text-[var(--text-primary)]">
                    {entry.title}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={cn(
                      "rounded-full border px-1.5 py-0.5 text-[10px] leading-none font-medium",
                      categoryMeta.badgeClass,
                    )}
                  >
                    {categoryMeta.shortLabel}
                  </span>
                  {pinned ? (
                    <button
                      type="button"
                      onClick={closePopover}
                      aria-label="关闭指标百科"
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              </div>

              {/* 2. 一句话白话解读 */}
              <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-primary)]/90">
                {entry.plain}
              </p>

              {/* 3. 公式块 */}
              <div className="mt-2 rounded-[var(--radius-xs)] border border-[var(--hairline)] bg-[var(--surface-muted)]/75 px-2.5 py-1.5">
                <div className="text-[10px] font-medium text-[var(--text-muted)]">计算公式</div>
                <div className="font-mono-code mt-0.5 text-[11px] break-words text-[var(--text-primary)]">
                  {entry.formula}
                </div>
              </div>

              {/* 4. MeowFin 实测口径与误区提示 */}
              <div className="mt-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                <span className="font-medium text-sky-600 dark:text-sky-400">口径与提示：</span>
                {entry.reference}
              </div>

              {/* 底部状态提示 */}
              <div className="mt-2 flex items-center justify-between border-t border-dashed border-[var(--hairline)] pt-1.5 text-[10px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1">
                  {pinned ? <Pin className="h-2.5 w-2.5 text-[var(--accent)]" /> : null}
                  {pinned ? "已固定 · 点外部或 Esc 关闭" : "点击图标可固定卡片"}
                </span>
                <span className="font-mono-code opacity-75">{termKey}</span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
