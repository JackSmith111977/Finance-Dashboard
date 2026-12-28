# 自选观测 — API 接口契约（API Contract）

> **更新日期**：2026-12-28 ｜ **状态**：已落地
> **所属模块**：[自选观测总览](README.md) ｜ **关联规范**：[data-model.md](data-model.md)、[calculations.md](calculations.md)、[data-sync.md](data-sync.md)

---

## 一、 全局 REST 契约与公共结构

### 1. 基础规范
- **路径与命名**：统一前缀 `/api/v1`，全链路请求/响应 JSON 字段严格使用 `snake_case`；经 FastAPI OpenAPI 自动同步前端 TS 类型（`openapi-typescript`）。
- **无外层包装壳**：直接返回强类型 Pydantic 资源模型（不包 `{ code, msg, data }`），配合标准 HTTP 状态码（`200 / 201 / 202 / 204 / 400 / 404 / 409 / 422`）。
- **链路追踪头**：所有响应均携带 `X-Trace-Id` 响应头，与 [engineering-rules.md](../../engineering-rules.md) 第五章后端 `.jsonl` 日志全链路串联。
- **序列化口径**：
  - `Decimal`（价格、市值、目标价、比率）统一序列化为**定点小数字符串**（如 `"1532.8800"`、`"0.0325"`），杜绝 JSON 浮点精度丢失。
  - 日期使用 `YYYY-MM-DD`，时间戳使用 ISO-8601 UTC 字符串；路径参数 `asset_id`（如 `600519.SSE`、`000001.SSE`、`515220.SSE`）支持原样或 URL 编码传入。

### 2. 统一错误响应（`ErrorResponse`，4xx / 5xx）

`trace_id` 与响应头 `X-Trace-Id` 保持一致，供前端错误卡片直接展示并反查后端 `.jsonl` 日志：

```json
{
  "error_code": "WATCHLIST_NAME_CONFLICT",
  "message": "分组名已存在",
  "trace_id": "req_9f2a4c8d1e7b",
  "detail": { "name": "核心观察" }
}
```

| 典型 `error_code` | HTTP 状态 | 触发场景 |
|---|---|---|
| `ASSET_NOT_FOUND` | `404` | 查询或操作的 `asset_id` 不存在 |
| `WATCHLIST_NOT_FOUND` | `404` | 自选分组 ID 不存在或无权限 |
| `WATCHLIST_NAME_CONFLICT` | `409` | 同用户下新建/重命名自选分组重名 |
| `DEFAULT_WATCHLIST_PROTECTED` | `400` | 尝试直接删除默认自选分组 |
| `INVALID_FILTER_OP` | `422` | 筛选/排序操作符或定点数值字符串非法 |
| `BREAKER_DOMAIN_NOT_FOUND` | `404` | 重置熔断器时传入未注册的上游域名桶名 |
| `TRADE_RECORD_NOT_FOUND` | `404` | 查询、编辑或删除的买卖记录 `trade_id` 不存在 |
| `TRADE_DATE_IN_FUTURE` | `422` | 买卖交易日期晚于当前交易日 |
| `PRICE_EXTREME_OUTLIER` | `422` | 成交价偏离当日未复权 `[low×0.5, high×2.0]` 极端阈值，禁止写入 |
| `PRICE_OUT_OF_DAILY_RANGE` | `422` | 成交价超出当日未复权 `[low, high]` 且未传 `confirm_out_of_range=true`（`detail` 返回当日 `low / high`） |

### 3. 统一数据新鲜度块（`FreshnessMeta`）

所有行情、分时、标的详情与自选查询响应均携带 `freshness` 对象，驱动前端状态角标与异步轮询：

| 字段 | 类型 | 枚举 / 说明 |
|---|---|---|
| `source_mode` | `str` | `EOD`（正式落库收盘）/ `INTRADAY_CACHE`（盘中 25s 内存快照）/ `STALE_FALLBACK`（全通道降级旧值） |
| `as_of` | `date \| null` | 数据对应的最新交易日（冷启动零数据时可空） |
| `as_of_time` | `datetime \| null` | 快照或分时最后采样时间（盘中角标展示用） |
| `is_stale` | `bool` | 是否因上游失败/熔断触发了旧数据降级 |
| `sync_status` | `str` | `READY`（就绪）/ `SYNCING`（后台按需同步中）/ `DEFERRED`（全通道熔断延迟队列） |
| `retry_after_sec` | `int \| null` | `SYNCING` 或 `DEFERRED` 时建议前端下一次轮询/重试秒数；前端按 `max(1.5s, retry_after_sec × 1000)` 轮询，收敛至 `READY` 即停 |

```json
"freshness": {
  "source_mode": "EOD",
  "as_of": "2026-12-08",
  "as_of_time": null,
  "is_stale": false,
  "sync_status": "READY",
  "retry_after_sec": null
}
```

---

## 二、 端点契约明细（6 组、31 个端点）

### 1. 标的搜索与详情（`assets`）

| 方法与路径 | 用途 | 核心参数与响应契约 |
|---|---|---|
| `GET /api/v1/assets/search` | 全局搜索框 / 全市场虚拟列表无限分页 | Query：`q`（可选，默认 `""`；为空时返回自选优先的全市场清单）、`asset_types`（逗号分隔，可选 `STOCK,ETF,INDEX`）、`include_inactive`（默认 `false`）、`limit`（默认 `20`，上限 `100`）、`offset`（默认 `0`）。仅查本地 `market.assets` 匹配 `symbol / name / pinyin`（确定性排序）；返回 `{ items: AssetSummary[], total, has_more }`，含是否已在默认/任意自选标记。 |
| `GET /api/v1/assets/{asset_id}` | 标的详情页首屏聚合 | Query：`include_intraday`（默认 `true`）、`valuation_window`（`3Y\|5Y\|10Y\|ALL`，默认 `5Y`）。库内零日线时触发 Lazy Fetch（**短等 `4.5s`**，超时返回基础元数据 + `freshness.sync_status = "SYNCING"` + `retry_after_sec = 5`，处于 L2 冷却期返回 `DEFERRED` + 剩余冷却秒数）；已有日线时并行短等批量实时快照 `2.0s`（未命中再短等分时 `2.5s`）合成盘中虚拟当日行。响应含 `{ asset, latest_quote, realtime_snapshot?, etf_profile?, watchlist_ids, meta, metrics, triggered_alerts, freshness }`；其中 `latest_quote`（`DailyQuoteDTO`）完整透出 `open / high / low / close` 及 `prev_close / change_pct` 等盘面字段；`realtime_snapshot`（`RealtimeSnapshotDTO`）透出五档买卖盘口 `bids/asks`、委比/委差、外盘/内盘、量比、振幅、涨/跌停价、流通市值（指数自动置空五档与涨跌停），**对 `ETF` 额外透出 `iopv`、`premium_rate`（小数比例）、`fund_shares` 与 `fund_scale`**；`etf_profile`（`EtfProfileDTO`）透出官方单位净值、累计净值、净值日增长率与申购/赎回状态。 |
| `GET /api/v1/assets/{asset_id}/peers` | 同行业龙头/同行推荐 | Query：`limit`（`1..20`，默认 `6`）。纯本地查询同 `industry_name` 活跃标的并按最新总市值降序返回 `{ asset_id, industry_name, items: AssetSummary[] }`。 |
| `GET /api/v1/assets/{asset_id}/constituents` | ETF 与指数成分股穿透分析 | Query：`limit`（`1..200`，默认 `100`）、`refresh`（默认 `false`，强制跳过缓存重拉）。支持 `ETF`（`ETF_PCF` 当日清单优先，失败降级 `ETF_QUARTERLY` 季报重仓）与 `INDEX`（`399`/深市优先国证、其余优先中证双向回退），落库 `market.asset_constituents` 并自动匹配本地 `constituent_asset_id` 供点击下钻、并发拉取腾讯批量实时快照补齐 `latest_price` / `change_pct` / 当日拉动贡献 `contribution_pct`（`weight × change_pct`）。返回 `{ asset_id, asset_type, source_type, source_label, as_of_date, total_count, top_10_weight, items, industry_allocation }`；非 `ETF/INDEX` 标的平滑返回空列表。 |

---

### 2. 大盘概览、K 线与分时（`market`）

#### `GET /api/v1/market/overview`
- **Query 参数**：`asset_ids?`（逗号分隔的指数 ID，默认上证 `000001.SSE`、深成 `399001.SZSE`、创业板 `399006.SZSE`、沪深300 `000300.SSE`、中证500 `000905.SSE`，最多 5 个）。
- **响应结构**：`{ total_amount, prev_total_amount?, amount_delta?, amount_delta_pct?, breadth: { up_count, flat_count, down_count, limit_up_count, limit_down_count, activity_pct? }, indices: [{ asset, quote, sparkline }], freshness }`；实时模式下 `breadth` 与 `total_amount` 优先取 `CN_MARKET:OVERVIEW_SNAPSHOT` 全市场快照（并发短等 `4.5s`，超时返 `SYNCING` + `retry_after_sec = 2`，不回退局部自选股计数）；`total_amount` 优先取腾讯批量实时快照的沪深当日成交额，`prev_total_amount` 优先取本地 `000001.SSE + 399001.SZSE` 上一共同交易日 `amount` 之和（用于计算昨日放缩量差额 `amount_delta` 与百分比 `amount_delta_pct`）。各指数 `quote` 优先取批量实时快照 `SPOT:{asset_id}`（短等 `2.5s`）合成虚拟当日行，自动推导缺失 `prev_close`/`change_pct`；`sparkline` 为当日分时采样收盘价字符串序列。

#### `GET /api/v1/market/assets/{asset_id}/kline`
- **Query 参数**：
  - `period`：`1D`（默认）/ `1W` / `1M`
  - `adjust`：`qfq`（默认前复权）/ `hfq`（后复权）/ `none`（不复权）
  - `start_date` / `end_date`：可选 `YYYY-MM-DD`；默认取全库最新交易日锚点计算 `qfq` 并**先复权再聚合**
  - `include_valuation`：`bool`（默认 `false`；仅 `1D` 时附带日度 `pe_ttm`、`pb`、`ps_ttm`、`total_market_cap`）
  - `include_intraday`：`bool`（默认 `true`；盘中自动将内存虚拟当日行拼为末根未完结柱，与 `get_asset_detail` 一致优先预热批量实时快照 `SPOT:{asset_id}`（短等 `2.0s`），仅在未命中时回退分时缓存（短等 `2.5s`））
- **响应结构**：`{ asset_id, period, adjust, bars: KlineBar[], freshness }`；每根 `KlineBar` 含 `{ trade_date, open, high, low, close, prev_close, change_pct, volume, amount, turnover_rate, pe_ttm?, pb?, ps_ttm?, total_market_cap? }`。

#### `GET /api/v1/market/assets/{asset_id}/intraday`
- **Query 参数**：
  - `range`：`1D`（默认当日分时）/ `5D`（5 日分时，仅当 `period=1` 时有效）
  - `period`：`1`（默认）/ `5` / `15` / `30` / `60`（分钟周期）
- **响应结构**：`{ asset_id, range, period, prev_close, bars: IntradayBar[], freshness }`；每根 `IntradayBar` 含 `{ bar_time, open, high, low, close, volume, amount, avg_price }`。其中 `avg_price` 为 `period=1` 时按交易日独立重置累计 `amount / volume` 推导的 VWAP 均价黄线（指数置 `null`；`period>1` 聚合桶置 `null`）；`range=1D & period=1` 严格过滤仅返回最新交易日点位并对齐当日昨收 `prev_close`，`range=5D` 返回最近 5 个交易日序列，`period>1` 保留多日序列供分钟 K 线聚合。分时缓存未命中时同步拉取，失败返回空序列 + `sync_status: "DEFERRED"` + `retry_after_sec = 60`。

#### `GET /api/v1/market/heatmap/industries`
- **用途**：获取全市场一级行业板块热力图汇总（优先同花顺 `stock_board_industry_summary_ths`，失败回退东财 `stock_board_industry_name_em`；盘中 25s / 盘后 6h 内存分级缓存）。
- **响应结构**：`{ items: [{ board_name, change_pct, amount, up_count, down_count, lead_stock_name, lead_change_pct }], total, freshness }`。

#### `GET /api/v1/market/heatmap/industries/{board_name}`
- **用途**：按行业名称下钻获取板块内成分股实时热力图数据（内存分级缓存）。
- **响应结构**：`{ board_name, items: [{ asset_id, symbol, name, close, change_pct, amount, total_market_cap, turnover_rate }], total, freshness }`。

#### `GET /api/v1/market/boards/{board_name}/kline`
- **Query 参数**：`period`（`1D` | `1W` | `1M`，默认 `1D`）。
- **用途**：获取指定行业板块历史日/周/月 K 线序列供跨品种对比叠加（东财为主 + 同花顺 `1D` 回退，支持申万/东财行业别名匹配与分级内存缓存）。
- **响应结构**：复用 `AssetKlineResponse`（`asset_id = "BOARD:{board_name}"`）。

#### `GET /api/v1/market/boards/{board_name}/intraday`
- **Query 参数**：`range`（`1D` | `5D`，默认 `1D`）。
- **用途**：获取指定行业板块 `1D`（最新 1 日）/ `5D`（最近 5 日）分钟分时序列，结合板块日 K 推导 `prev_close` 归一化基线供分时原图对比叠加。
- **响应结构**：复用 `AssetIntradayResponse`（`asset_id = "BOARD:{board_name}"`）。

---

### 3. 自选分组与观测元信息 CRUD（`watchlist`）

| 方法与路径 | 请求载荷 / 参数 | 响应与约束 |
|---|---|---|
| `GET /api/v1/watchlists` | 无 | 返回 `{ items: WatchlistGroup[] }`，按 `sort_order ASC` 排列，含 `id, name, description, is_default, sort_order, item_count, created_at, updated_at`。 |
| `POST /api/v1/watchlists` | `{ name, description? }` | `201 Created` 返回新建分组对象；同用户重名返回 `409 WATCHLIST_NAME_CONFLICT`。 |
| `PATCH /api/v1/watchlists/{watchlist_id}` | `{ name?, description?, is_default? }` | `200 OK`；若 `is_default = true`，事务内自动取消原默认分组标记。 |
| `DELETE /api/v1/watchlists/{watchlist_id}` | 无 | `204 No Content`；级联删除 `watchlist_items`，保留 `user_asset_meta`。尝试删除默认分组返 `400 DEFAULT_WATCHLIST_PROTECTED`。 |
| `PUT /api/v1/watchlists/reorder` | `{ ordered_ids: int[] }` | `200 OK` 批量重写分组 `sort_order`。 |
| `POST /api/v1/watchlists/{watchlist_id}/items` | `{ asset_ids: string[] }` | `200 OK` 返回 `{ added_count, skipped_count }`（幂等去重）；新加入标的后台异步触发行情/估值补齐。 |
| `DELETE /api/v1/watchlists/{watchlist_id}/items/{asset_id}` | 无 | `204 No Content` 仅解除分组关联，保留 `user_asset_meta`。 |
| `PUT /api/v1/watchlists/{watchlist_id}/items/reorder` | `{ ordered_asset_ids: string[] }` | `200 OK` 批量重写组内 `sort_order`。 |
| `PATCH /api/v1/assets/{asset_id}/meta` | `{ tags?, note?, target_buy_price?, target_sell_price?, alert_rules?, price_levels? }` | `200 OK` 对 `workspace.user_asset_meta` 执行局部 `UPSERT`（未加入自选也可写）；`tags` 为 `[{ label, color }]` 对象数组；`price_levels` 为自定义水平支撑/压力参考线数组（最多 20 条，强制 `price > 0`）；显式传 `null` 清空对应字段；校验目标价必须 `> 0`。 |

---

### 4. 可插拔指标目录与动态聚合查询（`metrics` + `watchlist`）

#### `GET /api/v1/metrics/catalog`
- 返回当前 `MetricRegistry` 注册的全部指标元数据目录 `{ items: MetricCatalogItem[] }`，驱动前端表格可选列、选股器条件与提醒规则表单动态渲染。
- 单条结构：`{ id, name, category, value_type, params, applicable_types, alertable, default_visible, version }`。

#### `POST /api/v1/watchlist/query`（统一自选列表 + 条件选股聚合查询）
- **设计约定**：常规分组浏览、标签筛选、多条件选股与提醒命中筛选统一走此接口；筛选与排序均严格使用后端 `Decimal` 算子执行。
- **Request Body**：
  ```json
  {
    "watchlist_id": 1,
    "asset_types": ["STOCK", "ETF"],
    "tags": ["高股息"],
    "only_triggered_alerts": false,
    "metrics": ["ret_5d", "ret_20d", "ret_ytd", "pe_ttm_pct_5y", "buy_gap_pct"],
    "filters": [
      { "metric": "pe_ttm_pct_5y", "op": "<=", "value": "0.2000" }
    ],
    "sort_by": "buy_gap_pct",
    "sort_order": "asc",
    "include_intraday": true
  }
  ```
  - `watchlist_id` 传 `null` 时查询该用户全部分组并集（去重）；`tags` 传入标签文字数组（按 `meta.tags[].label` 精确匹配任意命中）。
  - `sort_by` 支持 `sort_order`（默认组内手工排序）、基础行情列（如 `close`、`change_pct`、`pe_ttm`）或任意指标 ID；排序时 **`NULL` 值统一置底**。
  - `filters` 中引用无效/已下线指标时按未命中或 `422 INVALID_FILTER_OP` 校验处理（用户历史保存的 `alert_rules` 若遇下线指标则在结果中平滑标记 `status: "UNKNOWN_METRIC"`）。
- **Response Body**：`{ items: WatchlistRow[], total, freshness }`，单条 `WatchlistRow`：
  - `asset`：`{ asset_id, market, exchange, symbol, name, asset_type, industry_name, currency, is_active }`
  - `quote`：`{ trade_date, open, high, low, close, prev_close, change_pct, volume, amount, turnover_rate, pe_ttm, pb, ps_ttm, dividend_yield, total_market_cap }`
  - `meta`：`{ tags: [{ label, color }], note, target_buy_price, target_sell_price, alert_rules }`
  - `sparkline?`：当日分时走势缩略序列（`DecimalStr[]`，`include_intraday=true` 时返回；分时后台预热未完成时为 `null`，就绪后为数组）
  - `metrics`：`dict[metric_id, { value: DecimalStr | null, zone?: "UNDERVALUED" | "FAIR" | "OVERVALUED" | "HIGH_YIELD" | "LOW_YIELD" | null }]`
  - `triggered_alerts`：`[{ source: "TARGET_BUY" | "TARGET_SELL" | "RULE", rule_id?, metric, label, threshold, actual, status: "TRIGGERED" | "UNKNOWN_METRIC" }]`
  - `freshness.sync_status`：仅在分时缓存待预热、日线处于活跃 `RUNNING` 或触发新日线补齐时返回 `SYNCING`；当滞后日线处于近期 `SUCCESS` 5 分钟重检冷却或 L2 失败退避窗口时直接返回 `READY`，避免因 ETF 盘后日线延迟或个股停牌导致前端陷入无限轮询。

---

### 5. 手动同步、熔断运维与日志检索（`sync`）

| 方法与路径 | 用途 | 请求与响应契约 |
|---|---|---|
| `POST /api/v1/sync/trigger` | 手动触发异步同步与按需全量校准 | Body：`{ scope: "ASSET\|WATCHLIST\|WATCHED_POOL\|ASSET_LIST", target_id?, force?: false, full_refresh?: false }`。返回 `202 Accepted` `{ job_id, queued_count, skipped_cooldown_count }`；`force=true` 跳过标的级 `sync_states` 退避（仍受域名级硬熔断约束）；`full_refresh=true` 仅用于 `ASSET` / `WATCHED_POOL` 作用域，触发全历史原地 `UPSERT` 校准复权因子、次日涨跌幅与 TTM 股息率（不删库、不覆盖估值列、自动清空 K 线缓存）。 |
| `GET /api/v1/sync/status` | 查询同步水位、任务与熔断状态 | 返回 `{ market_latest_trade_date, breakers, recent_failures, running_jobs, recent_completed, scheduled_jobs }`：`breakers` 含 **10 域名桶**（`sina`/`tx`/`cls`/`em_f10`/`em_datacenter`/`cninfo`/`csindex`/`legulegu`/`ths`/`em_push2`）状态与冷却秒数；`running_jobs` 含 `{ target_key, asset_name, data_type, provider, status(RUNNING\|IDLE), elapsed_sec }`；`recent_failures` 含 `{ asset_name, cooldown_remaining_sec, retry_count, error_message }`；另附 `recent_completed`（近期完成水位）与 APScheduler `scheduled_jobs` 下次触发时间。 |
| `GET /api/v1/sync/logs` | 检索已脱敏结构化运维日志 | Query：`stream`（`app\|error`，默认 `app`）、`level`（`ALL\|INFO\|WARNING\|ERROR`）、`category`（`ALL\|sync\|provider\|breaker\|http\|scheduler`）、`exclude_routine_http`（默认 `true`，屏蔽常规探活与短耗时请求噪声）、`q`（匹配 `event/msg/trace_id/fields`）、`limit`（`1..300`，默认 `100`）。倒序返回 `{ stream, items: LogEntryDTO[], total_scanned, truncated }`。 |
| `POST /api/v1/sync/breakers/{domain}/reset` | 手动重置指定域名熔断器 | 立即将指定域名桶恢复为 `CLOSED` 并清空连续失败计数，供 `/data-ops` 运维使用；未知域名返 `404 BREAKER_DOMAIN_NOT_FOUND`。 |

---

### 6. 个人买卖记录 CRUD（`trades`）

> 对应数据库表 `workspace.trade_records`，跨自选分组共享，价格统一按原始未复权成交价定点字符串存储与返回。

| 方法与路径 | 请求载荷 / 参数 | 响应与约束 |
|---|---|---|
| `GET /api/v1/assets/{asset_id}/trades` | Query：`start_date?`、`end_date?`、`side?`（`BUY\|SELL`） | 返回 `{ items: TradeRecord[], summary: { buy_count, sell_count, last_trade_date } }`，按 `trade_date DESC, id DESC` 排列；单条含 `{ id, asset_id, side, trade_date, price, quantity, fee, note, created_at }`。 |
| `POST /api/v1/assets/{asset_id}/trades` | `{ side, trade_date, price, quantity?, fee?, note?, confirm_out_of_range? }` | `201 Created` 返回新建 `TradeRecord`；校验 `trade_date <= 今日`、`price > 0`、`quantity > 0`（若传）、`fee >= 0`（若传）、`asset_id` 存在；若当日未复权日线存在，偏离 `< low×0.5` 或 `> high×2.0` 返 `422 PRICE_EXTREME_OUTLIER`，超出 `[low, high]` 且未确认返 `422 PRICE_OUT_OF_DAILY_RANGE`。 |
| `PATCH /api/v1/trades/{trade_id}` | `{ side?, trade_date?, price?, quantity?, fee?, note?, confirm_out_of_range? }` | `200 OK` 局部更新买卖记录并返回最新 `TradeRecord`（执行与 `POST` 相同日期及未复权价格区间校验）；传 `null` 可清空可选的 `quantity / fee / note`；不存在返 `404 TRADE_RECORD_NOT_FOUND`。 |
| `DELETE /api/v1/trades/{trade_id}` | 无 | `204 No Content` 删除指定买卖记录；不存在返 `404 TRADE_RECORD_NOT_FOUND`。 |
