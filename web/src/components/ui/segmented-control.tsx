"use client";

import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  badge?: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (nextValue: T) => void;
  className?: string;
  size?: "sm" | "md";
}

/**
 * 胶囊分段控制器（Segmented Control）。
 *
 * 遵循 `--radius-control` 几何风格与 `--ease-out-expo` 缓动节奏，
 * 用于明暗切换、涨跌语义切换、周期/复权口径切换等高频场景。
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
  size = "md",
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      className={cn(
        "inline-flex flex-wrap items-center gap-1 border border-[var(--hairline)] bg-[var(--surface-muted)] p-1",
        className,
      )}
      style={{ borderRadius: "var(--radius-control)" }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            style={{
              borderRadius: "var(--radius-control)",
              transitionDuration: "var(--duration-normal)",
              transitionTimingFunction: "var(--ease-out-expo)",
            }}
            className={cn(
              "inline-flex items-center gap-1.5 font-medium whitespace-nowrap transition-all select-none",
              size === "sm" ? "px-3 py-1 text-xs" : "px-3.5 py-1.5 text-[13px]",
              active
                ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[var(--shadow-s)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            <span>{option.label}</span>
            {option.badge ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] leading-none",
                  active
                    ? "bg-[var(--accent-foreground)]/15 text-[var(--accent-foreground)]"
                    : "bg-[var(--surface)] text-[var(--text-muted)]",
                )}
              >
                {option.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
