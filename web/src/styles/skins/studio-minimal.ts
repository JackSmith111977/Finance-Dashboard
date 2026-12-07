import type { SkinDefinition } from "./types";

/**
 * FinBench 默认皮肤：Studio Minimal。
 *
 * 中性极简双模式设计：冷灰白浅色工作面与深炭黑终端色板，
 * 将高饱和色彩全部让渡给 K 线、财报图表与涨跌语义色。
 */
export const STUDIO_MINIMAL_SKIN: SkinDefinition = {
  id: "studio-minimal",
  name: "Studio Minimal",
  description: "默认中性极简皮肤：冷灰白 / 深炭黑高对比材质，999px 胶囊控件与发丝边框",
  version: "1.0.0",
  fontSans:
    '"Inter Tight Variable", "Inter Tight", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
  fontMono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  radiusCard: "12px",
  radiusControl: "999px",
  motionEasing: "cubic-bezier(0.16, 1, 0.3, 1)",
  modes: {
    light: {
      bg: "#f5f5f7",
      surface: "#ffffff",
      surfaceMuted: "#f0f0f2",
      surfaceElevated: "#ffffff",
      glass: "rgba(255, 255, 255, 0.65)",
      border: "#e5e5ea",
      hairline: "rgba(29, 29, 31, 0.10)",
      textPrimary: "#1d1d1f",
      textSecondary: "rgba(29, 29, 31, 0.78)",
      textMuted: "#6e6e73",
      accent: "#1d1d1f",
      accentForeground: "#ffffff",
      tick: "#d9d9d9",
      chartSeries: ["#2563eb", "#0891b2", "#d97706", "#7c3aed", "#64748b", "#e11d48"],
    },
    dark: {
      bg: "#0b0b0d",
      surface: "#141417",
      surfaceMuted: "#1c1c21",
      surfaceElevated: "#202026",
      glass: "rgba(20, 20, 23, 0.72)",
      border: "#2c2c32",
      hairline: "rgba(255, 255, 255, 0.10)",
      textPrimary: "#f5f5f7",
      textSecondary: "rgba(245, 245, 247, 0.78)",
      textMuted: "#98989d",
      accent: "#f5f5f7",
      accentForeground: "#0b0b0d",
      tick: "#3a3a42",
      chartSeries: ["#3b82f6", "#22d3ee", "#f59e0b", "#a78bfa", "#94a3b8", "#fb7185"],
    },
  },
};
