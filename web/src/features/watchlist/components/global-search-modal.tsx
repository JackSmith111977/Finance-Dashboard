"use client";

import { ArrowRight, Check, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { adaptWatchlistGroup } from "../api/adapters";
import {
  useAssetDetailQuery,
  useBackendAvailability,
  useSetAssetGroupsMutation,
  useWatchlistsQuery,
} from "../api/hooks";
import { useWatchlistDemoStore } from "../use-watchlist-demo-store";
import { AssetSearchPickerModal } from "./asset-search/asset-search-picker-modal";
import { WatchlistGroupPickerBar } from "./asset-search/watchlist-group-picker-bar";

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 顶栏 Ctrl+K 全局标搜索与快捷加自选弹窗（基于全站统一 AssetSearchPickerModal）。
 */
export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const router = useRouter();
  const demoGroups = useWatchlistDemoStore((s) => s.groups);
  const setDemoAssetGroups = useWatchlistDemoStore((s) => s.setAssetGroups);

  const { isLiveApi } = useBackendAvailability();
  const liveGroupsQuery = useWatchlistsQuery(isLiveApi && open);
  const setAssetGroupsMutation = useSetAssetGroupsMutation();

  const [pickingAssetId, setPickingAssetId] = useState<string | null>(null);
  const [draftOverrideIds, setDraftOverrideIds] = useState<number[] | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const pickingDetailQuery = useAssetDetailQuery(
    pickingAssetId ?? "",
    "5Y",
    isLiveApi && open && Boolean(pickingAssetId),
  );

  const groups = useMemo(() => {
    if (isLiveApi && liveGroupsQuery.data) {
      return (liveGroupsQuery.data.items ?? []).map((g) => adaptWatchlistGroup(g));
    }
    return demoGroups;
  }, [demoGroups, isLiveApi, liveGroupsQuery.data]);

  const navigateToAsset = (assetId: string) => {
    setPickingAssetId(null);
    setDraftOverrideIds(null);
    setSaveError(null);
    onClose();
    router.push(`/asset/${encodeURIComponent(assetId)}`);
  };

  const handleClose = () => {
    setPickingAssetId(null);
    setDraftOverrideIds(null);
    setSaveError(null);
    onClose();
  };

  return (
    <AssetSearchPickerModal
      open={open}
      onClose={handleClose}
      hintText="↑↓ 选择 · Enter 直达详细页"
      errorBanner={saveError}
      onSelectCandidate={(cand) => navigateToAsset(cand.asset.asset_id)}
      onResetSelection={() => {
        setPickingAssetId(null);
        setDraftOverrideIds(null);
      }}
      renderRowActions={({ candidate, assetGroupIdsMap }) => {
        const { asset, inAnyWatchlist } = candidate;
        const demoMemberIds = assetGroupIdsMap.get(asset.asset_id) ?? [];
        const inWatchlist = isLiveApi ? inAnyWatchlist : demoMemberIds.length > 0;
        const isPicking = pickingAssetId === asset.asset_id;
        return (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (isPicking) {
                  setPickingAssetId(null);
                  setDraftOverrideIds(null);
                } else {
                  setDraftOverrideIds(isLiveApi ? null : demoMemberIds);
                  setPickingAssetId(asset.asset_id);
                }
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                isPicking
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : inWatchlist
                    ? "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                    : "border-[var(--accent)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]",
              )}
            >
              {inWatchlist ? (
                <>
                  <Check className="h-3 w-3" />
                  <span>{isLiveApi ? "已加自选" : `已选 ${demoMemberIds.length} 组`}</span>
                </>
              ) : (
                <>
                  <Plus className="h-3 w-3" />
                  <span>自选</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigateToAsset(asset.asset_id)}
              className="rounded-full p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label="进入详情"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      }}
      footerSlot={({ results, assetGroupIdsMap }) => {
        const pickingCandidate = pickingAssetId
          ? (results.find((r) => r.asset.asset_id === pickingAssetId) ?? null)
          : null;
        if (!pickingCandidate) return null;

        const liveCurrentIds = pickingDetailQuery.data?.watchlist_ids ?? [];
        const demoCurrentIds = assetGroupIdsMap.get(pickingCandidate.asset.asset_id) ?? [];
        const currentIds = isLiveApi ? liveCurrentIds : demoCurrentIds;
        const draftIds = draftOverrideIds ?? currentIds;
        const pickingInWatchlist = isLiveApi
          ? pickingCandidate.inAnyWatchlist
          : demoCurrentIds.length > 0;

        const toggleGroup = (groupId: number) => {
          setDraftOverrideIds(
            draftIds.includes(groupId)
              ? draftIds.filter((id) => id !== groupId)
              : [...draftIds, groupId],
          );
        };

        const handleSave = async () => {
          setSaveError(null);
          if (!isLiveApi) {
            setDemoAssetGroups(pickingCandidate.asset.asset_id, draftIds);
            setPickingAssetId(null);
            setDraftOverrideIds(null);
            return;
          }
          try {
            await setAssetGroupsMutation.mutateAsync({
              assetId: pickingCandidate.asset.asset_id,
              currentGroupIds: currentIds,
              targetGroupIds: draftIds,
            });
            setPickingAssetId(null);
            setDraftOverrideIds(null);
          } catch (err) {
            setSaveError(err instanceof ApiError ? err.formatWithTrace() : "保存自选分组失败");
          }
        };

        return (
          <WatchlistGroupPickerBar
            candidate={pickingCandidate}
            groups={groups}
            draftGroupIds={draftIds}
            pickingInWatchlist={pickingInWatchlist}
            isLiveApi={isLiveApi}
            isSaving={setAssetGroupsMutation.isPending}
            onToggleGroup={toggleGroup}
            onAutoSelectNewGroup={(newId) => {
              setDraftOverrideIds(draftIds.includes(newId) ? draftIds : [...draftIds, newId]);
            }}
            onCancel={() => {
              setPickingAssetId(null);
              setDraftOverrideIds(null);
            }}
            onSave={() => void handleSave()}
            onError={setSaveError}
          />
        );
      }}
    />
  );
}
