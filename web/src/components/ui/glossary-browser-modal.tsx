"use client";

import { BookOpen, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { GLOSSARY_CATEGORY_META, GLOSSARY_LIST, type GlossaryCategory } from "@/lib/glossary";
import { cn } from "@/lib/utils";

type CategoryFilter = "all" | GlossaryCategory;

const CATEGORY_TABS: Array<{ value: CategoryFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "market", label: GLOSSARY_CATEGORY_META.market.shortLabel },
  { value: "valuation", label: GLOSSARY_CATEGORY_META.valuation.shortLabel },
  { value: "etf", label: GLOSSARY_CATEGORY_META.etf.shortLabel },
  { value: "technical", label: GLOSSARY_CATEGORY_META.technical.shortLabel },
  { value: "financials", label: GLOSSARY_CATEGORY_META.financials.shortLabel },
];

export interface GlossaryBrowserModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 全站金融与统计指标百科总览弹窗：支持 5 大领域分类筛选与关键词实时检索。
 */
export function GlossaryBrowserModal({ open, onClose }: GlossaryBrowserModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: GLOSSARY_LIST.length,
      market: 0,
      valuation: 0,
      etf: 0,
      technical: 0,
      financials: 0,
    };
    for (const item of GLOSSARY_LIST) {
      counts[item.category] += 1;
    }
    return counts;
  }, []);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GLOSSARY_LIST.filter((item) => {
      if (category !== "all" && item.category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.plain.toLowerCase().includes(q) ||
        item.formula.toLowerCase().includes(q) ||
        item.reference.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="金融与统计指标百科"
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          borderRadius: "var(--radius-panel)",
          boxShadow: "var(--shadow-floating)",
        }}
        className="flex max-h-[84vh] w-full max-w-4xl flex-col overflow-hidden border border-[var(--hairline)] bg-[var(--surface-elevated)]"
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-s)] bg-[var(--surface-muted)] text-[var(--text-primary)]">
              <BookOpen className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                金融与统计指标百科
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                共收录 {GLOSSARY_LIST.length} 个核心投研概念，覆盖盘面、估值、ETF、技术面与财报口径
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭百科弹窗"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 检索与分类工具栏 */}
        <div className="space-y-3 border-b border-[var(--hairline)] bg-[var(--surface)]/70 px-5 py-3.5">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-muted)]" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索指标名称、公式或关键词（如 PE、IOPV、委比、商誉、MACD、分位）..."
              style={{ borderRadius: "var(--radius-control)" }}
              className="w-full border border-[var(--hairline)] bg-[var(--surface)] py-2 pr-9 pl-9 text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="清空搜索词"
                className="absolute right-2.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORY_TABS.map((tab) => {
                const active = category === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => setCategory(tab.value)}
                    style={{ borderRadius: "var(--radius-pill)" }}
                    className={cn(
                      "inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        "num-tabular text-[10px]",
                        active ? "opacity-80" : "text-[var(--text-muted)]",
                      )}
                    >
                      {categoryCounts[tab.value]}
                    </span>
                  </button>
                );
              })}
            </div>

            <span className="num-tabular text-xs text-[var(--text-muted)]">
              当前匹配 {filteredItems.length} 条
            </span>
          </div>
        </div>

        {/* 词条列表 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                未找到与「{query}」匹配的指标词条
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                尝试缩短关键词或切换回「全部」分类浏览
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {filteredItems.map((item) => {
                const meta = GLOSSARY_CATEGORY_META[item.category];
                return (
                  <article
                    key={item.key}
                    style={{ borderRadius: "var(--radius-card)" }}
                    className="flex flex-col justify-between border border-[var(--hairline)] bg-[var(--surface)] p-3.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {item.title}
                        </h3>
                        <span
                          className={cn(
                            "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                            meta.badgeClass,
                          )}
                        >
                          {meta.shortLabel}
                        </span>
                      </div>

                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {item.plain}
                      </p>

                      <div className="mt-2 rounded-[var(--radius-xs)] border border-[var(--hairline)] bg-[var(--surface-muted)]/70 px-2.5 py-1.5">
                        <div className="font-mono-code text-[11px] break-words text-[var(--text-primary)]">
                          {item.formula}
                        </div>
                      </div>
                    </div>

                    <p className="mt-2 border-t border-dashed border-[var(--hairline)] pt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      <span className="font-medium text-sky-600 dark:text-sky-400">
                        口径与提示：
                      </span>
                      {item.reference}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * 左侧导航栏「指标百科」入口按钮（自管理弹窗开关，保持 AppShell 精简）。
 */
export function SidebarGlossaryTrigger({ tabIndex }: { tabIndex?: number }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        tabIndex={tabIndex}
        style={{
          borderRadius: "var(--radius-control)",
          transitionDuration: "var(--duration-fast)",
          transitionTimingFunction: "var(--ease-out-expo)",
        }}
        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]"
      >
        <BookOpen className="h-4 w-4 shrink-0" />
        <span>指标百科</span>
      </button>
      <GlossaryBrowserModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
