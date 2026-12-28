# FinBench UI/UX 设计与多皮肤系统规范

> **更新日期**：2026-12-28 ｜ **适用范围**：`apps/finance-dashboard/web/`
> **默认皮肤**：`studio-minimal`（中性极简双模式：冷灰白浅色 / 深炭黑深色）

---

## 一、 设计第一性原理

| 原则 | 工程约束 |
|---|---|
| **1. 数据即主角** | 外壳色彩严格保持低饱和度中性灰阶；全部高饱和色只用于 K 线、财报图表与涨跌/排雷语义，单屏装饰色不超过 3 种。 |
| **2. 数值可扫读** | 所有价格、涨跌幅、财务指标与表格数字强制开启 `tabular-nums` 且右对齐；标题通过字重与负字距建构层级，不堆砌粗框与重阴影。 |
| **3. 跟手零干扰** | 统一采用 Expo-Out 缓动（快响应、无回弹）；禁止卡片悬浮上跳位移、全屏加载遮罩或阻碍高频盯盘的装饰动画。 |
| **4. Token 驱动扩展** | 全部视觉属性收敛为 CSS Variables 与 `SkinDefinition` 数据结构，UI 组件与 ECharts / KLineChart 共享同一解析源，换肤零代码侵入。 |

---

## 二、 Design Tokens（默认皮肤：`studio-minimal`）

### 1. 基础色板（Light / Dark）

| CSS 变量 | Light 模式 | Dark 模式 | 职责 |
|---|---|---|---|
| `--bg` | `#f5f5f7` | `#0b0b0d` | 页面最底层画布 |
| `--surface` | `#ffffff` | `#141417` | 卡片、表格容器、侧栏表面 |
| `--surface-muted` | `#f0f0f2` | `#1c1c21` | 输入框、次级底槽、表头背景 |
| `--surface-elevated` | `#ffffff` | `#202026` | 浮窗、下拉面板、Tooltip |
| `--glass` | `rgba(255, 255, 255, 0.65)` | `rgba(20, 20, 23, 0.72)` | 悬浮顶栏/浮条底色（配 `blur(12px)`） |
| `--border` | `#e5e5ea` | `#2c2c32` | 常规分割线、卡片外框 |
| `--hairline` | `rgba(29, 29, 31, 0.10)` | `rgba(255, 255, 255, 0.10)` | 1px 发丝嵌套边框、表格行线 |
| `--text-primary` | `#1d1d1f` | `#f5f5f7` | 核心数值、标题、正文 |
| `--text-secondary` | `rgba(29, 29, 31, 0.78)` | `rgba(245, 245, 247, 0.78)` | 导航项、次要文本 |
| `--text-muted` | `#6e6e73` | `#98989d` | 单位、时间戳、辅助说明 |
| `--accent` | `#1d1d1f`（控件）/ `#2563eb`（数据焦点） | `#f5f5f7`（控件）/ `#3b82f6`（数据焦点） | 主按钮底色 / 焦点高亮 |
| `--accent-foreground` | `#ffffff` | `#0b0b0d` | 主按钮前景色 |
| `--tick` | `#d9d9d9` | `#3a3a42` | 刻度标尺、图表辅助基准线 |

### 2. 金融语义色（受 `data-color-scheme` 独立控制）

| CSS 变量 | `cn`（红涨绿跌） | `intl`（绿涨红跌） | 职责 |
|---|---|---|---|
| `--up` | `#dc2626`（Light）/ `#ef4444`（Dark） | `#16a34a`（Light）/ `#22c55e`（Dark） | 上涨、正收益、正同比 |
| `--down` | `#16a34a`（Light）/ `#22c55e`（Dark） | `#dc2626`（Light）/ `#ef4444`（Dark） | 下跌、负收益、回撤 |
| `--up-soft` / `--down-soft` | 对应主色 10% 透明度 | 对应主色 10% 透明度 | 涨跌幅胶囊标签背景 |
| `--flat` | `#6e6e73` | `#98989d` | 平盘 / 无变化 |
| `--warn` / `--danger` | `#d97706` / `#e11d48` | `#f59e0b` / `#f43f5e` | 财报排雷黄灯 / 红灯告警 |

### 3. 字体与排版阶梯

- **无衬线主字体（`--font-sans`）**：`"Inter Tight Variable"`（`100..900`）→ `"PingFang SC"` → `"Microsoft YaHei"` → `sans-serif`
- **等宽字体（`--font-mono`）**：`"JetBrains Mono Variable"` → `monospace`（标的代码、时间刻度、API 路径）

| 角色 | 字号 | 字重 | 行高 | 字距 / 特性 |
|---|---|---|---|---|
| **KPI 大数字** | `28px ~ 32px` | `500` | `1.05` | `-0.02em`，强制 `tabular-nums` |
| **页面标题 (H1)** | `22px ~ 24px` | `500` | `1.15` | `-0.02em` |
| **卡片标题 (H2)** | `15px` | `600` | `1.25` | `normal` |
| **正文 / 表格行** | `13px ~ 14px` | `400 / 500` | `1.45` | 数字列 `tabular-nums` + 右对齐 |
| **胶囊控件标签** | `13px` | `500` | `1.0` | `white-space: nowrap` |
| **元信息 (Meta)** | `12px` | `400` | `1.3` | `--text-muted` |

### 4. 几何、材质与双密度

| Token | 值 | 用途 |
|---|---|---|
| `--radius-xs` / `--radius-s` | `6px` / `8px` | 徽章、小型输入框、状态标识 |
| `--radius-card` | `12px` | 常规卡片、表格容器 |
| `--radius-xl` | `20px` | 模态面板、大型容器 |
| `--radius-pill` | `999px` | 主按钮、分段控制器（Segmented Control）、搜索胶囊 |
| `--shadow-s` | `0 2px 4px rgba(0,0,0,0.06)`（Dark: `0 2px 8px rgba(0,0,0,0.35)`） | 卡片微抬升 |
| `--shadow-floating` | `0 8px 24px rgba(29,29,31,0.10)`（Dark: `0 12px 32px rgba(0,0,0,0.50)`） | 浮条、下拉、图表 Tooltip |

- **密度模式（`data-density`）**：
  - `comfortable`（默认）：`--card-padding: 1.25rem`、`--grid-gap: 1rem`、`--row-height: 2.75rem`
  - `compact`（专业终端）：`--card-padding: 0.875rem`、`--grid-gap: 0.75rem`、`--row-height: 2.125rem`

---

## 三、 动效规范（Motion Tokens）

```css
--ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
--duration-fast: 150ms;
--duration-normal: 220ms;
--duration-panel: 380ms;
```

| 交互场景 | 动效规则 | 禁止行为 |
|---|---|---|
| **分段胶囊滑块**（年报/季报/TTM、复权切换） | 滑块位移 `220ms var(--ease-out-expo)` | 弹性过冲（Bounce） |
| **表格行 / 卡片悬停** | 背景/边框色过渡 `150ms var(--ease-out-expo)` | `translateY` 上跳位移 |
| **抽屉 / 弹窗** | 透明度 + 轻量位移 `380ms var(--ease-out-expo)` | 遮挡核心操作流的全屏过场 |
| **异步加载与刷新（分层反馈）** | ① 顶部双轨渐变滑行条（`TopLoadingBar`）；② 图表与分位带保留外框并居中展示环形圆圈（`LoadingSpinnerRing`）；③ 表格单元格与缩略槽使用行内微型圆圈（`InlineSpinner`）；④ 后端 `SYNCING` 态展示呼吸胶囊（`SyncStatusPill`）；⑤ 低对比骨架（`ShimmerBlock`）配合 `150ms` 防闪烁延迟挂载（`useDelayedLoading`） | 全屏阻断式 Loading、硬卡顿假进度条 |
| **无障碍兜底** | `@media (prefers-reduced-motion: reduce)` 禁用非必要动画 | — |

---

## 四、 布局与图表视觉契约

### 1. App Shell 结构尺寸
- **视口锁定外壳**：外层容器固定 `h-screen overflow-hidden`，左侧导航固定高度不随子页面滚动，仅 `<main>` 内容区独立 `overflow-y-auto`。
- **左侧主导航**：展开宽 `240px`（`w-60`），`h-full` 固定视口高度，采用**导航栏纵向居中箭头**或 `Ctrl+B` / `Cmd+B` 平滑折叠至 `0px`（`var(--duration-normal) var(--ease-out-expo)`）；底部常驻系统配置、数据中心、**指标百科（全局速查弹窗）**与皮肤/健康状态徽章。
- **去页头化与浮动毛玻璃胶囊体系**：取消传统顶栏页头，避免挤压主工作区纵向视野；**右上角**统一收纳全局控件（全局搜索胶囊 `Ctrl+K` + 浅/深色主题圆钮），搜索栏在顶部展开为长胶囊，随页面向下滚动向右平滑收缩为圆形触发键；**左上角**作为动态上下文毛玻璃胶囊区，在标的详情页滚过顶部大抬头后平滑渐显当前标的摘要胶囊（点击平滑回顶，滚回顶部无缝收起）。
- **分组与基准线**：辅助分隔与基准参考优先采用 `1px dashed var(--hairline)`，配合 `--tick` 刻度标尺提升数据精度感。

### 2. 图表统一规范（`useChartTheme()`）
所有 `Apache ECharts` 与强交互原生响应式 SVG 图表组件（如 K 线/分时/估值分位带）统一通过 `useChartTheme()` 消费当前皮肤 Token：

| 图表要素 | 规范 |
|---|---|
| **画布背景** | `transparent`（完全融入所属 `--surface` 卡片） |
| **坐标轴与网格** | 标签 `--text-muted` + `--font-sans` + `tabular-nums`；仅保留水平 `1px` `--hairline` 虚线网格 |
| **Tooltip** | `--surface-elevated` 背景 + `1px solid var(--hairline)` + `12px` 圆角 + `--shadow-floating`，数值右对齐 |
| **多系列序列色** | `['#2563eb', '#0891b2', '#d97706', '#7c3aed', '#64748b', '#e11d48']`（避开涨跌主色） |
| **K 线与涨跌柱** | 严格绑定当前生效的 `--up` 与 `--down` |

---

## 五、 多皮肤与自定义外观架构

![FinBench 多皮肤与自定义外观引擎架构图](diagrams/ui-theme-architecture.png)

> 可编辑源文件：[ui-theme-architecture.drawio](diagrams/ui-theme-architecture.drawio)

### 1. 皮肤接口契约（`SkinDefinition`）

```typescript
export interface SkinPalette {
  bg: string;
  surface: string;
  surfaceMuted: string;
  surfaceElevated: string;
  glass: string;
  border: string;
  hairline: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentForeground: string;
  tick: string;
  chartSeries: string[];
}

export interface SkinDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  fontSans: string;
  fontMono: string;
  radiusCard: string;
  radiusControl: string;
  motionEasing: string;
  modes: {
    light: SkinPalette;
    dark: SkinPalette;
  };
}
```

### 2. 三层解析优先级（`ThemeResolver`）
1. **基础皮肤层**：内置皮肤预设（默认 `studio-minimal`，后续可扩展纸感研报风、高密度终端风等）或导入的自定义 `SkinDefinition` JSON。
2. **个人偏好覆盖层**：`workspace.app_settings` 中的 `theme`（`light / dark / system`）、`color_scheme`（`cn / intl`）、`density`（`comfortable / compact`）、字体覆盖与局部自定义色值（如单独覆盖 `--accent`）。
3. **运行时输出层**：同步写入 `<html>` CSS Variables（驱动 DOM/Tailwind）并通知 `useChartTheme()` 重置图表主题，全程无刷新生效。

### 3. 扩展能力预留
- `/settings` 支持内置皮肤切换、局部色值微调以及 `SkinDefinition` JSON 导入导出。
- 后续可通过 MCP 写入工具由 AI 生成符合 `SkinDefinition` 结构的自定义皮肤直接应用。

---

## 六、 前端落地文件映射

| 目标文件 | 改造要点 |
|---|---|
| `web/src/app/layout.tsx` | 引入本地可变字体 `@fontsource-variable/inter-tight` 与 `@fontsource-variable/jetbrains-mono` |
| `web/src/styles/skins/` | 新建 `types.ts`、`studio-minimal.ts` 与 `theme-resolver.ts` |
| `web/src/app/globals.css` | 对齐默认皮肤双模式变量、玻璃态、发丝边框、`--ease-out-expo` 与双轨丝滑加载 keyframes |
| `web/src/components/ui/loading-feedback.tsx` | 封装 `TopLoadingBar`、`LoadingSpinnerRing`、`InlineSpinner`、`SyncStatusPill`、`ShimmerBlock` 与防闪烁 `useDelayedLoading` |
| `web/src/lib/glossary/` 与 `web/src/components/ui/glossary-{tip,browser-modal}.tsx` | 全站 5 领域 66 条金融指标词典、React Portal 防裁切 `?` 浮卡与侧栏百科速查弹窗（详见 [glossary.md](glossary.md)） |
| `web/src/stores/use-preferences-store.ts` | 扩展 `skinId`、`customOverrides` 与 `fontPreset` 状态 |
| `web/src/components/providers/app-providers.tsx` | 调用 `ThemeResolver` 动态同步全站 CSS Variables 至 `<html>` |
| `web/src/lib/charts/use-chart-theme.ts` | 封装 ECharts / KLineChart 统一主题桥接 Hook |
| `web/src/app/settings/page.tsx` | 升级配置页：皮肤选择卡、色板微调、JSON 导入导出与实时预览 |
