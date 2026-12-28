# 自选观测 — 衍生计算与可插拔指标规范（Calculations）

> **更新日期**：2026-12-28 ｜ **状态**：已冻结
> **所属模块**：[自选观测总览](README.md) ｜ **依赖表**：[data-model.md](data-model.md)

---

## 一、 衍生计算口径（Calculations & Rules）

所有衍生计算由后端领域引擎基于 `market.daily_quotes` 与 `workspace.user_asset_meta` 动态派生，保证 REST、条件选股器与未来 MCP 接口输出完全同源。

### 1. 复权换算（Price Adjustment）

入库层统一将 `adj_factor` 归一化为**上市首日起累乘的后复权因子**：

- **后复权（`hfq`，用于区间收益、最大回撤与量化计算）**：
  $$P_{\text{hfq}}(t) = P_{\text{raw}}(t) \times \text{adj\_factor}(t)$$
- **前复权（`qfq`，用于 K 线看图默认展示）**：以该标的**全库最新有效交易日** $T$ 的复权因子为固定锚点：
  $$P_{\text{qfq}}(t) = P_{\text{raw}}(t) \times \frac{\text{adj\_factor}(t)}{\text{adj\_factor}(T)}$$

| 边界 / 防坑规则 | 工程约束 |
|---|---|
| **负价格防范** | 强制采用等比乘法复权（禁用减法复权），确保所有复权价严格大于 0 且历史日涨跌幅不变 |
| **时间轴拖动抗漂移** | 前复权锚点固定取全库最新有效交易日，严禁取当前查询窗口末日，避免翻页/缩放时历史价跳变 |
| **量额口径** | `amount` 永不复权；`volume` 在 V1 保持原始股 / 份数 |
| **数值运算精度** | 中间计算全链路使用 `Decimal`；输出价格按 `ROUND_HALF_UP` 四舍五入保留 4 位小数 |
| **ETF 累计分红差分** | 新浪 `fund_etf_dividend_sina` 返回 `累计分红` 时，先按日期升序一阶差分 $\text{div}_t = \text{cum}_t - \text{cum}_{t-1}$ 还原单次派息，再按 $\text{adj}_t = \text{adj}_{t-1} \times \frac{C_{t-1}}{C_{t-1} - \text{div}_t}$ 累乘，防止累计值重复叠乘引发跳空失真 |
| **盘中除权虚拟因子** | 盘中合成虚拟当日行时优先采信交易所 `spot.prev_close`；若除权日与库内前日收盘显著偏离，自动推导盘中 $\text{adj}_{\text{virtual}} = \text{adj}_{t-1} \times \frac{C_{t-1}}{\text{spot.prev\_close}}$ 并按除权校准比缩放估值与市值，消除盘中假暴跌与 PE/市值腰斩 |

---

### 2. 多周期 K 线聚合（`1D` / `1W` / `1M`）

- **聚合铁律**：**先完成复权换算，再按时间周期聚合**（防止周期内发生除权除息导致 `open / high / low` 失真）。
- **分桶与取值规则**：
  - `1W` 按 ISO 自然周 `(iso_year, iso_week)` 分桶，`1M` 按自然月 `(year, month)` 分桶；周期柱时间戳取桶内最后一个实际交易日。
  - 周期内 `open` 取首交易日开盘，`high` 取最大值，`low` 取最小值，`close` 取末交易日收盘，`volume` 与 `amount` 取累计和。
  - 周期 `prev_close` 取上一根周期柱的 `close`（首根周期柱取本组首日复权后 `prev_close`），按 `(close - prev_close) / prev_close` 计算周期涨跌幅；当周 / 当月未收盘时，末柱为实时滚动未完结柱。

---

### 3. 区间表现与风险位置

全部基于**后复权收盘价** $C_{\text{hfq}}$ 计算（涨跌幅与回撤均以小数比例返回）：

| 指标 ID | 定义与计算式 | 基准与边界规则 |
|---|---|---|
| `ret_5d` / `ret_20d` / `ret_60d` | $R_N = \frac{C_{\text{hfq}}(t_0)}{C_{\text{hfq}}(t_{-N})} - 1$ | 按有效交易日回溯 N 条；有效交易日不足 N + 1 天返回 `NULL` |
| `ret_ytd` | 今年以来累计涨跌幅 | 基准取上一年最后一个交易日收盘价；当年新上市标的返回 `NULL` |
| `ret_1y` | 近 1 年累计涨跌幅 | 按**自然日回溯 1 年**取最近有效交易日作基准；历史不足返回 `NULL` |
| `pos_52w` | $\frac{C_{\text{qfq}}(t_0) - \text{low\_52w}}{\text{high\_52w} - \text{low\_52w}}$ | 基于近 1 年自然日窗口前复权最高/最低价；分母为 0 返回 `NULL` |
| `drawdown_52w_high` | $\frac{C_{\text{qfq}}(t_0)}{\text{high\_52w}} - 1$ | 相对近 250 日前复权最高价的回撤幅度，恒 $\le 0$；无有效高点返回 `NULL` |
| `amplitude_1d` | $\frac{\text{high}_{\text{qfq}}(t_0) - \text{low}_{\text{qfq}}(t_0)}{\text{prev\_close}_{\text{qfq}}(t_0)}$ | 基于前复权 `qfq_bars` 计算最新交易日当日振幅（除权安全、非负比值）；缺失 `prev_close` 时回退前一日复权收盘价 |
| `mdd_1y` | $\min_{t} \left(\frac{C_{\text{hfq}}(t)}{\max_{s \le t} C_{\text{hfq}}(s)} - 1\right)$ | 近 1 年自然日窗口内计算，输出小于等于 0；样本不足 2 天返回 `NULL` |

---

### 4. 估值历史分位与红绿灯

适用于 `pe_ttm`、`pb`、`ps_ttm`、`dividend_yield`，支持窗口 **`3Y` / `5Y`（默认）/ `10Y` / `ALL`**：

- **经验分位公式**：对窗口内有效样本集合 $S = \{v_1, \dots, v_n\}$ 与当前值 $v_0$：
  $$\text{pct}(v_0) = \frac{|\{v \in S : v \le v_0\}|}{n}$$
- **4 条强制边界**：
  1. **负估值不参与排名**：对 `pe_ttm`、`pb`、`ps_ttm`，剔除 `NULL` 及小于等于 0 的历史交易日；若当前值小于等于 0（亏损负 PE），分位与状态直接返回 `NULL`。`dividend_yield` 保留大于等于 0 样本。
  2. **最小有效样本门槛**：窗口内有效交易日少于 60 天时返回 `NULL`，避免次新股分位失真。
  3. **无估值标的兜底**：部分 ETF 或指数无对应估值字段时返回 `NULL`。
  4. **可调红绿灯阈值映射**（默认低阈值 `0.20`、高阈值 `0.80`，由指标参数控制）：

| 适用指标 | 分位区间 | 状态枚举 | 业务语义 |
|---|---|---|---|
| `pe_ttm` / `pb` / `ps_ttm` | `< 0.20` | `UNDERVALUED` | 历史低估区（机会） |
| `pe_ttm` / `pb` / `ps_ttm` | `[0.20, 0.80]` | `FAIR` | 历史适中区 |
| `pe_ttm` / `pb` / `ps_ttm` | `> 0.80` | `OVERVALUED` | 历史高估区（警戒） |
| `dividend_yield`（语义反转） | `> 0.80` | `HIGH_YIELD` | 高股息机会区 |
| `dividend_yield`（语义反转） | `< 0.20` | `LOW_YIELD` | 低股息区 |

---

### 5. 目标价偏离度与提醒求值

基于最新有效交易日**未复权收盘价** $P_{\text{close}}$（真实市场现价）与 `workspace.user_asset_meta` 计算：

- **目标买价偏离度（`buy_gap_pct`）**：
  $$\text{buy\_gap\_pct} = \frac{P_{\text{close}} - P_{\text{target\_buy}}}{P_{\text{target\_buy}}}$$
  - 小于等于 0 表示现价已跌入目标击球区；按升序排列时，最接近或低于目标买价的标的自动置顶。
- **目标卖价偏离度（`sell_gap_pct`）**：
  $$\text{sell\_gap\_pct} = \frac{P_{\text{close}} - P_{\text{target\_sell}}}{P_{\text{target\_sell}}}$$
  - 大于等于 0 表示现价已触达目标止盈 / 警戒位。
- **统一提醒求值规则（`AlertEvaluator`）**：
  1. **目标价自动纳入**：若设置了 `target_buy_price` 且现价低于等于目标买价，或设置了 `target_sell_price` 且现价高于等于目标卖价，自动汇入 `triggered_alerts` 返回列表，无需在 `alert_rules` 中重复配置。
  2. **规则精确求值**：仅求值 `enabled = true` 的规则；规则中的 `value` 字符串转 `Decimal` 与指标值精确比较，支持原始字段及全部 `alertable = true` 的派生指标（如 `pe_ttm_pct_5y`）。
  3. **空值与下线指标安全降级**：被比较指标为 `NULL` 时判定未命中；若规则引用了已下线移除的指标 ID，平滑标记为 `UNKNOWN_METRIC`，不抛出错误。

---

## 二、 可插拔指标架构与前后端分工

![可插拔指标计算流水线](diagrams/watchlist-metric-pipeline.png)

> 可编辑源文件：[watchlist-metric-pipeline.drawio](diagrams/watchlist-metric-pipeline.drawio)

### 1. 4 层解耦保障（随时增、删、改指标）

| 层级 | 实现机制 | 解耦效果 |
|---|---|---|
| **存储层** | `market.daily_quotes` 仅存原始客观事实，不落库派生指标列 | 增删改指标 0 次数据库 Schema 迁移 |
| **算子层** | 每个指标作为自描述 `MetricDefinition` 插件注册到 `core/registry.py`（目录 `api/app/plugins/metrics/`） | 算子纯函数化、互不耦合、可独立单测与替换 |
| **接口层** | 列表接口返回「固定基础列 + 动态 `metrics` 字典」；暴露 `GET /api/v1/metrics/catalog` 目录端点 | 增删改指标无需修改 REST / OpenAPI Schema |
| **消费层** | 前端自选表格可选列、选股器条件、提醒字段下拉与未来 MCP 工具均读取目录动态渲染 | 前端零硬编码指标清单，后端注册即上线 |

### 2. `MetricDefinition` 统一契约

| 属性 | 类型 | 职责说明 |
|---|---|---|
| `id` | `str` | 全局唯一标识（如 `ret_20d`、`pe_ttm_pct_5y`、`pe_ttm_pct_10y`、`mdd_1y`、`ma20_bias`） |
| `name` | `str` | 中文展示名（如“PE-TTM 10年分位”） |
| `category` | `str` | 分类：`RETURN` / `VALUATION` / `RISK` / `TARGET` / `TECHNICAL` |
| `value_type` | `str` | 展示格式化类型：`PERCENT` / `RATIO` / `PRICE` / `NUMBER` |
| `params` | `dict` | 可变参数配置（如 `window`、`low_threshold`、`high_threshold`） |
| `required_days` | `int` | 声明所需最短历史交易日数，引擎按当次激活指标取最大值一次性批量查库 |
| `applicable_types` | `set[str]` | 适用资产类型（如 `STOCK` / `ETF` / `INDEX`），不适用资产自动返回 `NULL` |
| `alertable` | `bool` | 为 `true` 时自动允许被 `alert_rules` 与条件选股器引用 |
| `version` | `str` | 算子版本标识（口径变更追踪） |
| `compute(ctx)` | `Callable` | 纯函数：输入标的行情序列与观测元信息，输出值与可选红绿灯状态 |

### 3. 增 / 删 / 改变更影响规则

- **新增指标**：在 `api/app/plugins/metrics/` 新增实现并注册即可；自选列表 `metrics` 字典、选股条件、提醒可选字段同步自动生效。
- **修改指标**：调整插件参数或 `compute` 逻辑并更新 `version`，全站入口立即切换新口径。
- **删除/下线指标**：从注册表移除后，前端自动忽略用户历史列偏好中残留的无效列，后端提醒求值器按 `UNKNOWN_METRIC` 安全降级，历史数据不报错不崩溃。

### 4. 前后端计算分工边界

| 归属方 | 承担范围 | 理由 |
|---|---|---|
| **后端 `MetricRegistry`** | 区间涨跌、估值分位与红绿灯、52 周位置、最大回撤、目标价偏离、MA20 / MA60 / 乖离率等**列表 / 选股 / 提醒 / MCP 通用指标** | 保证全站多入口口径绝对一致，支撑服务端条件过滤与排序 |
| **前端 K 线组件** | `BOLL` / `MACD` / `KDJ` / `RSI` 等纯图表交互叠加技术指标，以及三态区间测算统计（`calcRangeMeasureStats`） | 按图上视口即时渲染，避免接口传输海量冗余指标序列；其中区间测算均价在 `qfq`/`hfq` 复权模式下采用成交量加权复权典型价 $\frac{\sum \text{vol}_i \cdot (H_i + L_i + C_i)/3}{\sum \text{vol}_i}$（标注「复权均价」），仅 `none` 模式使用原始 `sum(amount)/sum(volume)` |
