# 财报分析与经营分红 — 前端交互与图表规格（UI Spec）

> **更新日期**：2026-12-18 ｜ **状态**：已实现（`v0.2.0`；`v0.2.1`「经营与分红」预留）
> **所属模块**：[财报分析与经营分红总览](README.md) ｜ **关联契约**：[api-contract.md](api-contract.md)

---

## 一、 挂点路由与模块化拆分（遵循工程红线）

- **挂载宿主**：[asset-detail-workspace.tsx](../../../web/src/features/watchlist/components/asset-detail-workspace.tsx) 替换 `resolvedTab === "financials"`（`v0.2.0`）与 `resolvedTab === "operations"`（`v0.2.1`）占位卡片；`ETF` / `INDEX` 标的保持隐藏 `financials` Tab。
- **前端目录与体量守卫**（严格遵守单文件 `.tsx <= 400` / `.ts <= 300` 行红线，严禁在前端编写财务指标公式）：
  ```text
  web/src/features/financials/
  ├── api/hooks.ts                           # TanStack Query Hooks 与同步轮询控制
  ├── format.ts                              # 金额“万亿/亿/万”、百分比、倍数与报告期格式化
  ├── glossary.ts                            # 指标术语词典（驱动 MetricHelpTip）
  ├── insights.ts                            # 确定性单卡投研结论与归因提示生成器
  ├── mock-financials.ts                     # 离线 Demo 演示数据（600519 / 600036）
  └── components/
      ├── financials-tab-workspace.tsx       # 编排壳：二级视图切换、年份锁定、TopLoadingBar 与骨架屏
      ├── financial-ui-primitives.tsx        # InsightBanner 结论条、MetricHelpTip 术语悬浮卡
      ├── financial-skeleton.tsx             # 1:1 看板与三表加载骨架屏（ShimmerBlock + LoadingSpinnerRing）
      ├── financial-health-card.tsx          # 30 秒体检带：ECharts 五维能力雷达 + 可展开排雷胶囊
      ├── financial-profit-section.tsx       # 盈利双栏：营收净利柱折图（区间切换/点击锁定）+ 防截断桑基图
      ├── financial-balance-card.tsx         # 全宽王牌：资产负债双环（可点切片查多期趋势与口径）+ 安全垫 + 100% 堆叠
      ├── financial-balance-options.ts       # 双环与 100% 堆叠图 ECharts Option 构造器
      ├── safety-gauge-bar.tsx               # 现金覆盖短债/总有息债横向安全垫对比条
      ├── financial-quality-section.tsx      # 质量双栏：OCF/CapEx/FCF 与盈利比率对比 + 杜邦 ROE 环比归因
      ├── financial-quality-options.ts       # 现金流与盈利质量 ECharts Option（含基准 markLine）
      └── financial-statements-table.tsx     # 原始三大财务报表矩阵、搜索筛选与全历史触发
  ```
- **设计系统与加载一致性**：全部卡片复用 [globals.css](../../../web/src/app/globals.css) 的 `.surface-card`、`--card-padding`、`--grid-gap`、`.num-tabular` 与 `--up`/`--down` 语义色；全部异步状态统一使用 [loading-feedback.tsx](../../../web/src/components/ui/loading-feedback.tsx)（`TopLoadingBar`、`useDelayedLoading`、`ShimmerBlock`、`LoadingSpinnerRing`、`InlineSpinner`）；全部 ECharts 图表统一通过 `useChartTheme()` 适配明暗主题。

---

## 二、 `v0.2.0`「财报分析」Tab 视图组织与跨图表联动

### 1. 顶栏控制条与二级视图

- **二级视图切换（默认全屏高效浏览，不堆长页面）**：
  - **`可视化体检看板`**（默认）：4 组紧凑卡片矩阵（体检雷达 → 盈利桑基 → 资产负债双环 → 现金流与杜邦）。
  - **`原始三表钻取`**：全宽沉浸式阅读资产负债表 / 利润表 / 现金流量表。
- **全局控制条**：报告口径切换 Segmented（`TTM` / `年报 FY` / `单季 Q`）、行业模板徽章、当前锁定/展示报告期胶囊（附「回到最新期」快捷复位）、披露日提示与手动刷新按钮。
- **零请求跨图表“点年份联动”**：顶层容器维护 `selectedReportDate: string | null`（默认 `null` 取最新期）。点击「营收趋势柱图」或「100% 历史演变堆叠柱」中任意报告期即锁定高亮该期，本页 **五维雷达与排雷灯、桑基图、资产负债双环与安全垫、杜邦 ROE 卡片** 同步瞬时切换至该年份快照（全部读取本地已缓存的 `metrics` 序列，**零额外 API 请求**）；再次点击同一年份或点顶栏复位回到最新期。

### 2. 「可视化体检看板」4 组核心视觉卡片

| 区块 | 组件与图表选型 | 核心视觉内容与交互 | 分行业模板 (`report_template`) 适配 |
|---|---|---|---|
| **1. 30 秒体检带** | `financial-health-card.tsx`<br>（**五维雷达图** + 排雷胶囊） | • **左侧**：ECharts 五维能力雷达（盈利 / 成长 / 现金流 / 偿债 / 质量，各 `0..100`）+ 综合总分与等级徽章（`STRONG`/`NEUTRAL`/`CAUTION`/`RISK`）<br>• **右侧**：6 枚排雷红绿灯胶囊（异常项自动高亮前置），点击展开实测值、阈值与通俗解读 | 银行/证券/保险隐藏“存贷双高/短债压力”，自动切换为利息/成本收入比类体检项 |
| **2. 盈利与流向** | `financial-profit-section.tsx`<br>（双栏：**双轴柱折图** + **桑基图**） | • **左图（规模与成长）**：柱状对比 `营业总收入`、`归母净利润`、`扣非净利润`，叠加右轴 `营收 YoY` 与 `净利 YoY` 折线；支持 `近4期/近8期/全部` 切换、`dataZoom` 与**点击柱体锁定年份**，底部展示 `InsightBanner`<br>• **右图（利润流向桑基图 Sankey）**：`right: 132px` 右侧安全槽位 + `labelLayout.moveOverlap: 'shiftY'` + 无顶部/孤立节点防止截断，支持切换「占营收 % / 金额」 | 金融模板切换为 `利息/手续费/其他非息收入 → 营业总收入 → 实发正值支出与净利润` |
| **3. 资产负债全景**<br>*(全宽视觉王牌)* | `financial-balance-card.tsx`<br>（**双环 Donut** + **安全垫** ↔ **100% 历史堆叠**） | • **单期双环默认视图**：<br>  - **左环（资产构成）**：全量拆出表内独立叶子资产科目，悬停 Tooltip 与图例显示 `composition` 表内科目说明，点击任意切片追查近 5 期金额与占比变化；<br>  - **右环（资本与负债来源）**：区分 `归母权益`、`少数股东权益`、`经营性无息负债` 与长/短期有息负债；<br>  - **底部「偿债安全垫」对比条**（`SafetyGaugeBar`）：`货币资金 vs 短期有息负债` 与 `货币资金 vs 总有息负债`；<br>• **右上角开关**：切换「历史演变 (100%)」堆叠柱并支持点击年份联动 | `BANK` 模板左环展示「贷款及垫款 / 金融投资 / 现金及存放央行 / 固定及长股投 / 商誉无形 / 其他未列示资产」，右环拆出「吸收存款 / 同业及发行债券 / 其他负债 / 归母权益 / 少数股东权益」，底部切为「存贷比」 |
| **4. 质量与杜邦** | `financial-quality-section.tsx`<br>（双栏：**现金与盈利图** + **杜邦卡**） | • **左图**：支持切换「现金创造力」（OCF/FCF/CapEx/净现比，含基准 `markLine`）与「盈利与投入回报率」（毛利率/净利率/ROE/ROIC）<br>• **右图（杜邦 ROE 拆解）**：`ROE = 净利率 × 总资产周转率 × 权益乘数` + 各因子环比归因变化、趋势 Sparkline 与 `MetricHelpTip` | 金融模板左图改展示 `ROE / 净利率 / 成本收入比 / 利息净收入占比`；右图保留杜邦拆解与归因说明 |

### 3. 「原始三表钻取」二级视图（`financial-statements-table.tsx`）

- 顶栏切换 `利润表` / `资产负债表` / `现金流量表`；利润与现金流支持切换 `原始累计` / `单季拆分`。
- 内置科目名称/Key 实时搜索；左列冻结科目名称（层级缩进 + 核心科目加粗高亮），数字列强制 `tabular-nums` 右对齐，悬停单元格展示同比增减幅。
- 当 `has_more_history == true` 时在表底显示「拉取全部上市历史」按钮。

---

## 三、 `v0.2.1` 视图与离线 Demo 约束

1. **「经营与分红」Tab（`operations`）**：个股展示按产品/行业/地区切换的主营构成堆叠柱与毛利率明细表 + 历年分红时间轴与 TTM 股息率；ETF 整合 `fund_etf_dividend_sina` 分红节点与成分股信息。
2. **同行横向对比**：默认加载本地库内同行业标的，支持手动搜索添加 2~4 只对标股（按需单只 Lazy Fetch）。
3. **加载与演示回退**：复用 `ShimmerBlock` / `SyncStatusPill`（`SYNCING` 按 `3000ms` 轮询直至 `READY`）；离线 Demo 模式内置 `600519.SSE`（一般工商）与 `600036.SSE`（银行）完整结构化模拟数据。
