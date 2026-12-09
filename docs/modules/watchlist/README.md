# 自选观测模块（Watchlist Monitoring）

> **更新日期**：2026-12-09 ｜ **适用后端模块**：`api/app/modules/{assets,market,watchlist}`
> **核心边界**：客观金融数据归 `market` Schema（可重建），个人主观观测与买卖流水归 `workspace` Schema（重点备份）；同一标的多分组共享唯一观测元信息源（`workspace.user_asset_meta`）与买卖记录（`workspace.trade_records`）。

---

## 模块文档导航与冻结状态

| 文档 | 状态 | 覆盖内容 |
|---|---|---|
| [data-model.md](data-model.md) | **已冻结** | 7 张核心表结构（`market` 3 张 + `workspace` 4 张，含 `trade_records`）、索引约束、精度口径与 [ER 关系图](diagrams/watchlist-er.drawio) |
| [calculations.md](calculations.md) | **已冻结** | 等比复权、先复权再聚合多周期、区间收益/分位红绿灯/提醒求值、可插拔 `MetricRegistry` 与 [计算流水线图](diagrams/watchlist-metric-pipeline.drawio) |
| [data-sync.md](data-sync.md) | **已冻结** | `akshare 1.20.75` 通道映射、4 类同步触发、盘中虚拟当日行与分时策略、异常分流/熔断/三级回退与 [同步韧性架构图](diagrams/watchlist-sync-resilience.drawio) |
| [api-contract.md](api-contract.md) | **已冻结** | 分组 CRUD、动态聚合列表、条件选股器、K 线/分时、标搜索、手动同步与个人买卖记录 CRUD REST/OpenAPI 契约 |
| [ui-spec.md](ui-spec.md) | **已冻结** | `/watchlist` 与 `/asset/[assetId]` 页面拓扑、5 槽位大盘编辑、拖拽列自选表、双轴无级 K 线、右键查买卖与右侧图例交互规范 |

---

## 目录资产（`diagrams/`）

- [watchlist-er.png](diagrams/watchlist-er.png)（[源文件](diagrams/watchlist-er.drawio)）：数据库双 Schema 7 表 ER 关系图
- [watchlist-metric-pipeline.png](diagrams/watchlist-metric-pipeline.png)（[源文件](diagrams/watchlist-metric-pipeline.drawio)）：可插拔指标计算流水线与前后端分工
- [watchlist-sync-resilience.png](diagrams/watchlist-sync-resilience.png)（[源文件](diagrams/watchlist-sync-resilience.drawio)）：数据同步调度、域名级熔断与三级回退架构

---

## 待办清单（下次优先处理）

- [ ] **买卖记录价格与日期约束（前后端统一未复权口径）**：
  - 禁止未来日期；选中交易日期时自动展示当日未复权 `[low, high]` 参考区间并提供快捷填入（开盘/收盘/均价）。
  - 待定校验模式：**方案 1（软校验二次确认 + 极端偏离硬拦截）** 或 **方案 2（有行情日严格锁死 `low <= price <= high`）**。
  - 确定后同步更新前端 `TradeRecordModal` 校验与后端 `POST / PATCH` 买卖记录接口契约（`422 PRICE_OUT_OF_DAILY_RANGE`）。
