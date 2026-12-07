"use client";

import { useEffect, useMemo, useState } from "react";

import { usePreferencesStore } from "@/stores/use-preferences-store";
import { resolveThemeTokens } from "@/styles/skins/theme-resolver";

export interface ChartThemeConfig {
  mode: "light" | "dark";
  backgroundColor: "transparent";
  fontFamily: string;
  monoFontFamily: string;
  textPrimary: string;
  textMuted: string;
  axisLineColor: string;
  splitLineColor: string;
  tooltipBackground: string;
  tooltipBorderColor: string;
  tooltipShadow: string;
  seriesColors: string[];
  upColor: string;
  downColor: string;
  flatColor: string;
}

/**
 * 图表主题桥接 Hook。
 *
 * 为 Apache ECharts、TradingView Lightweight Charts 与 KLineChart 提供统一且随皮肤实时联动的视觉配置。
 */
export function useChartTheme(): ChartThemeConfig {
  const skinId = usePreferencesStore((state) => state.skinId);
  const customSkins = usePreferencesStore((state) => state.customSkins);
  const theme = usePreferencesStore((state) => state.theme);
  const colorScheme = usePreferencesStore((state) => state.colorScheme);
  const density = usePreferencesStore((state) => state.density);
  const fontPreset = usePreferencesStore((state) => state.fontPreset);
  const customOverrides = usePreferencesStore((state) => state.customOverrides);

  const [systemPrefersDark, setSystemPrefersDark] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemPrefersDark(mediaQuery.matches);
    const handler = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    mediaQuery.addEventListener("change", handler);
    return () => mediaQuery.removeEventListener("change", handler);
  }, []);

  return useMemo(() => {
    const resolved = resolveThemeTokens({
      skinId,
      customSkins,
      themeMode: theme,
      systemPrefersDark,
      colorScheme,
      density,
      fontPreset,
      customOverrides,
    });

    return {
      mode: resolved.resolvedMode,
      backgroundColor: "transparent",
      fontFamily: resolved.cssVariables["--font-sans-active"],
      monoFontFamily: resolved.cssVariables["--font-mono-active"],
      textPrimary: resolved.palette.textPrimary,
      textMuted: resolved.palette.textMuted,
      axisLineColor: resolved.palette.border,
      splitLineColor: resolved.palette.hairline,
      tooltipBackground: resolved.palette.surfaceElevated,
      tooltipBorderColor: resolved.palette.hairline,
      tooltipShadow: resolved.cssVariables["--shadow-floating"],
      seriesColors: resolved.palette.chartSeries,
      upColor: resolved.marketColors.up,
      downColor: resolved.marketColors.down,
      flatColor: resolved.marketColors.flat,
    };
  }, [
    skinId,
    customSkins,
    theme,
    systemPrefersDark,
    colorScheme,
    density,
    fontPreset,
    customOverrides,
  ]);
}
