# 财报分析与经营分红 — API 接口契约（API Contract）

> **更新日期**：2026-12-24 ｜ **状态**：已实现（`v0.2.0` 核心 4 端点 + `v0.2.1` 经营分红与同业 4 端点，共计 8 端点）
> **所属模块**：[财报分析与经营分红总览](README.md) ｜ **关联规范**：[data-model.md](data-model.md)、[calculations.md](calculations.md)、[data-sync.md](data-sync.md)

---

## 一、 全局契约继承与模块错误码

- **公共协议**：严格沿用 `/api/v1` 前缀、全链路 `snake_case`、无外层包装壳、`Decimal` 定点小数字符串、ISO-8601 日期/时间戳、`X-Trace-Id` 响应头，以及 `FreshnessMeta`（`source_mode` / `as_of` / `is_stale` / `sync_status` / `retry_after_sec`），完整定义见 [自选模块 API 契约](../watchlist/api-contract.md)。
- **Lazy Fetch 约定**：`GET` 端点发现标的无本地财报或处于财报披露窗需复检时，后端异步触发后台同步（不阻塞 HTTP），首次若无旧数据返回空骨架与 `freshness.sync_status = "SYNCING"`（`retry_after_sec = 3`）。

| `error_code` | HTTP | 触发场景 |
|---|---|---|
| `ASSET_NOT_FOUND` | `404` | `asset_id` 在 `market.assets` 中不存在 |
| `FINANCIALS_NOT_APPLICABLE` | `400` | 对 `ETF` / `INDEX` / `CASH` 等非企业财报标的请求三表或体检接口 |
| `INVALID_PERIOD_SCOPE` | `422` | `period_scope`、`statement_type` 或 `view` 参数值非法 |
| `FINANCIAL_SYNC_COOLDOWN` | `429` | 全通道熔断退避冷却期且未强制突破，返回冷却剩余秒数 |

---

## 二、 `v0.2.0` 核心端点（4 个）

### 1. `GET /api/v1/assets/{asset_id}/financials/summary`

获取详情页「财报分析」顶部客观快照、会计事实勾稽核查、资产双环与利润流向桑基图数据（后端向后兼容保留 `health_score`/`health_grade`/`health_dimensions` 字段，前端默认呈现客观五维看板而不展示主观评分）。

- **Query 参数**：`period_scope`（`TTM` | `FY` | `SINGLE_Q`，默认 `TTM`）

| 响应字段 | 类型 | 说明 |
|---|---|---|
| `asset_id` | `str` | 标的 ID |
| `report_template` | `str` | `GENERAL` / `BANK` / `SECURITIES` / `INSURANCE` |
| `period_scope` | `str` | 实际返回的计算口径 |
| `latest_report_date` | `date \| null` | 当前口径最新报告期截止日 |
| `announce_date` | `date \| null` | 对应实际披露日 |
| `formula_version` | `int` | 口径版本号 |
| `health_score` | `int \| null` | `0..100` 综合体检分 |
| `health_grade` | `str \| null` | `STRONG` / `NEUTRAL` / `CAUTION` / `RISK` |
| `health_dimensions` | `HealthDimensions \| null` | 五维分项分 `{profitability, growth, cash_flow, solvency, quality}`（各 `0..100`） |
| `risk_flags` | `list[RiskFlag]` | 排雷红绿灯数组（`code`, `level`, `title`, `value`, `threshold`, `detail`） |
| `headline_metrics` | `FinancialMetricPoint \| null` | 最新一期完整衍生指标快照 |
| `balance_structure` | `BalanceStructureData \| null` | 最新一期资产负债双环切片与偿债安全垫对照数据 |
| `sankey` | `SankeyDiagramData \| null` | 桑基图节点（`nodes[{name, category}]`）与流向边（`links[{source, target, value}]`） |
| `freshness` | `FreshnessMeta` | 数据新鲜度与同步状态 |

### 2. `GET /api/v1/assets/{asset_id}/financials/metrics`

获取多期财务指标时序；序列内每条记录携带该期全量客观指标（含 `extra_metrics`）、会计勾稽核查、资产负债切片与桑基图结构（兼容保留 `health_*` 字段），支撑前端**点击任意年份零请求瞬时联动整页**。

- **Query 参数**：`period_scope`（`FY` | `SINGLE_Q` | `TTM` | `CUMULATIVE`，默认 `FY`）、`limit`（`1..60`，默认 `20`）

| 响应字段 | 类型 | 说明 |
|---|---|---|
| `asset_id` | `str` | 标的 ID |
| `report_template` | `str` | 行业模板 |
| `period_scope` | `str` | 周期口径 |
| `items` | `list[FinancialMetricPoint]` | 按 `report_date` 升序排列的指标序列（含强类型核心列、`extra_metrics`、`health_score` / `health_grade` / `health_dimensions` / `risk_flags`、`balance_structure`、`sankey`） |
| `freshness` | `FreshnessMeta` | 数据新鲜度与同步状态 |

> **`BalanceStructureData` 结构**：`total_assets`、`debt_to_asset`、`interest_bearing_debt_ratio`、`cash_and_equivalents`、`short_term_debt`、`interest_bearing_debt`、`cash_to_short_debt`、`assets_slices[{key, label, value, ratio, composition?}]`、`liabilities_equity_slices[{key, label, value, ratio, category?, composition?}]`。

### 3. `GET /api/v1/assets/{asset_id}/financials/statements`

获取结构化原始三表二维矩阵，供前端 TanStack Table 直接渲染与搜索。

- **Query 参数**：`statement_type`（`BALANCE_SHEET` | `INCOME_STATEMENT` | `CASH_FLOW`，默认 `INCOME_STATEMENT`）、`view`（`CUMULATIVE` | `SINGLE_Q`，默认 `CUMULATIVE`；仅对利润/现金流生效）、`limit`（`1..40`，默认 `12`）

| 响应字段 | 类型 | 说明 |
|---|---|---|
| `asset_id` | `str` | 标的 ID |
| `statement_type` | `str` | 报表类型 |
| `view` | `str` | 累计或单季视图 |
| `periods` | `list[StatementPeriodMeta]` | 列头时间轴（`report_date`, `announce_date`, `report_type`, `source_provider`） |
| `rows` | `list[StatementLineRow]` | 按标准报表结构排序的行项目：`key`, `label`, `group`, `is_highlight`, `depth`, `values`（`dict[date, str \| null]`）, `yoy_values`（`dict[date, str \| null]`） |
| `has_more_history` | `bool` | 是否尚未拉取近 8 年之前的上市全历史 |
| `freshness` | `FreshnessMeta` | 数据新鲜度与同步状态 |

### 4. `POST /api/v1/assets/{asset_id}/financials/sync`

手动触发财报同步或本地重算，返回 **`202 Accepted`**。

- **Request Body**：`{ "mode": "incremental" | "full_history" | "recompute_only" }`（默认 `incremental`）
- **Response**：`{ "asset_id": "600519.SSE", "data_type": "FINANCIAL_STATEMENT", "accepted": true, "sync_status": "SYNCING", "retry_after_sec": 3 }`

---

## 三、 `v0.2.1` 经营与分红、同业对比端点（4 个，已实现）

| 方法与路径 | 核心参数 | 核心响应字段 |
|---|---|---|
| `GET /api/v1/assets/{asset_id}/operations/revenue-breakdown` | `category_type` (`PRODUCT\|INDUSTRY\|REGION`), `report_date?` | `selected_report_date`, `available_dates`, `items[{item_name, revenue, revenue_ratio, cost, gross_margin}]`, `history_series[]`（近 6 期前 5 大项+其他，零额外请求驱动 100% 堆叠图）, `freshness` |
| `GET /api/v1/assets/{asset_id}/operations/dividends` | `limit=30`（`1..100`；兼容 `STOCK` 与 `ETF`） | `asset_type`, `cumulative_cash_per_share`, `latest_ttm_dividend_yield`, `annual_summary[{year, total_cash_per_share, event_count}]`, `events[{report_date, announce_date, record_date, ex_dividend_date, pay_date, event_type, cash_dividend_per_share, bonus_share_per_10, transfer_share_per_10, plan_desc, provider}]`, `freshness` |
| `POST /api/v1/assets/{asset_id}/operations/sync` | Body `{ scope: "all" \| "revenue_breakdown" \| "dividends" }` | `202 Accepted`：`{ asset_id, scope, accepted, sync_status, retry_after_sec }` |
| `GET /api/v1/assets/{asset_id}/financials/peers` | `peer_asset_ids?` (逗号分隔, 上限 4 只), `period_scope=TTM` (`TTM\|FY\|SINGLE_Q`) | `industry_name`, `period_scope`, `is_custom_peers`, `target`, `peers[]`（含 `asset_id, name, industry_name, report_date, roe, gross_margin, net_margin, revenue_yoy, parent_net_profit_yoy, ocf_to_net_profit, debt_to_asset, pe_ttm, pb, dividend_yield, total_market_cap, health_score, sync_status`；融合腾讯批量实时估值快照与近 365 天分红兜底，作为独立「多标的对比工作台」Slice 复用底座）, `freshness` |
