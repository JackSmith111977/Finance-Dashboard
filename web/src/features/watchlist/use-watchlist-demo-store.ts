"use client";

import { create } from "zustand";

import {
  INITIAL_TRADE_RECORDS,
  INITIAL_USER_ASSET_META,
  INITIAL_WATCHLIST_GROUPS,
  type TradeRecord,
  type UserAssetMeta,
  type WatchlistGroup,
} from "./mock-data";

export type TradeRecordInput = Omit<TradeRecord, "id" | "asset_id" | "created_at">;

function sortTradesDesc(list: TradeRecord[]): TradeRecord[] {
  return [...list].sort(
    (a, b) =>
      b.trade_date.localeCompare(a.trade_date) ||
      b.created_at.localeCompare(a.created_at) ||
      b.id.localeCompare(a.id),
  );
}

const DEFAULT_OVERVIEW_SLOTS: (string | null)[] = [
  "CN_INDEX:000001",
  "CN_INDEX:399001",
  "CN_INDEX:399006",
  "CN_INDEX:000300",
  "CN_INDEX:000905",
];

const DEFAULT_WATCHLIST_COLUMN_ORDER = [
  "sparkline",
  "close",
  "change_pct",
  "pe_ttm_pct_5y",
  "buy_gap_pct",
  "amount",
  "ret_5d",
  "pe_ttm",
  "ret_20d",
  "pos_52w",
  "ret_ytd",
  "ret_60d",
  "ret_1y",
  "pb_pct_5y",
  "pe_ttm_pct_10y",
  "mdd_1y",
  "drawdown_52w_high",
  "amplitude_1d",
  "ma20_bias",
];

const DEFAULT_ENABLED_WATCHLIST_COLUMNS = DEFAULT_WATCHLIST_COLUMN_ORDER.slice(0, 11);

interface WatchlistDemoState {
  groups: WatchlistGroup[];
  activeGroupId: number | null;
  userAssetMeta: Record<string, UserAssetMeta>;
  tradeRecords: Record<string, TradeRecord[]>;
  overviewSlots: (string | null)[];
  watchlistColumnOrder: string[];
  enabledWatchlistColumns: string[];
  intradayPollingEnabled: boolean;
  detailSwitcherGroupId: number | null | undefined;

  setActiveGroupId: (id: number | null) => void;
  setIntradayPollingEnabled: (enabled: boolean) => void;
  setDetailSwitcherGroupId: (id: number | null | undefined) => void;

  clearOverviewSlot: (slotIndex: number) => void;
  setOverviewSlot: (slotIndex: number, assetId: string) => void;
  resetOverviewSlots: () => void;

  toggleWatchlistColumn: (colId: string) => void;
  reorderWatchlistColumns: (sourceId: string, targetId: string) => void;
  resetWatchlistColumns: () => void;

  createGroup: (name: string, description?: string) => void;
  toggleAssetInGroup: (groupId: number, assetId: string) => void;
  setAssetGroups: (assetId: string, targetGroupIds: number[]) => void;
  removeAssetFromAllGroups: (assetId: string) => void;
  updateAssetMeta: (assetId: string, patch: Partial<UserAssetMeta>) => void;

  addTradeRecord: (assetId: string, input: TradeRecordInput) => void;
  updateTradeRecord: (assetId: string, tradeId: string, patch: Partial<TradeRecordInput>) => void;
  deleteTradeRecord: (assetId: string, tradeId: string) => void;
}

/**
 * 自选观测内存状态（模拟方案 A 跨分组共享 `user_asset_meta`，并维护固定 5 槽位的大盘展示指标）。
 */
export const useWatchlistDemoStore = create<WatchlistDemoState>((set) => ({
  groups: INITIAL_WATCHLIST_GROUPS,
  activeGroupId: 1,
  userAssetMeta: INITIAL_USER_ASSET_META,
  tradeRecords: INITIAL_TRADE_RECORDS,
  overviewSlots: DEFAULT_OVERVIEW_SLOTS,
  watchlistColumnOrder: DEFAULT_WATCHLIST_COLUMN_ORDER,
  enabledWatchlistColumns: DEFAULT_ENABLED_WATCHLIST_COLUMNS,
  intradayPollingEnabled: false,
  detailSwitcherGroupId: undefined,

  setActiveGroupId: (activeGroupId) => set({ activeGroupId }),
  setIntradayPollingEnabled: (intradayPollingEnabled) => set({ intradayPollingEnabled }),
  setDetailSwitcherGroupId: (detailSwitcherGroupId) => set({ detailSwitcherGroupId }),

  clearOverviewSlot: (slotIndex) =>
    set((state) => {
      if (slotIndex < 0 || slotIndex >= state.overviewSlots.length) return state;
      const next = [...state.overviewSlots];
      next[slotIndex] = null;
      return { overviewSlots: next };
    }),

  setOverviewSlot: (slotIndex, assetId) =>
    set((state) => {
      if (slotIndex < 0 || slotIndex >= state.overviewSlots.length) return state;
      const occupiedIndex = state.overviewSlots.indexOf(assetId);
      if (occupiedIndex !== -1 && occupiedIndex !== slotIndex) return state;
      const next = [...state.overviewSlots];
      next[slotIndex] = assetId;
      return { overviewSlots: next };
    }),

  resetOverviewSlots: () => set({ overviewSlots: DEFAULT_OVERVIEW_SLOTS }),

  toggleWatchlistColumn: (colId) =>
    set((state) => {
      const exists = state.enabledWatchlistColumns.includes(colId);
      if (exists && state.enabledWatchlistColumns.length <= 1) return state;
      return {
        enabledWatchlistColumns: exists
          ? state.enabledWatchlistColumns.filter((id) => id !== colId)
          : [...state.enabledWatchlistColumns, colId],
      };
    }),

  reorderWatchlistColumns: (sourceId, targetId) =>
    set((state) => {
      if (sourceId === targetId) return state;
      const fromIdx = state.watchlistColumnOrder.indexOf(sourceId);
      const toIdx = state.watchlistColumnOrder.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return state;
      const next = [...state.watchlistColumnOrder];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { watchlistColumnOrder: next };
    }),

  resetWatchlistColumns: () =>
    set({
      watchlistColumnOrder: DEFAULT_WATCHLIST_COLUMN_ORDER,
      enabledWatchlistColumns: DEFAULT_ENABLED_WATCHLIST_COLUMNS,
    }),

  createGroup: (name, description) =>
    set((state) => {
      const trimmed = name.trim();
      if (!trimmed || state.groups.some((g) => g.name === trimmed)) return state;
      const nextId = Math.max(0, ...state.groups.map((g) => g.id)) + 1;
      const created: WatchlistGroup = {
        id: nextId,
        name: trimmed,
        description: description?.trim() || null,
        is_default: false,
        sort_order: state.groups.length + 1,
        asset_ids: [],
      };
      return {
        groups: [...state.groups, created],
        activeGroupId: nextId,
      };
    }),

  toggleAssetInGroup: (groupId, assetId) =>
    set((state) => ({
      groups: state.groups.map((group) => {
        if (group.id !== groupId) return group;
        const exists = group.asset_ids.includes(assetId);
        return {
          ...group,
          asset_ids: exists
            ? group.asset_ids.filter((id) => id !== assetId)
            : [...group.asset_ids, assetId],
        };
      }),
    })),

  setAssetGroups: (assetId, targetGroupIds) =>
    set((state) => {
      const targetSet = new Set(targetGroupIds);
      return {
        groups: state.groups.map((group) => {
          const shouldInclude = targetSet.has(group.id);
          const alreadyIn = group.asset_ids.includes(assetId);
          if (shouldInclude === alreadyIn) return group;
          return {
            ...group,
            asset_ids: shouldInclude
              ? [...group.asset_ids, assetId]
              : group.asset_ids.filter((id) => id !== assetId),
          };
        }),
      };
    }),

  removeAssetFromAllGroups: (assetId) =>
    set((state) => ({
      groups: state.groups.map((group) =>
        group.asset_ids.includes(assetId)
          ? { ...group, asset_ids: group.asset_ids.filter((id) => id !== assetId) }
          : group,
      ),
    })),

  updateAssetMeta: (assetId, patch) =>
    set((state) => {
      const prev: UserAssetMeta = state.userAssetMeta[assetId] ?? {
        tags: [],
        note: null,
        target_buy_price: null,
        target_sell_price: null,
        alert_rules: [],
      };
      return {
        userAssetMeta: {
          ...state.userAssetMeta,
          [assetId]: {
            ...prev,
            ...patch,
          },
        },
      };
    }),

  addTradeRecord: (assetId, input) =>
    set((state) => {
      const prev = state.tradeRecords[assetId] ?? [];
      const created: TradeRecord = {
        ...input,
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        asset_id: assetId,
        created_at: new Date().toISOString(),
      };
      return {
        tradeRecords: {
          ...state.tradeRecords,
          [assetId]: sortTradesDesc([created, ...prev]),
        },
      };
    }),

  updateTradeRecord: (assetId, tradeId, patch) =>
    set((state) => {
      const prev = state.tradeRecords[assetId] ?? [];
      return {
        tradeRecords: {
          ...state.tradeRecords,
          [assetId]: sortTradesDesc(
            prev.map((item) => (item.id === tradeId ? { ...item, ...patch } : item)),
          ),
        },
      };
    }),

  deleteTradeRecord: (assetId, tradeId) =>
    set((state) => {
      const prev = state.tradeRecords[assetId] ?? [];
      return {
        tradeRecords: {
          ...state.tradeRecords,
          [assetId]: prev.filter((item) => item.id !== tradeId),
        },
      };
    }),
}));
