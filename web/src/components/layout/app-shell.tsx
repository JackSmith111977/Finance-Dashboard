"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowUp,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Database,
  FlaskConical,
  LayoutDashboard,
  ListFilter,
  Moon,
  Palette,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { MeowFinLogo } from "@/components/brand/meowfin-logo";
import { SidebarGlossaryTrigger } from "@/components/ui/glossary-browser-modal";
import { GlobalSearchModal } from "@/features/watchlist/components/global-search-modal";
import { getDeltaBadgeClass, getDeltaTextClass } from "@/features/watchlist/format";
import { fetchHealth } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/use-preferences-store";
import { findSkinById } from "@/styles/skins/presets";

import { useFloatingContextStore } from "./floating-context-store";

const PRIMARY_NAV_ITEMS = [
  { href: "/", label: "驾驶舱", icon: LayoutDashboard },
  { href: "/watchlist", label: "自选观测", icon: ListFilter },
  { href: "/quant", label: "量化实验室", icon: FlaskConical },
  { href: "/portfolio", label: "投资复盘", icon: BookOpenCheck },
] as const;

const SYSTEM_NAV_ITEMS = [
  { href: "/settings", label: "系统配置", icon: Settings },
  { href: "/data-ops", label: "数据中心", icon: Database },
] as const;

interface AppShellProps {
  children: ReactNode;
}

/**
 * 金融工作台全局外壳：
 * - 无传统通栏页头，顶部仅悬浮毛玻璃胶囊/圆形控件（搜标的胶囊随页面下滚平滑收缩为左上角圆形）
 * - 左侧固定高度导航栏，纵向正中边缘提供箭头切换折叠，支持 Ctrl+B 快捷键
 */
export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement | null>(null);

  const skinId = usePreferencesStore((state) => state.skinId);
  const customSkins = usePreferencesStore((state) => state.customSkins);
  const theme = usePreferencesStore((state) => state.theme);
  const sidebarCollapsed = usePreferencesStore((state) => state.sidebarCollapsed);
  const setTheme = usePreferencesStore((state) => state.setTheme);
  const toggleSidebar = usePreferencesStore((state) => state.toggleSidebar);

  const [searchOpen, setSearchOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  const floatingAsset = useFloatingContextStore((state) => state.asset);
  const floatingVisible = useFloatingContextStore((state) => state.visible);
  const clearFloatingContext = useFloatingContextStore((state) => state.clear);

  const activeSkin = findSkinById(skinId, customSkins);

  const { data: health, isError } = useQuery({
    queryKey: ["system-health"],
    queryFn: fetchHealth,
    refetchInterval: 60_000,
  });

  // 路由切换时重置滚动区至顶部并清空旧页上下文胶囊，由 onScroll 自然恢复搜索长胶囊形态
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    setIsScrolled(false);
    clearFloatingContext();
  }, [clearFloatingContext, pathname]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (key !== "b") {
        return;
      }
      const target = event.target as HTMLElement | null;
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      if (isEditing) return;

      event.preventDefault();
      toggleSidebar();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleSidebar]);

  const isHealthy = health?.status === "ok";
  const toggleQuickTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <div className="relative flex h-screen overflow-hidden bg-[var(--bg)] text-[var(--text-primary)]">
      <aside
        aria-hidden={sidebarCollapsed}
        style={{
          transitionDuration: "var(--duration-normal)",
          transitionTimingFunction: "var(--ease-out-expo)",
        }}
        className={cn(
          "h-full shrink-0 overflow-hidden bg-[var(--surface)] transition-[width,opacity]",
          sidebarCollapsed
            ? "pointer-events-none w-0 border-r-0 opacity-0"
            : "w-60 border-r border-[var(--hairline)] opacity-100",
        )}
      >
        <div className="flex h-full w-60 flex-col justify-between overflow-y-auto px-3 py-4">
          <div className="space-y-6">
            <div className="flex items-center gap-2.5 px-2.5">
              <MeowFinLogo size={30} className="shrink-0 text-[var(--text-primary)]" />
              <div>
                <div className="text-sm font-semibold tracking-tight">MeowFin</div>
                <div className="text-[11px] text-[var(--text-muted)]">个人投研工作台</div>
              </div>
            </div>

            <nav className="space-y-1">
              {PRIMARY_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname === item.href ||
                      (item.href === "/watchlist" && pathname.startsWith("/asset/"));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    tabIndex={sidebarCollapsed ? -1 : undefined}
                    style={{
                      borderRadius: "var(--radius-control)",
                      transitionDuration: "var(--duration-fast)",
                      transitionTimingFunction: "var(--ease-out-expo)",
                    }}
                    className={cn(
                      "flex items-center gap-2.5 px-3.5 py-2 text-[13px] transition-colors",
                      active
                        ? "bg-[var(--accent)] font-medium text-[var(--accent-foreground)] shadow-[var(--shadow-s)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="space-y-3 border-t border-[var(--hairline)] pt-3">
            <nav className="space-y-1">
              <SidebarGlossaryTrigger tabIndex={sidebarCollapsed ? -1 : undefined} />
              {SYSTEM_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    tabIndex={sidebarCollapsed ? -1 : undefined}
                    style={{
                      borderRadius: "var(--radius-control)",
                      transitionDuration: "var(--duration-fast)",
                      transitionTimingFunction: "var(--ease-out-expo)",
                    }}
                    className={cn(
                      "flex items-center gap-2.5 px-3.5 py-2 text-[13px] transition-colors",
                      active
                        ? "bg-[var(--accent)] font-medium text-[var(--accent-foreground)] shadow-[var(--shadow-s)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div
              className="border border-[var(--hairline)] bg-[var(--surface-muted)] px-3 py-2.5 text-xs"
              style={{ borderRadius: "var(--radius-card)" }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">后端状态</span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      isError ? "bg-rose-500" : isHealthy ? "bg-emerald-500" : "bg-amber-500",
                    )}
                  />
                  {isError ? "未连接" : isHealthy ? "正常" : "降级"}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between border-t border-dashed border-[var(--hairline)] pt-1.5 text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1 truncate">
                  <Palette className="h-3 w-3 shrink-0" />
                  {activeSkin.name}
                </span>
                <span className="num-tabular font-mono-code">v{health?.version ?? "0.1.0"}</span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* 导航栏纵向居中箭头折叠按钮 */}
      <button
        type="button"
        onClick={toggleSidebar}
        aria-expanded={!sidebarCollapsed}
        title={sidebarCollapsed ? "展开导航栏 (Ctrl+B)" : "折叠导航栏 (Ctrl+B)"}
        style={{
          transitionDuration: "var(--duration-normal)",
          transitionTimingFunction: "var(--ease-out-expo)",
          boxShadow: "var(--shadow-s)",
        }}
        className={cn(
          "absolute top-1/2 z-40 flex h-10 w-5 -translate-y-1/2 items-center justify-center rounded-r-full border border-l-0 border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-muted)] transition-[left,color,background-color] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]",
          sidebarCollapsed ? "left-0" : "left-60",
        )}
      >
        {sidebarCollapsed ? (
          <ChevronRight className="h-3.5 w-3.5" />
        ) : (
          <ChevronLeft className="h-3.5 w-3.5" />
        )}
      </button>

      {/* 右侧视口区：无传统页头，左上角动态标的毛玻璃胶囊 + 右上角全局搜索（下滚缩圆）与主题圆钮 */}
      <div className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        {/* 左上角动态上下文毛玻璃胶囊（详情页滚过顶部大抬头后平滑浮现，点击回顶） */}
        {floatingAsset ? (
          <button
            type="button"
            onClick={() => mainRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
            title="回到顶部查看标的抬头"
            aria-hidden={!floatingVisible}
            tabIndex={floatingVisible ? 0 : -1}
            style={{
              borderRadius: "var(--radius-pill)",
              transitionDuration: "var(--duration-panel)",
              transitionTimingFunction: "var(--ease-out-expo)",
              boxShadow: "var(--shadow-floating)",
            }}
            className={cn(
              "group absolute top-4 left-6 z-30 flex h-10 max-w-[calc(100%-148px)] items-center gap-2.5 border border-[var(--hairline)] bg-[var(--glass)] px-3.5 text-left backdrop-blur-md transition-[opacity,transform,border-color] hover:border-[var(--border)]",
              floatingVisible
                ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                : "pointer-events-none -translate-y-2 scale-95 opacity-0",
            )}
          >
            <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
              {floatingAsset.name}
            </span>
            <span className="font-mono-code hidden shrink-0 text-[11px] text-[var(--text-muted)] sm:inline">
              {floatingAsset.symbol}
            </span>
            <span className="h-3.5 w-px shrink-0 bg-[var(--hairline)]" aria-hidden="true" />
            <span
              className={cn(
                "num-tabular shrink-0 text-[13px] font-semibold",
                getDeltaTextClass(floatingAsset.changePctNum),
              )}
            >
              {floatingAsset.priceText}
            </span>
            <span
              className={cn(
                "num-tabular shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                getDeltaBadgeClass(floatingAsset.changePctNum),
              )}
            >
              {floatingAsset.changePctText}
            </span>
            <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
          </button>
        ) : null}

        {/* 右上角全局工具区：搜索胶囊（下滚向右平滑缩圆） + 浅/深色切换圆钮 */}
        <div className="absolute top-4 right-6 z-30 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            title="全局搜标的 (Ctrl+K)"
            style={{
              borderRadius: "var(--radius-pill)",
              transitionDuration: "var(--duration-panel)",
              transitionTimingFunction: "var(--ease-out-expo)",
              boxShadow: "var(--shadow-floating)",
            }}
            className={cn(
              "flex h-10 items-center overflow-hidden border border-[var(--hairline)] bg-[var(--glass)] text-[var(--text-muted)] backdrop-blur-md transition-[width,padding,border-color,color] hover:border-[var(--border)] hover:text-[var(--text-primary)]",
              isScrolled
                ? "w-10 justify-center px-0"
                : "w-[240px] justify-start px-3.5 sm:w-[320px]",
            )}
          >
            <Search className="h-4 w-4 shrink-0" />
            <div
              style={{
                transitionDuration: "var(--duration-panel)",
                transitionTimingFunction: "var(--ease-out-expo)",
              }}
              className={cn(
                "flex min-w-0 items-center justify-between overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin]",
                isScrolled
                  ? "pointer-events-none ml-0 max-w-0 opacity-0"
                  : "ml-2.5 max-w-[272px] flex-1 opacity-100",
              )}
            >
              <span className="truncate text-[13px]">搜标的：代码 / 简称 / 拼音</span>
              <span className="font-mono-code ml-2 shrink-0 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                Ctrl K
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={toggleQuickTheme}
            title={theme === "dark" ? "切换浅色模式" : "切换深色模式"}
            aria-label={theme === "dark" ? "切换浅色模式" : "切换深色模式"}
            style={{
              transitionDuration: "var(--duration-fast)",
              transitionTimingFunction: "var(--ease-out-expo)",
              boxShadow: "var(--shadow-floating)",
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--hairline)] bg-[var(--glass)] text-[var(--text-secondary)] backdrop-blur-md transition-colors hover:border-[var(--border)] hover:text-[var(--text-primary)]"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <main
          ref={mainRef}
          data-app-scroll-container="true"
          onScroll={(event) => {
            const nextScrolled = event.currentTarget.scrollTop > 28;
            if (nextScrolled !== isScrolled) {
              setIsScrolled(nextScrolled);
            }
          }}
          className="min-h-0 flex-1 overflow-y-auto px-6 pt-[72px] pb-6"
        >
          {children}
        </main>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
