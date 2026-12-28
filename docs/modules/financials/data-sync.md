# 财报分析与经营分红 — 多源同步与韧性策略（Data Sync）

> **更新日期**：2026-12-28 ｜ **状态**：已实现（`v0.2.0` 三表降级 + `v0.2.1` 主营构成/分红反哺 + `v0.2.2` 提速与空结果防循环加固）
> **所属模块**：[财报分析与经营分红总览](README.md) ｜ **关联规范**：[data-model.md](data-model.md)、[自选模块同步规范](../watchlist/data-sync.md)

---

## 一、 上游多通道映射与域名限流桶

### 1. 财报三表三级自动降级与经营分红通道（`AKShare 1.20.76`）

| 业务域 | `data_type` | 优先级通道（自动降级链） | 数据特性与适配要点 |
|---|---|---|---|
| **资产负债 / 利润 / 现金流** | `FINANCIAL_STATEMENT` | ① **`em_f10`**（主：`emweb` Ajax 分页直调）<br>② **`sina`**（备 1：`stock_financial_report_sina`）<br>③ **`ths`**（备 2：`stock_*_sheet_ths`） | ① 原生含 `NOTICE_DATE`（披露日）与 `ORG_TYPE`（模板），直调分页避开 AKShare 全史死循环；<br>② 单次拿全史（1.5s），缺披露日；<br>③ 单次拿全史（1.3s），需归一化中文亿/万单位 |
| **主营构成**（`v0.2.1`） | `REVENUE_BREAKDOWN` | ① **`em_f10`**（`stock_zygc_em`） | 一次拉取近多期按产品/行业/地区明细（`收入比例`/`毛利率` 原生 0~1 小数） |
| **分红送配**（`v0.2.1`） | `DIVIDEND` | 个股：① **`cninfo`**（`stock_dividend_cninfo`）→ ② **`em_f10`**（`stock_fhps_detail_em`）<br>ETF：① **`sina`**（`fund_etf_dividend_sina`） | 巨潮中文报告期规范化与 `10 派 N -> N/10` 折算，内置 `pandas.NaT` 日期防御；ETF 对新浪 `累计分红` 按日期升序差分提取单次派息；落库后经送转股本稀释折算，以 PostgreSQL 单条批量 `UPDATE ... FROM (VALUES ...)` 回填近 365 天 TTM 股息率至 `market.daily_quotes.dividend_yield` |

### 2. 域名级熔断与限流桶扩展（`api/app/core/resilience.py`）

复用既有 L1 微重试 + 域名级熔断器 + L2 退避栈（`sina` 复用已有配置，不重复建桶）：

| 域名标识 (`domain`) | 并发上限 | 请求间隔 (`pacing`) | 初始熔断冷却 | 说明 |
|---|---|---|---|---|
| `em_f10`（已落地） | `3` | `0.15s ~ 0.30s` | `300s` | 东财 F10 财报三表并发分页（单请求超时 `7s`）、主营构成与分红备源 |
| `sina`（复用） | `4` | `0.12s ~ 0.30s` | `600s` | 新浪三表备源与 ETF 累计分红差分 |
| `ths`（已落地） | `1` | `0.80s ~ 1.40s` | `600s` | 同花顺三表终极兜底 |
| `cninfo`（已落地） | `2` | `0.30s ~ 0.60s` | `300s` | 巨潮资讯个股分红送配主源 |

---

## 二、 同步触发、拉取窗口与财报季智能冷却

财报属极低频披露数据（年仅 4 期），必须坚持 **“首次适量、增量极简、非披露窗零外网请求”** 原则：

1. **拉取深度与耗时控制**：
   - **首次 Lazy Fetch（`mode=incremental`）**：东财主源按 5 期/页仅拉近 **5 年（`DEFAULT_INCREMENTAL_PERIODS = 20` 期）** 报表，且**资产负债表 / 利润表 / 现金流量表三表并发拉取**，配合 `em_f10` 3 并发与重池扩容至 6 线程，可在 **~1.5~3s** 内完成单股同步与全口径派生重算；前端财报工作台复用 `/metrics` 响应（去除首包冗余 `/summary` 请求）并将 `SYNCING` 轮询间隔缩短至 **`1.5s`**。
   - **按需全历史（`mode=full_history`）**：仅当用户点击前端三表底部「拉取全部上市历史」或手动深度同步时执行一次，完成后在 `source_meta` 记录全史已完成标记。
2. **智能复检冷却与空结果防死循环策略（`evaluate_financial_sync_need` / `evaluate_operations_sync_need`）**：
   - **并发与自愈**：接入 `SingleflightCoordinator`（键 `FINANCIAL_STATEMENT` / `REVENUE_BREAKDOWN` / `DIVIDEND` + `asset_id`），复用 `STALE_RUNNING_TIMEOUT_SEC = 180`（3 分钟僵尸 `RUNNING` 自动回收）。
   - **空结果 24h 冷却优先（防无限 `SYNCING`）**：必须**先校验 `sync_states.status == "SUCCESS"`，再判断 `not has_local_data`**；对于已完成同步但确无历史分红的 ETF（如 `515880.SSE`）或空财报标的，在 `EMPTY_RESULT_RECHECK_SEC = 24h` 冷却期内直接返回 `READY`（不再反复触发后台任务），前端随即终止加载态并展示「暂无分红/财报记录」说明。
   - **非财报披露窗零请求**：若本地已有财报且距 `last_success_at < 7 天`，或者非披露月份（5/6/9/11/12 月）且已覆盖上一个法定报告期，直接返回 `READY`；
   - **财报披露窗增量复检**：处于披露窗口（1~4 月、7~8 月、10 月）且距 `last_success_at >= 24 小时`，后台异步发起单页增量检查（`em_f10` 仅 1 次 HTTP 请求，无新期立即结束）。
   - **L2 失败退避**：全通道失败按 `300s -> 900s -> 3600s -> 21600s` 冷却并向前端返回 `sync_status = DEFERRED`（有本地旧数据时同步返回可用旧值并标 `is_stale = true`）。

![财报多源同步与派生计算流水线](diagrams/financials-sync-pipeline.png)

> 可编辑源文件：[financials-sync-pipeline.drawio](diagrams/financials-sync-pipeline.drawio)

---

## 三、 Canonical 适配、保护性入库与日志观测

1. **分表独立适配与保护性 `UPSERT`**：
   - 资产负债表、利润表、现金流量表各自独立走 `em_f10 -> sina -> ths` 降级链，并在 Provider 层映射为标准 Canonical DTO（单位统一元）。
   - 某子表触发降级（如 `cf` 走 `sina`）时，仅更新该子表强类型锚点、对应 JSONB 与 `source_meta.<part>`，严禁覆写另两张已由主源写入的报表。
   - **权威披露日回填**：若前期由降级源入库导致 `announce_date IS NULL`（`source_meta.announce_complete = false`），后续 `em_f10` 恢复时通过 `COALESCE` 自动补全 `announce_date` 与 `assets.report_template`。
2. **勾稽守卫与日志打点**：
   - 入库校验 $|A - (L + E)| / \max(|A|, 1) \le 1\%$，超差打出 `WARNING` 日志（`event="financial.balance_mismatch"`）并保留原数据。
   - 全链路沿用 [engineering-rules.md](../../engineering-rules.md) 第五章结构化日志事件：`provider.call` / `provider.fallback` / `breaker.transition` / `sync.job.start|finish`。
