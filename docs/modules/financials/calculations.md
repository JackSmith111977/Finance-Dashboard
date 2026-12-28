# 财报分析与经营分红 — 衍生计算、模板与排雷规范（Calculations）

> **更新日期**：2026-12-28 ｜ **状态**：已实现（`v0.2.0`~`v0.2.2`，`FORMULA_VERSION = 2`）
> **所属模块**：[财报分析与经营分红总览](README.md) ｜ **依赖表**：[data-model.md](data-model.md)

---

## 一、 多口径合成引擎（全链路 `Decimal`）

`market.financial_statements` 仅存公告**累计口径**事实；引擎基于同一标的历史快照序列确定性合成 4 种观察口径写入 `market.financial_metrics`（含 `formula_version` 版本追踪）。

| 口径 (`period_scope`) | 流量科目合成公式（收入/利润/现金流/费用） | 存量科目（资产/负债/权益） | `announce_date` 与边界规则 |
|---|---|---|---|
| `CUMULATIVE` | 直接取当期 `financial_statements` 累计值 | 直接取当期期末值 | 直接取当期 `announce_date`；全模板通用 |
| `FY` | 仅筛选 `report_type == 'FY'` 的报告期原值 | 取当期年末期末值 | 直接取当期 `announce_date`；缺失即不生成 `FY` 记录 |
| `SINGLE_Q` | `Q1`: 取原值<br>`H1`: `H1 - Q1`<br>`Q3`: `Q3 - H1`<br>`FY`: `FY - Q3` | 直接取当期期末值 | **严禁跨年度相减**；同年度前置报告期缺失则该期所有流量指标及基于流量的比率置 `NULL`；`announce_date` 取当期值 |
| `TTM` | `FY`: 取当年 `FY` 原值<br>非年报优先：`当期累计 + 上年FY - 上年同期累计`<br>回退：连续 4 个 `SINGLE_Q` 求和 | 直接取当期期末值 | 所涉 3 个（或 4 个）报告期任意缺失且无有效回退时置 `NULL`；`announce_date` 取**所涉各期最晚披露日**（防未来函数） |

---

## 二、 核心财务指标口径矩阵

所有指标均以 Python `Decimal` 运算；百分比比率统一按**小数比例**落库，倍数类直接存倍数，周转天数保留 2 位小数。

### 1. 成长、盈利与杜邦拆解（强类型列）

| 指标字段 | 公式与统计口径 | 边界与异常值处理 | 适用模板 |
|---|---|---|---|
| `free_cash_flow` | `operating_cash_flow - capex` | 任一项为空置 `NULL` | `GENERAL`（金融置 `NULL`） |
| `revenue_yoy` | `(本期收入 / 上年同期同口径收入) - 1` | 基准期缺失或 `<= 0` 置 `NULL` | 全模板 |
| `parent_net_profit_yoy` | `(本期归母净利 / 上年同期同口径归母净利) - 1` | 基准期 `<= 0`（扭亏/亏扩无法线性对比）置 `NULL` | 全模板 |
| `gross_margin` | `(revenue - operating_cost) / revenue` | `revenue <= 0` 或 `operating_cost` 为空置 `NULL` | `GENERAL`（金融置 `NULL`） |
| `net_margin` | `net_profit / revenue`（缺 `net_profit` 用 `parent_net_profit`） | `revenue <= 0` 置 `NULL` | 全模板 |
| `roe` | `parent_net_profit / 平均归母权益`，其中平均归母权益 `= (期末 + 期初) / 2` | `FY`/`CUMULATIVE` 取上年年末作期初；`TTM` 优先取上年同期（缺失回退上年年末）；`SINGLE_Q` 取上季末；**期初或期末任一端 `<= 0` 直接置 `NULL`**（防跨零分母失真） | 全模板 |
| `asset_turnover` | `revenue / 平均总资产`（杜邦第二因子） | 期初总资产口径同上，缺失回退期末；分母 `<= 0` 置 `NULL` | 全模板 |
| `equity_multiplier` | `平均总资产 / 平均归母权益`（杜邦第三因子） | 保证 `extra_metrics.parent_net_margin × asset_turnover × equity_multiplier ≡ roe` 严格闭合；任一端净资产 `<= 0` 置 `NULL` | 全模板 |
| `roic` | `NOPAT / 平均投入资本`<br>`NOPAT = (operating_profit + max(0, interest_expense)) × (1 - eff_tax)`<br>`投入资本 = total_equity + interest_bearing_debt`（A 股稳健含现金口径，不暴力扣全额现金） | 缺 `interest_expense` 时回退 `max(0, finance_expense)`；有效税率 `income_tax / total_profit` 夹紧 `[0, 0.40]`，异常或缺失取 `0.25`；期初或期末任一端 `IC <= 0` 置 `NULL` | `GENERAL`（金融置 `NULL`） |

### 2. 偿债、质量与扩展指标（强类型列 + `extra_metrics`）

| 位置 / 指标键 | 公式与统计口径 | 边界与异常值处理 | 适用模板 |
|---|---|---|---|
| `debt_to_asset` | `total_liabilities / total_assets` | `total_assets <= 0` 置 `NULL` | 全模板 |
| `ocf_to_net_profit` | `operating_cash_flow / net_profit`（净现比） | `net_profit <= 0`（亏损期净现比失真）置 `NULL` | 全模板 |
| `goodwill_to_equity` | `goodwill / total_equity`（缺 `total_equity` 用 `parent_equity`） | 无商誉记 `0`；分母 `<= 0` 置 `NULL` | 全模板 |
| `current_ratio` | `current_assets / current_liabilities` | 流动负债 `<= 0` 或缺失置 `NULL` | `GENERAL`（金融置 `NULL`） |
| `extra_metrics.parent_net_margin` | `parent_net_profit / revenue`（归母净利率） | 杜邦严格闭合第一因子；`revenue <= 0` 置 `NULL` | 全模板 |
| `extra_metrics.deducted_net_margin` | `deducted_net_profit / revenue` | `revenue <= 0` 置 `NULL` | 全模板 |
| `extra_metrics.parent_profit_ratio` / `deducted_to_parent_ratio` | `归母 / 合并净利` 与 `扣非 / 归母净利` | 分母 `<= 0` 置 `NULL` | 全模板 |
| `extra_metrics.roa` | `net_profit / 平均总资产` | 总资产恒正，跨周期可比性高于 ROE | 全模板 |
| `extra_metrics.revenue_cagr_3y` / `profit_cagr_3y` | `(本期 / 3 年前同期)^(1/3) − 1` | 仅 `FY` / `TTM` 且两期均 `> 0` 计算 | 全模板 |
| `extra_metrics.sloan_accrual_ratio` | `(net_profit − operating_cash_flow) / 平均总资产` | 衡量非现金应计利润占比 | 全模板 |
| `extra_metrics.capex_to_ocf` | `capex / operating_cash_flow` | `OCF <= 0` 置 `NULL` | 全模板 |
| `extra_metrics.investing_cash_flow` / `financing_cash_flow` | 投资/筹资活动现金流净额（元） | 直接取对应口径原值 | 全模板 |
| `extra_metrics.net_cash` / `interest_bearing_debt_ratio` | `cash − interest_bearing_debt` 与 `有息债 / 总资产` | 正值为净现金头寸，负值为净有息负债 | 全模板（`net_cash` 仅非金融） |
| `extra_metrics.quick_ratio` | `(current_assets - inventory) / current_liabilities` | 缺 `inventory` 按 `0`；分母 `<= 0` 置 `NULL` | `GENERAL` |
| `extra_metrics.cash_to_short_debt` | `cash_and_equivalents / short_term_debt` | `short_term_debt <= 0` 置 `NULL`（无短债压力） | `GENERAL` |
| `extra_metrics.cash_to_revenue` | `sales_cash_received / revenue`（收现比） | `revenue <= 0` 置 `NULL` | `GENERAL` |
| `extra_metrics.selling_expense_ratio` / `admin_expense_ratio` / `rd_expense_ratio` / `finance_expense_ratio` / `period_expense_ratio` | 各费用及四费合计 `÷ revenue` | 缺项不强填；`revenue <= 0` 置 `NULL` | `GENERAL` |
| `extra_metrics.inventory_turnover_days`（DIO） | `平均存货 × 天数 / operating_cost` | `SINGLE_Q=90`、`FY`/`TTM=365`、`CUMULATIVE` 按 `Q1=90/H1=180/Q3=270/FY=365` 动态匹配 | `GENERAL` |
| `extra_metrics.receivable_turnover_days`（DSO） | `平均应收账款 × 天数 / revenue` | 天数口径同上；`revenue <= 0` 置 `NULL` | `GENERAL` |
| `extra_metrics.payable_turnover_days`（DPO） | `平均应付账款及票据 × 天数 / operating_cost` | 天数口径同上；成本 `<= 0` 置 `NULL` | `GENERAL` |
| `extra_metrics.cash_conversion_cycle`（CCC） | `(DIO 或 0) + DSO − DPO` | 需 `DSO` 与 `DPO` 同时存在；负值为净占用上下游无息资金 | `GENERAL` |
| `extra_metrics.contract_liab_to_revenue` | `contract_liabilities / revenue` | `revenue <= 0` 置 `NULL` | `GENERAL` |
| `extra_metrics.receivable_yoy` / `inventory_yoy` | 应收/存货期末值同比增速 | 基准期 `<= 0` 置 `NULL` | 全模板（主要供工商对照） |
| `extra_metrics.revenue_qoq` / `profit_qoq` | `(本单季 / 上一连续单季) - 1` | **仅 `SINGLE_Q` 计算**；跨年须 `Q1` 对上年 `Q4`，基准 `<= 0` 置 `NULL` | 全模板 |

---

## 三、 分行业差异化模板规范

| `report_template` | 禁用/置 `NULL` 的强类型列 | `extra_metrics` 必算专属指标 |
|---|---|---|
| **`GENERAL`**（一般工商） | 无禁用 | `quick_ratio`、`cash_to_short_debt`、`cash_to_revenue`、`rd_expense_ratio`、`period_expense_ratio`、`inventory_turnover_days`、`receivable_turnover_days` |
| **`BANK`**（商业银行） | `gross_margin`、`current_ratio`、`roic`、`free_cash_flow` | `net_interest_income_ratio`（缺 `net_interest_income` 时自动按 `interest_income − interest_expense` 推导）、`non_interest_income_ratio`、`loan_to_deposit_ratio`、`cost_to_income_ratio`（缺 `business_and_manage_expense` 回退 `admin_expense`） |
| **`SECURITIES`**（证券） | `gross_margin`、`current_ratio`、`roic`、`free_cash_flow` | `brokerage_income_ratio`（经纪净收入/营收）、`net_fee_income_ratio`、`investment_income_ratio`、`cost_to_income_ratio` |
| **`INSURANCE`**（保险） | `gross_margin`、`current_ratio`、`roic`、`free_cash_flow` | `earned_premiums_yoy`（已赚保费同比）、`investment_income_ratio`（前端对回退 `admin_expense / revenue` 单独标注为「管理费/营收」） |

> **Canonical 聚合与权益双向反推**：新金融工具准则（CAS 22）下 `financial_investments` 对 `FVTPL` / `AMORTIZE_COST` / `FVTOCI` / `OTHER_EQUITY_INVEST`（及新浪对应科目）执行**求和聚合**而非命中首项即停；引擎与查询层统一执行 `parent_equity` / `total_equity` / `minority_equity` 双向反推。

---

## 四、 会计事实勾稽核查、桑基图与兼容保留评分字段

### 1. 体检综合评分（`health_score` `0..100` 与 `health_grade`，兼容保留）

> 后端为保持 API 契约向后兼容仍计算并输出以下字段；前端「客观五维全景看板」自 `v0.2.0` 起**默认不渲染主观总分、评级裁决与打分雷达**。

- 等级映射：`>= 80` 为 `STRONG`（稳健优质）、`60 ~ 79` 为 `NEUTRAL`（中性平稳）、`40 ~ 59` 为 `CAUTION`（存在隐忧）、`< 40` 为 `RISK`（高危预警）。
- 五维评分与雷达分项（兼容保留）：一般工商 `GENERAL` 的综合权重为 **盈利能力 `25%` + 成长动能 `20%` + 现金流 `25%` + 偿债安全 `20%` + 运营/减值质量 `10%`**；**金融模板**将现金流与流动偿债权重平滑切换至核心盈利、成本收入比与资产稳健度（总分恒为 `100`）。五个维度各自独立归一化为 `0..100` 写入 `extra_metrics.health_dimensions`（`{profitability, growth, cash_flow, solvency, quality}`）。

### 2. 六大排雷规则清单（`risk_flags`）

| `code` | 检核标题 | `PASS`（绿） | `WARN`（黄） | `DANGER`（红） | 适用模板 |
|---|---|---|---|---|---|
| `CASH_CONVERSION` | 盈利含金量（净现比） | `ocf_to_net_profit >= 0.80` | `[0.50, 0.80)` | `< 0.50` 或净利为正但 `OCF < 0` | 全模板（银行改看利息收现与经营现金趋势） |
| `GOODWILL_OVERHANG` | 商誉减值风险 | `goodwill_to_equity < 0.10` | `[0.10, 0.25)` | `>= 0.25` | 全模板 |
| `HIGH_CASH_HIGH_DEBT` | 存贷双高预警 | 不满足双高 | 货币资金/资产 `>= 15%` 且 有息负债/资产 `>= 25%` | 货币资金/资产 `>= 20%` 且 有息负债/资产 `>= 35%` | 仅 `GENERAL` |
| `DEBT_PRESSURE` | 短债偿付压力 | `cash_to_short_debt >= 1.2`（或无短债） | `[0.8, 1.2)` | `< 0.8` | 仅 `GENERAL` |
| `RECEIVABLE_INVENTORY_BLOAT` | 应收/存货异常膨胀 | 应收与存货同比增速均 `<= 营收同比 + 15%` | 任一项超营收增速 `15%~30%` | 任一项超营收增速 `>= 30%` 且占比上升 | 仅 `GENERAL` |
| `DEDUCTED_PROFIT_DIVERGENCE` | 扣非与归母背离 | 扣非占归母比例 `>= 0.75` | `[0.50, 0.75)` | `< 0.50` 或归母盈利但扣非亏损 | 全模板 |

### 3. 利润流向桑基图与资产负债结构切片（Sankey & Balance Structure）

- **桑基图拆解（`GENERAL` 模板）**：源头节点 `营业总收入` 分别流向 `营业成本`（`operating_cost`）、`毛利池`；`毛利池` 联合 `投资收益` / `利息净收益`（负财务费用转正）流向 `税金及附加`、`销售费用`、`管理费用`、`研发费用`、`财务费用`（正支出）、`所得税费用`，最终汇入 `归母净利润` 与 `少数股东损益`；返回前统一过滤 0 值未连线孤立节点。
- **桑基图拆解（金融模板 `BANK` / `SECURITIES` / `INSURANCE`）**：源头按 `利息净收入` + `手续费及佣金净收入` + `其他非息收入` 汇入 `营业总收入`，按实发正值流向 `业务及管理费`、`信用减值损失`、`税金及附加`、`所得税费用`、`归母净利润` 与 `少数股东损益`（严禁生成 0 值孤立节点）。
- **资产负债构成双环切片口径（全量叶子科目 1:1 对齐表内并附 `composition` 说明）**：
  - **非银行模板（`GENERAL` / `INSURANCE` / `SECURITIES`）资产环**：全量拆出 `货币资金`、`金融资产投资`、`应收账款及票据`（`accounts_receivable + notes_receivable`）、`预付款项`、`存货`、`固定资产与在建`（`fixed_assets + cip`）、`商誉与无形资产`（`goodwill + intangible_assets`）、`长期股权投资`、`其他未列示资产`（总资产扣除上述已列示之和，严格守恒等于 `total_assets`）。
  - **非银行模板负债与权益环**：`归母股东权益`（缺失 `parent_equity` 时优先按 `total_equity - minority_equity` 反推）、`少数股东权益`、`经营性无息负债`（`total_liabilities - interest_bearing_debt`）、`长期有息负债`（`interest_bearing_debt - short_term_debt`）、`短期有息负债`（`short_term_debt`）；同步在原始资产负债表开放对应派生行以供 1:1 核对。
  - **`BANK` 模板切片**：资产侧拆为 `发放贷款及垫款` / `金融资产投资` / `现金及存放央行/同业` / `固定资产与在建` / `长期股权投资` / `商誉与无形资产` / `其他未列示资产`；负债权益侧拆为 `吸收存款` / `同业及发行债券` / `其他负债` / `归母股东权益` / `少数股东权益`。

---

## 五、 口径版本重算（`formula_version`）

当前 **`FORMULA_VERSION = 2`**。升级公式、排雷阈值或扩展指标时递增版本号，后台仅扫描 `formula_version < CURRENT` 的标的本地重算 `market.financial_metrics`，全过程**零外网 HTTP 请求**。

- **`v1 -> v2`（2026-12-19）**：修复净现金企业 `ROIC` 为空、杜邦三因子未按归母净利率闭合、`TTM` 期初存量错取上年年末、`CUMULATIVE` 周转天数未按 `Q1=90/H1=180/Q3=270` 动态匹配、跨零净资产 `ROE` 失真、金融模板缺字段未回退及新金融工具准则 `financial_investments` 漏加总共 7 项缺陷，并补齐五维客观指标（`parent_net_margin`、`roa`、`revenue_cagr_3y`/`profit_cagr_3y`、`sloan_accrual_ratio`、`capex_to_ocf`、`net_cash`、`payable_turnover_days`、`cash_conversion_cycle`、`contract_liab_to_revenue`、四费细分率）。

---

## 六、 近 365 天 TTM 股息率反哺与送转股本稀释折算（`v0.2.1` ~ `v0.2.2`）

分红落库后，后端引擎（`compute_ttm_dividend_yield_series` + `backfill_ttm_dividend_yield`）按交易日 $T$ 滑窗反哺 `market.daily_quotes.dividend_yield`，并消除高送转除权引起的历史每股派现口径失真：

1. **累计送转股本前缀积**：对所有按除权日 $d_k$ 升序排列的分红送转事件，维护相对初始股本的累计股本倍数：
   $$S_{\text{after}}(d_k) = S_{\text{before}}(d_k) \times \left(1 + \frac{\text{bonus\_share\_per\_10}_k + \text{transfer\_share\_per\_10}_k}{10}\right)$$
2. **滑窗股本稀释折算**：对交易日 $T$ 落入 $(T - 365\text{天}, T]$ 窗口内的每一笔除权派现事件 $d_i$，将其按 $T$ 日当前股本折算为同口径每股现金红利：
   $$\text{adj\_cash}_i(T) = \text{cash\_dividend\_per\_share}_i \times \frac{S_{\text{before}}(d_i)}{S_{\text{after}}(T)}$$
3. **日度股息率计算与批量落库**：
   $$\text{dividend\_yield}(T) = \frac{\sum_{d_i \in (T-365\text{d},\, T]} \text{adj\_cash}_i(T)}{\text{close}_{\text{raw}}(T)}$$
   - 仅当 $\text{close}_{\text{raw}}(T) > 0$ 时产出有效小数比例，随后经 PostgreSQL 单条批量 `UPDATE market.daily_quotes SET dividend_yield = v.val FROM (VALUES ...) AS v` 原地回填，不覆盖行情与估值列。
