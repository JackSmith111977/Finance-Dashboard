<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/png/meowfin-lockup-dark-1200w.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/brand/png/meowfin-lockup-light-1200w.png">
  <img alt="MeowFin" src="docs/assets/brand/png/meowfin-lockup-light-1200w.png" width="320">
</picture>

<p><strong>MeowFin · 面向个人投资与投研闭环的综合金融工作台</strong></p>

<p>
  <a href="https://github.com/JackSmith111977/Finance-Dashboard/actions/workflows/ci.yml">
    <img src="https://github.com/JackSmith111977/Finance-Dashboard/actions/workflows/ci.yml/badge.svg" alt="CI Status">
  </a>
  <a href="https://github.com/JackSmith111977/Finance-Dashboard/tags">
    <img src="https://img.shields.io/github/v/tag/JackSmith111977/Finance-Dashboard?label=version&style=flat-square&color=111827" alt="Latest Tag">
  </a>
  <img src="https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 15">
  <img src="https://img.shields.io/badge/FastAPI-Python%203.12-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16">
  <img src="https://img.shields.io/badge/Apache%20ECharts-5-AA344D?style=flat-square&logo=apacheecharts&logoColor=white" alt="Apache ECharts">
</p>

<p>
  <a href="#界面预览">界面预览</a> ·
  <a href="#核心亮点">核心亮点</a> ·
  <a href="#系统架构">系统架构</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#模块路线图">路线图</a> ·
  <a href="#公开文档与贡献指南">文档索引</a>
</p>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/watchlist-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/watchlist-light.png">
  <img alt="MeowFin 自选观测工作台" src="docs/assets/screenshots/watchlist-light.png" width="100%">
</picture>

</div>

<br>

> **当前版本：`v0.2.2`** —— 已完成 Slice 1 全栈看盘闭环（`v0.1.0` ~ `v0.1.4`）、Slice 2 财报客观五维看板与经营分红反哺（`v0.2.0` ~ `v0.2.1`）以及全站 66 条指标百科、10 桶广度三级降级与复权/除权全链路校准（`v0.2.2`），覆盖 PostgreSQL **12 张核心表**、8 组 **39 个 REST API 端点**、`AKShare 1.20.76` 多源异步并发同步、前后端 4 级分级缓存与 `/data-ops` 熔断运维中心。

---

## 界面预览

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshots/heatmap.png">
        <img src="docs/assets/screenshots/heatmap.png" alt="全市场与自选行业热力图" width="100%">
      </a>
      <br>
      <strong>全市场 / 自选行业热力图</strong>
      <br>
      <sub>90 个行业板块面积与涨跌热力，支持成交额 / 股票数 / 等权切换及行业下钻。</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshots/asset-kline.png">
        <img src="docs/assets/screenshots/asset-kline.png" alt="个股专业看盘工作台" width="100%">
      </a>
      <br>
      <strong>个股专业看盘工作台</strong>
      <br>
      <sub>三态交互日 K 线、多周期与复权切换、纵横密度滑块、常驻副图及实时五档盘口。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshots/etf-constituents.png">
        <img src="docs/assets/screenshots/etf-constituents.png" alt="ETF 实时估值与成分股穿透" width="100%">
      </a>
      <br>
      <strong>ETF 实时估值与成分股穿透</strong>
      <br>
      <sub>实时 IOPV 估值、折溢价率、基金规模/申赎状态，配套技术图例与下方成分股穿透卡片。</sub>
    </td>
    <td width="50%" valign="top">
      <a href="docs/assets/screenshots/data-ops.png">
        <img src="docs/assets/screenshots/data-ops.png" alt="数据中心与熔断运维" width="100%">
      </a>
      <br>
      <strong>数据中心与熔断运维（<code>/data-ops</code>）</strong>
      <br>
      <sub>交易日水位监控、盘后定时调度、按需全量复权校准与 10 桶隔离域名级熔断器。</sub>
    </td>
  </tr>
</table>

---

## 核心亮点

- **全链路金融数值精度**：后端价格、成交额、估值比率与份额全链路采用 `Decimal` 与 PostgreSQL `NUMERIC` 存储，比率类指标统一按小数比例归一化，杜绝浮点误差。
- **多源韧性与 4 级分级缓存**：围绕 `AKShare 1.20.76` 构建腾讯实时快照、财联社/东财市场广度三级降级、新浪行情、东财 F10/中证/国证/同花顺等多源回退链路（财报三表走 `em_f10 -> sina -> ths` 三通道降级），结合 **10 桶域名级熔断器**（`cls`/`sina`/`tx`/`em_push2`/`em_datacenter`/`em_f10`/`ths`/`cninfo`/`csindex`/`legulegu`）与指数退避冷却；前后端按实时性分层缓存（30s 快照 / 15m 基本面 / 7d 静态权重）。
- **专业看盘与跨品种叠加**：自研 SVG 金融图表引擎，支持 K 线「悬浮 / 锁定单根 / 区间测算」三态交互、可拖拽浮层信息栈、纵横轴无极密度滑块，以及分时/K 线跨品种涨跌幅叠加对比。
- **ETF 实时透视与成分股穿透**：零额外请求提取盘中 `IOPV`、折溢价率与基金份额，整合沪深 PCF 清单、季度持仓与中证/国证指数权重，支持 CR10 集中度、行业暴露分布与当日拉动贡献排序。
- **财报客观五维看板与经营分红反哺（`FORMULA_VERSION = 2`）**：落地三表与经营分红 4 表双库存储（`em_f10 -> sina -> ths` 财报三源降级、`em_f10` 主营构成、`cninfo -> em_f10` 个股分红与 `sina` ETF 累计分红差分），后端 `Decimal` 确定性合成 `FY / 单季 / TTM / 累计` 多口径指标并按近 365 天除权滑窗反哺 `daily_quotes.dividend_yield`，前端呈现客观五维全景看板、防截断利润桑基图、资产负债双环、主营堆叠构成、历年派现与全站统一标的检索弹窗（支持就地新建自选分组）。
- **多皮肤 Design Token 与原生 MCP 边界**：内置 `useChartTheme()` 驱动亮/暗双模式与多套桌面级皮肤切换，后端原生预留 `FastMCP` 只读工具接口与数据源插件抽象。

---

## 系统架构

<div align="center">
  <img src="docs/diagrams/system-architecture.png" alt="MeowFin 系统总体架构图" width="100%">
</div>

### 技术栈

| 层级 | 选型 |
|---|---|
| **前端** | `Next.js 15 (App Router)`、`TypeScript`、`Tailwind CSS`、`shadcn/ui`、`TanStack Query`、`Zustand`、`TanStack Table` |
| **可视化** | `Apache ECharts`、自研响应式 SVG 金融图表引擎（`useChartTheme()` 驱动） |
| **后端与扩展** | `Python 3.12`、`FastAPI`、`Pydantic v2`、`SQLAlchemy 2.0`、`Alembic`、`Pandas`、`APScheduler`、`FastMCP` |
| **数据库与数据源** | `PostgreSQL 16`（Docker 双 Schema：`market` + `workspace`）、`AKShare 1.20.76`（插件抽象） |
| **工程化与质量门禁** | `pnpm`、`uv`、`openapi-typescript`、`Ruff`、`Pyright`、`Pytest`、`ESLint + Prettier`、GitHub Actions CI |

<details>
<summary>展开查看：项目目录结构与细粒度架构图索引</summary>

```text
finance-dashboard/
├── README.md         # 项目总览与快速开始
├── CHANGELOG.md      # 版本变更日志
├── AGENTS.md         # 仓库全景索引与工程开发红线
├── start.bat         # Windows 一键极速启动（生产模式：清旧进程 / 冲突端口自动顺延 / DB+API+Web）
├── start-dev.bat     # Windows 一键开发启动（uvicorn --reload + next dev --turbopack）
├── stop.bat          # Windows 一键清理前后端进程树（支持传参 -StopDb 一并停止数据库）
├── scripts/          # 跨模式 PowerShell 进程 / 端口 / 环境自愈控制脚本
├── .github/          # GitHub Actions CI 工作流（Backend + Frontend 双 Job 门禁）
├── .githooks/        # pre-commit 增量检查与 commit-msg 校验
├── docs/             # 架构设计、工程规范、品牌资产与界面截图
├── web/              # Next.js (App Router) 前端工程与多皮肤主题引擎
└── api/              # Python FastAPI + MCP 模块化单体后端与 Alembic 迁移
```

**相关架构与机制图（均附带 `.drawio` 源文件）**：
- [自选模块 8 表 ER 图（watchlist-er.png）](docs/modules/watchlist/diagrams/watchlist-er.png)
- [财报模块 ER 关系图（financials-er.png）](docs/modules/financials/diagrams/financials-er.png)
- [财报多源三通道同步与计算流水线（financials-sync-pipeline.png）](docs/modules/financials/diagrams/financials-sync-pipeline.png)
- [全市场广度三级降级与除权校准流水线（market-breadth-and-adj-pipeline.png）](docs/modules/watchlist/diagrams/market-breadth-and-adj-pipeline.png)
- [多源同步与域名级熔断机制（watchlist-sync-resilience.png，Slice 1 6 桶底座，当前扩展至 10 桶）](docs/modules/watchlist/diagrams/watchlist-sync-resilience.png)
- [前后端并行调度与 4 级缓存管线（watchlist-request-concurrency.png）](docs/modules/watchlist/diagrams/watchlist-request-concurrency.png)
- [衍生指标计算管线（watchlist-metric-pipeline.png）](docs/modules/watchlist/diagrams/watchlist-metric-pipeline.png)
- [K 线三态交互状态机（kline-interaction-fsm.png）](docs/modules/watchlist/diagrams/kline-interaction-fsm.png)
- [多皮肤视觉令牌架构（ui-theme-architecture.png）](docs/diagrams/ui-theme-architecture.png)

</details>

---

## 快速开始

> [!TIP]
> **Windows 日常自用推荐**：完成一次环境准备（`cp .env.example .env`、`cd api && uv sync`、`cd web && pnpm install`）并启动 Docker Desktop 后，直接双击 [start.bat](start.bat) 即可一键启动数据库、迁移表结构并拉起前后端：
> - 自动清理遗留项目进程树，**不误杀外部程序**；若 `3000` / `8000` 端口被占用则自动顺延并联动代理地址；
> - 需要热重载调试可使用 [start-dev.bat](start-dev.bat)；日常退出双击 [stop.bat](stop.bat)（带 `-StopDb` 可一并关闭数据库容器）。

<details>
<summary>手动分步部署指南（Linux / macOS / 自定义端口适用）</summary>

### 1. 基础环境要求
- **Node.js 20+** 与 **pnpm**
- **Python 3.12+** 与 **uv**
- **Docker**（用于运行 PostgreSQL 16）

### 2. 初始化环境与 Git Hooks

```bash
git config core.hooksPath .githooks
cp .env.example .env
```

### 3. 启动数据库与后端（FastAPI）

```bash
# 1. 启动 PostgreSQL 16 容器
docker compose up -d

# 2. 安装后端依赖并执行双 Schema 迁移
cd api
uv sync
uv run alembic upgrade head

# 3. 启动 FastAPI 开发服务器（http://localhost:8000）
uv run uvicorn app.main:app --reload --port 8000
```

### 4. 启动前端（Next.js）

```bash
cd web
pnpm install
pnpm dev
```

访问 `http://localhost:3000` 即可进入工作台。若修改了后端 Pydantic 模型，可在 `api/` 导出 OpenAPI JSON 后于 `web/` 运行 `pnpm gen:api` 同步 TypeScript 类型。

</details>

---

## 模块路线图

| 模块 | 当前状态 | 能力范围 |
|---|---|---|
| **自选观测与市场温度（Watchlist）** | `✅ 已发布 (v0.1.0 ~ v0.1.4)` | 自定义分组、涨平跌/活跃度、全市场与自选行业热力图、缩略分时、4 级分级缓存与条件筛选 |
| **标的行情与 ETF 穿透（Asset Detail）** | `✅ 已发布 (v0.1.0 ~ v0.1.4)` | 三态 K 线、五档盘口、跨品种叠加、历史估值分位带、ETF 实时 IOPV/折溢价与成分股穿透、241 槽全交易日分时、盘中 30s 自动刷新、自选快捷巡检切换条与 CYQ 筹码分布 |
| **数据运维与熔断中心（Data Ops）** | `✅ 已发布 (v0.1.0 ~ v0.1.4)` | 行情交易日水位监控、APScheduler 盘后补采、10 桶域名级熔断控制、按需全量复权校准（`full_refresh`）与 `.jsonl` 结构化日志流 |
| **基础工程与 CI 门禁（Engineering）** | `✅ 已发布 (v0.1.0 ~ v0.1.4)` | Windows 一键自愈脚本、GitHub Actions 前后端双 Job 门禁、OpenAPI 强类型契约生成 |
| **财报分析底座与客观五维看板（Slice 2 / v0.2.0）** | `✅ 已发布 (v0.2.0)` | 三表落库与 `em_f10/sina/ths` 多源降级、`Decimal` 多口径引擎（FY/单季/TTM/累计）、`FORMULA_VERSION = 2` 量化校准与客观五维全景看板 |
| **经营构成与分红股息率反哺（Slice 2 / v0.2.1）** | `✅ 已发布 (v0.2.1)` | 主营业务产品/行业/地区结构拆解、个股分红与 ETF 派息、近 365 天 TTM 股息率反哺及全站统一搜索弹窗（含就地新建分组） |
| **多标的横向对比与 ETF 深化（Slice 2.5）** | `🚧 下一独立 Slice` | 独立 `/compare` 工作台（叠加与 2×2 并排 K 线、收益回撤、PE-股息率/PB-ROE 象限、财报五维、ETF 同类比选与成分重合度）+ ETF 份额资金流与指数估值映射 |
| **宏观宽基驾驶舱、复盘与 AI 副驾驶（Slice 3）** | `📋 远期规划` | 股债性价比 ERP、宽基估值温度计、风格比价、行业动量/拥挤度、持仓账本与归因、硬公告/政策事件锚定 K 线、轻量打印/Markdown 导出、`FastMCP` 与内嵌 BYOK AI Agent |
| **量化实验室与海外市场拓展（Slice 4）** | `📋 远期规划` | 日线/波段结构因子统计检验（IC/分组回测）、策略回测与再平衡、合规数据源插件，及港股/美股多市场时区/财年/汇率拓展 |
| **全站金融与统计指标百科（横切体验）** | `✅ 已发布 (v0.2.2)` | 5 领域 66 条共享指标词典、Portal 防裁切 `?` 浮卡、侧栏全站百科速查弹窗与 `/settings` 一键显隐开关 |

---

## 公开文档与贡献指南

- [总体架构设计（architecture.md）](docs/architecture.md)：系统分层图、页面信息架构、PostgreSQL 双 Schema 骨架、全局契约与插件/MCP 边界。
- [自选观测模块设计（docs/modules/watchlist/）](docs/modules/watchlist/README.md)：自选模块数据模型（8 表 ER 图，含 `trade_records`、`asset_constituents`）、衍生计算与可插拔指标、`AKShare 1.20.76` 多源同步韧性与分级缓存、REST API（31 端点）与前端交互规范（`ui-spec.md`）。
- [财报分析与经营分红模块设计（docs/modules/financials/）](docs/modules/financials/README.md)：Slice 2 财报与经营分红数据模型（4 表 ER 图与跨库引用规范）、`FORMULA_VERSION = 2` 多口径财务计算口径、`em_f10/sina/ths/cninfo` 多源同步与股息率反哺策略、REST API（8 端点）与客观五维看板/经营分红交互规范（`ui-spec.md`）。
- [UI/UX 与皮肤视觉设计规范（ui-ux-design.md）](docs/ui-ux-design.md)：Design Tokens、动效规范、金融图表契约与多皮肤扩展架构。
- [全站金融与统计指标百科规范（glossary.md）](docs/glossary.md)：5 领域 66 条指标词典结构、Portal 防裁切 `<GlossaryTip />`、侧栏速查弹窗与全站克制挂载矩阵。
- [工程管理与开发规范（engineering-rules.md）](docs/engineering-rules.md)：Git 分支与提交规范、SemVer 版本管理、简体中文注释、draw.io 绘图与日志可观测性规范。
- [变更日志（CHANGELOG.md）](CHANGELOG.md)：按版本记录里程碑能力、金融口径变化、重要修复与破坏性改动。

> [!NOTE]
> **免责声明**：本项目仅用于个人金融数据工程学习、可视化研究与量化工具探索，所展示的任何行情指标、估值分位与成分股数据均**不构成任何投资建议**。
