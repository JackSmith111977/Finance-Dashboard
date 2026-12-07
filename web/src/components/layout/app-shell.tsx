"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BookOpenCheck,
  Database,
  FlaskConical,
  LayoutDashboard,
  ListFilter,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { fetchHealth } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/stores/use-preferences-store";
import { findSkinById } from "@/styles/skins/presets";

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
 * 固定视口高度（h-screen），左侧导航与顶栏不随子页面滚动，支持 Ctrl+B 或按钮平滑隐藏导航栏。
 */
export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const skinId = usePreferencesStore((state) => state.skinId);
  const customSkins = usePreferencesStore((state) => state.customSkins);
  const theme = usePreferencesStore((state) => state.theme);
  const sidebarCollapsed = usePreferencesStore((state) => state.sidebarCollapsed);
  const setTheme = usePreferencesStore((state) => state.setTheme);
  const toggleSidebar = usePreferencesStore((state) => state.toggleSidebar);

  const activeSkin = findSkinById(skinId, customSkins);

  const { data: health, isError } = useQuery({
    queryKey: ["system-health"],
    queryFn: fetchHealth,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "b") {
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
    <div className="flex h-screen overflow-hidden bg-[var(--bg)] text-[var(--text-primary)]">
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
              <div
                className="flex h-8 w-8 items-center justify-center bg-[var(--accent)] text-[var(--accent-foreground)]"
                style={{ borderRadius: "var(--radius-s)" }}
              >
                <Activity className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight">FinBench</div>
                <div className="text-[11px] text-[var(--text-muted)]">个人投研工作台</div>
              </div>
            </div>

            <nav className="space-y-1">
              {PRIMARY_NAV_ITEMS.map((item) => {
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
          </div>

          <div className="space-y-3 border-t border-[var(--hairline)] pt-3">
            <nav className="space-y-1">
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

      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--hairline)] bg-[var(--glass)] px-6 backdrop-blur-md">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={toggleSidebar}
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? "显示导航栏 (Ctrl+B)" : "隐藏导航栏 (Ctrl+B)"}
              style={{
                borderRadius: "var(--radius-control)",
                transitionDuration: "var(--duration-fast)",
                transitionTimingFunction: "var(--ease-out-expo)",
              }}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center border border-[var(--hairline)] bg-[var(--surface)] text-[var(--text-secondary)] shadow-[var(--shadow-s)] transition-colors hover:text-[var(--text-primary)]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                readOnly
                placeholder="全局搜标的：代码 / 简称（Slice 1 后续接入 Lazy Fetch）"
                style={{ borderRadius: "var(--radius-pill)" }}
                className="w-full cursor-not-allowed border border-[var(--hairline)] bg-[var(--surface-muted)] py-1.5 pr-14 pl-9 text-[13px] text-[var(--text-muted)] outline-none"
              />
              <span className="font-mono-code pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-full border border-[var(--hairline)] bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                Ctrl K
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleQuickTheme}
              title="快速切换浅色/深色模式"
              style={{
                borderRadius: "var(--radius-control)",
                transitionDuration: "var(--duration-fast)",
                transitionTimingFunction: "var(--ease-out-expo)",
              }}
              className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] shadow-[var(--shadow-s)] transition-colors hover:text-[var(--text-primary)]"
            >
              {theme === "dark" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              <span>{theme === "dark" ? "浅色" : "深色"}</span>
            </button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
}
