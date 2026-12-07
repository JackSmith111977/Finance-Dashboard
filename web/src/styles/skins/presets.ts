import { STUDIO_MINIMAL_SKIN } from "./studio-minimal";
import type { SkinDefinition } from "./types";

/**
 * 内置扩展皮肤 02：Obsidian Terminal（专业硬朗终端风）。
 *
 * 采用更克制的方角（6px 控件 / 8px 卡片）与高识别度蓝青焦点色，适合密集交易盯盘。
 */
export const OBSIDIAN_TERMINAL_SKIN: SkinDefinition = {
  id: "obsidian-terminal",
  name: "Obsidian Terminal",
  description: "硬朗方角专业终端风：紧凑几何轮廓与高识别度金融蓝焦点",
  version: "1.0.0",
  fontSans:
    '"Inter Tight Variable", "Inter Tight", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  fontMono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace',
  radiusCard: "8px",
  radiusControl: "6px",
  motionEasing: "cubic-bezier(0.16, 1, 0.3, 1)",
  modes: {
    light: {
      bg: "#f1f4f8",
      surface: "#ffffff",
      surfaceMuted: "#e8edf3",
      surfaceElevated: "#ffffff",
      glass: "rgba(241, 244, 248, 0.78)",
      border: "#d5dde7",
      hairline: "rgba(15, 23, 42, 0.10)",
      textPrimary: "#0f172a",
      textSecondary: "#334155",
      textMuted: "#64748b",
      accent: "#2563eb",
      accentForeground: "#ffffff",
      tick: "#cbd5e1",
      chartSeries: ["#2563eb", "#0284c7", "#d97706", "#7c3aed", "#475569", "#db2777"],
    },
    dark: {
      bg: "#05070b",
      surface: "#0d1117",
      surfaceMuted: "#161b22",
      surfaceElevated: "#1c222b",
      glass: "rgba(13, 17, 23, 0.78)",
      border: "#252c37",
      hairline: "rgba(240, 246, 252, 0.10)",
      textPrimary: "#f0f6fc",
      textSecondary: "#c9d1d9",
      textMuted: "#8b949e",
      accent: "#38bdf8",
      accentForeground: "#05070b",
      tick: "#30363d",
      chartSeries: ["#38bdf8", "#60a5fa", "#fbbf24", "#c084fc", "#8b949e", "#fb7185"],
    },
  },
};

/**
 * 内置扩展皮肤 03：Paper Research（暖米白研报阅读风）。
 *
 * 低对比暖纸底色搭配深墨文字，适合长篇阅读财报、公告与投资复盘。
 */
export const PAPER_RESEARCH_SKIN: SkinDefinition = {
  id: "paper-research",
  name: "Paper Research",
  description: "暖米白纸感阅读风：护眼低反光暖灰底色，适合深度研报与复盘写作",
  version: "1.0.0",
  fontSans:
    '"Inter Tight Variable", "Inter Tight", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  fontMono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace',
  radiusCard: "12px",
  radiusControl: "999px",
  motionEasing: "cubic-bezier(0.16, 1, 0.3, 1)",
  modes: {
    light: {
      bg: "#f7f4ee",
      surface: "#fdfcf9",
      surfaceMuted: "#eee9df",
      surfaceElevated: "#ffffff",
      glass: "rgba(253, 252, 249, 0.72)",
      border: "#e3ddd1",
      hairline: "rgba(38, 34, 28, 0.10)",
      textPrimary: "#24211c",
      textSecondary: "rgba(36, 33, 28, 0.80)",
      textMuted: "#766f64",
      accent: "#2f2a23",
      accentForeground: "#fdfcf9",
      tick: "#d7d0c3",
      chartSeries: ["#1d4ed8", "#0f766e", "#b45309", "#6d28d9", "#57534e", "#be123c"],
    },
    dark: {
      bg: "#12110f",
      surface: "#1a1815",
      surfaceMuted: "#24211d",
      surfaceElevated: "#292621",
      glass: "rgba(26, 24, 21, 0.76)",
      border: "#34302a",
      hairline: "rgba(244, 239, 230, 0.10)",
      textPrimary: "#f4efe6",
      textSecondary: "rgba(244, 239, 230, 0.78)",
      textMuted: "#a49c8f",
      accent: "#e7decb",
      accentForeground: "#12110f",
      tick: "#453f37",
      chartSeries: ["#60a5fa", "#2dd4bf", "#fbbf24", "#a78bfa", "#a8a29e", "#fb7185"],
    },
  },
};

export const DEFAULT_SKIN_ID = STUDIO_MINIMAL_SKIN.id;

export const BUILTIN_SKINS: SkinDefinition[] = [
  STUDIO_MINIMAL_SKIN,
  OBSIDIAN_TERMINAL_SKIN,
  PAPER_RESEARCH_SKIN,
];

/**
 * 根据 skinId 查找内置或用户导入的自定义皮肤，未命中时回落至默认皮肤。
 */
export function findSkinById(skinId: string, customSkins: SkinDefinition[] = []): SkinDefinition {
  const allSkins = [...BUILTIN_SKINS, ...customSkins];
  return allSkins.find((skin) => skin.id === skinId) ?? STUDIO_MINIMAL_SKIN;
}
