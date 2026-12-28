# 自选观测 — 数据同步、分时与韧性控制规范（Data Sync）

> **更新日期**：2026-12-28 ｜ **状态**：已落地
> **所属模块**：[自选观测总览](README.md) ｜ **依赖**：[data-model.md](data-model.md)、[calculations.md](calculations.md)

![数据同步与韧性控制架构图](diagrams/watchlist-sync-resilience.png)

> 可编辑源文件：[watchlist-sync-resilience.drawio](diagrams/watchlist-sync-resilience.drawio)

![全市场广度三级降级与除权校准流水线](diagrams/market-breadth-and-adj-pipeline.png)

> 可编辑源文件：[market-breadth-and-adj-pipeline.drawio](diagrams/market-breadth-and-adj-pipeline.drawio)

![首屏请求并发模型](diagrams/watchlist-request-concurrency.png)

> 可编辑源文件：[watchlist-request-concurrency.drawio](diagrams/watchlist-request-concurrency.drawio)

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
| **全市场涨平跌** | `cls`（`x-quote.cls.cn` 财联社盘面情绪直调） | ① `em_push2 ulist`（`f104/f105/f106`）<br>② `stock_market_activity_legu`（`legulegu`） | 三级降级：`cls`（~0.26s，含涨平跌/涨跌停/活跃度）→ `em_push2`（~0.27s）→ `legulegu`；命中后写入 `CN_MARKET:OVERVIEW_SNAPSHOT` 并双写 `MARKET_BREADTH_LAST_VALID_KEY`（24h 保底防 `0/0/0` 覆写），三源全败仅写 `15s` 短缓存并标 `is_stale=true` 允许前端重试 |
| **批量实时快照（盘中）** | `qt.gtimg.cn/q=<sym,...>`（`tx`，单次 ≤ 50 只） | — | 归一化为 `SPOT:{asset_id}` 独立缓存（按交易时段动态 TTL，盘中 25s；失败写 30s 空缓存防穿透）；提供开/高/低/现价、昨收、涨跌幅、成交量/额、换手率、PE-TTM、PB、总市值；离线单测注入 Mock AKShare 时默认跳过真实外网请求 |
| **两市总成交额** | `qt.gtimg.cn` 批量快照（`000001.SSE` + `399001.SZSE` 当日 `amount` 求和，`tx`） | `stock_zh_a_hist_tx` 近 15 日切片求和（`tx`）→ `index_zh_daily_em`（`em_push2`） | 仅当沪深快照 `trade_date` 一致且 `amount` 均非空时采用实时值，否则回退日线求和；完整概览快照沿用交易时段 TTL，局部降级仅缓存 60s |
| **个股日线 + 复权** | `stock_zh_a_hist_sina`（`""` + `"hfq-factor"`） | `stock_zh_a_hist_tx` / `stock_zh_a_hist_em` | 上市首日至今；剔除 `hfq-factor` 末尾 `1900-01-01` 哨兵后前向填充；**严禁存东财算术 `qfq`/`hfq`（防负价）** |
| **ETF 日线 + 复权** | `fund_etf_hist_sina` + `fund_etf_dividend_sina` | `fund_etf_hist_em` | 基金上市至今；严格区分单次分红与新浪 `累计分红`（先按日期升序一阶差分提取单次派息，再依除息前日收盘反推等比 `adj_factor`） |
| **指数日线** | `index_zh_daily_sina` | `index_zh_daily_tx` | 2002 至今；新浪指数无 `amount` 列时以 `NULL` 落库，两市总成交额另由全市场快照独立供给 |
| **个股日度估值** | `stock_value_em`（`datacenter-web`） | — | **2018-01-02 至今逐日真数据**；本地无日线时不请求估值接口，不混百度双周点；`dividend_yield` 留待 Slice 2 统一派生 |
| **指数历史估值** | `stock_index_pe_lg` / `pb_lg` + `index_value_csindex` | — | 乐咕覆盖核心 12 宽基历史（2005 起月频）；中证含股息率但仅给近 20 日，需每日增量累积入库 |
| **A 股 / ETF / 指数 1m 分时** | `stock_zh_a_hist_min_sina(period="1")` | `stock_zh_a_hist_min_em` / `fund_etf_hist_min_em` / `index_zh_hist_min_em` | 实测对个股、ETF、指数全部有效，单次 ~1.4s 返回近 8~9 交易日（1,970 行），按当日累计 `amount / volume` 推导均价黄线 |

- **入库前 5 条归一化铁律**：① 全部价格、市值、成交额转 `Decimal`；② 比率型字段统一 `/ 100` 转为小数比例（如 `3.25` → `0.0325`）；③ 东财备源成交量单位为“手”，入库前强制 `× 100` 统一为“股 / 份”；④ 行情与估值分列执行幂等 `UPSERT`，互不覆盖已有列；⑤ 对 Sina 等不返回昨收/涨跌幅的通道，入库与读取层均按 `prev_close_eff = prev.close × prev.adj_factor / curr.adj_factor` 自动推导 `prev_close` 与 `change_pct`。

---

### 2. 同步触发、生命周期与除权自动修复

- **最新交易日轻量探测（替代 `trading_calendars`）**：拉取 `000001.SSE` 近 15 日日线取最新 `trade_date` 作为 `market_latest_trade_date`，进程内缓存 TTL **15 分钟**；缓存未命中时由 `_probe_fetch_lock` 双重加锁（外层取数锁 + 内层缓存锁）保证并发请求只发一次探测、杜绝惊群；`force_refresh=true`（盘后定时与开机补偿）强制刷新。凡 `watermark_date >= market_latest_trade_date` 自动跳过。

| 触发路径 | 触发时机与节律 | 同步逻辑与前端等待策略 |
|---|---|---|
| **① 目录日刷** | 首次启动库空时异步初始化；每日 `16:00` | 更新全市场 `market.assets`，不扫单只个股行情 |
| **② 关注池定时 + 开机补拉** | `APScheduler` 工作日 `16:05` 收盘同步 + `16:45` 二次补拉（均 `coalesce`、`max_instances=1`）；服务启动 `+5s` 异步漏拉补偿 | 范围 = `watchlist_items` ∪ `user_asset_meta` ∪ `trade_records` ∪ 核心基准指数；首次拉全历史，日常拉 `[watermark_date - 3天, today]`；定时任务与开机补偿同步预热全市场广度快照（`sync_market_overview_snapshot`）并强制刷新最新交易日探测（`force_refresh=true`），`16:45` 补拉兜底上游延迟收盘或 `16:05` 失败漏拉 |
| **③ 陌生标的与列表预热 Lazy Fetch** | 访问未入库详情页、自选滞后行、缺失分时缩略图或冷启动大盘概览时触发 | 全部按 `(target_key, data_type)` 走进程内 **Singleflight 双池**（快池 / 重池，详见第三章）：陌生标的日线短等 `4.5s` 直出；批量实时快照列表与大盘短等 `2.5s`、详情页与 K 线短等 `2.0s`；大盘全市场概览快照短等 `4.5s`；分时预热提交后台不阻塞首包。日线滞后判定由 `evaluate_daily_sync_need` 统一管控（见下方与第二章：对近期已 `SUCCESS` 标的施加 `300s` 重检冷却防 ETF 盘后日线延迟/停牌陷入 `SYNCING` 死循环，对 `> 180s` 僵尸 `RUNNING` 态自动自愈）。超时或符合条件的滞后日线/分时缩略图转后台异步完成并返回 `sync_status: "SYNCING"`（列表与大盘 `retry_after_sec: 2`，详情与 K 线空库 `5`）由前端自动轮询；无日线标的不强查估值接口 |
| **④ 手动同步与按需全量校准** | 用户点击刷新或 `/data-ops` 触发 | 支持单标 / 分组 / 全关注池后台运行；`force = true` 跳过标的级退避；`full_refresh = true`（支持单标与全关注池+本地已缓存 ETF）执行全历史原地 `UPSERT` 重算复权因子、次日 `prev_close/change_pct` 与 TTM 股息率（**不删除历史行、保留估值列**、自动清空 K 线缓存），用于计算口径升级后按需校准历史数据 |

- **除权除息断层自动修复**：增量回看最近 3 天时，比对新浪 `hfq-factor` 最新节点与库内最新 `adj_factor`；若发生分红/送转变动，按最新因子表批量 `UPDATE` 该标的 `adj_factor` 列，并同步按重算后的因子修复次日 `prev_close` 与 `change_pct`（消除除权日假涨跌；ETF 依据 `fund_etf_dividend_sina` 差分后同理重算）。

---

### 3. 盘中快照、虚拟当日行与分时实现边界

工作日交易时段（`09:15～11:35` / `12:55～15:05`）的盘中数据**全部驻留后端内存 TTL 缓存，严禁写入 `market.daily_quotes`**：

- **盘中虚拟当日行融合**：优先读取批量实时快照 `SPOT:{asset_id}`（盘中 TTL **25 秒**）在内存拼装「虚拟当日行」，未命中时回退当日分时缓存推导；快照 `trade_date` 不晚于库内最新日线时自动让位（正式日线落库后不再拼装）。虚拟行**优先采信交易所下发的 `spot.prev_close`**；若盘中发生除权除息导致 `spot.prev_close` 与库内前日收盘显著偏离，自动在内存推导盘中虚拟复权因子 `virtual_adj_factor = prev_adj × prev_close_db / spot.prev_close`，并按除权校准比缩放估值/市值（杜绝除权日盘中假暴跌与 PE/市值腰斩）。虚拟行喂给 `MetricRegistry` 与 `AlertEvaluator`，实时计算当日涨跌、目标价偏离与提醒命中。盘后 `16:05` 统一由正式收盘日线落库、`16:45` 二次补拉兜底。界面需明确区分「盘中实时 · 更新于 HH:MM」与「已收盘 · YYYY-MM-DD」。
- **分时能力边界**：

| 能力项 | V1 实现程度 | 技术与缓存约定 |
|---|---|---|
| **当日分时 / 5 日分时** | 支持（白线现价 + 累计 `amount / volume` 推导 VWAP 黄线 + 昨收基准线） | 走 `stock_zh_a_hist_min_sina(period="1")`；TTL 由 `compute_cn_market_intraday_ttl` 按交易时段动态计算：盘中 **25 秒**、午休缓存至 `12:55`、早盘前缓存至 `09:15`（上限 6h）、盘后/周末 **6 小时**；切换分时 Tab 时按需加载并在盘中前台每 `30s` 自动轮询刷新 |
| **短周期分钟 K（5m/15m/30m/60m）** | 支持近期窗口（每次最多 ~1,970 根） | 复用同一分钟通道与 TTL 缓存 |
| **五档盘口 / 逐笔 Tick / 毫秒推送** | V1 不做 | 留待 Slice 4 接入银河 MiniQMT（`RealtimeProvider` + WebSocket） |

---

### 4. 前后端多级缓存与交易时段动态 TTL

系统按数据时效敏感度划分 **4 级缓存**，兼顾盘中实时性与盘后/复盘秒开体验：

| 层级与载体 | 缓存对象 | 盘中窗口 TTL（`09:15–11:35` / `12:55–15:05`） | 休市窗口 TTL（午休 / 盘后 / 周末） | 失效与刷新机制 |
|---|---|---|---|---|
| **后端 `IntradayCache`** | 1m 分时序列、`SPOT:{asset_id}`、`CN_MARKET:OVERVIEW_SNAPSHOT` 全市场概览 | **25s**（严格小于前端 `30s` 轮询周期防错峰；局部降级占位仍为 `60s`） | 午休缓存至 `12:55`、早盘前至 `09:15`、盘后/周末 **6h**（`compute_cn_market_intraday_ttl`） | 到期自动失效或失败写入 `60s` 冷却占位防止雪崩 |
| **后端 `_KlineLRUCache`** | `/market/assets/{asset_id}/kline` 复权重采样响应 | **64 槽指纹 LRU** | **64 槽指纹 LRU** | 键绑定 `(asset_id, period, adjust, start, end, include_valuation, count, max_date, sum_adj)`，新数据入库指纹变化自动失效 |
| **前端 L1（强实时）** | `intraday`、`assets/{id}`、`sync/status` | **25s**（个股详情页盘中前台默认 `30s` 自动轮询，切后台/休市自动停止并支持一键暂停） | `10m`（详情 `15m`） | `SYNCING` 状态按 `max(1.5s, retry_after_sec × 1000)` 自动重拉，收敛至 `READY` 即停；`gcTime = 60m` |
| **前端 L2（准实时）** | `watchlist/query`、`market/overview` | `1m`（自选页可选 `60s` 轮询） | `15m` | 写操作或页面右上角「手动刷新」显式失效触发重拉 |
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

1. **L1 请求内微重试（仅限 `TRANSIENT`）**：最多重试 **2 次**（共 3 次尝试），间隔 `1.5s → 3.0s` + `0~0.5s` 随机抖动；全程占用同一域名桶的 1 个并发槽（不释放信号量），避免重试期间被同域新请求插队。
2. **L2 跨周期标的级指数退避（持久化于 `market.sync_states`）**：某 `(target_key, data_type)` 全可用通道失败后，累加 `retry_count` 并写入冷却阶梯：**5m → 15m → 1h → 6h**。任意一次成功立即归零；支持 `/data-ops` 手动重置跳过冷却。
3. **滞后日线统一评估与重检冷却（`evaluate_daily_sync_need`）**：`watchlist/service.py`、`assets/service.py` 与 `market/service.py` 三处滞后日线补齐入口统一由 `evaluate_daily_sync_need` 决策：
   - **成功重检冷却（`300s`）**：若库内日线水位落后于大盘最新交易日，但 `sync_states.status == "SUCCESS"` 且距最近成功/检查时间不足 `300s`（常见于盘后新浪 ETF 日线更新慢于指数或个股停牌），返回 `"COOLDOWN"`，不再重复入重池，也不会返回 `SYNCING` 触发前端死循环；
   - **僵尸 `RUNNING` 自愈（`180s`）**：结合 `SingleflightCoordinator.is_in_flight((asset_id, "DAILY_QUOTE"))` 核验内存执行态；若进程异常重启残留的 `RUNNING` 记录在内存中无对应 `Future` 且已超过 `180s`，自动判定为僵尸态并恢复 `"SHOULD_SYNC"` 调度。

### 3. 域名级三态熔断器（Circuit Breaker，10 桶隔离）

按上游域名独立维护 **10 个熔断桶**（`sina` / `tx` / `cls` / `em_f10` / `em_datacenter` / `cninfo` / `csindex` / `legulegu` / `ths` / `em_push2`），互不牵连：

- **`CLOSED`（正常）**：每桶按域名容忍度施加**差异并发**（`BoundedSemaphore`）+ **令牌桶错峰 pacing**（首次调用免等；预约下一发车槽后在锁外睡眠，不占用并发槽）：

| 域名桶 | 并发上限 | 发车间隔（随机区间） | 初始熔断冷却 | 主要承载 |
|---|---|---|---|---|
| `sina` | `4` | `0.12s ~ 0.30s` | `600s` | 个股 / ETF / 指数日线、复权因子、1m 分时、财报备源、ETF 分红 |
| `tx` | `3` | `0.15s ~ 0.35s` | `300s` | `qt.gtimg.cn` 批量实时快照、两市成交额日线 |
| `cls` | `3` | `0.15s ~ 0.30s` | `180s` | 财联社全市场涨平跌/涨跌停/活跃度主源 |
| `em_f10` | `3` | `0.15s ~ 0.30s` | `300s` | 东财 F10 财报三表、主营构成、分红备源（单请求超时 `7s`） |
| `em_datacenter` | `2` | `0.30s ~ 0.60s` | `300s` | 个股日度估值 |
| `cninfo` | `2` | `0.30s ~ 0.60s` | `300s` | 巨潮资讯个股分红送配主源 |
| `csindex` | `2` | `0.30s ~ 0.60s` | `300s` | 指数历史估值与成分权重 |
| `legulegu` | `2` | `0.20s ~ 0.45s` | `300s` | 宽基指数历史估值与全市场广度终极兜底 |
| `ths` | `1`（严格串行） | `0.80s ~ 1.40s` | `600s` | 同花顺行业热力图与财报三表终极兜底 |
| `em_push2` | `1`（严格串行） | `0.80s ~ 1.50s` | `900s` | 东财备源（日线 / 分时 / 广度 `ulist` 备源 / 成交额） |

  未在表中注册的域名回退为并发 `1` + `0.8s ~ 1.5s` 默认区间。
- **`OPEN`（熔断冷却）**：`1 次 RATE_LIMITED` 或 `连续 5 次 TRANSIENT / UPSTREAM_REJECT` 立即打开。首次冷却按上表分桶生效（`cls` 3 分钟、`sina/ths` 10 分钟、`em_push2` 15 分钟、其余 5 分钟）；半开试探失败冷却翻倍，上限 60 分钟。
- **`HALF_OPEN`（半开试探）**：冷却期满仅放行 **1 个试探请求**；成功恢复 `CLOSED`，失败重回 `OPEN`。

### 4. 三级回退机制（保障页面永不白屏）

| 回退层级 | 触发条件 | 动作与数据一致性红线 |
|---|---|---|
| **L1 跨通道热回退** | 主域名桶失败或处于 `OPEN`，且备源桶非 `OPEN` | 按映射表切换备源（A 股日线 `sina → tx → em_push2`，分时 `sina → em_push2`）；**红线**：`tx` / `em_push2` 仅允许补齐无除权期的近期未复权增量（沿用库内最近 `adj_factor`），首次全量或疑似除权期禁止编造因子，待 `sina` 恢复后自动补齐 `hfq-factor` |
| **L2 本地旧数据降级** | 所有可用上游通道均失败或处于 `OPEN` | 不抛出 500 错误；直接读取 PostgreSQL 既有历史数据（或过期内存快照）照常计算返回，响应附带 `{ is_stale: true, as_of, reason, retry_after_sec }` 供前端展示克制角标 |
| **L3 冷启动延迟队列** | 陌生标的库内零记录且全通道熔断 | 返回标准空态（HTTP 200 + `sync_status: "DEFERRED"` + `retry_after_sec`），自动登记进后台延迟补拉队列，待域名桶恢复 `CLOSED` 后自动补全 |

> **日志打点对齐**：同步任务起止（`sync.job.start` / `sync.job.finish` / `sync.job.failed`）、上游调用与重试/回退（`provider.call` / `provider.retry` / `provider.fallback`）、域名熔断跃迁（`breaker.transition`）、最新交易日探测失败（`sync.probe.failed`）、批量实时快照失败（`sync.spot_batch.failed`）、分时预热失败（`sync.intraday.warmup_failed`）、两市成交额回退日线（`market.overview.spot_turnover_fallback`）及除权修复（`sync.adj_factor.repaired`）的日志字段与分级规则统一遵循 [engineering-rules.md](../../engineering-rules.md) 第五章。
---

## 三、 首屏请求并发模型（三层并行）

页面首屏数据按「前端并发发车 → 线程池并行执行 → 双池单飞 → 域名差异并发 → 批量实时快照」五段链路并行推进，避免逐个接口串行等待。

### 1. 前端：乐观并发发车与 SYNCING 收敛

- **解除探活门控**：`useBackendAvailability()` 默认乐观假定在线（不再等 `/api/v1/health` 返回才发业务请求），仅当探活**明确失败**或返回非 `ok` 时降级离线 Demo 模式。
- **详情页并行**：历史估值 K 线不再等待首屏详情返回；ETF 判定在详情未返回时按 `asset_id` 代码前缀（`51/56/58/159`）先行推断，避免估值请求被无谓串行。
- **`SYNCING` 轮询下限**：大盘概览、自选列表、标的详情与 K 线统一按 `max(1500ms, retry_after_sec × 1000)` 重拉，收敛至 `READY` 即停。

### 2. 后端：同步路由、批量查询与探测防惊群

| 环节 | 实现 | 目的 |
|---|---|---|
| **路由线程模型** | 6 组业务路由（`assets` / `market` / `metrics` / `sync` / `trades` / `watchlist`）处理函数全部为同步 `def`，由 AnyIO 线程池并发调度 | 阻塞式 SQLAlchemy 与上游等待不再占用 asyncio 事件循环 |
| **自选列表查询** | `DailyQuote` 由逐标的查询改为单次 `IN` 批量查询 | 消除 N+1 |
| **大盘指数查询** | `row_number()` 窗口子查询一次取回每只指数最新 ≤ 2 行 | 消除逐指数查询 |
| **最新交易日探测** | `_probe_fetch_lock` + 缓存锁双重加锁，缓存 TTL 15 分钟 | 并发请求只发一次探测，杜绝惊群 |

### 3. Singleflight 双池调度

按 `(target_key, data_type)` 去重并发请求，并按任务轻重分发到两个隔离线程池，防止重同步饿死实时请求：

| 线程池 | 线程数 | 承载任务（`data_type`） | 等待策略 |
|---|---|---|---|
| **快池 `_fast_executor`** | `8` | `BATCH_SPOT`、`OVERVIEW_SNAPSHOT`、`INTRADAY` | 批量快照：列表 / 大盘短等 `2.5s`、详情与 K 线短等 `2.0s`；全市场概览短等 `4.5s`；分时提交后台预热不阻塞首包 |
| **重池 `_heavy_executor`** | `6` | `DAILY_QUOTE`（日线 + 估值增量/全量校准）、`FINANCIAL_STATEMENT`、`REVENUE_BREAKDOWN`、`DIVIDEND`、`ASSET_LIST`、`WATCHED_POOL` | 陌生标的日线短等 `4.5s`，其余后台并发执行避免队头阻塞 |

- **批量快照单飞键**：按缺失标的排序后拼接的 `(<asset_id,...>, BATCH_SPOT)`，同一批标的并发请求只发一次上游调用。
- **失败防穿透**：批量快照失败或标的未返回时写入 `SPOT:{asset_id}` 空缓存（TTL `30s`），避免并发请求反复击穿上游。
- **线程安全与运行态探测**：协调器内部使用 `RLock`，并在释放锁之后再注册完成回调，杜绝任务微秒级完成时回调重入造成死锁；新增只读 `is_in_flight(key)` 探测内存任务是否在运行，`watchlist` / `assets` / `market` 三处日线滞后入口统一通过 `evaluate_daily_sync_need` 决定是否入重池。

### 4. 短等预算与实测基线

| 调用点 | 短等预算 | 超时后行为 |
|---|---|---|
| 陌生标的日线 Lazy Fetch | `4.5s` | 转后台，返回 `SYNCING` |
| 大盘全市场概览快照 | `4.5s` | 返回 `SYNCING`（不回退局部自选股计数） |
| 批量实时快照（列表 / 大盘） | `2.5s` | 返回已命中的快照，其余转后台 |
| 批量实时快照（详情 / K 线） | `2.0s` | 未命中时再短等分时 `2.5s`，仍未命中转后台 |

- **实盘并发基线（2026-12-11 16:25，本地生产模式）**：T=0 并发请求 `market/overview` 与 `watchlist/query`，首包墙钟 `3.07s`（概览 `2.62s` / 自选 `3.07s`），首包即携带当日实时价与涨跌幅；轮询至 `8.86s` 两接口均 `READY`（5 只指数分时 239 点、4 只自选 238 点）；6 个域名熔断桶全部 `CLOSED`、`consecutive_failures = 0`。该数据为单次实测参考值，随网络与上游状态波动。

