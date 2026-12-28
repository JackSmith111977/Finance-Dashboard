"use client";

import { Check, Download, RotateCcw, Trash2, Upload } from "lucide-react";
import { useState } from "react";

import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { GlossaryPreferenceCard } from "@/features/settings/glossary-preference-card";
import { formatSignedPercent, getTrendColorClass } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  usePreferencesStore,
  type FontPreset,
  type MarketColorScheme,
  type PaletteOverrides,
  type ThemeMode,
  type UiDensity,
} from "@/stores/use-preferences-store";
import { BUILTIN_SKINS, findSkinById } from "@/styles/skins/presets";
import { validateSkinDefinition } from "@/styles/skins/theme-resolver";

const THEME_OPTIONS: SegmentedOption<ThemeMode>[] = [
  { value: "light", label: "浅色阅读" },
  { value: "dark", label: "深色终端" },
  { value: "system", label: "跟随系统" },
];

const COLOR_SCHEME_OPTIONS: SegmentedOption<MarketColorScheme>[] = [
  { value: "cn", label: "红涨绿跌", badge: "A 股" },
  { value: "intl", label: "绿涨红跌", badge: "国际" },
];

const DENSITY_OPTIONS: SegmentedOption<UiDensity>[] = [
  { value: "comfortable", label: "标准舒适" },
  { value: "compact", label: "紧凑终端" },
];

const FONT_OPTIONS: SegmentedOption<FontPreset>[] = [
  { value: "inter-tight", label: "Inter Tight" },
  { value: "system", label: "系统默认" },
  { value: "mono", label: "等宽优先" },
];

export default function SettingsPage() {
  const {
    skinId,
    customSkins,
    theme,
    colorScheme,
    density,
    fontPreset,
    customOverrides,
    setSkinId,
    setTheme,
    setColorScheme,
    setDensity,
    setFontPreset,
    setCustomOverride,
    clearCustomOverrides,
    upsertCustomSkin,
    removeCustomSkin,
    resetDefaults,
  } = usePreferencesStore();

  const [jsonInput, setJsonInput] = useState("");
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const activeSkin = findSkinById(skinId, customSkins);
  const allSkins = [...BUILTIN_SKINS, ...customSkins];
  const customSkinIds = new Set(customSkins.map((s) => s.id));

  const handleExportCurrentSkin = () => {
    const exported = JSON.stringify(activeSkin, null, 2);
    setJsonInput(exported);
    setFeedback({ type: "ok", text: `已导出当前皮肤「${activeSkin.name}」JSON 到下方编辑区` });
  };

  const handleImportSkin = () => {
    if (!jsonInput.trim()) {
      setFeedback({ type: "error", text: "请先粘贴符合 SkinDefinition 结构的 JSON 文本" });
      return;
    }

    try {
      const parsed: unknown = JSON.parse(jsonInput);
      const validation = validateSkinDefinition(parsed);
      if (!validation.ok) {
        setFeedback({ type: "error", text: validation.error });
        return;
      }
      upsertCustomSkin(validation.skin);
      setFeedback({
        type: "ok",
        text: `已成功导入并启用自定义皮肤「${validation.skin.name}」`,
      });
    } catch {
      setFeedback({ type: "error", text: "JSON 语法解析失败，请检查括号与引号格式" });
    }
  };

  const overrideFields: { key: keyof PaletteOverrides; label: string; placeholder: string }[] = [
    { key: "accent", label: "焦点/主交互色 (--accent)", placeholder: "#2563eb" },
    { key: "bg", label: "画布底色 (--bg)", placeholder: "#f5f5f7" },
    { key: "surface", label: "卡片表面色 (--surface)", placeholder: "#ffffff" },
  ];

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
            Preferences · Skin Engine
          </div>
          <h1 className="mt-1 text-2xl font-medium tracking-[-0.02em]">系统配置与外观皮肤</h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            支持内置皮肤切换、局部颜色覆盖以及自定义皮肤 JSON 导入，修改后全站 UI 与图表同步生效。
          </p>
        </div>

        <button
          type="button"
          onClick={resetDefaults}
          style={{ borderRadius: "var(--radius-control)" }}
          className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-s)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>恢复默认</span>
        </button>
      </div>

      {/* 1. 内置与自定义皮肤画廊 */}
      <section className="surface-card space-y-4" style={{ padding: "var(--card-padding)" }}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold">外观皮肤预设</h2>
            <p className="text-xs text-[var(--text-muted)]">
              默认启用 Studio Minimal；可随时切换其他预设或导入自定义皮肤。
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {allSkins.map((skin) => {
            const active = skin.id === activeSkin.id;
            const isCustom = customSkinIds.has(skin.id);
            const previewSwatches = [
              skin.modes.light.bg,
              skin.modes.light.surface,
              skin.modes.dark.bg,
              skin.modes.light.accent,
            ];

            return (
              <div
                key={skin.id}
                style={{
                  borderRadius: "var(--radius-card)",
                  transitionDuration: "var(--duration-fast)",
                  transitionTimingFunction: "var(--ease-out-expo)",
                }}
                className={cn(
                  "relative flex flex-col justify-between border p-4 transition-colors",
                  active
                    ? "border-[var(--accent)] bg-[var(--surface-muted)]"
                    : "border-[var(--hairline)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]",
                )}
              >
                <button
                  type="button"
                  onClick={() => setSkinId(skin.id)}
                  className="text-left focus:outline-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{skin.name}</span>
                    {active ? (
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)]"
                        aria-label="已启用"
                      >
                        <Check className="h-3 w-3" />
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-[var(--text-muted)]">
                    {skin.description}
                  </p>
                </button>

                <div className="mt-4 flex items-center justify-between border-t border-dashed border-[var(--hairline)] pt-3">
                  <div className="flex items-center gap-1.5">
                    {previewSwatches.map((colorHex, idx) => (
                      <span
                        key={`${skin.id}-${idx}`}
                        className="h-4 w-4 rounded-full border border-[var(--hairline)]"
                        style={{ backgroundColor: colorHex }}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                      {skin.radiusControl === "999px" ? "胶囊" : `方角 ${skin.radiusControl}`}
                    </span>
                    {isCustom ? (
                      <button
                        type="button"
                        onClick={() => removeCustomSkin(skin.id)}
                        title="删除此自定义皮肤"
                        className="text-[var(--text-muted)] transition-colors hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. 核心显示与金融语义偏好 */}
      <section className="surface-card space-y-5" style={{ padding: "var(--card-padding)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">显示模式与金融习惯</h2>
          <div className="num-tabular flex items-center gap-2 text-xs font-semibold">
            <span
              className={cn("rounded-full px-2.5 py-0.5", getTrendColorClass(3.25))}
              style={{ backgroundColor: "var(--up-soft)" }}
            >
              涨 {formatSignedPercent(3.25)}
            </span>
            <span
              className={cn("rounded-full px-2.5 py-0.5", getTrendColorClass(-1.8))}
              style={{ backgroundColor: "var(--down-soft)" }}
            >
              跌 {formatSignedPercent(-1.8)}
            </span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">明暗模式</div>
            <SegmentedControl options={THEME_OPTIONS} value={theme} onChange={setTheme} />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">涨跌语义色</div>
            <SegmentedControl
              options={COLOR_SCHEME_OPTIONS}
              value={colorScheme}
              onChange={setColorScheme}
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">字体栈预设</div>
            <SegmentedControl options={FONT_OPTIONS} value={fontPreset} onChange={setFontPreset} />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">信息密度</div>
            <SegmentedControl options={DENSITY_OPTIONS} value={density} onChange={setDensity} />
          </div>
        </div>
      </section>

      {/* 2.5 投研辅助 · 指标百科提示 */}
      <GlossaryPreferenceCard />

      {/* 3. 局部颜色覆盖 */}
      <section className="surface-card space-y-4" style={{ padding: "var(--card-padding)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold">局部色值覆盖</h2>
            <p className="text-xs text-[var(--text-muted)]">
              在不新建完整皮肤的前提下，单独覆盖当前主题的核心色值。
            </p>
          </div>
          {Object.keys(customOverrides).length > 0 ? (
            <button
              type="button"
              onClick={clearCustomOverrides}
              className="text-xs font-medium text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--text-primary)]"
            >
              清除全部覆盖
            </button>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {overrideFields.map((field) => {
            const currentVal = customOverrides[field.key] ?? "";
            return (
              <div
                key={field.key}
                className="space-y-1.5 rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)] p-3"
              >
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {field.label}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      currentVal.startsWith("#") && currentVal.length === 7 ? currentVal : "#2563eb"
                    }
                    onChange={(e) => setCustomOverride(field.key, e.target.value)}
                    className="h-7 w-7 cursor-pointer rounded border border-[var(--hairline)] bg-transparent p-0"
                  />
                  <input
                    type="text"
                    value={currentVal}
                    onChange={(e) => setCustomOverride(field.key, e.target.value)}
                    placeholder={`默认（例 ${field.placeholder}）`}
                    className="font-mono-code min-w-0 flex-1 rounded-[var(--radius-xs)] border border-[var(--hairline)] bg-[var(--surface)] px-2.5 py-1 text-xs outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. 自定义皮肤 JSON 导入 / 导出 */}
      <section className="surface-card space-y-3" style={{ padding: "var(--card-padding)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold">
              自定义皮肤导入 / 导出（SkinDefinition JSON）
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              可导出当前皮肤 JSON 二次修改，或粘贴社区/AI 生成的皮肤配置直接导入启用。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCurrentSkin}
              style={{ borderRadius: "var(--radius-control)" }}
              className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--border)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出当前皮肤</span>
            </button>
            <button
              type="button"
              onClick={handleImportSkin}
              style={{ borderRadius: "var(--radius-control)" }}
              className="inline-flex items-center gap-1.5 bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>校验并导入</span>
            </button>
          </div>
        </div>

        <textarea
          rows={7}
          value={jsonInput}
          onChange={(e) => setJsonInput(e.target.value)}
          placeholder="点击“导出当前皮肤”获取模板，或在此粘贴符合 SkinDefinition 结构的 JSON..."
          className="font-mono-code w-full rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />

        {feedback ? (
          <p
            className={cn(
              "text-xs font-medium",
              feedback.type === "ok" ? "text-emerald-500" : "text-rose-500",
            )}
          >
            {feedback.text}
          </p>
        ) : null}
      </section>
    </div>
  );
}
