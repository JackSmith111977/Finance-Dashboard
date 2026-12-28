# 全站金融与统计指标百科系统规范（Glossary）

> **更新日期**：2026-12-28 ｜ **状态**：已实现（`v0.2.2` 待发版）
> **关联文档**：[UI/UX 规范](ui-ux-design.md) ｜ [自选计算规范](modules/watchlist/calculations.md) ｜ [财报计算规范](modules/financials/calculations.md)

---

## 一、 设计目标与边界

为降低个人投研门槛并让所有派生指标口径透明可核查，将原先仅局限于财报模块的局部提示升级为**全站统一、单一事实来源（SSOT）的金融与统计指标百科系统**，遵循三条原则：

1. **单一事实来源**：全站 5 大投研领域共 **66 条**词典统一收口于 `web/src/lib/glossary/`；财报模块原 `features/financials/glossary.ts` 降级为薄适配导出层，零重复文案。
2. **视觉克制**：仅在**非自解释的专业金融/统计指标**旁挂载低饱和度 `?` 图标（12~14px，默认 `opacity-45`，悬停 `opacity-100`）；对今开、最高、最低、最新价、成交额等常识字段故意不挂。
3. **不打扰进阶用户**：全局状态 `usePreferencesStore.showGlossaryTips`（默认 `true`）可在 `/settings` 一键关闭全站行内 `?` 图标；关闭后仍可随时通过左侧导航栏「指标百科」查阅完整词典。

---

## 二、 五域词典结构与四段式内容契约

### 1. 领域分片清单（`web/src/lib/glossary/`）

| 文件 | 领域枚举 (`category`) | 词条数 | 典型词条 |
|---|---|---:|---|
| `market.ts` | `market`（行情盘面与盘口） | 12 | `volume_ratio`、`amplitude`、`turnover_rate`、`market_cap`、`bid_ask_ratio`、`bid_ask_diff`、`outer_inner_vol`、`adjust_mode`、`log_scale`、`market_breadth`、`alpha_spread`、`pearson_corr` |
| `valuation.ts` | `valuation`（估值与统计分位） | 10 | `pe_ttm`、`pb`、`valuation_percentile`、`valuation_band`、`pos_52w`、`drawdown_52w_high`、`mdd_1y`、`ma20_bias`、`target_price_gap`、`dividend_yield_pct` |
| `etf.ts` | `etf`（ETF 与成分穿透） | 8 | `iopv`、`premium_rate`、`unit_nav`、`fund_scale_shares`、`etf_pcf`、`cr10`、`constituent_contribution`、`etf_dividend_rollover` |
| `technical.ts` | `technical`（技术指标与筹码） | 9 | `ma_lines`、`boll`、`macd`、`rsi`、`kdj`、`cyq`、`cyq_profit_ratio`、`cyq_avg_cost`、`cyq_concentration` |
| `financials.ts` | `financials`（财报五维与分红） | 27 | `roe`、`roa`、`roic`、`gross_margin`、`parent_net_margin`、`fcf`、`ocf_ratio`、`sloan_accrual`、`debt_to_asset`、`quick_ratio`、`net_cash`、`cash_to_short_debt`、`goodwill_to_equity`、`dio/dso/dpo/ccc`、`contract_liab_to_revenue`、`ttm_dividend_yield` 等 |

### 2. 四段式词条契约（`GlossaryEntry`）

```ts
export interface GlossaryEntry {
  title: string;              // 规范中文 + 常用英文缩写
  category: GlossaryCategory; // 5 大领域标签与语义徽章色
  plain: string;              // 一句话大白话解读（新手秒懂）
  formula: string;            // 数学/金融公式（等宽块展示）
  reference: string;          // MeowFin 实测口径边界与常见误区提示
}
```

---

## 三、 交互组件与全站挂载点

### 1. `<GlossaryTip />`（React Portal 防裁切浮卡）
- **文件**：[web/src/components/ui/glossary-tip.tsx](../web/src/components/ui/glossary-tip.tsx)
- **交互状态机**：
  - **悬停预览**：鼠标移入 `?` 延迟 `180ms` 展开，移出延迟 `140ms` 关闭；光标移入浮卡内部不关闭（支持选中复制公式）。
  - **点击固定**：点击 `?` 调用 `preventDefault() + stopPropagation()`（严禁冒泡触发表头排序或外层卡片跳转），切换 `pinned` 固定态；点击外部或按 `Escape` 关闭。
  - **Portal 自动避让**：通过 `createPortal(..., document.body)` 渲染于 `z-[70]`，基于 `getBoundingClientRect()` 动态计算视口安全边距（`12px`），上方空间不足自动向下翻转，彻底避开 `overflow-hidden` 容器及 `164px` 窄边栏裁剪。

### 2. `<GlossaryBrowserModal />` 与全局开关
- **侧栏总览入口**（[glossary-browser-modal.tsx](../web/src/components/ui/glossary-browser-modal.tsx)）：挂载于左侧栏系统导航区「指标百科」，支持 5 域分类计数切换与按标题/白话/公式/口径/英文键实时检索全部 66 条概念。
- **配置页开关**（[glossary-preference-card.tsx](../web/src/features/settings/glossary-preference-card.tsx)）：位于 `/settings`，控制 `usePreferencesStore.showGlossaryTips`（默认 `true`），内置示例浮卡（`alwaysShow`）与百科直达按钮。

### 3. 全站挂载覆盖矩阵

| 页面 / 区域 | 挂载点（仅列非常识指标） |
|---|---|
| **自选观测（`/watchlist`）** | 顶部市场温度条（`market_breadth`）；自选表列头通过 `WATCHLIST_METRIC_TO_GLOSSARY` 映射挂载（如 `PE 5年分位`、`距买价偏离`、`最大回撤`、`MA20乖离` 等） |
| **个股 / ETF 抬头与成分股** | ETF：`IOPV`、`折溢价率`、`基金规模`、`官方单位净值`、`量比`、`振幅`；个股：`总市值`、`量比`、`振幅`、`PE-TTM`；成分穿透：`PCF 清单`、`CR10`、`拉动贡献` |
| **K 线、盘口、筹码与估值带** | 工具栏：`复权`、`对数坐标`；对比 HUD：`Alpha`、`r=`；五档盘口：`委比`、`委差`、`外/内盘`、`量比`；筹码面板：`CYQ`、`获利比例`、`平均成本`、`90% 集中度`；技术线与副图：`MA`/`BOLL`、`MACD`/`RSI`/`KDJ`/`换手率`；估值带：`分位带`、`PE-TTM`/`PB`、`窗口分位`；区间表现格：`52周分位`/`最大回撤`/`20日乖离` |
| **财报五维与经营分红** | 全部 `ObjectiveKpiTile` 与 `MetricHelpTip` 统一代理至 `<GlossaryTip />`（补齐毛利率、资产负债率、流动比率、商誉占比、合同负债/营收）；经营分红挂载分部 `毛利率`、`最新 TTM 股息率` 与 `ETF 股息滚存说明` |
