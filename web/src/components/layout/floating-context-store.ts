"use client";

import { create } from "zustand";

export interface FloatingAssetSnapshot {
  assetId: string;
  symbol: string;
  name: string;
  priceText: string;
  changePctText: string;
  changePctNum: number | null;
}

interface FloatingContextState {
  asset: FloatingAssetSnapshot | null;
  visible: boolean;
  setAsset: (asset: FloatingAssetSnapshot | null) => void;
  setVisible: (visible: boolean) => void;
  clear: () => void;
}

/**
 * 全局顶栏左上角动态上下文胶囊状态（供标的详情页等长滚动页面注册吸顶摘要）。
 */
export const useFloatingContextStore = create<FloatingContextState>((set) => ({
  asset: null,
  visible: false,
  setAsset: (asset) => set({ asset }),
  setVisible: (visible) => set({ visible }),
  clear: () => set({ asset: null, visible: false }),
}));
