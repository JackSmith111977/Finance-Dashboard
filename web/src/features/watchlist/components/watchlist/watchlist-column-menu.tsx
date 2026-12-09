"use client";

import { Columns3, GripVertical } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { WatchlistColumnDef } from "./watchlist-columns";

interface WatchlistColumnMenuProps {
  orderedColumnDefs: WatchlistColumnDef[];
  enabledWatchlistColumns: string[];
  fittedColumnsCount: number;
  fittedColumnIdSet: Set<string>;
  enabledPriorityMap: Map<string, number>;
  onToggleColumn: (colId: string) => void;
  onReorderColumns: (sourceId: string, targetId: string) => void;
  onResetColumns: () => void;
}

/**
 * 自选表右上角“列展示与优先级拖动排序”下拉菜单。
 */
export function WatchlistColumnMenu({
  orderedColumnDefs,
  enabledWatchlistColumns,
  fittedColumnsCount,
  fittedColumnIdSet,
  enabledPriorityMap,
  onToggleColumn,
  onReorderColumns,
  onResetColumns,
}: WatchlistColumnMenuProps) {
  const [open, setOpen] = useState(false);
  const [draggedColId, setDraggedColId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
          open
            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
            : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
        )}
      >
        <Columns3 className="h-3.5 w-3.5" />
        <span className="num-tabular hidden sm:inline">
          列 ({fittedColumnsCount}/{enabledWatchlistColumns.length})
        </span>
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            style={{ boxShadow: "var(--shadow-floating)" }}
            className="absolute right-0 z-30 mt-2 w-72 rounded-xl border border-[var(--hairline)] bg-[var(--surface-elevated)] p-3"
          >
            <div className="mb-1 flex items-center justify-between text-xs font-semibold">
              <span>列展示与优先级排序</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onResetColumns}
                  className="text-[11px] font-normal text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  恢复默认
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-[11px] font-normal text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  关闭
                </button>
              </div>
            </div>
            <p className="mb-2 text-[10px] text-[var(--text-muted)]">
              上下拖动调整优先次序，横向空间不足时优先保留靠前信息
            </p>
            <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
              {orderedColumnDefs.map((col) => {
                const enabled = enabledWatchlistColumns.includes(col.id);
                const fitted = fittedColumnIdSet.has(col.id);
                const priority = enabledPriorityMap.get(col.id);
                const isDragging = draggedColId === col.id;
                const isDragOver = dragOverColId === col.id && draggedColId !== col.id;

                return (
                  <div
                    key={col.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedColId(col.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", col.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverColId !== col.id) {
                        setDragOverColId(col.id);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const src = draggedColId || e.dataTransfer.getData("text/plain");
                      if (src && src !== col.id) {
                        onReorderColumns(src, col.id);
                      }
                      setDraggedColId(null);
                      setDragOverColId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedColId(null);
                      setDragOverColId(null);
                    }}
                    className={cn(
                      "flex cursor-grab items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-xs transition-colors active:cursor-grabbing",
                      isDragOver
                        ? "border-[var(--accent)] bg-[var(--surface-muted)]"
                        : "border-transparent hover:bg-[var(--surface-muted)]/80",
                      isDragging && "opacity-45",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <span className="num-tabular inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[var(--surface-muted)] text-[10px] font-medium text-[var(--text-muted)]">
                        {priority ?? "-"}
                      </span>
                      <span
                        className={cn(
                          "truncate",
                          enabled
                            ? "font-medium text-[var(--text-primary)]"
                            : "text-[var(--text-muted)]",
                        )}
                      >
                        {col.label}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {enabled ? (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[10px]",
                            fitted
                              ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              : "bg-[var(--surface-muted)] text-[var(--text-muted)]",
                          )}
                        >
                          {fitted ? "显示中" : "空间不足"}
                        </span>
                      ) : null}
                      <input
                        type="checkbox"
                        checked={enabled}
                        disabled={enabled && enabledWatchlistColumns.length <= 1}
                        onChange={() => onToggleColumn(col.id)}
                        aria-label={`启用列 ${col.label}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
