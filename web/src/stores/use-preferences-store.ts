"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { DEFAULT_SKIN_ID } from "@/styles/skins/presets";
import type {
  FontPreset,
  MarketColorScheme,
  PaletteOverrides,
  SkinDefinition,
  ThemeMode,
  UiDensity,
} from "@/styles/skins/types";

export type {
  FontPreset,
  MarketColorScheme,
  PaletteOverrides,
  SkinDefinition,
  ThemeMode,
  UiDensity,
};

interface PreferencesState {
  skinId: string;
  theme: ThemeMode;
  colorScheme: MarketColorScheme;
  density: UiDensity;
  fontPreset: FontPreset;
  sidebarCollapsed: boolean;
  showGlossaryTips: boolean;
  customOverrides: PaletteOverrides;
  customSkins: SkinDefinition[];
  setSkinId: (skinId: string) => void;
  setTheme: (theme: ThemeMode) => void;
  setColorScheme: (scheme: MarketColorScheme) => void;
  setDensity: (density: UiDensity) => void;
  setFontPreset: (preset: FontPreset) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  setShowGlossaryTips: (show: boolean) => void;
  setCustomOverride: (key: keyof PaletteOverrides, value: string | undefined) => void;
  clearCustomOverrides: () => void;
  upsertCustomSkin: (skin: SkinDefinition) => void;
  removeCustomSkin: (skinId: string) => void;
  resetDefaults: () => void;
}

const DEFAULT_PREFERENCES = {
  skinId: DEFAULT_SKIN_ID,
  theme: "light" as ThemeMode,
  colorScheme: "cn" as MarketColorScheme,
  density: "comfortable" as UiDensity,
  fontPreset: "inter-tight" as FontPreset,
  sidebarCollapsed: false,
  showGlossaryTips: true,
  customOverrides: {} as PaletteOverrides,
  customSkins: [] as SkinDefinition[],
};

/**
 * 全局外观与皮肤偏好状态（Zustand + localStorage 持久化）。
 *
 * TODO(slice-1): 接入后端 workspace.app_settings 持久化接口，实现跨设备同步。
 */
export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      ...DEFAULT_PREFERENCES,
      setSkinId: (skinId) => set({ skinId }),
      setTheme: (theme) => set({ theme }),
      setColorScheme: (colorScheme) => set({ colorScheme }),
      setDensity: (density) => set({ density }),
      setFontPreset: (fontPreset) => set({ fontPreset }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setShowGlossaryTips: (showGlossaryTips) => set({ showGlossaryTips }),
      setCustomOverride: (key, value) =>
        set((state) => {
          const next = { ...state.customOverrides };
          if (!value || value.trim().length === 0) {
            delete next[key];
          } else {
            next[key] = value.trim();
          }
          return { customOverrides: next };
        }),
      clearCustomOverrides: () => set({ customOverrides: {} }),
      upsertCustomSkin: (skin) =>
        set((state) => {
          const filtered = state.customSkins.filter((item) => item.id !== skin.id);
          return {
            customSkins: [...filtered, skin],
            skinId: skin.id,
          };
        }),
      removeCustomSkin: (skinId) =>
        set((state) => ({
          customSkins: state.customSkins.filter((item) => item.id !== skinId),
          skinId: state.skinId === skinId ? DEFAULT_SKIN_ID : state.skinId,
        })),
      resetDefaults: () =>
        set((state) => ({
          ...DEFAULT_PREFERENCES,
          customSkins: state.customSkins,
        })),
    }),
    {
      name: "finance-dashboard-preferences",
      version: 2,
    },
  ),
);
