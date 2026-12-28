# 自选观测模块（Watchlist Monitoring）

> **更新日期**：2026-12-28 ｜ **适用后端模块**：`api/app/modules/{assets,market,sync,watchlist}`
> **核心边界**：客观金融数据归 `market` Schema（可重建），个人主观观测与买卖流水归 `workspace` Schema（重点备份）；同一标的多分组共享唯一观测元信息源（`workspace.user_asset_meta`）与买卖记录（`workspace.trade_records`）。

---

## 模块文档导航与冻结状态

| 文档 | 状态 | 覆盖内容 |
|---|---|---|
| [data-model.md](data-model.md) | **已落地** | 8 张核心表结构（`market` 4 张 + `workspace` 4 张，含 `trade_records`、`asset_constituents`、`tags JSONB`）、`asset_id` 与除权安全涨跌幅口径及 [ER 关系图](diagrams/watchlist-er.drawio) |
| [calculations.md](calculations.md) | **已落地** | 等比复权、先复权再聚合多周期、区间收益/分位红绿灯/提醒求值、可插拔 `MetricRegistry` 与 [计算流水线图](diagrams/watchlist-metric-pipeline.drawio) |
| [data-sync.md](data-sync.md) | **已落地** | `akshare 1.20.76` 通道映射（含腾讯批量实时快照、全市场涨平跌与两市成交额）、4 类同步触发与 Singleflight 双池、前后端 4 级缓存、三层并发模型、异常分流/熔断/三级回退与 [同步韧性架构图](diagrams/watchlist-sync-resilience.drawio) |
| [api-contract.md](api-contract.md) | **已落地** | 6 组 31 个端点：大盘全市场概览与行业/个股分时 K 线、分页搜索/同行对比与成分股穿透、分组 CRUD、动态聚合列表、条件选股、手动同步与日志查询、买卖记录 CRUD |
| [ui-spec.md](ui-spec.md) | **已落地** | `/watchlist`、`/asset/[assetId]` 与 `/data-ops` 拓扑、全市场虚拟列表搜索、加载反馈动效、双轴无级 K 线、五档盘口、CYQ 筹码分布、ETF/指数成分股穿透、详情快捷巡检切换与图例交互 |
| [v0.1.x-enhancement-plan.md](v0.1.x-enhancement-plan.md) | **`v0.1.4` 已落地** | `v0.1.1`~`v0.1.4` 看盘增强路线图（副图/三态区间统计/对数坐标/对比叠加/热力图/盘口快照/跨品种分时对比/ETF与指数成分穿透/详情快捷巡检/CYQ 筹码分布） |

---

## 目录资产（`diagrams/`）

- [watchlist-er.png](diagrams/watchlist-er.png)（[源文件](diagrams/watchlist-er.drawio)）：数据库双 Schema 8 表 ER 关系图
- [watchlist-metric-pipeline.png](diagrams/watchlist-metric-pipeline.png)（[源文件](diagrams/watchlist-metric-pipeline.drawio)）：可插拔指标计算流水线与前后端分工
- [watchlist-sync-resilience.png](diagrams/watchlist-sync-resilience.png)（[源文件](diagrams/watchlist-sync-resilience.drawio)）：数据同步调度、域名级熔断与三级回退架构
- [market-breadth-and-adj-pipeline.png](diagrams/market-breadth-and-adj-pipeline.png)（[源文件](diagrams/market-breadth-and-adj-pipeline.drawio)）：全市场广度三级极速降级、ETF 累计分红差分、盘中除权推导与按需全量校准流程
- [watchlist-request-concurrency.png](diagrams/watchlist-request-concurrency.png)（[源文件](diagrams/watchlist-request-concurrency.drawio)）：首屏请求三层并发模型与批量实时快照融合链路
- [kline-interaction-fsm.png](diagrams/kline-interaction-fsm.png)（[源文件](diagrams/kline-interaction-fsm.drawio)）：K 线左键三态点击状态机与 Portal 透明可拖动浮卡流转图

---

## 待办清单（后续推进）

- [x] **买卖记录价格与日期约束（前后端统一未复权口径）**：已按**方案 1（软校验二次确认 + 极端偏离硬拦截 + 选日期未复权 `[low, high]` 参考区间与开/收/均价快捷填入）**完成前后端三层校验落地。
- [x] **Slice 1 后端实现（`api/`）**：完成 8 表 SQLAlchemy 模型与 Alembic 迁移、`.jsonl` 结构化日志中间件、`AKShare 1.20.76` 多通道同步与域名熔断、`APScheduler` 调度器、`MetricRegistry` 引擎及 6 组 31 个 REST 端点（含 `v0.1.1`~`v0.1.4` 扩展）。
- [x] **Slice 1 全栈联调与体验优化**：完成前端 TanStack Query 全量 REST 接入与 4 级分层缓存、Studio Minimal 加载动效与路由切换状态重置、`/data-ops` 任务与日志观测、全市场虚拟列表无限滚动检索、全市场涨平跌/两市成交额真实快照及除权安全昨收/涨跌幅推导回填。
- [x] **Slice 1 验收与归档**：已完成 `v0.1.0` 归档及 `v0.1.1`、`v0.1.2`、`v0.1.3`、`v0.1.4` 看盘专业化增强交付。
- [x] **Slice 2 财报分析与经营分红模块**：已交付 `v0.2.0`~`v0.2.1`（三表落库、`FORMULA_VERSION = 2` 五维客观看板、主营构成、分红送配与 TTM 股息率反哺，见 [docs/modules/financials/](../financials/README.md)）。
- [ ] **全局设置与交易日历专题**：后续专题讨论并建表 `workspace.app_settings`（持久化外观偏好/大盘 5 槽位/表格列顺序）与 `market.trading_calendars`。
