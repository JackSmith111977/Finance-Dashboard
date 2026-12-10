# 自选观测 — 数据同步、分时与韧性控制规范（Data Sync）

> **更新日期**：2026-12-10 ｜ **状态**：已落地
> **所属模块**：[自选观测总览](README.md) ｜ **依赖**：[data-model.md](data-model.md)、[calculations.md](calculations.md)

![数据同步与韧性控制架构图](diagrams/watchlist-sync-resilience.png)

> 可编辑源文件：[watchlist-sync-resilience.drawio](diagrams/watchlist-sync-resilience.drawio)

---

## 一、 数据同步、通道映射与盘中分时策略

### 1. V1 覆盖范围与通道映射（基于 `akshare 1.20.76` 实测适配）

- **V1 市场覆盖**：聚焦 `CN_STOCK`（A 股个股）+ `CN_ETF`（场内 ETF）+ `CN_INDEX`（核心指数），港美股后续沿同一 `DataProvider` 接口扩展。
- **版本接口适配**：针对 `akshare 1.20.44~1.20.76` 接口更名，已统一适配为 `stock_zh_a_hist_sina`、`stock_zh_a_hist_em`、`index_zh_hist_min_em`。
- **`market.assets` 轻重拆分**：全市场日刷仅同步轻量 `code + name`（本地前缀推导 `exchange`、`pypinyin` 生成 `pinyin`）；`industry_name`、`list_date`、`report_template` 等单标请求字段于加入自选或首次访问详情页时按需补全。

| 数据域 | 主通道（实测抗限流） | 备选通道 | 覆盖深度与强制归一化红线 |
|---|---|---|---|
| **A 股目录** | `stock_info_a_code_name` | — | 约 5,583 只（耗时 ~43s），仅启动冷启或每日 16:00 刷新 1 次；退市代码置 `is_active = FALSE` |
| **ETF / 指数目录** | `fund_etf_category_sina` / `index_zh_spot_sina` | `em_push2` *(受限)* | 单次 1.0~1.5s；整表缓存复用，禁止高频轮询 |
| **全市场涨平跌** | `stock_market_activity_legu`（`legulegu`） | — | 单次 ~1.4s 返回全 A 股上涨 / 平盘 / 下跌家数与统计日期；写入 `CN_MARKET:OVERVIEW_SNAPSHOT` 缓存 |
| **两市总成交额** | `stock_zh_a_hist_tx`（`sh000001` + `sz399001`，`tx`） | `index_zh_daily_em`（`em_push2`） | 近 15 日切片求和（规避东财 `push2` 并发断连限流）；完整概览快照沿用交易时段 TTL，局部降级仅缓存 60s |
| **个股日线 + 复权** | `stock_zh_a_hist_sina`（`""` + `"hfq-factor"`） | `stock_zh_a_hist_tx` / `stock_zh_a_hist_em` | 上市首日至今；剔除 `hfq-factor` 末尾 `1900-01-01` 哨兵后前向填充；**严禁存东财算术 `qfq`/`hfq`（防负价）** |
| **ETF 日线 + 复权** | `fund_etf_hist_sina` + `fund_etf_dividend_sina` | `fund_etf_hist_em` | 基金上市至今；依分红节点与除息前日收盘反推等比 `adj_factor` |
| **指数日线** | `index_zh_daily_sina` | `index_zh_daily_tx` | 2002 至今；新浪指数无 `amount` 列时以 `NULL` 落库，两市总成交额另由全市场快照独立供给 |
| **个股日度估值** | `stock_value_em`（`datacenter-web`） | — | **2018-01-02 至今逐日真数据**；本地无日线时不请求估值接口，不混百度双周点；`dividend_yield` 留待 Slice 2 统一派生 |
| **指数历史估值** | `stock_index_pe_lg` / `pb_lg` + `index_value_csindex` | — | 乐咕覆盖核心 12 宽基历史（2005 起月频）；中证含股息率但仅给近 20 日，需每日增量累积入库 |
| **A 股 / ETF / 指数 1m 分时** | `stock_zh_a_hist_min_sina(period="1")` | `stock_zh_a_hist_min_em` / `fund_etf_hist_min_em` / `index_zh_hist_min_em` | 实测对个股、ETF、指数全部有效，单次 ~1.4s 返回近 8~9 交易日（1,970 行），按当日累计 `amount / volume` 推导均价黄线 |

- **入库前 5 条归一化铁律**：① 全部价格、市值、成交额转 `Decimal`；② 比率型字段统一 `/ 100` 转为小数比例（如 `3.25` → `0.0325`）；③ 东财备源成交量单位为“手”，入库前强制 `× 100` 统一为“股 / 份”；④ 行情与估值分列执行幂等 `UPSERT`，互不覆盖已有列；⑤ 对 Sina 等不返回昨收/涨跌幅的通道，入库与读取层均按 `prev_close_eff = prev.close × prev.adj_factor / curr.adj_factor` 自动推导 `prev_close` 与 `change_pct`。

---

### 2. 同步触发、生命周期与除权自动修复

- **最新交易日轻量探测（替代 `trading_calendars`）**：每次盘后或开机补偿前，拉取 `index_zh_daily_sina("sh000001")` 近 5 日取最新 `trade_date` 作为 `market_latest_trade_date`（交易时段 TTL 15 分钟，盘后缓存至次日 `09:00`）。凡 `watermark_date >= market_latest_trade_date` 自动跳过。

| 触发路径 | 触发时机与节律 | 同步逻辑与前端等待策略 |
|---|---|---|
| **① 目录日刷** | 首次启动库空时异步初始化；每日 `16:00` | 更新全市场 `market.assets`，不扫单只个股行情 |
| **② 关注池定时 + 开机补拉** | `APScheduler` 每日 `16:05` 串行执行；服务启动 `+5s` 异步漏拉补偿 | 范围 = `watchlist_items` ∪ `user_asset_meta` ∪ `trade_records` ∪ 核心基准指数；首次拉全历史，日常拉 `[watermark_date - 3天, today]` |
| **③ 陌生标的与列表预热 Lazy Fetch** | 访问未入库详情页、自选滞后行、缺失分时缩略图或冷启动大盘概览时触发 | 全部按 `(target_key, data_type)` 走进程内 **Singleflight 单飞锁**：详情页与大盘全市场概览短等 `4.5s` 直出，超时及自选滞后日线/分时缩略图转后台异步完成并返回 `sync_status: "SYNCING"`（`retry_after_sec: 3~5`）由前端自动轮询；无日线标的不强查估值接口 |
| **④ 手动同步** | 用户点击刷新或 `/data-ops` 触发 | 支持单标 / 分组 / 全关注池后台运行；支持 `force = true` 跳过标的级退避 |

- **除权除息断层自动修复**：增量回看最近 3 天时，比对新浪 `hfq-factor` 最新节点与库内最新 `adj_factor`；若发生分红/送转变动，不重拉 OHLCV，仅按最新因子表批量 `UPDATE` 该标的 `adj_factor` 列（ETF 依据 `fund_etf_dividend_sina` 同理重算）。

---

### 3. 盘中快照、虚拟当日行与分时实现边界

工作日交易时段（`09:25～15:05`）的盘中数据**全部驻留后端内存 TTL 缓存，严禁写入 `market.daily_quotes`**：

- **盘中虚拟当日行融合**：当后端命中有效盘中快照（TTL **60 秒**；ETF/指数复用整表缓存，个股仅按当前打开自选组标的轻量拉取），在内存临时拼装成「虚拟当日行」喂给 `MetricRegistry` 与 `AlertEvaluator`，实时计算当日涨跌、目标价偏离与提醒命中；盘后 `16:05` 统一由正式收盘日线落库。界面需明确区分「盘中快照 · HH:MM」与「已收盘 · YYYY-MM-DD」。
- **分时能力边界**：

| 能力项 | V1 实现程度 | 技术与缓存约定 |
|---|---|---|
| **当日分时 / 5 日分时** | 支持（白线现价 + 累计 `amount / volume` 推导 VWAP 黄线 + 昨收基准线） | 走 `stock_zh_a_hist_min_sina(period="1")`，盘中 TTL **60 秒**，**盘后缓存至次日 `09:25`**（复盘零上游请求）；切换分时 Tab 时按需加载 |
| **短周期分钟 K（5m/15m/30m/60m）** | 支持近期窗口（每次最多 ~1,970 根） | 复用同一分钟通道与 TTL 缓存 |
| **五档盘口 / 逐笔 Tick / 毫秒推送** | V1 不做 | 留待 Slice 4 接入银河 MiniQMT（`RealtimeProvider` + WebSocket） |

---

### 4. 前后端多级缓存与交易时段动态 TTL

系统按数据时效敏感度划分 **4 级缓存**，兼顾盘中实时性与盘后/复盘秒开体验：

| 层级与载体 | 缓存对象 | 盘中窗口 TTL（`09:15–11:35` / `12:55–15:05`） | 休市窗口 TTL（午休 / 盘后 / 周末） | 失效与刷新机制 |
|---|---|---|---|---|
| **后端 `IntradayCache`** | 1m 分时序列、`CN_MARKET:OVERVIEW_SNAPSHOT` 全市场概览 | **60s**（局部降级亦为 60s） | 午休缓存至 `12:55`、早盘前至 `09:15`、盘后/周末 **6h**（`compute_cn_market_intraday_ttl`） | 到期自动失效或失败写入 `60s` 冷却占位防止雪崩 |
| **后端 `_KlineLRUCache`** | `/market/assets/{asset_id}/kline` 复权重采样响应 | **64 槽指纹 LRU** | **64 槽指纹 LRU** | 键绑定 `(asset_id, period, adjust, start, end, include_valuation, count, max_date, sum_adj)`，新数据入库指纹变化自动失效 |
| **前端 L1（强实时）** | `intraday`、`sync/status` | `30s`（分时可选 60s 轮询） | `10m` | `SYNCING` 状态 3s 自动重拉；`gcTime = 60m` |
| **前端 L2（准实时）** | `watchlist/query`、`market/overview`、`assets/{id}` | `1m` | `15m` | 写操作或页面右上角「手动刷新」显式失效触发重拉 |
| **前端 L3（盘后静态）** | 复权 `kline`、历史估值分位带 | `5m` | `30m` | 全局禁用 `refetchOnWindowFocus`，手动刷新触发重拉 |
| **前端 L4（低频元信息）** | `watchlists`、`metrics/catalog`、`assets/search`、`trades` | `15m` | `30m` | 分组/元信息/买卖变更 `mutation.onSuccess` 精确 `invalidateQueries` |

---

## 二、 异常分流、重试与三级回退机制（Resilience）

### 1. 异常四分类（对齐 `akshare 1.20.76` 与契约异常隔离）

| 分类 | 映射异常 / 状态码 | 同通道微重试 | 切换备源 | 保护动作 |
|---|---|---|---|---|
| **`TRANSIENT`** | `ak.NetworkError`、请求超时、HTTP `5xx` | **是**（最多 2 次） | 微重试全败后切换 | 记连续失败次数，暂不直接熔断 |
| **`RATE_LIMITED`** | `ak.RateLimitError`（含 `Push2RateLimitError`）、HTTP `429`/`418` | **禁止** | **立即切备源** | **1 次即熔断对应域名桶**（防止封禁延长至 40 分钟+） |
| **`UPSTREAM_REJECT`** | `ak.APIError`、`ak.DataParsingError`、`401`/`403` | **禁止** | **立即切备源** | 写告警日志，计入域名熔断连续计数 |
| **`INVALID_TARGET`** | `ak.InvalidParameterError`、HTTP `400/404/422`、契约异常（`AttributeError` / `TypeError` / `KeyError` / `NameError`）、已退市无数据 | **禁止** | 不切源 | 直接写入 L2 冷却（详情页返回 `sync_status: "DEFERRED"` 免阻塞重试），避免反复撞墙 |

### 2. 双层重试机制

1. **L1 请求内微重试（仅限 `TRANSIENT`）**：最多重试 **2 次**（共 3 次尝试），间隔 `1.5s → 3.0s` + `0~0.5s` 随机抖动，全程仍在同一域名桶串行锁内执行。
2. **L2 跨周期标的级指数退避（持久化于 `market.sync_states`）**：某 `(target_key, data_type)` 全可用通道失败后，累加 `retry_count` 并写入冷却阶梯：**5m → 15m → 1h → 6h**。任意一次成功立即归零；支持 `/data-ops` 手动重置跳过冷却。

### 3. 域名级三态熔断器（Circuit Breaker）

按上游域名独立维护熔断桶（`sina` / `em_datacenter` / `tx` / `em_push2` / `csindex` / `legulegu`），互不牵连：

- **`CLOSED`（正常）**：每桶并发上限 `1`（严格串行）+ 请求最小间隔 `0.8s ~ 1.5s` 随机抖动。
- **`OPEN`（熔断冷却）**：`1 次 RATE_LIMITED` 或 `连续 5 次 TRANSIENT / UPSTREAM_REJECT` 立即打开。首次冷却：`sina` 10 分钟、`em_push2` 15 分钟、其余域名 5 分钟；半开试探失败冷却翻倍，上限 60 分钟。
- **`HALF_OPEN`（半开试探）**：冷却期满仅放行 **1 个试探请求**；成功恢复 `CLOSED`，失败重回 `OPEN`。

### 4. 三级回退机制（保障页面永不白屏）

| 回退层级 | 触发条件 | 动作与数据一致性红线 |
|---|---|---|
| **L1 跨通道热回退** | 主域名桶失败或处于 `OPEN`，且备源桶非 `OPEN` | 按映射表切换备源（A 股日线 `sina → tx → em_push2`，分时 `sina → em_push2`）；**红线**：`tx` / `em_push2` 仅允许补齐无除权期的近期未复权增量（沿用库内最近 `adj_factor`），首次全量或疑似除权期禁止编造因子，待 `sina` 恢复后自动补齐 `hfq-factor` |
| **L2 本地旧数据降级** | 所有可用上游通道均失败或处于 `OPEN` | 不抛出 500 错误；直接读取 PostgreSQL 既有历史数据（或过期内存快照）照常计算返回，响应附带 `{ is_stale: true, as_of, reason, retry_after_sec }` 供前端展示克制角标 |
| **L3 冷启动延迟队列** | 陌生标的库内零记录且全通道熔断 | 返回标准空态（HTTP 200 + `sync_status: "DEFERRED"` + `retry_after_sec`），自动登记进后台延迟补拉队列，待域名桶恢复 `CLOSED` 后自动补全 |

> **日志打点对齐**：同步任务起止（`sync.job.*`）、上游调用与重试/回退（`provider.call` / `provider.retry` / `provider.fallback`）、域名熔断跃迁（`breaker.transition`）及除权修复（`sync.adj_factor.repaired`）的日志字段与分级规则统一遵循 [engineering-rules.md](../../engineering-rules.md) 第五章。
