# 综合个人金融看板（Finance Dashboard）

面向个人投资与投研闭环的综合金融 Web 工作台，基于 **Next.js + Python FastAPI + PostgreSQL** 构建，并原生预留 **MCP（Model Context Protocol）** 与插件扩展接口。

> **当前状态**：**Slice 1（自选观测全栈闭环）已全部落地并完成实盘联调** —— 涵盖 PostgreSQL 7 表迁移、6 组 **23 个** REST API 端点、`AKShare 1.20.76` 多源同步与域名级熔断、前后端 4 级分级缓存、`/data-ops` 任务与 `.jsonl` 日志中心、全市场虚拟列表检索及全市场涨平跌/除权安全涨跌幅闭环，当前处于验收阶段。

## 核心模块规划

- **驾驶舱（Dashboard）**：市场温度、资产全貌与关键异动提醒
- **自选观测（Watchlist & Screener）**：自定义分组、估值红绿灯与条件筛选
- **标的研究与财报分析（Asset Detail）**：财务体检卡、趋势与杜邦可视化、同行对比与原始三表
- **量化实验室（Quant Lab）**：策略参数化配置、历史回测与组合再平衡模拟
- **投资复盘（Portfolio & Review）**：持仓账本、交易流水、收益归因与投资纪律（IPS）沉淀
- **系统配置与扩展（Settings & MCP）**：主题/字体/涨跌色动态配置、原生 `FastMCP` 接口与数据源/指标/策略插件

## 技术栈

| 层级 | 选型 |
|---|---|
| **前端** | `Next.js (App Router)`、`TypeScript`、`Tailwind CSS`、`shadcn/ui`、`TanStack Query`、`Zustand`、`TanStack Table` |
| **可视化** | `Apache ECharts`、原生响应式 SVG（`useChartTheme()` 驱动） |
| **后端与扩展** | `Python`、`FastAPI`、`Pydantic v2`、`SQLAlchemy 2.0`、`Alembic`、`Pandas`、`APScheduler`、`FastMCP` |
| **数据库与数据源** | `PostgreSQL`（Docker）、`AKShare`（起步，数据源走插件抽象） |
| **工具链** | `pnpm`、`uv`、`openapi-typescript`、`Ruff`、`Pyright`、`ESLint + Prettier` |

## 目录结构

```text
finance-dashboard/
├── README.md         # 项目说明与快速开始
├── .env.example      # 环境变量模板（本地复制为 .env）
├── .editorconfig     # 统一缩进与换行规范
├── .gitattributes    # 跨平台 LF 换行约定
├── .githooks/        # 轻量 pre-commit 防泄露/增量检查与 commit-msg 校验
├── docs/             # 架构设计、工程规范与模块文档（含 draw.io 源文件与 PNG）
├── web/              # Next.js (App Router) 前端工程与多皮肤主题引擎
└── api/              # Python FastAPI + MCP 模块化单体后端与 Alembic 迁移
```

## 快速开始

### 1. 基础环境要求
- **Node.js 20+** 与 **pnpm**
- **Python 3.12+** 与 **uv**
- **Docker**（用于运行 PostgreSQL）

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

访问 `http://localhost:3000` 即可看到驾驶舱底座与系统配置页。若修改了后端 Pydantic 模型，可在 `api/` 导出 OpenAPI JSON 后于 `web/` 运行 `pnpm gen:api` 同步 TypeScript 类型。

## 公开文档与贡献指南

- [总体架构设计（architecture.md）](docs/architecture.md)：系统分层图、页面信息架构、PostgreSQL 双 Schema 骨架、全局契约与插件/MCP 边界。
- [自选观测模块设计（docs/modules/watchlist/）](docs/modules/watchlist/README.md)：自选模块数据模型（7 表 ER 图，含 `trade_records`）、衍生计算与可插拔指标、`AKShare 1.20.76` 多源同步韧性与分级缓存、REST API（23 端点）与前端交互规范（`ui-spec.md`）。
- [UI/UX 与皮肤视觉设计规范（ui-ux-design.md）](docs/ui-ux-design.md)：Design Tokens、动效规范、金融图表契约与多皮肤扩展架构。
- [工程管理与开发规范（engineering-rules.md）](docs/engineering-rules.md)：Git 分支与提交规范、SemVer 版本管理、简体中文注释、draw.io 绘图与日志可观测性规范。
- [变更日志（CHANGELOG.md）](CHANGELOG.md)：按版本记录里程碑能力、金融口径变化、重要修复与破坏性改动。
