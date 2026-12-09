"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import type { AssetTag } from "../mock-data";

interface AssetTagPillProps {
  tag: AssetTag;
  size?: "xs" | "sm";
  active?: boolean;
  onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  onRemove?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

/**
 * 单个彩色标签胶囊（支持自定义 HEX 颜色点/柔和底色与高亮文字对比）。
 */
export function AssetTagPill({
  tag,
  size = "xs",
  active = false,
  onClick,
  onRemove,
  className,
}: AssetTagPillProps) {
  const pillStyle: React.CSSProperties = {
    backgroundColor: active
      ? `color-mix(in srgb, ${tag.color} 26%, transparent)`
      : `color-mix(in srgb, ${tag.color} 14%, transparent)`,
    borderColor: active ? tag.color : `color-mix(in srgb, ${tag.color} 42%, transparent)`,
  };

  const sizeClass =
    size === "sm" ? "gap-1.5 px-2.5 py-0.5 text-[11px]" : "gap-1 px-2 py-0.5 text-[10px]";

  const content = (
    <>
      <span
        className={cn("shrink-0 rounded-full", size === "sm" ? "h-2 w-2" : "h-1.5 w-1.5")}
        style={{ backgroundColor: tag.color }}
        aria-hidden="true"
      />
      <span className="font-medium text-[var(--text-primary)]">{tag.label}</span>
    </>
  );

  if (onClick && !onRemove) {
    return (
      <button
        type="button"
        onClick={onClick}
        style={pillStyle}
        className={cn(
          "inline-flex shrink-0 items-center rounded-full border whitespace-nowrap transition-colors",
          sizeClass,
          className,
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      style={pillStyle}
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border whitespace-nowrap transition-colors",
        sizeClass,
        className,
      )}
    >
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="inline-flex items-center gap-1 hover:opacity-80"
          title="点击回填修改颜色"
        >
          {content}
        </button>
      ) : (
        content
      )}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`移除标签 ${tag.label}`}
          className="ml-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-black/10 hover:text-[var(--text-primary)] dark:hover:bg-white/15"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      ) : null}
    </span>
  );
}

interface DraggableTagStripProps {
  tags: AssetTag[];
  maxWidthClass?: string;
  className?: string;
}

/**
 * 严格单行、支持鼠标按住横向拖动展示的彩色标签条。
 *
 * 拖动位移超过 3px 时自动拦截点击冒泡，避免误触外层整行跳转。
 */
export function DraggableTagStrip({ tags, maxWidthClass, className }: DraggableTagStripProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const draggedRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollHints = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    const rafId = window.requestAnimationFrame(updateScrollHints);
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateScrollHints);
      observer.observe(el);
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [tags, updateScrollHints]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  if (tags.length === 0) return null;

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const container = scrollRef.current;
    if (!container) return;

    const startX = event.clientX;
    const startScrollLeft = container.scrollLeft;
    draggedRef.current = false;
    setIsDragging(true);

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      if (Math.abs(dx) > 3) {
        draggedRef.current = true;
      }
      container.scrollLeft = startScrollLeft - dx;
      updateScrollHints();
    };

    const stopDragging = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", stopDragging);
      cleanupRef.current = null;
      setIsDragging(false);
    };

    cleanupRef.current?.();
    cleanupRef.current = stopDragging;
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", stopDragging);
  };

  const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (draggedRef.current) {
      event.stopPropagation();
      event.preventDefault();
      draggedRef.current = false;
    }
  };

  return (
    <div className={cn("relative flex items-center", maxWidthClass, className)}>
      {canScrollLeft ? (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            scrollRef.current?.scrollTo({ left: 0, behavior: "smooth" });
          }}
          title="滑到最左"
          aria-label="标签向左滑动到最左"
          className="absolute top-1/2 left-0 z-10 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)]/95 text-[var(--text-secondary)] shadow-sm transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
        >
          <ChevronLeft className="h-3 w-3" />
        </button>
      ) : null}

      <div
        ref={scrollRef}
        onScroll={updateScrollHints}
        onMouseDown={handleMouseDown}
        onClickCapture={handleClickCapture}
        title={tags.map((t) => `#${t.label}`).join("  ")}
        className={cn(
          "flex min-w-0 flex-1 [scrollbar-width:none] flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap select-none [&::-webkit-scrollbar]:hidden",
          isDragging ? "cursor-grabbing" : "cursor-grab",
        )}
      >
        {tags.map((tag) => (
          <AssetTagPill key={tag.label} tag={tag} size="xs" />
        ))}
      </div>

      {canScrollRight ? (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            const el = scrollRef.current;
            if (el) {
              el.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
            }
          }}
          title="滑到最右"
          aria-label="标签向右滑动到最右"
          className="absolute top-1/2 right-0 z-10 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)]/95 text-[var(--text-secondary)] shadow-sm transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
        >
          <ChevronRight className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}
