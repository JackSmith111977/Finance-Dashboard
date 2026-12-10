"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";

import { usePreferencesStore } from "@/stores/use-preferences-store";
import { applyTokensToDocument, resolveThemeTokens } from "@/styles/skins/theme-resolver";

interface AppProvidersProps {
  children: ReactNode;
}

/**
 * 全局客户端上下文容器：
 * 1. 初始化 TanStack QueryClient；
 * 2. 通过 ThemeResolver 实时合成三层皮肤 Token 并同步至 `<html>` 节点，驱动全站无刷新换肤。
 */
export function AppProviders({ children }: AppProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            gcTime: 60 * 60_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  const skinId = usePreferencesStore((state) => state.skinId);
  const customSkins = usePreferencesStore((state) => state.customSkins);
  const theme = usePreferencesStore((state) => state.theme);
  const colorScheme = usePreferencesStore((state) => state.colorScheme);
  const density = usePreferencesStore((state) => state.density);
  const fontPreset = usePreferencesStore((state) => state.fontPreset);
  const customOverrides = usePreferencesStore((state) => state.customOverrides);

  useEffect(() => {
    const root = document.documentElement;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const syncTheme = () => {
      const resolved = resolveThemeTokens({
        skinId,
        customSkins,
        themeMode: theme,
        systemPrefersDark: mediaQuery.matches,
        colorScheme,
        density,
        fontPreset,
        customOverrides,
      });
      applyTokensToDocument(root, resolved);
    };

    syncTheme();

    if (theme === "system") {
      mediaQuery.addEventListener("change", syncTheme);
      return () => mediaQuery.removeEventListener("change", syncTheme);
    }
    return undefined;
  }, [skinId, customSkins, theme, colorScheme, density, fontPreset, customOverrides]);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
