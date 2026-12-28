# 综合个人金融看板 — 工程管理与开发规范

> **更新日期**：2026-12-14 ｜ **适用范围**：`apps/finance-dashboard/`（独立开源应用仓库）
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
  - 容器编排与工程规范（`README.md`、`docker-compose.yml`、`.env.example`、`.editorconfig`、`.gitattributes`、`.githooks/`、`.github/`）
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
- **GitHub Release 标题规范**：Release 标题严格与 Tag 名保持一致，采用纯版本号格式（如 `v0.2.2`、`v1.0.0`），不加破折号与副标题；详细变更说明写入 Release Body。
- **变更日志同步**：每次里程碑发版时，同步将根目录 [CHANGELOG.md](../CHANGELOG.md) 中的 `[Unreleased]` 归档至对应版本号，仅记录面向使用者的核心能力、金融口径调整与破坏性变更（不抄录琐碎 Commit）。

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
- `docs/` 下全局文档统一使用**全小写 ASCII + `-` 连接**命名（如 `architecture.md`、`engineering-rules.md`、`ui-ux-design.md`）；业务模块文档按模块建目录存放于 `docs/modules/<module>/`（含 `README.md` 索引与按关注点拆分的子文档如 `data-model.md`、`calculations.md`、`data-sync.md`、`api-contract.md`、`ui-spec.md`）。
- **架构图铁律**：项目内所有系统架构图、数据库 ER 图与模块流程图**统一采用 draw.io 绘制**（严禁使用 ASCII 绘图）；`.drawio` 可编辑源文件与导出高分 `.png`（建议 `--scale 2 --border 20 --embed-diagram`）按作用域分别存放在全局 `docs/diagrams/` 或模块 `docs/modules/<module>/diagrams/` 并直接嵌入 Markdown 文档。
- **ER 图统一制图约定**（与 [watchlist-er.drawio](modules/watchlist/diagrams/watchlist-er.drawio) 保持全站一致）：
  1. **纵向逐行字段排布**：`swimlane` 实体卡片内每个字段原则上**独占一行**（仅极少数强对称字段如 `created_at / updated_at` 可同行），统一采用 **`PK / FK / UK` 加粗键前缀 + 字段名 + 淡灰类型/约束** 纵向排布，底部以分隔线附唯一约束与索引摘要，严禁把多个字段横向拼成段落文本；
  2. **标准关系与乌鸦脚基数**：外键与关联统一使用正交折线 + **Crow's Foot 乌鸦脚端点**（`ERmandOne` / `ERzeroToMany` / `ERoneToMany`），实线表强制外键并标注 `ON DELETE` 策略，虚线表逻辑关联或派生重算；禁止直接交付未排版的 Mermaid 默认样式；
  3. **画布骨架与视觉语义**：统一顶栏 `MeowFin` 主副标题、`Microsoft YaHei` 字体、Schema 泳道大框与底部图例，按语义区分颜色（已有锚点灰蓝 `#e2e8f0/#64748b`、当期新建深蓝 `#dbeafe/#2563eb`、后续预留绿虚线 `#d1fae5/#059669`、个人域紫 `#ede9fe/#7c3aed`）；导出前须视觉验收无截断、无压字与跨表穿线。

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
  2. 通用 ECharts 等浏览器端图表封装统一放在 `components/charts/`，强交互业务专属图表（如 K 线/分时/估值分位带）可内聚在 `features/<module>/components/`；均须显式声明 `'use client'` 并接入 `useChartTheme()` 联动配置中心。
  3. 所有价格、金额与百分比通过统一格式化工具渲染，数字展示统一附加 `tabular-nums` 等宽数字样式。
  4. **组件与模块体量红线**：单个 `.tsx` 组件文件建议 `<= 250` 行、硬上限 `400` 行；单个逻辑 Hook / 工具 `.ts` 文件上限 `300` 行（纯静态 Mock 种子数据除外）。超限时必须按「页面/容器编排壳 + 独立展示子组件 + 状态/数学 Hook 与纯函数」拆入特性子目录，严禁堆砌千行单文件。

### 4. 自动化检查与 Git Hooks
仓库通过 `.githooks/`（激活配置 `git config core.hooksPath .githooks`）执行轻量本地卡点：
- **提交前自动检查（`pre-commit`，秒级）**：
  1. **防泄露红线**：硬拦截误放入暂存区的 `docs/private/`、`local/` 或 `.env*` 真实环境文件（放行 `.env.example`）。
  2. **增量检查**：工具就绪时，自动对暂存区 `.py` 文件运行 `ruff check` 与 `ruff format --check`，对 `web/` 下暂存区 `.ts/.tsx/.js/.jsx` 文件运行增量 ESLint 检查。
- **提交信息检查（`commit-msg`）**：校验首行是否符合 Conventional Commits 格式。
- **合入 `main` / 打 Tag 前全量验证**：本地或 CI 运行 `pytest`、`pyright`、`tsc --noEmit`、`pnpm lint`、`pnpm format:check` 与 `next build`。
- **实机浏览器冒烟核验（高价值 UI/交互改动）**：涉及布局、图表/SVG 渲染、浮层定位或异步加载状态机的里程碑改动，若环境具备浏览器能力，交付前须对受影响页面做一次实机冒烟核验（控制台零报错、核心视觉无截断/重叠、加载与空态闭环正确）；纯算法、文案或局部重构免跑。

### 5. CI/CD 流水线与后续演进计划

#### 当前已落地：基础质量门禁 CI（`.github/workflows/ci.yml`）
- **触发条件**：`push` 至 `main`、`pull_request`（目标 `main`）及手动 `workflow_dispatch`；开启同分支并发自动取消（`cancel-in-progress: true`），权限收敛为只读（`contents: read`）。
- **并行检查矩阵**：

| Job | 运行环境与依赖缓存 | 门禁步骤 |
|---|---|---|
| **`backend`** | `ubuntu-latest` + `uv`（缓存 `api/uv.lock`）+ Python `3.12` | `uv sync --locked --group dev` → `ruff check .` → `ruff format --check .` → `pyright` → `pytest -v`（离线单测） |
| **`frontend`** | `ubuntu-latest` + `pnpm 12` + Node `22`（缓存 `web/pnpm-lock.yaml`） | `pnpm install --frozen-lockfile` → `pnpm format:check` → `pnpm lint` → `pnpm typecheck` → `pnpm build` |

#### 待建设流程（CI/CD 演进 Roadmap）

| 阶段 | 能力项 | 目标与触发时机 | 当前状态 |
|---|---|---|---|
| **Phase 2** | **PR 阶段 AI 自动代码审查** | 在 `pull_request` 上针对 diff 自动审查金融口径（严禁 `float`、双时间轴）、架构红线与组件体量，仅输出 Review 建议，不自动合入 | `TODO` |
| **Phase 3** | **OpenAPI 契约漂移校验** | CI 导出后端 `openapi.json` 并比对 `web/src/lib/api/schema.d.ts`，防止前后端类型失步 | `TODO` |
| **Phase 4** | **PostgreSQL 迁移与集成回归** | 在 CI 启动 PostgreSQL 16 Service Container，验证空库 `alembic upgrade head` 与核心仓储集成测试 | `TODO` |
| **Phase 5** | **Tag 发版自动化** | 推送 `v*.*.*` Tag 时自动提取 `CHANGELOG.md` 对应章节生成 GitHub Release 草稿 | `TODO` |

---

## 五、 日志与可观测性规范

### 1. 选型与核心红线

- **后端实现选型**：采用 Python 标准库 `logging` + `contextvars` + 轻量自定义 `JSONFormatter`（零新增第三方日志依赖，统一接管 `uvicorn` / `APScheduler` 日志）。
- **双格式输出**：终端 `stdout` 输出精炼单行便于人眼扫读；文件落盘统一 **JSON Lines（`.jsonl`）**，便于脚本检索与 `/data-ops` 面板消费。
- **全链路 `trace_id` 串联**：HTTP 请求、定时同步任务与未来 MCP 调用入口均生成唯一 `trace_id`，经 `contextvars` 穿透 Service / Provider / 熔断器全链路，并通过 HTTP 响应头 `X-Trace-Id` 透传前端。
- **打点边界铁律**：只打“入口出入、外部调用与状态跃迁”，**严禁在逐行行情或指标计算循环中刷 `INFO`**。
- **脱敏红线**：严禁打印数据库密码、Token、代理凭据，以及未来持仓模块的绝对金额与真实账号（仅允许记录脱敏标识或数量）。

### 2. 日志分级语义（严格 4 级）

| 级别 | 严格语义 | 典型触发场景 |
|---|---|---|
| `DEBUG` | 细粒度排错（默认关闭，`LOG_LEVEL=DEBUG` 开启） | 单个指标耗时、内存缓存命中、`/health` 探活 |
| `INFO` | 正常关键业务事件与状态跃迁 | 服务启停、HTTP 访问汇总、同步任务起止统计、熔断恢复 `CLOSED`、写操作审计 |
| `WARNING` | **预期内的限流、降级与自愈**（系统未崩溃，需关注） | `TRANSIENT` 触发 L1 微重试、`RATE_LIMITED` 触发熔断 `OPEN`、L1 切备源、L2 旧数据降级、除权因子自动修复、`UNKNOWN_METRIC` 降级、慢接口（`> 1000ms`） |
| `ERROR` | **非预期失败或上游契约破坏**（需人工排查） | 未捕获 `500`、PostgreSQL 异常、`DataParsingError` 上游改版、全通道失败且无旧值兜底 |

### 3. 统一 JSONL 信封与必打点事件目录

- **JSONL 基础信封**：每条记录固定包含 `ts`（ISO-8601 UTC）、`level`、`event`（`snake_case` 事件码）、`trace_id`、`logger`、`msg`，扩展维度统一收口于 `fields`。
- **5 个黄金观测面事件**：

| 观测面 | 固定 `event` 码 | 级别 | 核心 `fields` 字段 |
|---|---|---|---|
| **HTTP 入口** | `http.request` / `http.slow_request` | `INFO` / `WARNING` | `method, path, status_code, elapsed_ms`（`> 1000ms` 升 `WARNING`；`/health` 降 `DEBUG`） |
| **数据源调用** | `provider.call` / `provider.retry` / `provider.fallback` | `INFO` / `WARNING` | `provider, domain, data_type, asset_id, rows, elapsed_ms, attempt, error_class, fallback_to` |
| **域名熔断器** | `breaker.transition` | `WARNING` / `INFO` | `domain, from_state, to_state, cooldown_sec, reason`（仅状态跃迁时打点） |
| **同步任务与修复** | `sync.job.start` / `sync.job.finish` / `sync.adj_factor.repaired` | `INFO` / `WARNING` | `scope, total, ok, failed, skipped, elapsed_ms` / `asset_id, old_factor, new_factor` |
| **降级与预热告警** | `sync.spot_batch.failed` / `market.overview.spot_turnover_fallback` / `sync.probe.failed` / `sync.intraday.warmup_failed` | `WARNING` | `asset_id, asset_type, count, provider`（批量快照空缓存降级、两市成交额回退日线、最新交易日探测失败、分时预热空缓存降级） |
| **写操作审计** | `audit.write` | `INFO` | `actor`（`web` / `mcp` / `scheduler`）, `user_id, action, target` |

- **前端轻量配合（`web/`）**：API 请求封装层统一捕获响应头 `X-Trace-Id`，失败提示展示 `error_code` + `trace_id`；开发环境输出带模块前缀的控制台日志，不引入重型第三方埋点 SDK。

### 4. 本地落盘与轮转策略

- **存放路径**：`apps/finance-dashboard/api/logs/`（已纳入 `.gitignore`，永不提交 Git）。
- **双文件分流轮转**：
  - `api/logs/app.jsonl`：`INFO+` 全量结构化日志，按天轮转，保留 **14 天**。
  - `api/logs/error.jsonl`：`WARNING+` 限流、降级与异常汇总，按天轮转，保留 **30 天**。
