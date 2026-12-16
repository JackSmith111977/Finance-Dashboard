# 自选观测 — 数据结构与约束规范（Data Model）

> **更新日期**：2026-12-16 ｜ **状态**：已冻结（含 `20261214_0003` 增量列与 `20261216_0004` 成分股表）
> **所属模块**：[自选观测总览](README.md) ｜ **适用目录**：`api/app/modules/{assets,market,watchlist}`

---

## 一、 实体全景与 ER 图

### 1. 核心实体总览（8 张表）

| Schema | 表名 | 主键 | 核心职责 |
|---|---|---|---|
| `market` | `assets` | `asset_id` | 标的主数据（全站唯一锚点） |
| `market` | `daily_quotes` | `(asset_id, trade_date)` | 未复权日线 OHLCV + 复权因子 + 日度估值合表 |
| `market` | `sync_states` | `(target_key, data_type)` | 同步水位、数据源与失败退避状态 |
| `market` | `asset_constituents` | `id` | ETF（每日 PCF / 季报）与指数（中证/国证）成分股权重与行业配置快照 |
| `workspace` | `watchlists` | `id` | 用户自选分组定义与分组顺序 |
| `workspace` | `watchlist_items` | `(watchlist_id, asset_id)` | 分组与标的的纯关联关系及组内排序 |
| `workspace` | `user_asset_meta` | `(user_id, asset_id)` | 用户级标的观测元数据（标签、备忘、目标价、提醒规则） |
| `workspace` | `trade_records` | `id` | 个人标的买卖操作记录（原始未复权成交价，支撑 K 线 `B/S` 标注） |

![自选观测模块 ER 关系图](diagrams/watchlist-er.png)

> 可编辑源文件：[watchlist-er.drawio](diagrams/watchlist-er.drawio)

### 2. 本轮边界排除项（暂不建表）

| 暂缓表名 | 归属域 | 暂不纳入原因与替代策略 |
|---|---|---|
| `market.trading_calendars` | `market` | 交易日历同步与跨市场开市对齐规则待专项设计后纳入迁移 |
| `workspace.app_settings` | `workspace` | 全局设定所需字段与状态结构待专题探讨后统一定义 |
| `market.intraday_quotes` | `market` | V1 盘中分时/5 日分时与批量实时快照（`SPOT:{asset_id}`）先走后端内存 TTL 缓存（盘中零写库），待 Slice 4 量化需要沉淀历史分钟线时再独立建表 |

---

## 二、 `market` Schema 表结构（客观金融数据）

### 1. `market.assets` —— 标的主数据

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `asset_id` | `VARCHAR(32)` | `PK` | 全局唯一标识：`<SYMBOL>.<EXCHANGE>`（如 `600519.SSE`、`000001.SSE`、`399001.SZSE`、`515220.SSE`） |
| `market` | `VARCHAR(16)` | `NOT NULL` | 所属市场：`CN` / `HK` / `US` / `GLOBAL` |
| `exchange` | `VARCHAR(16)` | `NULL` | 交易所：`SSE` / `SZSE` / `BSE` / `HKEX` / `NASDAQ` / `NYSE` |
| `symbol` | `VARCHAR(32)` | `NOT NULL` | 市场内原始代码（如 `600519`、`510300`、`AAPL`） |
| `name` | `VARCHAR(128)` | `NOT NULL` | 官方简称（如 `贵州茅台`） |
| `pinyin` | `VARCHAR(64)` | `NULL` | 拼音首字母/缩写（如 `gzmt`），支撑全局搜索框模糊匹配 |
| `asset_type` | `VARCHAR(16)` | `NOT NULL` | `STOCK` / `ETF` / `INDEX` / `FUND` / `BOND` / `CASH` |
| `report_template` | `VARCHAR(16)` | `NOT NULL DEFAULT 'NONE'` | 财报模板：`GENERAL` / `BANK` / `SECURITIES` / `INSURANCE` / `NONE` |
| `industry_code` | `VARCHAR(32)` | `NULL` | 行业编码（如申万一级） |
| `industry_name` | `VARCHAR(64)` | `NULL` | 行业名称 |
| `currency` | `VARCHAR(8)` | `NOT NULL DEFAULT 'CNY'` | 计价币种：`CNY` / `HKD` / `USD` |
| `list_date` | `DATE` | `NULL` | 上市日期 |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | 是否在市（退市标 `FALSE` 软保留，保护历史外键） |
| `extra` | `JSONB` | `NOT NULL DEFAULT '{}'` | 异构扩展元数据（如 ETF 跟踪指数代码、港股每手股数、退市日期） |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 更新时间 |

- **唯一约束**：`UNIQUE (market, asset_type, symbol)`（必须包含 `asset_type`，避免上证指数 `000001` 与平安银行 `000001` 冲突）。
- **索引**：`(asset_type, is_active)`、`symbol`、`pinyin`。

---

### 2. `market.daily_quotes` —— 日线行情与日度估值（合表）

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `asset_id` | `VARCHAR(32)` | `PK, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE CASCADE`） |
| `trade_date` | `DATE` | `PK` | 交易日 |
| `open` | `NUMERIC(20, 4)` | `NULL` | 开盘价（未复权，原始币种） |
| `high` | `NUMERIC(20, 4)` | `NULL` | 最高价（未复权） |
| `low` | `NUMERIC(20, 4)` | `NULL` | 最低价（未复权） |
| `close` | `NUMERIC(20, 4)` | `NOT NULL` | 收盘价（未复权） |
| `prev_close` | `NUMERIC(20, 4)` | `NULL` | 除权安全前收价（源缺失时按 `prev.close * prev.adj_factor / curr.adj_factor` 自动推导落库） |
| `change_pct` | `NUMERIC(10, 6)` | `NULL` | 日涨跌幅（小数比例：`0.0325` = `+3.25%`；源缺失时基于除权安全 `prev_close` 自动推导，读取层同步兜底） |
| `volume` | `NUMERIC(24, 4)` | `NULL` | 成交量（基准单位：股 / 份） |
| `amount` | `NUMERIC(24, 4)` | `NULL` | 成交额（基准币种单位：元 / 美元等） |
| `turnover_rate` | `NUMERIC(10, 6)` | `NULL` | 换手率（小数比例） |
| `adj_factor` | `NUMERIC(20, 8)` | `NOT NULL DEFAULT 1` | 复权因子（8 位小数防长期连乘漂移） |
| `pe_ttm` | `NUMERIC(16, 4)` | `NULL` | 滚动市盈率（ETF/部分指数可空） |
| `pb` | `NUMERIC(16, 4)` | `NULL` | 市净率 |
| `ps_ttm` | `NUMERIC(16, 4)` | `NULL` | 滚动市销率 |
| `dividend_yield` | `NUMERIC(10, 6)` | `NULL` | 股息率（小数比例） |
| `total_market_cap` | `NUMERIC(24, 4)` | `NULL` | 总市值（基准币种单位） |
| `circulating_market_cap` | `NUMERIC(24, 4)` | `NULL` | 流通市值（基准币种单位） |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 最后写入时间 |

- **合并策略**：行情与估值若由不同上游接口分批拉取，按列执行 `UPSERT`，互不覆盖已有列；对无行情基础行时自动跳过空行情标的估值请求（防无效重爬）。
- **存量涨跌幅回填约定**：无昨收/涨跌幅字段通道入库时自动结合窗口前一日收盘与 `adj_factor` 比值推导写入；历史遗留 `NULL` 行统一通过 `backfill_missing_daily_quote_changes()` 批量补齐。
- **索引**：复合主键 `(asset_id, trade_date)`、`IDX (asset_id, trade_date DESC)`（查最新交易日）、`IDX (trade_date)`（横截面批量查自选列表）。

---

### 3. `market.sync_states` —— 同步水位与退避状态

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `target_key` | `VARCHAR(64)` | `PK` | 同步目标：标的维度用 `asset_id`；全市场维度用 `MARKET:CN` 等 |
| `data_type` | `VARCHAR(32)` | `PK` | `ASSET_LIST` / `DAILY_QUOTE` / `VALUATION` |
| `provider` | `VARCHAR(32)` | `NOT NULL` | 数据源标识（如 `akshare`） |
| `watermark_date` | `DATE` | `NULL` | 已完整入库的最新数据日期（支撑 Lazy Fetch 与开机补拉判定） |
| `status` | `VARCHAR(16)` | `NOT NULL` | `IDLE` / `RUNNING` / `SUCCESS` / `FAILED` |
| `retry_count` | `INTEGER` | `NOT NULL DEFAULT 0` | 连续失败次数（用于指数退避与限流熔断） |
| `last_attempt_at` | `TIMESTAMPTZ` | `NULL` | 最近尝试时间 |
| `last_success_at` | `TIMESTAMPTZ` | `NULL` | 最近成功时间 |
| `error_message` | `TEXT` | `NULL` | 最近一次失败摘要 |

---

### 4. `market.asset_constituents` —— ETF / 指数成分股权重与穿透快照

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `BIGSERIAL` | `PK` | 成分记录自增主键 |
| `asset_id` | `VARCHAR(32)` | `NOT NULL, FK -> market.assets(asset_id)` | 母标的代码（如 `510300.SSE`、`000300.SSE`，`ON DELETE CASCADE`） |
| `constituent_asset_id` | `VARCHAR(32)` | `NULL` | 自动匹配的本地 `market.assets.asset_id`，供前端点击直达个股详情 |
| `constituent_symbol` | `VARCHAR(32)` | `NOT NULL` | 成分证券原始代码 |
| `constituent_name` | `VARCHAR(128)` | `NOT NULL` | 成分证券简称 |
| `weight` | `NUMERIC(10, 6)` | `NULL` | 权重占比（小数比例：`0.042700` = `4.27%`） |
| `shares` | `NUMERIC(24, 4)` | `NULL` | 单申赎单位股数（PCF）或持股数（季报） |
| `industry_name` | `VARCHAR(64)` | `NULL` | 成分股所属行业（源自指数披露或本地 `market.assets`） |
| `source_type` | `VARCHAR(24)` | `NOT NULL, CHECK` | 数据来源：`ETF_PCF` / `ETF_QUARTERLY` / `INDEX_WEIGHT` |
| `as_of_date` | `DATE` | `NOT NULL` | 持仓清单/权重截止日期 |
| `extra` | `JSONB` | `NOT NULL DEFAULT '{}'` | 扩展字段（如 `source_label`、`exchange`） |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 最后同步写入时间 |

- **唯一约束与索引**：`UNIQUE (asset_id, as_of_date, source_type, constituent_symbol)`（`uq_asset_constituents_key`）；`IDX (asset_id, source_type, as_of_date DESC)`（`ix_asset_constituents_lookup`）。
- **缓存有效期约定**：`ETF_PCF` 按当日（亚洲/上海时区自然日）有效；`ETF_QUARTERLY` 与 `INDEX_WEIGHT` 7 日内有效，支持接口 `refresh=true` 强制穿透。

---

## 三、 `workspace` Schema 表结构（个人主观观测）

> **多用户预留**：`workspace` 下所有表强制携带 `user_id VARCHAR(64) NOT NULL DEFAULT 'default'`。

### 1. `workspace.watchlists` —— 自选分组

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `BIGSERIAL` | `PK` | 分组 ID |
| `user_id` | `VARCHAR(64)` | `NOT NULL DEFAULT 'default'` | 多用户预留字段 |
| `name` | `VARCHAR(64)` | `NOT NULL` | 分组名（如“核心观察”、“红利低波”） |
| `description` | `VARCHAR(255)` | `NULL` | 分组说明 |
| `is_default` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | 是否默认分组（快捷加自选默认落脚点） |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | 分组排序权重 |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 更新时间 |

- **唯一约束与索引**：`UNIQUE (user_id, name)`；部分唯一索引 `UNIQUE (user_id) WHERE is_default = TRUE`（确保单用户仅 1 个默认分组）。

---

### 2. `workspace.watchlist_items` —— 纯分组归属与排序

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `watchlist_id` | `BIGINT` | `PK, FK -> workspace.watchlists(id)` | 所属分组（`ON DELETE CASCADE`） |
| `asset_id` | `VARCHAR(32)` | `PK, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE RESTRICT`） |
| `user_id` | `VARCHAR(64)` | `NOT NULL DEFAULT 'default'` | 多用户预留字段（与所属分组一致） |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | 组内自定义排序权重 |
| `added_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 加入该分组时间 |

- **索引**：`IDX (user_id, asset_id)`（反查标的所属全部分组）、`IDX (watchlist_id, sort_order)`（组内按序读取）。

---

### 3. `workspace.user_asset_meta` —— 用户级标的观测元数据

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `user_id` | `VARCHAR(64)` | `PK DEFAULT 'default'` | 多用户预留字段 |
| `asset_id` | `VARCHAR(32)` | `PK, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE RESTRICT`） |
| `tags` | `JSONB` | `NOT NULL DEFAULT '[]'` | 自定义彩色标签数组（`[{"label":"高股息","color":"#10b981"}]`） |
| `note` | `TEXT` | `NULL` | 简短关注备忘 |
| `target_buy_price` | `NUMERIC(20, 4)` | `NULL, CHECK (> 0)` | 目标买入/关注参考价（标的原始币种） |
| `target_sell_price` | `NUMERIC(20, 4)` | `NULL, CHECK (> 0)` | 目标止盈/警戒参考价（标的原始币种） |
| `alert_rules` | `JSONB` | `NOT NULL DEFAULT '[]'` | 扩展提醒规则数组 |
| `price_levels` | `JSONB` | `NOT NULL DEFAULT '[]'` | 自定义水平支撑/压力参考线数组（`[{"id":"lvl_1","price":"1480.5000","label":"年线支撑","kind":"SUPPORT","color":"#10b981"}]`，单标最多 20 条，严格 `price > 0`） |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 更新时间 |

- **索引**：`GIN (tags jsonb_path_ops)`（按标签 `label` 过滤自选池）。
- **设计说明**：同一标的被加入多个分组时共享本表单一事实源；移出分组后仍保留观测元数据，供标的研究页、持仓页与驾驶舱复用。`tags` 元素固定包含 `label`（短标签名）与 `color`（十六进制色值 `#rrggbb`）。

#### `alert_rules` JSONB 结构契约

每条规则元素字段：`id`（字符串标识）、`metric`（支持原始字段如 `close` / `pe_ttm` / `pb` / `dividend_yield` / `change_pct`，以及所有 `alertable = true` 的派生指标 ID 如 `pe_ttm_pct_5y` / `pe_ttm_pct_10y`）、`op`（比较符：`<=` / `>=` / `<` / `>`）、`value`（**字符串定点小数**，禁止 JSON number 浮点误差）、`enabled`（布尔）、`label`（可读触发标签）。

```json
[
  { "id": "r1", "metric": "pe_ttm", "op": "<=", "value": "15.0000", "enabled": true, "label": "低估区间" },
  { "id": "r2", "metric": "close", "op": "<=", "value": "1300.0000", "enabled": true, "label": "触发击球区" },
  { "id": "r3", "metric": "pe_ttm_pct_5y", "op": "<=", "value": "0.2000", "enabled": true, "label": "5年低估分位" }
]
```

---

### 4. `workspace.trade_records` —— 个人买卖操作记录

| 字段名 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `BIGSERIAL` | `PK` | 交易记录主键 |
| `user_id` | `VARCHAR(64)` | `NOT NULL DEFAULT 'default'` | 多用户预留字段 |
| `asset_id` | `VARCHAR(32)` | `NOT NULL, FK -> market.assets(asset_id)` | 标的 ID（`ON DELETE RESTRICT`） |
| `side` | `VARCHAR(8)` | `NOT NULL, CHECK (side IN ('BUY','SELL'))` | 交易方向：`BUY`（买入）/ `SELL`（卖出） |
| `trade_date` | `DATE` | `NOT NULL` | 成交交易日（`YYYY-MM-DD`） |
| `price` | `NUMERIC(20, 4)` | `NOT NULL, CHECK (> 0)` | 成交价格（**原始未复权成交价**，标的原始币种） |
| `quantity` | `NUMERIC(20, 4)` | `NULL, CHECK (> 0)` | 成交数量（股 / 份，选填；留空表示仅记录买卖点标记） |
| `fee` | `NUMERIC(16, 4)` | `NULL, CHECK (>= 0)` | 交易佣金/印花税等费用（选填，原始币种） |
| `note` | `VARCHAR(500)` | `NULL` | 交易逻辑或复盘备注 |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 创建时间 |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | 更新时间 |

- **索引**：`IDX (user_id, asset_id, trade_date DESC, id DESC)`（按标的时间倒序读取操作流水）。
- **设计说明**：
  - 同一标的在全站跨分组共享同一份买卖记录（从自选分组移出标的时保留历史买卖记录）。
  - `price` 统一录入并存储**当日真实未复权成交价**；在日 K / 周 K / 月 K 上分别按交易日 / ISO 周 / 自然月归桶聚合，同柱同向多笔交易聚合为 `B×N` / `S×N`；在前/后复权口径下徽章仍锚定对应周期柱高低点上下方并在浮卡明细中展示原始成交价。
  - **写入校验约束**：禁止写入未来交易日；若当日未复权日线（`market.daily_quotes`）存在，执行分层价格校验——偏离当日 `[low, high]` 时需经用户二次确认（软校验）方可通过，偏离 `< low × 0.5` 或 `> high × 2.0` 的极端异常值直接硬拦截；无行情日降级为 `price > 0`。

---

## 四、 全局数值、周期派生与完整性约束

### 1. 数值与精度口径

| 类别 | 数据库类型 | 存储口径 |
|---|---|---|
| 价格、目标价 | `NUMERIC(20, 4)` | 原始币种基准单位（元 / 港元 / 美元），禁止 `FLOAT` |
| 成交量、成交额、市值 | `NUMERIC(24, 4)` | 基准单位（股 / 份；元 / 港元 / 美元），“万 / 亿”仅前端展示换算 |
| 估值倍数（PE / PB / PS） | `NUMERIC(16, 4)` | 原始倍数数值 |
| 比率类（涨跌幅、换手率、股息率） | `NUMERIC(10, 6)` | 统一存小数比例（`0.0325` = `3.25%`） |
| 复权因子（`adj_factor`） | `NUMERIC(20, 8)` | 8 位小数精度，防长周期连乘漂移 |

### 2. 多周期与指标派生契约

| 衍生形态 | 是否建表 | 计算与缓存策略 |
|---|---|---|
| **周 K / 月 K / 季 K / 年 K** | 否 | 由 `market.daily_quotes` **先完成复权计算，再按自然周期聚合**（禁先聚合未复权 OHLC 再乘期末复权因子） |
| **MA / EMA / MACD / BOLL 等均线指标** | 否 | 由日线（或聚合周期）收盘价动态滚动计算 |
| **当日分时 / 5 日分时** | 否（V1） | 走后端按需拉取 + 内存 TTL 缓存（交易时段动态 TTL：盘中 60 秒、午休至 `12:55`、早盘前至 `09:15`、盘后/周末 6 小时） |

### 3. 枚举与外键删除策略

- **枚举实现**：全库统一使用 `VARCHAR + CHECK` 约束，禁用 PostgreSQL 原生 `CREATE TYPE ... ENUM`，降低后续扩展市场或资产大类的迁移成本。
- **外键约束行为**：
  - 删除自选分组（`workspace.watchlists`）→ `ON DELETE CASCADE` 级联清理 `workspace.watchlist_items`（保留 `workspace.user_asset_meta` 与 `workspace.trade_records`）。
  - 删除标的主数据（`market.assets`）→ 级联删除 `market.daily_quotes`（`ON DELETE CASCADE`）；若被 `watchlist_items`、`user_asset_meta` 或 `trade_records` 引用则 `ON DELETE RESTRICT` 阻断，退市统一通过 `is_active = FALSE` 软标记。
