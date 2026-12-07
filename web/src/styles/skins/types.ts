/**
 * 多皮肤与主题解析引擎类型定义。
 */

export type ThemeMode = "light" | "dark" | "system";
export type ResolvedColorMode = "light" | "dark";
export type MarketColorScheme = "cn" | "intl";
export type UiDensity = "comfortable" | "compact";
export type FontPreset = "inter-tight" | "system" | "mono";

export interface SkinPalette {
  bg: string;
  surface: string;
  surfaceMuted: string;
  surfaceElevated: string;
  glass: string;
  border: string;
  hairline: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentForeground: string;
  tick: string;
  chartSeries: string[];
}

export interface SkinDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  fontSans: string;
  fontMono: string;
  radiusCard: string;
  radiusControl: string;
  motionEasing: string;
  modes: {
    light: SkinPalette;
    dark: SkinPalette;
  };
}

export interface PaletteOverrides {
  accent?: string;
  bg?: string;
  surface?: string;
}

export interface ResolvedThemeTokens {
  skin: SkinDefinition;
  resolvedMode: ResolvedColorMode;
  colorScheme: MarketColorScheme;
  density: UiDensity;
  fontPreset: FontPreset;
  palette: SkinPalette;
  cssVariables: Record<string, string>;
  marketColors: {
    up: string;
    down: string;
    upSoft: string;
    downSoft: string;
    flat: string;
    warn: string;
    danger: string;
  };
}
