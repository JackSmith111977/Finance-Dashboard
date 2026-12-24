"use client";

import { Check, FolderPlus, X } from "lucide-react";
import { useState } from "react";

import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { useCreateWatchlistMutation } from "../../api/hooks";
import type { WatchlistGroup } from "../../mock-data";
import { useWatchlistDemoStore } from "../../use-watchlist-demo-store";
import type { SearchCandidate } from "./use-asset-search-list";

interface WatchlistGroupPickerBarProps {
  candidate: SearchCandidate;
  groups: WatchlistGroup[];
  draftGroupIds: number[];
  pickingInWatchlist: boolean;
  isLiveApi: boolean;
  isSaving: boolean;
  onToggleGroup: (groupId: number) => void;
  onAutoSelectNewGroup: (newGroupId: number) => void;
  onCancel: () => void;
  onSave: () => void;
  onError: (msg: string | null) => void;
}

/**
 * 搜索弹窗底部固定分组选择条：支持勾选已有分组，并支持就地「+ 新建分组」并自动勾选。
 */
export function WatchlistGroupPickerBar({
  candidate,
  groups,
  draftGroupIds,
  pickingInWatchlist,
  isLiveApi,
  isSaving,
  onToggleGroup,
  onAutoSelectNewGroup,
  onCancel,
  onSave,
  onError,
}: WatchlistGroupPickerBarProps) {
  const createWatchlistMutation = useCreateWatchlistMutation();
  const createDemoGroup = useWatchlistDemoStore((s) => s.createGroup);

  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");

  const handleCreateGroup = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    if (groups.some((g) => g.name === trimmed)) {
      onError(`分组「${trimmed}」已存在`);
      return;
    }
    onError(null);

    if (!isLiveApi) {
      const nextId = Math.max(0, ...groups.map((g) => g.id)) + 1;
      createDemoGroup(trimmed);
      onAutoSelectNewGroup(nextId);
      setNewGroupName("");
      setCreatingGroup(false);
      return;
    }

    try {
      const created = await createWatchlistMutation.mutateAsync({ name: trimmed });
      onAutoSelectNewGroup(created.id);
      setNewGroupName("");
      setCreatingGroup(false);
    } catch (err) {
      onError(err instanceof ApiError ? err.formatWithTrace() : "新建分组失败");
    }
  };

  return (
    <div className="border-t border-[var(--hairline)] bg-[var(--surface-muted)]/60 px-4 py-2.5 text-xs">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="truncate font-medium text-[var(--text-primary)]">
          {candidate.asset.name} ({candidate.asset.symbol}) ·{" "}
          <span className="font-normal text-[var(--text-muted)]">
            {pickingInWatchlist ? "调整所属分组" : "先选择要加入的分组"}
          </span>
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          取消
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {groups.map((g) => {
            const checked = draftGroupIds.includes(g.id);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => onToggleGroup(g.id)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  checked
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                    : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {checked ? <Check className="h-2.5 w-2.5" /> : null}
                <span>{g.name}</span>
              </button>
            );
          })}

          {creatingGroup ? (
            <div className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)] bg-[var(--surface)] px-2 py-0.5">
              <input
                autoFocus
                type="text"
                value={newGroupName}
                maxLength={24}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleCreateGroup();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setCreatingGroup(false);
                    setNewGroupName("");
                  }
                }}
                placeholder="新分组名称"
                className="w-24 bg-transparent text-[11px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                disabled={!newGroupName.trim() || createWatchlistMutation.isPending}
                onClick={() => void handleCreateGroup()}
                className="text-[11px] font-medium text-[var(--accent)] disabled:opacity-40"
              >
                确定
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingGroup(false);
                  setNewGroupName("");
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="取消新建分组"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCreatingGroup(true)}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)]/70 px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
            >
              <FolderPlus className="h-3 w-3" />
              <span>新建分组</span>
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={isSaving || (!pickingInWatchlist && draftGroupIds.length === 0)}
          onClick={onSave}
          className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-1 text-[11px] font-medium text-[var(--accent-foreground)] transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isSaving ? "保存中..." : pickingInWatchlist ? "保存分组" : "确认加入"}
        </button>
      </div>
    </div>
  );
}
