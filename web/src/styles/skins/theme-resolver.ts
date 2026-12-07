import { findSkinById } from "./presets";
import type {
  FontPreset,
  MarketColorScheme,
  PaletteOverrides,
  ResolvedColorMode,
  ResolvedThemeTokens,
  SkinDefinition,
  SkinPalette,
  ThemeMode,
  UiDensity,
} from "./types";

const SYSTEM_SANS_STACK = '"PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif';

const DENSITY_VARS: Record<UiDensity, Record<string, string>> = {
  comfortable: {
    "--card-padding": "1.25rem",
    "--grid-gap": "1rem",
    "--row-height": "2.75rem",
  },
  compact: {
    "--card-padding": "0.875rem",
    "--grid-gap": "0.75rem",
    "--row-height": "2.125rem",
  },
};

/**
 * 根据模式和涨跌习惯计算金融语义色。
 */
function resolveMarketColors(
  mode: ResolvedColorMode,
  colorScheme: MarketColorScheme,
): ResolvedThemeTokens["marketColors"] {
  const red = mode === "dark" ? "#ef4444" : "#dc2626";
  const green = mode === "dark" ? "#22c55e" : "#16a34a";
  const redSoft = mode === "dark" ? "rgba(239, 68, 68, 0.14)" : "rgba(220, 38, 38, 0.10)";
  const greenSoft = mode === "dark" ? "rgba(34, 197, 94, 0.14)" : "rgba(22, 163, 74, 0.10)";

  const isCn = colorScheme === "cn";
  return {
    up: isCn ? red : green,
    down: isCn ? green : red,
    upSoft: isCn ? redSoft : greenSoft,
    downSoft: isCn ? greenSoft : redSoft,
    flat: mode === "dark" ? "#98989d" : "#6e6e73",
    warn: mode === "dark" ? "#f59e0b" : "#d97706",
    danger: mode === "dark" ? "#f43f5e" : "#e11d48",
  };
}

/**
 * 解析三层皮肤配置，生成最终 CSS 变量与图表消费上下文。
 *
 * 优先级：内置/自定义皮肤基础 Token -> 明暗模式/语义色/字体/密度 -> 用户局部颜色覆盖。
 */
export function resolveThemeTokens(params: {
  skinId: string;
  customSkins?: SkinDefinition[];
  themeMode: ThemeMode;
  systemPrefersDark: boolean;
  colorScheme: MarketColorScheme;
  density: UiDensity;
  fontPreset: FontPreset;
  customOverrides?: PaletteOverrides;
}): ResolvedThemeTokens {
  const skin = findSkinById(params.skinId, params.customSkins);
  const resolvedMode: ResolvedColorMode =
    params.themeMode === "system"
      ? params.systemPrefersDark
        ? "dark"
        : "light"
      : params.themeMode;

  const basePalette = skin.modes[resolvedMode];
  const overrides = params.customOverrides ?? {};

  const palette: SkinPalette = {
    ...basePalette,
    accent: overrides.accent?.trim() || basePalette.accent,
    bg: overrides.bg?.trim() || basePalette.bg,
    surface: overrides.surface?.trim() || basePalette.surface,
  };

  const marketColors = resolveMarketColors(resolvedMode, params.colorScheme);
  const fontSansValue =
    params.fontPreset === "system"
      ? SYSTEM_SANS_STACK
      : params.fontPreset === "mono"
        ? skin.fontMono
        : skin.fontSans;

  const shadowSubtle =
    resolvedMode === "dark" ? "0 2px 8px rgba(0, 0, 0, 0.35)" : "0 2px 4px rgba(0, 0, 0, 0.06)";
  const shadowFloating =
    resolvedMode === "dark"
      ? "0 12px 32px rgba(0, 0, 0, 0.50)"
      : "0 8px 24px rgba(29, 29, 31, 0.10)";

  const cssVariables: Record<string, string> = {
    "--bg": palette.bg,
    "--surface": palette.surface,
    "--surface-muted": palette.surfaceMuted,
    "--surface-elevated": palette.surfaceElevated,
    "--glass": palette.glass,
    "--border": palette.border,
    "--hairline": palette.hairline,
    "--text-primary": palette.textPrimary,
    "--text-secondary": palette.textSecondary,
    "--text-muted": palette.textMuted,
    "--accent": palette.accent,
    "--accent-foreground": palette.accentForeground,
    "--tick": palette.tick,
    "--up": marketColors.up,
    "--down": marketColors.down,
    "--up-soft": marketColors.upSoft,
    "--down-soft": marketColors.downSoft,
    "--flat": marketColors.flat,
    "--warn": marketColors.warn,
    "--danger": marketColors.danger,
    "--font-sans-active": fontSansValue,
    "--font-mono-active": skin.fontMono,
    "--radius-card": skin.radiusCard,
    "--radius-control": skin.radiusControl,
    "--ease-out-expo": skin.motionEasing,
    "--shadow-s": shadowSubtle,
    "--shadow-floating": shadowFloating,
    ...DENSITY_VARS[params.density],
  };

  return {
    skin,
    resolvedMode,
    colorScheme: params.colorScheme,
    density: params.density,
    fontPreset: params.fontPreset,
    palette,
    cssVariables,
    marketColors,
  };
}

/**
 * 将解析后的 Token 与语义属性实时注入 `<html>` 根节点。
 */
export function applyTokensToDocument(root: HTMLElement, resolved: ResolvedThemeTokens): void {
  root.classList.toggle("dark", resolved.resolvedMode === "dark");
  root.setAttribute("data-skin", resolved.skin.id);
  root.setAttribute("data-color-scheme", resolved.colorScheme);
  root.setAttribute("data-density", resolved.density);

  for (const [key, value] of Object.entries(resolved.cssVariables)) {
    root.style.setProperty(key, value);
  }
}

const REQUIRED_PALETTE_KEYS: (keyof SkinPalette)[] = [
  "bg",
  "surface",
  "surfaceMuted",
  "surfaceElevated",
  "glass",
  "border",
  "hairline",
  "textPrimary",
  "textSecondary",
  "textMuted",
  "accent",
  "accentForeground",
  "tick",
  "chartSeries",
];

function isValidPalette(candidate: unknown): candidate is SkinPalette {
  if (!candidate || typeof candidate !== "object") return false;
  const record = candidate as Record<string, unknown>;
  for (const key of REQUIRED_PALETTE_KEYS) {
    if (key === "chartSeries") {
      if (!Array.isArray(record[key]) || record[key].length === 0) return false;
      if (!record[key].every((item) => typeof item === "string" && item.trim().length > 0)) {
        return false;
      }
    } else if (typeof record[key] !== "string" || record[key].trim().length === 0) {
      return false;
    }
  }
  return true;
}

/**
 * 校验导入的自定义皮肤 JSON 是否符合 `SkinDefinition` 契约。
 */
export function validateSkinDefinition(
  raw: unknown,
): { ok: true; skin: SkinDefinition } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "皮肤 JSON 必须是一个有效对象" };
  }

  const obj = raw as Record<string, unknown>;
  const stringFields: (keyof SkinDefinition)[] = [
    "id",
    "name",
    "description",
    "version",
    "fontSans",
    "fontMono",
    "radiusCard",
    "radiusControl",
    "motionEasing",
  ];

  for (const field of stringFields) {
    if (typeof obj[field] !== "string" || obj[field].trim().length === 0) {
      return { ok: false, error: `缺少或非法字段：${field}` };
    }
  }

  const idValue = (obj.id as string).trim();
  if (!/^[a-z0-9-]+$/.test(idValue)) {
    return { ok: false, error: "皮肤 id 仅支持小写字母、数字和连字符 (-)" };
  }

  const modes = obj.modes as Record<string, unknown> | undefined;
  if (!modes || !isValidPalette(modes.light) || !isValidPalette(modes.dark)) {
    return { ok: false, error: "modes.light 与 modes.dark 必须包含完整的 SkinPalette 色板字段" };
  }

  return {
    ok: true,
    skin: raw as SkinDefinition,
  };
}
