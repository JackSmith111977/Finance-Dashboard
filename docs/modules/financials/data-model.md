# 财报分析与经营分红 — 数据结构与约束规范（Data Model）

> **更新日期**：2026-12-24 ｜ **状态**：已实现（`v0.2.0` + `v0.2.1` 全 4 表落地，最新迁移 `20261223_0006`）
> **所属模块**：[财报分析与经营分红总览](README.md) ｜ **适用目录**：`api/app/modules/financials`

---

## 一、 实体全景

按领域建模**“1 期 1 行 + 事实与派生解耦 + Canonical 字典隔离多源”**原则设计，`market` Schema 新增 2 张 `v0.2.0` 核心表、预留 2 张 `v0.2.1` 明细表，并联动 3 张既有表。

| 归属阶段 | 表名 | 主键 / 唯一键 | 核心职责 |
|---|---|---|---|
| **`v0.2.0`**（新建） | `market.financial_statements` | `PK (asset_id, report_date)` | 财报事实底表（1 期 1 行合并三表核心锚点 + 规范化三表 `JSONB`） |
| **`v0.2.0`**（新建） | `market.financial_metrics` | `PK (asset_id, period_scope, report_date)` | 多口径衍生指标、会计核查与兼容评分缓存（`FY` / `SINGLE_Q` / `TTM` / `CUMULATIVE`） |
| **`v0.2.1`**（已落地） | `market.revenue_breakdowns` | `PK id` / `UQ (asset_id, report_date, category_type, item_name)` | 个股主营构成（按产品 / 行业 / 地区） |
| **`v0.2.1`**（已落地） | `market.dividends` | `PK id` / `UQ (asset_id, ex_dividend_date, report_date, event_type)` | 个股分红送配与 ETF 分红（反哺 TTM 股息率） |
| **已有表**（锚点） | `market.assets` | `PK asset_id` | 同步财报后按真实模板自动回写 `report_template` |
| **已有表**（扩展） | `market.sync_states` | `PK (target_key, data_type)` | `data_type` 扩展 `FINANCIAL_STATEMENT` / `REVENUE_BREAKDOWN` / `DIVIDEND` |
| **已有表**（反哺） | `market.daily_quotes` | `PK (asset_id, trade_date)` | `v0.2.1` 由 `dividends` 计算并按列回填 `dividend_yield` |

![财报分析与经营分红模块 ER 关系图](diagrams/financials-er.png)

> 可编辑源文件：[financials-er.drawio](diagrams/financials-er.drawio)

---

## 二、 `v0.2.0` 核心表结构

### 1. `market.financial_statements` —— 财报原始快照底表

强类型列**仅保留全行业通用且需高频 SQL 过滤的 8 个核心规模锚点**（消除与 `JSONB` 的双重冗余）；其余资产负债/利润/现金流细目（含流动资产/负债、合同负债、短债/有息负债、四费、税金、EPS、总股本及银行/券商/保险专属科目）统一按 MeowFin Canonical Key 存入对应 `JSONB`。

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `asset_id` | `VARCHAR(32)` | `PK, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE CASCADE`） |
| `report_date` | `DATE` | `PK` | 报告期截止日（如 `2026-09-30`） |
| `announce_date` | `DATE` | `NULL` | 实际披露日（PIT 回测锚点；降级源缺失时可空待补） |
| `report_type` | `VARCHAR(16)` | `NOT NULL` | `Q1` / `H1` / `Q3` / `FY` |
| `report_template` | `VARCHAR(16)` | `NOT NULL DEFAULT 'GENERAL'` | `GENERAL` / `BANK` / `SECURITIES` / `INSURANCE` |
| `currency` | `VARCHAR(8)` | `NOT NULL DEFAULT 'CNY'` | 报告币种：`CNY` / `HKD` / `USD`（金额统一「元」） |
| `is_audited` | `BOOLEAN` | `NULL` | 是否经审计 |
| `is_restated` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | 是否追溯重述 |
| `total_assets` | `NUMERIC(20, 4)` | `NULL` | 资产总计 |
| `total_liabilities` | `NUMERIC(20, 4)` | `NULL` | 负债合计 |
| `parent_equity` | `NUMERIC(20, 4)` | `NULL` | 归母股东权益合计 |
| `revenue` | `NUMERIC(20, 4)` | `NULL` | 营业总收入（累计口径） |
| `parent_net_profit` | `NUMERIC(20, 4)` | `NULL` | 归母净利润（累计口径） |
| `deducted_net_profit` | `NUMERIC(20, 4)` | `NULL` | 扣非归母净利润（累计口径） |
| `operating_cash_flow` | `NUMERIC(20, 4)` | `NULL` | 经营现金流净额（累计口径） |
| `capex` | `NUMERIC(20, 4)` | `NULL` | 资本开支（正值口径，累计） |
| `balance_sheet_items` | `JSONB` | `NOT NULL DEFAULT '{}'` | 资产负债表 Canonical 标准科目细目 |
| `income_statement_items` | `JSONB` | `NOT NULL DEFAULT '{}'` | 利润表 Canonical 标准科目细目 |
| `cash_flow_items` | `JSONB` | `NOT NULL DEFAULT '{}'` | 现金流量表 Canonical 标准科目细目 |
| `source_meta` | `JSONB` | `NOT NULL DEFAULT '{}'` | 分表数据源与补齐状态（`bs`/`is`/`cf`/`announce_complete`/`schema_version`） |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 最后更新时间 |

- **约束与索引**：`CHECK (report_type IN ('Q1','H1','Q3','FY'))`、`CHECK (report_template IN ('GENERAL','BANK','SECURITIES','INSURANCE'))`、`CHECK (currency IN ('CNY','HKD','USD'))`、`CHECK (capex IS NULL OR capex >= 0)`；`IDX (asset_id, report_date DESC)`、`IDX (announce_date)`。

### 2. `market.financial_metrics` —— 衍生指标与财务体检缓存表

同步底表后立即确定性重算落库；高频筛选与看板趋势指标设为强类型列，其余低频比率、环比及分行业专属指标收口于 `extra_metrics`。

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `asset_id` | `VARCHAR(32)` | `PK, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE CASCADE`） |
| `period_scope` | `VARCHAR(16)` | `PK` | 口径：`FY` / `SINGLE_Q` / `TTM` / `CUMULATIVE` |
| `report_date` | `DATE` | `PK` | 报告期截止日 |
| `announce_date` | `DATE` | `NULL` | 实际披露日（跨期取最晚 `announce_date`） |
| `report_template` | `VARCHAR(16)` | `NOT NULL DEFAULT 'GENERAL'` | 行业模板：`GENERAL` / `BANK` / `SECURITIES` / `INSURANCE` |
| `formula_version` | `INTEGER` | `NOT NULL DEFAULT 1` | 指标口径版本号（公式升级时定向重算旧记录） |
| `revenue` | `NUMERIC(20, 4)` | `NULL` | 当前口径营业总收入（元） |
| `parent_net_profit` | `NUMERIC(20, 4)` | `NULL` | 当前口径归母净利润（元） |
| `deducted_net_profit` | `NUMERIC(20, 4)` | `NULL` | 当前口径扣非归母净利润（元） |
| `operating_cash_flow` | `NUMERIC(20, 4)` | `NULL` | 当前口径经营现金流净额（元） |
| `free_cash_flow` | `NUMERIC(20, 4)` | `NULL` | 自由现金流（`operating_cash_flow - capex`，元） |
| `revenue_yoy` | `NUMERIC(10, 6)` | `NULL` | 营收同比增速（小数比例） |
| `parent_net_profit_yoy` | `NUMERIC(10, 6)` | `NULL` | 归母净利润同比增速（小数比例） |
| `gross_margin` | `NUMERIC(10, 6)` | `NULL` | 毛利率（小数比例；金融股 `NULL`） |
| `net_margin` | `NUMERIC(10, 6)` | `NULL` | 净利率（小数比例） |
| `roe` | `NUMERIC(10, 6)` | `NULL` | 归母净资产收益率（小数比例） |
| `roic` | `NUMERIC(10, 6)` | `NULL` | 投入资本回报率（小数比例） |
| `asset_turnover` | `NUMERIC(12, 6)` | `NULL` | 总资产周转率（倍数） |
| `equity_multiplier` | `NUMERIC(12, 6)` | `NULL` | 权益乘数（倍数） |
| `debt_to_asset` | `NUMERIC(10, 6)` | `NULL` | 资产负债率（小数比例） |
| `ocf_to_net_profit` | `NUMERIC(10, 6)` | `NULL` | 净现比（小数比例） |
| `goodwill_to_equity` | `NUMERIC(10, 6)` | `NULL` | 商誉占净资产比例（小数比例） |
| `current_ratio` | `NUMERIC(12, 6)` | `NULL` | 流动比率（倍数） |
| `health_score` | `SMALLINT` | `NULL` | 体检评分（`0` ~ `100`；后端兼容保留，前端客观五维看板不展示） |
| `health_grade` | `VARCHAR(16)` | `NULL` | 体检等级：`STRONG` / `NEUTRAL` / `CAUTION` / `RISK`（后端兼容保留，前端客观五维看板不展示） |
| `risk_flags` | `JSONB` | `NOT NULL DEFAULT '[]'` | 会计事实勾稽核查明细：`[{code, level, title, value, threshold, detail}]` |
| `extra_metrics` | `JSONB` | `NOT NULL DEFAULT '{}'` | `v2` 扩展指标：`parent_net_margin`、`roa`、`revenue_cagr_3y`/`profit_cagr_3y`、`sloan_accrual_ratio`、`capex_to_ocf`、`investing_cash_flow`/`financing_cash_flow`、`net_cash`、`quick_ratio`、`cash_to_short_debt`、`cash_to_revenue`、四费细分率、`DIO`/`DSO`/`DPO`/`CCC`、`contract_liab_to_revenue`、`receivable_yoy`/`inventory_yoy`、`QoQ` 及金融模板指标 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 计算落库时间 |

- **约束与索引**：`CHECK (period_scope IN ('FY','SINGLE_Q','TTM','CUMULATIVE'))`、`CHECK (health_score IS NULL OR health_score BETWEEN 0 AND 100)`、`CHECK (health_grade IS NULL OR health_grade IN ('STRONG','NEUTRAL','CAUTION','RISK'))`；`IDX (asset_id, period_scope, report_date DESC)`、`IDX (period_scope, report_date DESC)`。

---

## 三、 Canonical `JSONB` 契约约定

- **三表明细键值规范**：`balance_sheet_items` / `income_statement_items` / `cash_flow_items` 严禁写入上游裸 Key，由 Provider 映射为全英文 `snake_case` Canonical Key；值一律存基准币种「元」的 `Decimal` 字符串（**无值不写**），常见键值如下：
  - `balance_sheet_items`：`current_assets`、`current_liabilities`、`total_equity`、`minority_equity`、`cash_and_equivalents`、`financial_investments`（CAS 22 新金融工具准则多科目求和聚合）、`accounts_receivable`、`notes_receivable`、`prepayments`、`inventory`、`fixed_assets`、`cip`、`intangible_assets`、`long_term_equity_investment`、`accounts_payable`、`notes_payable`、`contract_liabilities`、`goodwill`、`short_term_debt`、`interest_bearing_debt`、`total_shares`（股）；金融扩展：`loans_and_advances`、`customer_deposits` 等。
  - `income_statement_items`：`operating_cost`、`operating_tax`、`selling_expense`、`admin_expense`、`rd_expense`、`finance_expense`、`investment_income`、`operating_profit`、`income_tax`、`net_profit`、`basic_eps`、`diluted_eps`；金融扩展：`net_interest_income`、`net_fee_income`、`earned_premiums`、`brokerage_net_income` 等。
  - `cash_flow_items`：`sales_cash_received`、`investing_cash_flow`、`financing_cash_flow`、`dividends_paid_cash` 等。
- **`source_meta` 契约**：`{"bs": "em_f10|sina|ths", "is": "...", "cf": "...", "announce_complete": true, "schema_version": 1}`。

---

## 四、 `v0.2.1` 经营分红表（迁移 `20261223_0006` 已落地）与现有表变更

### 1. `market.revenue_breakdowns`（主营构成，`v0.2.1` 已落地）

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `BIGSERIAL` | `PK` | 自增主键 |
| `asset_id` | `VARCHAR(32)` | `NOT NULL, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE CASCADE`） |
| `report_date` | `DATE` | `NOT NULL` | 报告期截止日 |
| `category_type` | `VARCHAR(16)` | `NOT NULL` | 维度：`PRODUCT` / `INDUSTRY` / `REGION` |
| `item_name` | `VARCHAR(128)` | `NOT NULL` | 项目名称 |
| `revenue` / `cost` | `NUMERIC(20, 4)` | `NULL` | 主营收入 / 成本（元） |
| `revenue_ratio` / `gross_margin` | `NUMERIC(10, 6)` | `NULL` | 收入占比 / 毛利率（小数比例） |
| `currency` | `VARCHAR(8)` | `NOT NULL DEFAULT 'CNY'` | 币种 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 最后同步时间 |

- **约束与索引**：`UNIQUE (asset_id, report_date, category_type, item_name)`、`IDX (asset_id, report_date DESC, category_type)`。

### 2. `market.dividends`（分红送配与 ETF 派息，`v0.2.1` 已落地）

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `BIGSERIAL` | `PK` | 自增主键 |
| `asset_id` | `VARCHAR(32)` | `NOT NULL, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE CASCADE`） |
| `report_date` | `DATE` | `NULL` | 分红归属报告期（ETF 可空） |
| `announce_date` / `record_date` / `ex_dividend_date` / `pay_date` | `DATE` | `NULL` | 公告日 / 登记日 / 除权日 / 派息日 |
| `event_type` | `VARCHAR(16)` | `NOT NULL` | `CASH` / `BONUS` / `MIXED` / `ETF_CASH` |
| `cash_dividend_per_share` | `NUMERIC(16, 6)` | `NULL` | 税前每股（或每份）派现金额（元，10 派 N 元入库折算为 N/10） |
| `bonus_share_per_10` / `transfer_share_per_10` | `NUMERIC(12, 4)` | `NULL` | 每 10 股送股 / 转增股数 |
| `plan_desc` | `VARCHAR(255)` | `NULL` | 原始分红方案文本 |
| `provider` / `currency` | `VARCHAR(32)` / `VARCHAR(8)` | `NOT NULL` | 数据源（`cninfo`/`em_f10`/`sina`）与币种 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 最后同步时间 |

- **约束与反哺**：`UNIQUE NULLS NOT DISTINCT (asset_id, ex_dividend_date, report_date, event_type)`；`IDX (asset_id, ex_dividend_date DESC)`；交易日 $T$ 的 `(T - 365 天, T]` 除权派现之和除以当日收盘价，按列反哺 `market.daily_quotes.dividend_yield`。

### 3. 现有表增量变更

- `market.sync_states`（`v0.2.0` 扩展 `ck_sync_states_data_type`）：新增 `'FINANCIAL_STATEMENT'`、`'REVENUE_BREAKDOWN'`、`'DIVIDEND'`。
- `market.assets`（零 DDL）：首次同步财报识别出真实模板且原值为 `'NONE'` 时自动回写 `report_template`。

---

## 五、 核心数据不变量

1. **全链路精度**：金额与比率全库使用 `NUMERIC`，严禁 `FLOAT`；百分比存小数比例，倍数（`asset_turnover`、`equity_multiplier`、`current_ratio`）直接存倍数，天数存日。
2. **保护性分表 `UPSERT`**：单张子表降级（如 `cf` 走新浪）仅覆写对应核心列与对应 `JSONB`，并用 `COALESCE` 保护性回填缺失的 `announce_date`。
3. **计算边界**：`SINGLE_Q` 仅在同会计年度内相减（`Q1` 取原值，缺前置季度置 `NULL`）；资产负债表入库校验 $|A - (L + E)| / \max(|A|, 1) \le 1\%$，超差记告警并保留原值。
