# 综合个人金融看板 — 总体架构设计（Thin Architecture）

> **更新日期**：2026-12-28 ｜ **适用项目**：`apps/finance-dashboard/`
> **核心原则**：**薄总体 + 垂直切片（Just Enough Architecture + Vertical Slice）** —— 先冻结跨模块不变量、接口边界与骨架，再按业务模块逐个垂直打穿落地；**单一后端真相源**（FastAPI 唯一持有数据与业务逻辑，Next.js 专注前端渲染与轻量 BFF 代理）。
> **架构图规范**：项目内所有架构图、模块关系图与流程设计图**统一采用 draw.io 绘制**（禁止使用 ASCII 绘图），`.drawio` 可编辑源文件与导出的高分辨率 `.png` 分别存放在全局 `docs/diagrams/` 或模块 `docs/modules/<module>/diagrams/`，并在 Markdown 文档中直接嵌入 `.png` 图片。

---

## 一、 定稿技术栈总览

| 层级 | 选定技术 | 说明 |
|---|---|---|
| **前端框架** | `Next.js (App Router)` + `TypeScript` | 通过 `next.config` `rewrites` 透明代理 `/api/v1/*` 至后端，规避跨域 |
| **UI 与主题系统** | `Tailwind CSS` + `shadcn/ui` + CSS Variables | Design Tokens 驱动独立配置页全局换肤、字体、密度与涨跌色切换 |
| **前端状态与表格** | `TanStack Query` + `Zustand` + `TanStack Table` | Query 管服务端请求缓存；Zustand 管全局偏好与交互态；无头表格承载自选与财报三表 |
| **金融可视化** | `Apache ECharts` + 原生响应式 SVG（`useChartTheme()`） | ECharts 负责分析/桑基/回测/热力图；强交互 K 线/分时/估值分位带采用原生 SVG 精确控制双轴缩放与夹紧定位 |
| **类型契约同步** | FastAPI OpenAPI → `openapi-typescript` | 后端模型变更后一键生成前端 TS 类型定义 |
| **后端 API 框架** | `Python` + `FastAPI` + `Pydantic v2` | 模块化单体（Modular Monolith），唯一后端真相源 |
| **ORM 与迁移** | `SQLAlchemy 2.0` + `Alembic` | 强类型数据库访问与版本化 Schema 迁移 |
| **计算与数据源** | `Pandas` + `APScheduler` + `AKShare`（起步） | 数据源走插件抽象，后续扩展银河 MiniQMT、港美股及公告 PDF 源 |
| **AI 与扩展协议** | `FastMCP`（Python `mcp` SDK）+ `LiteLLM`（可选） | 复用后端 `Domain Services` 暴露 MCP 接口，不另写业务逻辑 |
| **数据库** | `PostgreSQL`（Docker 运行） | 单库双 Schema，支持 `JSONB` 存附注/配置，后续可平滑加 `pgvector` 做 AI RAG |
| **工程与运行** | `pnpm` + `uv` + 单一 Monorepo + `.env` | 开发期 DB 跑在 Docker、前后端原生运行；全配置环境变量化，预留全量容器化 |

---

## 二、 全局系统分层与调用链路

系统遵循 **“多入口共享单一领域服务层”** 架构——REST API、MCP Server 与定时任务调度器仅作为三个入口适配器，全部调用同一套 `Domain Services & 指标引擎`，杜绝同一指标在不同入口算出不同口径。

![全局系统分层架构图](diagrams/system-architecture.png)

> 可编辑源文件：[system-architecture.drawio](diagrams/system-architecture.drawio)

---

## 三、 页面信息架构（Site Map）与配置驱动 UI

前端采用 **左侧主导航 + 顶部全局搜索框（直达任意标的详情页）** 布局，围绕 **“发现 → 研究 → 验证 → 复盘”** 投资闭环组织页面：

```text
├── /                         # 1. 驾驶舱 (Dashboard)：宏观宽基估值温度计、股债性价比 ERP、风格比价、市场宽度历史与组合总览
├── /watchlist                # 2. 自选观测 (Watchlist & Screener)：自定义分组、行业轮动热力图（规划动量/拥挤度）、条件选股器
├── /compare                  # 3. 对比工作台 (Compare，规划中)：2~5 只个股/ETF/宽基横向 PK（叠加与 2×2 并排 K 线、象限、成分重合度）
├── /asset/[assetId]          # 4. 标的研究 (Asset Detail)：按 AssetType 动态切换 Tab
│   ├── 概览与行情估值        #    K 线、估值历史分位、关键指标卡片（ETF 规划份额资金流与跟踪指数估值映射）
│   ├── 财报分析              #    个股专属（顶部客观速览与勾稽核查 → 五维全景看板：盈利/成长/现金流/资产偿债/营运效率 → 原始三表）
│   ├── 经营与分红 / 分红跟踪 #    主营业务构成（产品/行业/地区）、历年分红与 TTM 股息率反哺（ETF 衔接成分股穿透）
│   └── 研究笔记              #    绑定标的的投资逻辑、硬公告/政策事件锚定 K 线与报告打印/Markdown 导出（Slice 3）
├── /quant                    # 5. 量化实验室 (Quant Lab)：日线/波段结构因子统计检验（IC/分组回测）、策略回测与再平衡模拟
├── /portfolio                # 6. 投资复盘 (Portfolio & Review)：持仓账本、交易流水、收益归因、IPS 纪律与 A4 打印/Markdown 导出
├── /settings                 # 7. 系统配置 (Settings)：外观排版、分析/排雷阈值、AI/MCP 权限、数据源与插件
└── /data-ops                 # 8. 数据中心 (Data Ops，侧栏底部)：同步任务状态、限流监控、手动刷新与缓存管理
```

### 配置驱动 UI 与图表联动约定
- **路由与视图按 `AssetType` 适配**：使用统一 `/asset/[assetId]` 路由，后端返回 `asset_type`（`STOCK` / `ETF` / `INDEX`）与 `report_template`（`GENERAL` / `BANK` / `SECURITIES` / `INSURANCE`），前端按类型动态渲染对应 Tab，避免将股票财报模板错套到 ETF 或金融股上。
- **全站视觉 Token 统一**：`workspace.app_settings` 存储外观配置（深/浅主题、UI 与数字等宽字体、信息密度、A 股红涨绿跌 / 国际绿涨红跌）。前端通过 CSS Variables 驱动 Tailwind 与 `shadcn/ui`，并封装统一的 `useChartTheme()` Hook 同步注入 ECharts 与 K 线图实例，改一次配置全站毫秒级联动。

---

## 四、 PostgreSQL 双 Schema 核心实体骨架

数据库按**数据属性与可重建性**在同一个 PostgreSQL 实例内划分为两个 Schema（刻意避开 PostgreSQL 保留字 `user`，个人业务域命名为 **`workspace`**）：

1. **`market` Schema —— 客观金融数据（可重建、可重算）**
   - `market.assets`（**全站核心锚点**）：`asset_id`（主键）、`market`、`symbol`、`name`、`asset_type`、`industry_code`、`industry_name`、`report_template`、`currency`、`is_active`
   - `market.trading_calendars`：各市场交易日历（用于判断开市日、开机补偿同步、回测交易日对齐）
   - `market.daily_quotes`：日线 OHLCV、成交额、复权因子（`adj_factor`）及日度估值（PE-TTM / PB / PS / 总市值 / 股息率）
   - `market.asset_constituents`：ETF 每日 PCF / 季报重仓与中证/国证指数成分股权重穿透快照
   - `market.financial_statements`：财报原始底表（含 `report_date`、`announce_date`、`period_type`、核心标准列 + `raw_items` `JSONB` 存原始科目明细）
   - `market.financial_metrics`：多口径衍生指标与勾稽核查缓存（`FY` / `SINGLE_Q` / `TTM` / `CUMULATIVE`、杜邦闭合因子、FCF、Sloan 应计、CCC 及兼容保留字段，按 `formula_version` 零外网重算）
   - `market.revenue_breakdowns`：个股主营业务构成（按产品 / 行业 / 地区拆分收入、占比、成本与毛利率）
   - `market.dividends`：个股分红送配与场内 ETF 派息记录（驱动近 365 天除权滑窗 TTM 股息率按列回填至 `market.daily_quotes.dividend_yield`）
   - `market.sync_states`：各标的/市场各数据类型同步水位、数据源、退避重试计数与失败状态（支撑 Lazy Fetch、开机补拉与熔断退避）

2. **`workspace` Schema —— 个人主观资产与系统配置（重点备份）**
   - **多用户预留约定**：`workspace` 下所有表均预留 `user_id VARCHAR(64) NOT NULL DEFAULT 'default'` 字段。V1 采用无登录摩擦的单用户模式（默认 `'default'`），为未来扩展多用户或账号隔离保留结构兼容性。
   - `workspace.watchlists` / `workspace.watchlist_items` / `workspace.user_asset_meta`：自选分组、分组与标的纯关联排序，以及用户级标的彩色标签（`JSONB`）、备忘、目标价与提醒规则（`JSONB`）单一事实源
   - `workspace.research_notes`：绑定 `asset_id` 的研究笔记（支持用户手写或 AI 经 MCP 写入）
   - `workspace.trade_records` / `workspace.portfolio_snapshots` / `workspace.review_journals`：个人买卖操作记录（Slice 1 率先落表并驱动 K 线 `B/S` 标注）、每日组合快照与阶段性复盘日志
   - `workspace.quant_strategies` / `workspace.backtest_runs`：策略参数配置与历史回测结果快照
   - `workspace.app_settings`：全站配置中心（`JSONB` 存储主题/字体/涨跌色、排雷阈值、MCP 读写开关、插件启用状态与个人 IPS 原则）

*(注：各表细粒度字段随对应垂直切片设计逐步展开，不在总架构阶段一次性写死。)*

---

## 五、 全局统一契约（跨模块不变量）

1. **全局 `asset_id` 命名规范**：`<SYMBOL>.<EXCHANGE>`（联合 `(market, asset_type, symbol)` 唯一约束）
   - 示例：`600519.SSE`（股票）、`000681.SZSE`、`515220.SSE`（ETF）、`000001.SSE`（上证指数）、`399001.SZSE`（深证成指），跨市场扩展可继续沿用代码+交易所后缀格式（如 `00700.HKEX`、`AAPL.NASDAQ`）及货币/特殊实体保留前缀（`CASH:CNY`）。
   - 保持代码与交易所直接对齐，借助 `market + asset_type + symbol` 联合唯一索引彻底隔离跨类型同码冲突（如上证指数 `000001` 与平安银行 `000001`）。
2. **金额与数值精度规范**
   - 数据库金额、价格与核心比率一律使用 **`NUMERIC(20, 4)`**（或更高必要精度），**严禁使用 `FLOAT` / `DOUBLE`** 避免浮点精度丢失。
   - 财报与行情金额统一按原始基准单位（如“元”或“美元”）配合 `currency` 落库；“亿 / 万 / 百万 / %” 仅在前端展示层按用户配置格式化。
3. **双时间轴与复权口径规范**
   - **财报双时间轴**：所有财报数据强制保留 `report_date`（报告期截止日）和 `announce_date`（实际披露日），确保估值关联与历史回测绝不引入未来函数。
   - **复权口径**：行情底表保留未复权价格与 `adj_factor`；看图展示默认前复权，收益计算与量化回测统一使用后复权。
4. **数据同步与限流保护契约**
   - **分层拉取策略**：① **关注池**（自选 + 持仓 + 核心指数/ETF）由 `APScheduler` 盘后 `16:05` 定时同步 + `16:45` 二次补拉，并支持本地重启后的“开机漏拉补偿”；② **陌生标的**采用 **按需拉取缓存（Lazy Fetch）**——首次访问时查库无数据或已过有效期才触发 `DataProvider` 拉取入库。
   - **AKShare 限流与多级缓存**：鉴于 AKShare 基于 HTTP 网页快照且上游存在反爬风控，系统实施**前后端联动分级缓存**——后端盘中分时、实时快照与全市场概览走交易时段动态 TTL 内存缓存（盘中 25s、午休至开盘、盘后/周末 6h），腾讯批量实时快照（`qt.gtimg.cn`）负责首包现价与涨跌幅秒级融合，复权 K 线走 64 槽指纹校验 LRU 缓存，配合域名级差异化并发上限、令牌桶错峰与熔断退避；前端 TanStack Query 按实时性敏感度配置 4 级 `staleTime`、个股详情盘中前台 `30s` 自动轮询（严格大于后端 `25s` TTL 防错峰）与手动刷新显式失效；同时预留 `WS /api/v1/ws/quotes` 供后续接入实时推送源。

---

## 六、 模块化单体目录蓝图

```text
apps/finance-dashboard/
├── README.md
├── .env.example
├── docker-compose.yml                # 运行 PostgreSQL（预留后续全量服务化扩展）
├── docs/
│   ├── architecture.md               # 本总体架构文档
│   ├── engineering-rules.md          # 工程与协作规范
│   ├── ui-ux-design.md               # UI/UX 与多皮肤系统规范
│   ├── glossary.md                   # 全站金融与统计指标百科规范
│   ├── diagrams/                     # 全局 draw.io 源文件 (.drawio) 与导出图片 (.png)
│   └── modules/<module>/             # 各业务模块专属文档与图表目录（含 README / data-model / calculations / data-sync / api-contract / ui-spec / diagrams）
├── web/                              # Next.js (App Router) 前端工程
│   └── src/
│       ├── app/                      # 路由页面（/, watchlist, asset/[assetId], quant, portfolio, settings, data-ops）
│       ├── components/               # 通用 UI、主题引擎、加载反馈组件 (loading-feedback.tsx) 与图表封装
│       ├── features/                 # 按业务域拆分的页面级组件与 Hooks（含 watchlist / financials / operations / data-ops）
│       ├── lib/api/                  # openapi-typescript 自动生成的类型、请求客户端与 4 级缓存策略 (cache-policy.ts)
│       ├── lib/glossary/             # 全站 5 领域 66 条金融与统计指标百科词典
│       └── stores/                   # Zustand 全局配置与 UI 状态
└── api/                              # Python FastAPI 模块化单体后端
    ├── pyproject.toml                # uv 管理的后端依赖与工具配置
    ├── alembic/                      # 数据库 Schema 迁移脚本
    └── app/
        ├── main.py                   # FastAPI 入口、生命周期（挂载 APScheduler & FastMCP）
        ├── core/                     # 配置读取、DB 会话、异常体系、日志追踪 (logging.py)、域名限流熔断 (resilience.py)、插件注册表 (registry.py)
        ├── modules/                  # 业务领域模块（各自内聚 models / schemas / service / router）
        │   ├── assets/               # 标的主数据、全市场搜索分页、Lazy Fetch 协调
        │   ├── market/               # 大盘快照、日线/估值聚合、复权 K 线 LRU、分时内存缓冲
        │   ├── sync/                 # 同步执行器 (executor.py)、Singleflight 单飞锁、任务水位与 .jsonl 日志检索
        │   ├── financials/           # 财报原始表、em_f10/sina/ths 三源降级、FORMULA_VERSION = 2 多口径计算引擎、主营构成/分红反哺与同业对比
        │   ├── watchlist/            # 自选分组、条件选股器、提醒规则与个人买卖流水
        │   ├── portfolio/            # 持仓账本、交易流水、归因与复盘日志
        │   ├── quant/                # 策略执行、向量化回测与再平衡测算
        │   └── settings/             # 偏好配置、数据源/插件开关（规划中）
        ├── plugins/                  # 扩展点实现目录（启动时向 core/registry 注册）
        │   ├── providers/            # AKShareProvider（V1）、预留 MiniQMT / 港美股 Provider
        │   ├── metrics/              # 可插拔财务指标与排雷规则
        │   └── strategies/           # 可插拔量化策略
        ├── mcp/                      # FastMCP 服务定义（只调 modules/*/service.py）
        └── scheduler/                # APScheduler 定时同步与开机补偿任务
```

---

## 七、 插件扩展点与 MCP 安全边界

### 1. 面向接口的 5 个核心扩展点（Registry Pattern）
V1 采用代码内模块注册（不提前造复杂动态沙箱或远程插件商店），仅抽象最核心的接口契约：
- **`DataProvider`**：`fetch_asset_meta()` / `fetch_daily_quotes()` / `fetch_financials()` —— V1 实现 `AKShareProvider`，后续扩展其他行情或巨潮公告源零改动业务层。
- **`RealtimeProvider`**（预留接口）：`subscribe_quotes(asset_ids, callback)` —— 未来可接如中国银河证券 **MiniQMT (`xtdata`)** 等合规长连接源，将 Tick/五档行情经 WebSocket 推送至前端。
- **`BrokerSyncProvider`**（预留接口）：`fetch_positions()` / `fetch_trades()` —— 未来可接如 **MiniQMT (`xttrader`)** 的**只读**账户与成交同步，自动对账进 `workspace.trade_records` 与驾驶舱。
- **`MetricRule`**：声明 `id, name, formula, description, thresholds` 与 `compute(df)` —— 注册新指标后，财报体检卡、自选选股器与 MCP 查询自动复用。
- **`QuantStrategy`**：声明 `ParamsSchema(Pydantic)` 与 `generate_signals(df)` —— 后端导出参数 JSON Schema，前端量化页自动渲染配置表单。

### 2. MCP Server 安全与权限边界
- **Resources（只读上下文）**：`finance://preferences/ips`（个人投资原则与排雷阈值）、`finance://portfolio/summary`（组合配置概览）。
- **Tools（分权控制）**：
  - **只读工具（默认开启）**：查询财报指标与排雷红旗、同行横向对比、条件选股、运行历史回测。
  - **写入工具（受 `workspace.app_settings` 开关显式控制）**：如将 AI 分析总结写入 `workspace.research_notes`、维护自选分组。
  - **能力红线**：MCP 与外部接口**严禁**暴露任何自动实盘下单功能。

---

## 八、 垂直切片演进路线（迭代规划）

1. **Slice 1（已发布 `v0.1.0` ~ `v0.1.4`）**：**全栈底座 + 自选观测 + 专业看盘与 ETF 穿透** —— 已完成 `market.{assets, daily_quotes, asset_constituents, sync_states}` 与 `workspace.{watchlists, watchlist_items, user_asset_meta, trade_records}` 共 8 表落地、Alembic 迁移、`AKShareProvider` 多通道同步与域名级熔断、`APScheduler` 调度器、7 组 31 端点 REST API、`MetricRegistry` 引擎，以及 241 槽分时、盘中 30s 自动刷新、自选巡检切换条、ETF/指数成分股穿透与 CYQ 筹码分布。
2. **Slice 2（已发布 `v0.2.0` ~ `v0.2.1`；`v0.2.2` 待发版加固）**：**财报分析与经营分红模块** —— `v0.2.0` 已落地 `market.{financial_statements, financial_metrics}`、`FORMULA_VERSION = 2` 多口径引擎与客观五维全景看板/原始三表钻取；`v0.2.1` 补齐 `market.{revenue_breakdowns, dividends}`（全库累计 **12 张表、8 组 39 端点**）、主营构成/分红送配与 ETF 派息同步、近 365 天 TTM 股息率按列反哺 `daily_quotes.dividend_yield` 及全站统一标的检索弹窗；后续进一步扩展至 **10 桶域名熔断**（新增 `cls` 全市场广度主源）、ETF 累计分红差分与盘中除权校准、送转稀释折算及 `/data-ops` 按需 `full_refresh` 原地校准。
3. **Slice 2.5（下一独立 Slice，规划中）**：**多标的横向对比工作台（`/compare`）与 ETF 深度研究** —— 独立 `/compare` 支持 2~5 只个股/ETF/宽基跨维度 PK（含同轴叠加与 2×2 并排 K 线形态对照、收益回撤与相关性、`PE-股息率` / `PB-ROE` 象限、财报五维、派息率/FCF 收益率及 ETF 同类比选与成分重合度）；ETF 详情页同步规划日度份额资金流双轴图与跟踪指数估值分位映射。
4. **Slice 3（规划中）**：**宏观宽基驾驶舱、行业轮动、组合复盘与 AI 投研副驾驶** —— 驾驶舱落地股债性价比（ERP）、宽基估值温度计、风格比价与市场宽度历史；自选行业热力图补充多周期动量与拥挤度；基于 `workspace.trade_records` 落地持仓账本、收益归因、研究笔记与硬公告/政策事件锚定 K 线（巨潮官方公告、宏观指标与财联社/财新按需检索），配套轻量 `@media print` 报告打印与 Markdown 导出；后端沉淀统一 Tool 层同时服务 **`FastMCP`** 与 **页面内嵌 BYOK AI Agent**（支持自配 OpenAI 兼容 API Key，写操作须人工确认）。
5. **Slice 4（规划中）**：**量化实验室（日线因子检验）、合规源与海外市场拓展** —— 落地日线/波段级短线结构因子（动量、RS、换手拥挤度、CYQ、市场宽度、ETF 净申赎、融资融券）统计检验（IC/分组回测）、策略回测与再平衡测算；按需接入 MiniQMT 等合规只读/实时源，并按“先港股通、后美股”分步补齐多市场交易日历/时区、非自然财年与单季财报、多币种汇率表及 SEC EDGAR 等海外数据源。
6. **横切体验（已实现，`v0.2.2` 待发版）**：**全站金融与统计指标百科系统** —— 已落地 5 领域 66 条共享词典（`web/src/lib/glossary/`）、React Portal 防裁切 `<GlossaryTip />`、侧栏全站百科速查弹窗与 `/settings` 一键显隐开关（`showGlossaryTips`），详见 [glossary.md](glossary.md)。

> **规划非目标边界（长期约束）**：不做高频 L2 / 分钟级打板与 6~9 宫格实时盯盘终端；不做 7×24 泛新闻/股吧舆情与碎片化产业链高频爬虫（交由 `FastMCP + AI` 按需调研沉淀笔记）；不做重型自定义打印排版编辑器与未经回测验证的主观买卖点信号。
