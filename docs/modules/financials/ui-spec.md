# 财报分析与经营分红 — 前端交互与图表规格（UI Spec）

> **更新日期**：2026-12-24 ｜ **状态**：已实现（`v0.2.0` 客观五维全景看板 + `v0.2.1`「经营与分红 / 分红与跟踪」Tab）
> **所属模块**：[财报分析与经营分红总览](README.md) ｜ **关联契约**：[api-contract.md](api-contract.md)

---

## 一、 挂点路由与模块化拆分（遵循工程红线）

- **挂载宿主**：[asset-detail-workspace.tsx](../../../web/src/features/watchlist/components/asset-detail-workspace.tsx) 替换 `resolvedTab === "financials"`（`v0.2.0`）与 `resolvedTab === "operations"`（`v0.2.1`）占位卡片；`ETF` / `INDEX` 标的保持隐藏 `financials` Tab。
- **前端目录与体量守卫**（严格遵守单文件 `.tsx <= 400` / 非 mock `.ts <= 300` 行红线，严禁在前端编写财务指标公式）：
  ```text
  web/src/features/financials/
  ├── api/hooks.ts                           # TanStack Query Hooks 与同步轮询控制
  ├── format.ts                              # 金额“万亿/亿/万”、百分比、倍数与报告期格式化
  ├── glossary.ts                            # 客观指标公式词典（驱动 MetricHelpTip）
  ├── insights.ts                            # 确定性客观事实归因、中位数参照与 extra_metrics 读取
  ├── mock-financials.ts                     # 离线 Demo 演示数据（600519 / 600036，v2 口径）
  └── components/
      ├── financials-tab-workspace.tsx       # 编排壳：二级视图切换、年份锁定、TopLoadingBar 与骨架屏
      ├── financial-ui-primitives.tsx        # InsightBanner 事实摘要条、MetricHelpTip、ObjectiveKpiTile
      ├── financial-skeleton.tsx             # 1:1 看板与三表加载骨架屏（ShimmerBlock + LoadingSpinnerRing）
      ├── financial-health-card.tsx          # 顶部速览：6 格客观快照（近 5 期中位参照）+ 会计核查 + 五维锚点导航
      ├── financial-profit-section.tsx       # 维度 ① 盈利能力与回报：桑基图 + 严格闭合杜邦卡 + 回报率/四费率
      ├── financial-profit-options.ts        # 防截断桑基图、回报率曲线与四费率 ECharts Option
      ├── financial-growth-section.tsx       # 维度 ② 成长动能：同比/环比/3年 CAGR + 规模增速柱折图（点击锁定）
      ├── financial-quality-section.tsx      # 维度 ③ 现金流与盈利质量：三活动画像、FCF、收现比与 Sloan 应计
      ├── financial-quality-options.ts       # 现金规模对比与转化应计双轴 ECharts Option
      ├── financial-balance-card.tsx         # 维度 ④ 资产结构与偿债安全：双环（含口径与追查）+ 安全垫 + 100% 堆叠
      ├── financial-balance-options.ts       # 双环与 100% 堆叠图 ECharts Option 构造器
      ├── safety-gauge-bar.tsx               # 客观偿债指标条（BalanceSolvencyStrip）+ 安全垫横向对比条
      ├── financial-efficiency-section.tsx   # 维度 ⑤ 营运效率与产业链地位（工商/金融模板自适应）
      ├── financial-efficiency-options.ts    # DIO/DSO/DPO/CCC、增速对照与金融效率 ECharts Option
      └── financial-statements-table.tsx     # 原始三大财务报表矩阵、搜索筛选与全历史触发
  ```
- **设计系统与加载一致性**：全部卡片复用 [globals.css](../../../web/src/app/globals.css) 的 `.surface-card`、`--card-padding`、`--grid-gap`、`.num-tabular` 与 `--up`/`--down` 语义色；全部异步状态统一使用 [loading-feedback.tsx](../../../web/src/components/ui/loading-feedback.tsx)（`TopLoadingBar`、`useDelayedLoading`、`ShimmerBlock`、`LoadingSpinnerRing`、`InlineSpinner`）；全部 ECharts 图表统一通过 `useChartTheme()` 适配明暗主题。

---

## 二、 `v0.2.0`「财报分析」Tab 视图组织与跨图表联动

### 1. 顶栏控制条与二级视图

- **二级视图切换**：
  - **`客观五维看板`**（默认）：去掉主观 `0~100` 总分、评级徽章与打分雷达，按「顶部客观速览与勾稽核查 + `①~⑤` 五大客观分析维度」全量呈现后端 `v2` 计算事实。
  - **`原始三表钻取`**：全宽沉浸式阅读资产负债表 / 利润表 / 现金流量表。
- **全局控制条**：报告口径切换 Segmented（`年报 FY` / `滚动 TTM` / `单季 Q`）、行业模板徽章、当前锁定/展示报告期胶囊（附「回到最新期」快捷复位）、披露日提示与手动刷新按钮。
- **零请求跨图表“点年份联动”**：顶层容器维护 `selectedReportDate: string | null`（默认 `null` 取最新期）。点击「② 成长动能」柱图或「④ 资产结构」100% 堆叠柱中任意报告期即锁定高亮该期，整页顶部速览、核查胶囊与五大维度同步瞬时切换至该期快照（**零额外 API 请求**）。

### 2. 「客观五维看板」区块与分行业适配

| 区块 | 组件与图表选型 | 核心客观内容与交互 | 分行业模板 (`report_template`) 适配 |
|---|---|---|---|
| **顶部速览**<br>*（锚点 + 核查）* | `financial-health-card.tsx` | • 6 格核心客观 KPI（营收/归母净利/ROE/毛利率/净现比/资产负债率），附较自身近 5 期中位数偏离<br>• 会计事实勾稽核查胶囊（展开查看实测值、参照阈值与说明）<br>• `①~⑤` 五维锚点平滑跳转胶囊 | 金融模板自动切换展示归母净利率、ROA 与成本收入比（仅 `BANK`） |
| **① 盈利能力与回报**<br>`#fin-dim-profitability` | `financial-profit-section.tsx` | • 顶部 KPI 带：毛利率、归母净利率、扣非净利率、ROE、ROIC、ROA、期间费用率<br>• 左栏：**利润流向桑基图**（`right: 132px` 安全槽位 + `moveOverlap: 'shiftY'` + 零孤立节点，切换「占营收 % / 金额」）<br>• 右栏：切换 **杜邦闭合**（`归母净利率 × 总资产周转率 × 权益乘数 = ROE`）/ **回报率曲线** / **四费率演变** | 金融模板隐藏毛利率、ROIC 与四费率；桑基图切换为金融收入与实发正值支出流向 |
| **② 成长动能**<br>`#fin-dim-growth` | `financial-growth-section.tsx` | • 顶部 KPI 带：营收同比/环比、归母净利同比/环比、3 年营收/净利 CAGR、扣非净利润与扣非/归母比<br>• 双轴柱折图（`近4期/近8期/全部`、`dataZoom`、**点击柱体锁定年份**） | 全模板通用（基准期 `<= 0` 自动置空） |
| **③ 现金流与盈利质量**<br>`#fin-dim-cashflow` | `financial-quality-section.tsx` | • 顶部 KPI 带：经营现金流 OCF（附三活动正负画像 `+/−`）、FCF、净现比、收现比、**Sloan 应计比率**、CapEx/OCF<br>• 切换「现金规模（归母净利/OCF/FCF）」↔「转化与应计（净现比/收现比/Sloan）」 | 金融模板展示经营/投资/筹资三活动现金流对照与成本效率事实 |
| **④ 资产结构与偿债安全**<br>`#fin-dim-balance` | `financial-balance-card.tsx` + `safety-gauge-bar.tsx` | • 顶部客观偿债指标条（流动比率、速动比率、现金短债比、净现金/净有息债、商誉/净资产）<br>• 单期双环（全量拆出表内独立叶子资产科目，Tooltip/图例展示 `composition` 说明，点击追查近 5 期趋势）↔ 100% 历史演变堆叠柱<br>• 底部 `SafetyGaugeBar` 安全垫对比条 | `BANK` 模板双环与指标条切为贷款/存款/存贷比/归母与少数股东权益 |
| **⑤ 营运效率与产业链地位**<br>`#fin-dim-efficiency` | `financial-efficiency-section.tsx` | • 顶部 KPI 带：总资产周转率、`DIO`、`DSO`、`DPO`、`CCC`（现金转换周期）、合同负债/营收<br>• 左图：周转天数与 CCC 多期演变；右图：`营收同比 vs 应收同比 vs 存货同比` 对照 | 金融模板自适应展示总资产周转率、利息净收入占比、非息收入占比、成本收入比（保险标注「管理费/营收」）与存贷比 |

### 3. 「原始三表钻取」二级视图（`financial-statements-table.tsx`）

- 顶栏切换 `利润表` / `资产负债表` / `现金流量表`；利润与现金流支持切换 `原始累计` / `单季拆分`。
- 内置科目名称/Key 实时搜索；左列冻结科目名称（层级缩进 + 核心科目加粗高亮），数字列强制 `tabular-nums` 右对齐，并展示同比增减幅。
- 当 `has_more_history == true` 时在表底显示「拉取全部上市历史」按钮。

---

## 三、 `v0.2.1`「经营与分红 / 分红与跟踪」Tab 与全站统一检索（已实现）

- **前端目录**（`web/src/features/operations/`，严格满足 `.tsx <= 400` / 非 mock `.ts <= 300` / 零 `any`）：
  - `api/operations-api.ts` & `api/hooks.ts`：复用 `apiFetch` 封装主营构成、分红送配、同步与对比底座接口，同步中按 `3000ms` 自动轮询。
  - `mock-operations.ts`：离线 Demo 数据（个股主营/分红 + ETF 分红）。
  - `components/operations-tab-workspace.tsx`：挂载至 `asset-detail-workspace.tsx` 的 `operations` Tab，按 `STOCK` / `ETF` 动态编排（去除冗余顶栏卡片，由各业务卡片自带数据水位与独立刷新按钮）。
  - `components/revenue-breakdown-card.tsx` + `revenue-breakdown-options.ts`：产品/行业/地区与报告期切换、独立刷新按钮、近 6 期 100% 堆叠柱（单期自动降级横向条形图）与收入/占比/成本/毛利率明细表。
  - `components/dividends-card.tsx` + `dividends-options.ts`：累计每股/份派现、最新 TTM 股息率（365 天除权滑窗反哺）、年度派现柱图与分红送配时间轴明细表（ETF 模式下衔接既有 `AssetConstituentsCard` 成分穿透，对未实施现金分红的 ETF 给出明确口径说明）。
- **多标的横向对比独立规划**：后端已就绪 `/api/v1/assets/{asset_id}/financials/peers` 底座（含批量实时估值快照与分红兜底），前端对比界面不再硬塞单股 Tab，而是作为下一独立 Slice 建设 `/compare` 多标的 PK 工作台（覆盖收益回撤、估值象限、财报五维与分红回报）。
- **加载与演示回退**：复用 `ShimmerBlock` / `SyncStatusPill` / `TopLoadingBar` / `InlineSpinner`；离线 Demo 模式内置 `600519.SSE`（一般工商）、`600036.SSE`（银行）与 `510300.SSE`（ETF）完整模拟数据。
