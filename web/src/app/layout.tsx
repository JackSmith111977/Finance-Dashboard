import "@fontsource-variable/inter-tight";
import "@fontsource-variable/jetbrains-mono";

import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AppShell } from "@/components/layout/app-shell";
import { AppProviders } from "@/components/providers/app-providers";

import "./globals.css";

export const metadata: Metadata = {
  title: "FinBench | 综合个人金融看板",
  description: "基于 Next.js + FastAPI + PostgreSQL 构建的个人投研与金融看板",
};

interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="zh-CN"
      data-skin="studio-minimal"
      data-color-scheme="cn"
      data-density="comfortable"
      suppressHydrationWarning
    >
      <body>
        <AppProviders>
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
