"use client";

import { BookOpen } from "lucide-react";
import { useState } from "react";

import { GlossaryBrowserModal } from "@/components/ui/glossary-browser-modal";
import { GlossaryTip } from "@/components/ui/glossary-tip";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { usePreferencesStore } from "@/stores/use-preferences-store";

type GlossaryToggleValue = "on" | "off";

const GLOSSARY_OPTIONS: SegmentedOption<GlossaryToggleValue>[] = [
  { value: "on", label: "开启提示" },
  { value: "off", label: "隐藏图标" },
];

/**
 * 系统配置页「投研辅助 · 指标百科提示」偏好卡片。
 */
export function GlossaryPreferenceCard() {
  const showGlossaryTips = usePreferencesStore((state) => state.showGlossaryTips);
  const setShowGlossaryTips = usePreferencesStore((state) => state.setShowGlossaryTips);
  const [browserOpen, setBrowserOpen] = useState(false);

  return (
    <section className="surface-card space-y-4" style={{ padding: "var(--card-padding)" }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <h2 className="text-[15px] font-semibold">投研辅助 · 指标百科提示</h2>
            <GlossaryTip termKey="pe_ttm" alwaysShow />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            在盘面、估值分位、ETF、筹码与财报等非常识指标旁展示轻量问号图标；悬停速览，点击固定。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setBrowserOpen(true)}
          style={{ borderRadius: "var(--radius-control)" }}
          className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--border)]"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>打开指标百科</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-s)] border border-[var(--hairline)] bg-[var(--surface-muted)]/50 px-3.5 py-2.5">
        <div className="text-xs text-[var(--text-secondary)]">
          全站行内 <span className="font-mono-code font-medium">?</span>{" "}
          百科图标显示（关闭后仍可从左侧栏随时查阅完整词典）
        </div>
        <SegmentedControl
          options={GLOSSARY_OPTIONS}
          value={showGlossaryTips ? "on" : "off"}
          onChange={(val) => setShowGlossaryTips(val === "on")}
        />
      </div>

      <GlossaryBrowserModal open={browserOpen} onClose={() => setBrowserOpen(false)} />
    </section>
  );
}
