# 变更日志（Changelog）

本文件参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格并遵循 [语义化版本（SemVer）](docs/engineering-rules.md#二-版本管理规则) 维护。

> **维护原则**：仅按里程碑版本记录**面向使用者的核心能力、金融口径调整、重要修复与破坏性变更**，不逐条流水账抄录日常 Git Commit。

---

## [Unreleased]

> 对应 **Slice 1（自选观测全栈闭环）**，待最终验收通过后归档打 `v0.1.0` Tag。

### Added

- **全栈工程与主题底座**：搭建 `Next.js (App Router)` + `FastAPI` + `PostgreSQL`（双 Schema `market` / `workspace`）Monorepo 底座，落地 `studio-minimal` 双模式皮肤、字体与涨跌色配置引擎（[ui-ux-design.md](docs/ui-ux-design.md)）。
- **数据库模型与可观测性**：完成 7 张核心业务表 ORM 与 Alembic 迁移（含 `workspace.trade_records`、`tags JSONB`）；接入全链路 `X-Trace-Id` 追踪与 `.jsonl` 双流脱敏日志。
- **多通道数据同步与计算引擎**：落地 `AKShareProvider`（`sina` / `tx` / `em_datacenter` / `em_push2` / `csindex` / `legulegu` 6 域名三态熔断、L1/L2 重试回退与 `APScheduler` 调度）；实现等比前后复权、多周期先复权聚合引擎及可插拔 `MetricRegistry`（收益率、估值分位红绿灯、目标价与提醒求值）。
- **REST API 与前后端联调**：交付 6 组 **23 个**强类型 REST 端点与 OpenAPI TS 同步，完成自选页、标的详情页（双轴无级缩放 K 线、柱内夹紧定位、右键买卖点标注与三层未复权校验）及 `/data-ops` 任务水位/熔断重置/`.jsonl` 日志中心。
- **性能与交互体验**：落地全市场固定行高（`48px`）虚拟列表与无限滚动检索（覆盖 7,800+ 标的）；实现交易时段动态 TTL + 64 槽 K 线 LRU 与前端 4 级分级缓存，以及 `Studio Minimal` 分层加载反馈与切股全状态重置。

### Changed

- **全局 `asset_id` 实盘口径**：统一采用 `<SYMBOL>.<EXCHANGE>`（如 `600519.SSE`、`000001.SSE`、`399001.SZSE`、`515220.SSE`），联合 `(market, asset_type, symbol)` 唯一约束隔离跨类型同码冲突。
- **大盘全市场概览源**：由局部自选库聚合升级为乐咕全市场涨平跌（`stock_market_activity_legu`）与腾讯源两市总成交额（`stock_zh_a_hist_tx`、`em_push2` 备选）实时快照。

### Fixed

- **涨跌幅与昨收修复**：针对 Sina 日线不返回 `prev_close` / `change_pct` 导致的 `0.00%` 问题，新增入库前与读取层除权安全推导（`prev.close × prev.adj_factor / curr.adj_factor`），并完成 PostgreSQL **50,931** 行存量历史数据回填。
- **上游兼容性与防阻塞**：适配 `AKShare 1.20.44~1.20.76` 接口更名，修正空行情标的误触估值接口、接口契约异常直接归入 `INVALID_TARGET` 及详情页 `DEFERRED` 冷却状态返回。
