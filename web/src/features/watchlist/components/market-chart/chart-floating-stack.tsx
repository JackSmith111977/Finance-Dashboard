"use client";

import { GripHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

export interface ViewportAnchor {
  clientX: number;
  clientY: number;
}

interface ChartFloatingStackProps {
  anchor: ViewportAnchor | null;
  interactive: boolean;
  hasContent: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  children: ReactNode;
}

const STACK_WIDTH = 276;
const VIEWPORT_PAD = 12;
const CURSOR_GAP_X = 18;

/**
 * 鼠标右侧统一透明纵向浮卡容器（React Portal fixed z-50）。
 *
 * 固定/交互态顶部提供轻量拖拽把手，支持自由拖动到屏幕任意位置；恢复自由跟随时自动复位。
 */
export function ChartFloatingStack({
  anchor,
  interactive,
  hasContent,
  onMouseEnter,
  onMouseLeave,
  children,
}: ChartFloatingStackProps) {
  const [mounted, setMounted] = useState(false);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(220);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  useEffect(() => {
    setMounted(true);
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  // 当退出交互锁定态或锚点变更时自动清零手动拖拽偏移
  const anchorX = anchor?.clientX ?? null;
  const anchorY = anchor?.clientY ?? null;
  useEffect(() => {
    if (!interactive) {
      setDragOffset({ dx: 0, dy: 0 });
    }
  }, [interactive]);

  useEffect(() => {
    setDragOffset({ dx: 0, dy: 0 });
  }, [anchorX, anchorY]);

  useLayoutEffect(() => {
    const el = stackRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    if (h > 0 && Math.abs(h - measuredHeight) > 2) {
      setMeasuredHeight(h);
    }
  }, [children, hasContent, measuredHeight]);

  if (!mounted || !anchor || !hasContent) return null;

  const winW = typeof window !== "undefined" ? window.innerWidth : 1440;
  const winH = typeof window !== "undefined" ? window.innerHeight : 900;

  const rightCandidate = anchor.clientX + CURSOR_GAP_X;
  const leftCandidate = anchor.clientX - CURSOR_GAP_X - STACK_WIDTH;
  const baseLeft =
    rightCandidate + STACK_WIDTH <= winW - VIEWPORT_PAD
      ? rightCandidate
      : leftCandidate >= VIEWPORT_PAD
        ? leftCandidate
        : Math.max(VIEWPORT_PAD, winW - STACK_WIDTH - VIEWPORT_PAD);

  const maxTop = Math.max(VIEWPORT_PAD, winH - measuredHeight - VIEWPORT_PAD);
  const baseTop = Math.max(VIEWPORT_PAD, Math.min(anchor.clientY - 24, maxTop));

  const left = Math.max(
    VIEWPORT_PAD,
    Math.min(winW - STACK_WIDTH - VIEWPORT_PAD, baseLeft + dragOffset.dx),
  );
  const top = Math.max(VIEWPORT_PAD, Math.min(maxTop, baseTop + dragOffset.dy));

  const handleDragStart = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const originDx = dragOffset.dx;
    const originDy = dragOffset.dy;
    setIsDragging(true);

    const onMove = (moveEvent: MouseEvent) => {
      setDragOffset({
        dx: originDx + (moveEvent.clientX - startX),
        dy: originDy + (moveEvent.clientY - startY),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      dragCleanupRef.current = null;
      setIsDragging(false);
    };

    dragCleanupRef.current?.();
    dragCleanupRef.current = onUp;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return createPortal(
    <div
      ref={stackRef}
      style={{
        left,
        top,
        width: STACK_WIDTH,
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      className={cn(
        "fixed z-50 flex max-h-[calc(100vh-24px)] flex-col gap-1.5 overflow-y-auto bg-transparent",
        interactive ? "pointer-events-auto" : "pointer-events-none",
      )}
    >
      {interactive ? (
        <div
          onMouseDown={handleDragStart}
          title="按住拖动卡片容器位置"
          className={cn(
            "mx-auto inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-elevated)]/85 px-2.5 py-0.5 text-[10px] text-[var(--text-muted)] shadow-xs backdrop-blur-md transition-colors select-none hover:border-[var(--border)] hover:text-[var(--text-primary)]",
            isDragging ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          <GripHorizontal className="h-3 w-3" />
          <span>拖动位置</span>
        </div>
      ) : null}
      {children}
    </div>,
    document.body,
  );
}
