# 财报分析与经营分红模块（Financials & Operations — Slice 2）

> **更新日期**：2026-12-23 ｜ **适用后端模块**：`api/app/modules/financials`
> **核心边界**：客观财报与分红事实归 `market` Schema（可重建、支持零外网按 `formula_version` 重算）；所有衍生指标、单季拆分、TTM、五维客观指标与会计勾稽核查均由后端唯一引擎产出，严禁前端下沉财务逻辑。

---

## 模块文档导航

| 文档 | 状态 | 覆盖内容 |
|---|---|---|
| [data-model.md](data-model.md) | **已实现（`v0.2.0`）** | `v0.2.0` 核心 2 表（`financial_statements`、`financial_metrics`）+ `v0.2.1` 预留 2 表（`revenue_breakdowns`、`dividends`）、Canonical 字典契约与 [ER 关系图](diagrams/financials-er.drawio) |
| [calculations.md](calculations.md) | **已实现（`v0.2.0` / `v2`）** | 单季拆分 / TTM / FY 合成公式、`v2` 口径校准（ROIC 含现金稳健口径、杜邦归母闭合、跨零守卫、动态天数）、客观五维指标（CAGR/Sloan/DPO/CCC 等）与桑基/双环切片 |
| [data-sync.md](data-sync.md) | **已实现（`v0.2.0`）** | `em_f10 -> sina -> ths` 三通道降级链、新增域名熔断桶、近 8 年首次拉取与财报披露窗冷却策略、保护性分表 `UPSERT` 与 [同步流水线图](diagrams/financials-sync-pipeline.drawio) |
| [api-contract.md](api-contract.md) | **已实现（`v0.2.0`）** | `v0.2.0` 核心 4 端点（最新快照与桑基双环摘要 / 多期指标时序（含双环与桑基切片）/ 三表矩阵 / 同步触发）与 `v0.2.1` 预留 3 端点 |
| [ui-spec.md](ui-spec.md) | **已实现（`v0.2.0`）** | 客观五维全景看板（去主观总分与打分雷达、顶部快照与会计核查 + `①~⑤` 维度锚点）、100% 堆叠与双环口径追查、零请求年份联动与体量拆分清单 |

---

## 目录资产（`diagrams/`）

- [financials-er.png](diagrams/financials-er.png)（[源文件](diagrams/financials-er.drawio)）：财报与分红域 Crow's Foot ER 关系图
- [financials-sync-pipeline.png](diagrams/financials-sync-pipeline.png)（[源文件](diagrams/financials-sync-pipeline.drawio)）：多源三通道降级同步与本地确定性派生计算流水线

---

## 迭代规划与实施清单

### `v0.2.0` — 财报底座与「财报分析」Tab 全链路
- [x] **数据库与迁移**：落地 `market.financial_statements`、`market.financial_metrics` ORM 及 Alembic 迁移 `20261218_0005`（同步扩展 `market.sync_states.data_type`）
- [x] **多源抓取与 Canonical 适配**：实现 `em_f10`（分页直调）→ `sina` → `ths` 三通道降级、`em_f10`/`ths` 域名限流桶与保护性分表 `UPSERT`
- [x] **衍生计算与体检引擎**：实现 `SINGLE_Q` / `TTM` / `FY` / `CUMULATIVE` 合成、4 套行业模板映射、`FORMULA_VERSION = 2` 量化口径校准、客观五维指标与会计勾稽核查、桑基/双环拆解及离线 `pytest` 单测
- [x] **REST API 与前端联调**：交付 4 个核心接口、生成 OpenAPI TS 类型、落地 `web/src/features/financials/` 全套 Studio Minimal 视图（含离线 Demo 数据）并接入 `/asset/[assetId]`

### `v0.2.1` — 「经营与分红」Tab、股息率反哺与同业对比
- [ ] **迁移与数据接入**：落地 `market.revenue_breakdowns`、`market.dividends` 及 `cninfo` / `em_f10` / `sina` 主营与分红通道
- [ ] **股息率反哺**：基于近 365 天除权派现计算并按列回填 `market.daily_quotes.dividend_yield`，点亮自选表与详情页真实 TTM 股息率
- [ ] **视图交付**：完成 `/asset/[assetId]`「经营与分红」Tab 与「同业横向对比」（默认库内同行 + 手动按需添加对标股）
