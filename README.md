# 综合个人金融看板（Finance Dashboard）

面向个人投资与投研闭环的综合金融 Web 工作台，基于 **Next.js + Python FastAPI + PostgreSQL** 构建，并原生预留 **MCP（Model Context Protocol）** 与插件扩展接口。

> **当前状态**：架构与工程规范已确立，正处于 **Slice 1（标的研究与财报分析模块）** 设计与搭建阶段。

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
| **可视化** | `Apache ECharts`、`TradingView Lightweight Charts` / `KLineChart` |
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
├── web/              # Next.js 前端工程（即将初始化）
└── api/              # FastAPI + MCP 后端工程（即将初始化）
```

## 快速开始（环境准备）

### 1. 基础环境要求
- **Node.js 20+** 与 **pnpm**
- **Python 3.12+** 与 **uv**
- **Docker**（用于运行 PostgreSQL）

### 2. 克隆与激活本地 Git Hooks

```bash
git config core.hooksPath .githooks
cp .env.example .env
```

> 服务编排与前后端启动命令将在 Slice 1 脚手架初始化后补充完整。

## 公开文档与贡献指南

- [总体架构设计（architecture.md）](docs/architecture.md)：系统分层图、页面信息架构、PostgreSQL 双 Schema 骨架、全局契约与插件/MCP 边界。
- [工程管理与开发规范（engineering-rules.md）](docs/engineering-rules.md)：Git 分支与提交规范、SemVer 版本管理、简体中文注释与 draw.io 绘图规范、代码质量红线。
