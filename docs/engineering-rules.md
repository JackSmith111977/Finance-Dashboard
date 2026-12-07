# 综合个人金融看板 — 工程管理与开发规范

> **更新日期**：2026-12-07 ｜ **适用范围**：`apps/finance-dashboard/`（独立开源应用仓库）
> 本文档确立本项目的 Git 协作、版本管理、注释与文档以及代码质量规范，所有后续模块开发与开源贡献均遵循本规范执行。

---

## 一、 Git 与开源仓库管理规则

### 1. 仓库边界与隔离
- `apps/finance-dashboard/` 为**独立的 Git 仓库**，与外部个人学习目录完全隔离。
- 应用源代码、工程配置以及**设计文档（`docs/`、`docs/diagrams/`）均公开纳入本仓库**，以便社区协作、架构理解与二次开发。

### 2. 入库清单与忽略红线
- **公开提交内容**：
  - 前端源码与配置（`web/`）
  - 后端源码、配置与迁移脚本（`api/`、含 `alembic/`）
  - 项目架构与模块设计文档（`docs/`、`docs/diagrams/*.drawio`、`docs/diagrams/*.png`）
  - 容器编排与工程规范（`README.md`、`docker-compose.yml`、`.env.example`、`.editorconfig`、`.gitattributes`、`.githooks/`）
- **严禁提交（强制 `.gitignore` 忽略，仅留本地）**：
  - 个人私有笔记与草稿：`docs/private/`、`local/`
  - 密钥与本地环境变量：`.env`、`.env.local`、`.env.*.local`、券商/MiniQMT/LLM 真实凭证（只允许提交 `.env.example` 占位模板）
  - 本地数据与日志：`pgdata/`、`*.csv`、`*.xlsx`、`*.parquet`、`*.log`、`*.tmp`
  - 依赖与构建产物：`node_modules/`、`.next/`、`out/`、`.venv/`、`.uv-cache/`、`__pycache__/`、`*.py[cod]`、`.pytest_cache/`、`.ruff_cache/`

### 3. 分支模型
采用简洁的 **单主干 + 短期特性分支** 模型：
- `main`：主干分支，**永远保持可构建、可测试、可运行**。
- 开发新垂直切片或修复缺陷时从 `main` 切出短期分支：
  - 新功能：`feat/<scope>-<desc>`（如 `feat/financials-metrics`）
  - 缺陷修复：`fix/<scope>-<desc>`（如 `fix/akshare-rate-limit`）
- 验证通过合入 `main` 后，及时删除已合并的短期分支；极小的文档或配置修正可直接提交到 `main`。

### 4. Commit 提交信息规范
统一采用 **Conventional Commits** 格式，由 `.githooks/commit-msg` 自动校验：

```text
<type>(<scope>): <简体中文简述>
```

- **`type`**（必填）：
  - `feat`：新增功能或业务能力
  - `fix`：修复 Bug
  - `docs`：设计文档、README 或架构图变更
  - `refactor`：既不新增功能也不修 Bug 的代码重构
  - `perf`：性能优化
  - `style`：纯代码格式调整（不影响逻辑）
  - `test`：补充或修改测试用例
  - `chore`：依赖升级、构建配置或工程杂项
  - `ci` / `build`：CI 流水线或打包部署配置
- **`scope`**（建议填写，对应模块化目录）：`web`、`api`、`assets`、`market`、`financials`、`watchlist`、`portfolio`、`quant`、`settings`、`mcp`、`db`、`infra`、`docs`。
- **示例**：
  - `feat(financials): 实现 A 股利润表单季拆分与 TTM 计算引擎`
  - `docs(arch): 补充总体架构 drawio 绘图与工程管理规范`

---

## 二、 版本管理规则

### 1. Monorepo 统一版本号（SemVer）
- 采用语义化版本 `vMAJOR.MINOR.PATCH`：
  - **演进期 `0.x.y`**：每完成一个垂直切片里程碑递增 `MINOR`（`v0.1.0` 全栈底座与自选/行情/配置闭环 → `v0.2.0` 财报分析模块 → `v0.3.0` 复盘/驾驶舱/MCP → `v0.4.0` 量化与扩展源）。
  - 切片内日常修 Bug 或微调递增 `PATCH`（如 `v0.1.1`）。
  - 核心投研闭环自用稳定并对外公开时发布 **`v1.0.0`**。
- **前后端版本同步**：`web/package.json`、`api/pyproject.toml` 与 Git Tag 保持同一版本号（并在后端 `/api/v1/health` 与前端配置页底栏展示）。

### 2. Git Tag 与发版记录
- 每个里程碑在 `main` 分支创建 **Annotated Tag**，将本版主要变更摘要写入 Tag 附注：
  ```bash
  git tag -a v0.1.0 -m "Slice 1: 全栈底座、自选观测、基础行情与外观配置闭环"
  ```

### 3. API 契约、数据库与指标口径版本
- **REST API**：路由统一使用 `/api/v1/...` 前缀；日常新增字段保持向后兼容，仅在破坏性重构时升级 `/api/v2/`；每次后端响应模型变更后，同步通过 `openapi-typescript` 更新前端 TS 类型。
- **数据库迁移（Alembic 铁律）**：严禁手工连 PostgreSQL 直接 `ALTER TABLE`；所有 Schema 变更必须通过 Alembic 生成可追溯迁移脚本，保证任意环境从空库执行 `alembic upgrade head` 均可完整还原。
- **金融口径版本（`formula_version`）**：`market.financial_metrics` 预留 `formula_version` 整数字段（初始为 `1`）。后续升级指标计算或排雷公式时递增版本号，系统即可精准识别并定向重算旧版本记录。

---

## 三、 注释与文档规则

### 1. 语言与书写原则
- 代码注释、Docstring 与项目文档统一使用**简体中文**；代码标识符、配置键、行业通用专业缩写（如 `ROE`、`TTM`、`OCF`、`FCF`、`adj_factor`）保留英文。
- **只写意图（Why）与金融口径，不写复述语法的废话**。

### 2. 金融计算与排雷逻辑“三要素注释铁律”
所有财务指标函数、排雷规则插件、量化信号计算逻辑，注释中必须明确写清以下 3 项：
1. **公式与统计口径**（如 ROE 分母采用期末净资产还是期初期末平均净资产；净利润采用归母还是扣非）
2. **边界与异常值处理**（分母 `<= 0`、新股不满 4 个季度无法计算 TTM 等场景的返回值约定）
3. **适用报表模板**（仅适用 `GENERAL` 一般企业，还是同时兼容银行/证券/保险）

### 3. 前后端注释格式规范
- **Python 后端（Google 风格 Docstring + Pydantic 描述复用）**：
  - 公开 Service 方法、插件基类与实现、核心计算函数统一编写 Google 风格 Docstring。
  - Pydantic Schema 字段统一填写 `Field(..., description="中文业务含义")`，同一份描述自动复用于 **代码阅读 + FastAPI OpenAPI 文档 + MCP Tool 给 AI 理解的参数说明**。
- **TypeScript 前端（TSDoc）**：
  - 公共组件 Props、自定义 Hooks（如 `useChartTheme`）与工具函数使用 `/** ... */` TSDoc 注释。
  - ECharts / KLineChart 的复杂配置选项旁附简短行内注释说明视觉或交互目的。

### 4. 标记注释约定
全仓库仅允许使用以下 3 类标准标记，禁止随意留无归属 `TODO`：
- `TODO(slice-x): ...` —— 明确归属计划切片（例如 `TODO(slice-2): 接入用户自定义排雷阈值`）
- `FIXME: ...` —— 已知缺陷，打里程碑 Tag 前必须清零
- `NOTE: ...` —— 关键反直觉业务或工程约束说明

### 5. 设计文档与图表规范
- **第一性原理与精炼原则**：所有设计文档必须从第一性原理出发，**仅保留直接服务于开发与决策的必要信息**；优先采用表格、字段契约、接口签名等**高密度结构化表达**，语言简练克制，省略调研过程、来源追溯与冗余铺垫。
- `docs/` 下文档文件统一使用**全小写 ASCII + `-` 连接**命名（如 `architecture.md`、`engineering-rules.md`、`module-financials.md`）。
- **架构图铁律**：项目内所有系统架构图、数据库 ER 图与模块流程图**统一采用 draw.io 绘制**（严禁使用 ASCII 绘图）；`.drawio` 可编辑源文件与导出高分 `.png`（建议 `--scale 2 --border 20 --embed-diagram`）存放在 `docs/diagrams/` 并直接嵌入 Markdown 文档。

---

## 四、 代码规范与自动化检查

### 1. 基础格式与全链路命名约定
- 根目录配置 `.editorconfig` 与 `.gitattributes`：全项目强制 `UTF-8`、`LF` 换行符、去除行尾空格、文件末尾保留空行；Python 使用 **4 空格缩进**，TypeScript / JSON / YAML / CSS 使用 **2 空格缩进**。
- **API JSON 全链路统一 `snake_case`**：PostgreSQL 列名 → SQLAlchemy 模型 → Pydantic Schema → REST API JSON → MCP 返回字段保持全链路 `snake_case` 一致，前端通过 `openapi-typescript` 生成强类型契约直接使用。
- **语言内命名习惯**：Python 遵循 PEP 8（模块/函数/变量 `snake_case`，类 `PascalCase`，常量 `UPPER_SNAKE_CASE`）；TypeScript 组件文件与类型用 `PascalCase`，Hooks/工具文件用 `kebab-case`，函数/变量用 `camelCase`。

### 2. Python 后端规范（`api/`）
- **静态检查与格式化**：使用 **`Ruff`**（统一承担 Lint 与 Format，行宽上限 `100`）+ **`Pyright`** 静态类型检查。
- **工程红线**：
  1. 公开 Service、Router 与插件方法必须补全类型注解。
  2. **所有金额、价格与财务计算严禁使用 `float`**，统一使用 Python `Decimal`（数据库映射为 `NUMERIC`）。
  3. 核心金融算法（单季拆分、TTM、杜邦/FCF 计算、排雷边界）与数据源字段清洗必须编写**离线 Mock 单元测试（`pytest`）**，不可强依赖实时联网运行。

### 3. TypeScript 前端规范（`web/`）
- **类型检查与工具链**：`tsconfig.json` 开启 `"strict": true`（禁止随意使用 `any`）；代码检查与格式化采用 **`ESLint`（`eslint-config-next`）+ `Prettier`（配合 `prettier-plugin-tailwindcss` 自动整理类名顺序）**。
- **工程红线**：
  1. 金融指标与排雷逻辑严禁下沉到前端计算，统一由后端 API 下发。
  2. ECharts、Lightweight Charts、KLineChart 等浏览器端图表组件统一封装在 `components/charts/`，显式声明 `'use client'` 并接入 `useChartTheme()` 联动配置中心。
  3. 所有价格、金额与百分比通过统一格式化工具渲染，数字展示统一附加 `tabular-nums` 等宽数字样式。

### 4. 自动化检查与 Git Hooks
仓库通过 `.githooks/`（激活配置 `git config core.hooksPath .githooks`）执行轻量本地卡点：
- **提交前自动检查（`pre-commit`，秒级）**：
  1. **防泄露红线**：硬拦截误放入暂存区的 `docs/private/`、`local/` 或 `.env*` 真实环境文件（放行 `.env.example`）。
  2. **增量检查**：工具就绪时，自动对暂存区 `.py` 文件运行 `ruff check` 与 `ruff format --check`，对 `web/` 下暂存区 `.ts/.tsx/.js/.jsx` 文件运行增量 ESLint 检查。
- **提交信息检查（`commit-msg`）**：校验首行是否符合 Conventional Commits 格式。
- **合入 `main` / 打 Tag 前全量验证**：运行 `pytest`、`pyright`、`tsc --noEmit`、`pnpm lint` 与 `next build`。
