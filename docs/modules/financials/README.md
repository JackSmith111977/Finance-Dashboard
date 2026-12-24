# 财报分析与经营分红模块（Financials & Operations — Slice 2）

> **更新日期**：2026-12-24 ｜ **适用后端模块**：`api/app/modules/financials`
> **核心边界**：客观财报与分红事实归 `market` Schema（可重建、支持零外网按 `formula_version` 重算）；所有衍生指标、单季拆分、TTM、五维客观指标与会计勾稽核查均由后端唯一引擎产出，严禁前端下沉财务逻辑。

---

## 模块文档导航

| 文档 | 状态 | 覆盖内容 |
|---|---|---|
| [data-model.md](data-model.md) | **已实现（`v0.2.0` + `v0.2.1`）** | `v0.2.0` 核心 2 表（`financial_statements`、`financial_metrics`）+ `v0.2.1` 经营分红 2 表（`revenue_breakdowns`、`dividends`，迁移 `20261223_0006`）、Canonical 字典契约与 [ER 关系图](diagrams/financials-er.drawio) |
| [calculations.md](calculations.md) | **已实现（`v0.2.0` / `v2`）** | 单季拆分 / TTM / FY 合成公式、`v2` 口径校准（ROIC 含现金稳健口径、杜邦归母闭合、跨零守卫、动态天数）、客观五维指标（CAGR/Sloan/DPO/CCC 等）与桑基/双环切片 |
| [data-sync.md](data-sync.md) | **已实现（`v0.2.0` + `v0.2.1`）** | 三表 `em_f10 -> sina -> ths` 降级链、主营 `em_f10` 与分红 `cninfo -> em_f10` / ETF `sina` 差分同步、近 365 天 TTM 股息率反哺与 [同步流水线图](diagrams/financials-sync-pipeline.drawio) |
| [api-contract.md](api-contract.md) | **已实现（`v0.2.0` + `v0.2.1`）** | `v0.2.0` 核心 4 端点（快照 / 多期时序 / 三表矩阵 / 财报同步）+ `v0.2.1` 4 端点（主营构成 / 分红送配 / 经营同步 / 同业对比） |
| [ui-spec.md](ui-spec.md) | **已实现（`v0.2.0` + `v0.2.1`）** | 客观五维全景看板（`features/financials/`）+ 「经营与分红 / 分红与跟踪」Tab（`features/operations/`）与全站统一标的检索弹窗 |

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

### `v0.2.1` — 「经营与分红」Tab、股息率反哺与全站统一标的搜索
- [x] **迁移与数据接入**：落地 `market.revenue_breakdowns`、`market.dividends`（Alembic 迁移 `20261223_0006`）及 `em_f10`（主营构成）/ `cninfo -> em_f10`（个股分红）/ `sina`（ETF 累计分红差分）通道，内置 `pandas.NaT` 日期防御
- [x] **股息率反哺与对比底座**：基于近 365 天除权派现双指针滑窗计算并按列回填 `market.daily_quotes.dividend_yield`，点亮自选表与详情页真实 TTM 股息率；后端预置 `/financials/peers` 对比接口（融合批量实时估值快照与分红兜底）供下一「多标的对比工作台」Slice 复用
- [x] **视图交付与体验统一**：完成 `web/src/features/operations/` 接入 `/asset/[assetId]`「经营与分红 / 分红与跟踪」Tab（主营构成 + 分红派息与 ETF 口径说明），并抽离全站统一 `AssetSearchPickerModal`（支持顶栏就地 `+ 新建分组` 加自选，并供 K 线叠加对比复用）

### 下一独立 Slice — 多标的横向对比工作台（`/compare`）
- [ ] 将横向对比从单股详情页独立升格为 `/compare` 多标的 PK 工作台，串联 Slice 1 行情/回撤/估值分位与 Slice 2 财报五维/分红回报（含 `PE-股息率` / `PB-ROE` 象限、派息率与 FCF 收益率对照）
