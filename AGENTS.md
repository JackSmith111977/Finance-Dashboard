# MeowFin (`apps/finance-dashboard`) Agent 索引

> 本文件为独立 Git 开源仓库全景索引；不重复正文，动笔前先按场景读对应规范与现有底座。

## 1. 仓库全景与常用校验

| 目录 / 工具 | 职责与边界 | 本地校验命令（Windows） |
|---|---|---|
| `api/` | FastAPI + PostgreSQL + Alembic | `.\.venv\Scripts\ruff check .` / `pyright` / `.\.venv\Scripts\pytest -q` |
| `web/` | Next.js 15 + React 19 + ECharts 6 | `.\node_modules\.bin\{prettier,eslint,tsc,next}.cmd`（避开沙箱内 `pnpm exec`） |
| `docs/` | 总体架构、工程规范、UI 设计与模块文档 | 按下表索引按需查阅 |
| `.githooks/` | `pre-commit` / `commit-msg` 提交拦截 | Conventional Commits：`<type>(<scope>): <简体中文简述>` |

## 2. 规范文档索引（动笔前必读）

| 任务场景 | 必读文档 |
|---|---|
| 全局架构与分层边界 | [docs/architecture.md](docs/architecture.md) |
| Git / 版本 / 三要素注释 / ER 图规范 | [docs/engineering-rules.md](docs/engineering-rules.md) |
| UI 风格、Tokens、加载态与图表契约 | [docs/ui-ux-design.md](docs/ui-ux-design.md) |
| 全站指标百科词典与挂载规范 | [docs/glossary.md](docs/glossary.md) |
| 业务模块需求与契约 | `docs/modules/<module>/`（如 [watchlist/](docs/modules/watchlist/)、[financials/](docs/modules/financials/)） |

## 3. 已有工程底座指针（先复用，不重造）

- **前端设计系统与布局**：样式 Token 与工具类见 [globals.css](web/src/app/globals.css)；同级页面字号、边距与结构参照 [features/watchlist/](web/src/features/watchlist/)。
- **前端通用原语与 API**：加载反馈见 [loading-feedback.tsx](web/src/components/ui/loading-feedback.tsx)；指标百科词典与 Portal 浮卡见 [glossary/](web/src/lib/glossary/) 与 [glossary-tip.tsx](web/src/components/ui/glossary-tip.tsx)；图表主题与画布见 [use-chart-theme.ts](web/src/lib/charts/use-chart-theme.ts) 与 [echarts-canvas.tsx](web/src/components/charts/echarts-canvas.tsx)；请求封装与类型见 [client.ts](web/src/lib/api/client.ts) 与 [schema.d.ts](web/src/lib/api/schema.d.ts)。
- **后端韧性与迁移**：限流/熔断/重试见 [resilience.py](api/app/core/resilience.py)；Schema 变更走 [api/alembic/](api/alembic/)；OpenAPI 契约导出见 [api/openapi.json](api/openapi.json)。
- **ER 图视觉范式**：新增或修改数据库 ER 图统一对齐 [watchlist-er.drawio](docs/modules/watchlist/diagrams/watchlist-er.drawio)。

## 4. 高频硬红线

1. **先读后写**：开发前先按上表核对规范与已有底座，严禁发明 `globals.css` 未声明的 CSS Token。
2. **UI 与加载一致性**：卡片用 `.surface-card` + `--card-padding`/`--grid-gap`，数值用 `.num-tabular`；加载态统一使用 `loading-feedback`，业务组件禁止裸用 `Loader2`。
3. **图表与实机验收**：图表与分析卡片须具备参考基准/结论呈现及防截断配置；涉及布局、图表、浮层或异步加载状态机的改动，若环境具备浏览器能力，交付前须做一次实机冒烟核验（控制台零报错、视觉无截断/重叠、加载与空态闭环正确）。
4. **体量与边界**：前端单文件 `.tsx <= 400` 行、非 mock `.ts <= 300` 行，零 `any`；财务指标与排雷计算严格收敛在后端。
5. **契约与迁移同步**：数据库结构变更必须走 Alembic；后端响应模型变更后同步更新 `api/openapi.json` 与 `web/src/lib/api/schema.d.ts`。
6. **提交审批**：未经用户明确确认，不执行 `git commit` 或 `git push`。
