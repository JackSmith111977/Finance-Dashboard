"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

interface AxisDensityWheelProps {
  orientation: "vertical" | "horizontal";
  label: string;
  value: number;
  min: number;
  max: number;
  valueText: string;
  visualOffset: number;
  onDelta: (delta: number) => void;
  onReset: () => void;
}

/**
 * 坐标轴无级调节滚轮（支持悬停鼠标滚轮与按住拖拽连续缩放，双击恢复默认）。
 */
export function AxisDensityWheel({
  orientation,
  label,
  value,
  min,
  max,
  valueText,
  visualOffset,
  onDelta,
  onReset,
}: AxisDensityWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const onDeltaRef = useRef(onDelta);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    onDeltaRef.current = onDelta;
  }, [onDelta]);

  useEffect(() => {
    const el = wheelRef.current;
    if (!el) return;
    const handleWheel = (event: WheelEvent) => {
      const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      if (raw === 0) return;
      if (event.cancelable) {
        event.preventDefault();
      }
      event.stopPropagation();
      onDeltaRef.current(raw);
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", handleWheel);
    };
  }, []);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    let prevCoord = orientation === "vertical" ? event.clientY : event.clientX;
    setDragging(true);

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const nextCoord = orientation === "vertical" ? moveEvent.clientY : moveEvent.clientX;
      const diff = nextCoord - prevCoord;
      prevCoord = nextCoord;
      if (diff !== 0) {
        onDeltaRef.current(diff * 0.85);
      }
    };

    const stopDragging = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", stopDragging);
      dragCleanupRef.current = null;
      setDragging(false);
    };

    dragCleanupRef.current?.();
    dragCleanupRef.current = stopDragging;
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", stopDragging);
  };

  const isVertical = orientation === "vertical";
  const trackStyle: React.CSSProperties = isVertical
    ? {
        backgroundImage:
          "repeating-linear-gradient(to bottom, var(--border) 0px, var(--border) 1.5px, transparent 1.5px, transparent 7px)",
        backgroundPosition: `0px ${visualOffset.toFixed(1)}px`,
      }
    : {
        backgroundImage:
          "repeating-linear-gradient(to right, var(--border) 0px, var(--border) 1.5px, transparent 1.5px, transparent 7px)",
        backgroundPosition: `${visualOffset.toFixed(1)}px 0px`,
      };

  return (
    <div
      className={cn(
        "flex items-center gap-1.5 select-none",
        isVertical ? "w-10 shrink-0 flex-col" : "flex-row",
      )}
    >
      <span className="text-[10px] font-medium text-[var(--text-muted)]">{label}</span>
      <div
        ref={wheelRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label}无级密度调节`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(2))}
        aria-valuetext={valueText}
        title={`${label}无级调节（滚动滚轮或拖动，双击复位）`}
        onMouseDown={handleMouseDown}
        onDoubleClick={onReset}
        style={trackStyle}
        className={cn(
          "relative shrink-0 rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] shadow-inner transition-colors hover:border-[var(--border)]",
          isVertical
            ? cn("h-60 w-5", dragging ? "cursor-grabbing" : "cursor-ns-resize")
            : cn("h-5 w-72 sm:w-96", dragging ? "cursor-grabbing" : "cursor-ew-resize"),
        )}
      >
        <div
          className={cn(
            "pointer-events-none absolute bg-[var(--accent)]/75",
            isVertical
              ? "top-1/2 right-1 left-1 h-0.5 -translate-y-1/2 rounded-full"
              : "top-1 bottom-1 left-1/2 w-0.5 -translate-x-1/2 rounded-full",
          )}
        />
      </div>
      <span
        className={cn(
          "num-tabular font-mono-code text-[10px] text-[var(--text-secondary)]",
          isVertical ? "w-10 text-center" : "w-12 text-left",
        )}
      >
        {valueText}
      </span>
    </div>
  );
}
