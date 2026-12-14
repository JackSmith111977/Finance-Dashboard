# 变更日志（Changelog）

本文件参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格并遵循 [语义化版本（SemVer）](docs/engineering-rules.md#二-版本管理规则) 维护。

> **维护原则**：仅按里程碑版本记录**面向使用者的核心能力、金融口径调整、重要修复与破坏性变更**，不逐条流水账抄录日常 Git Commit。

---

## [Unreleased]

---

## [0.1.1] - 2026-12-14

> **看盘专业化增强（`v0.1.1`）**：全市场行业热力图 + 自选热力图、常驻双副图右侧控件与 K 线三态点击交互。

### Added

- **全市场行业热力图与自选热力图（Apache ECharts Treemap）**：
  - 后端新增 `GET /api/v1/market/heatmap/industries`（同花顺行业汇总 + 东财回退，盘中 60s / 盘后 6h 内存缓存）与 `GET /api/v1/market/heatmap/industries/{board_name}`（行业成分股下钻）；
  - 前端在 `/watchlist` 顶部大盘概览区新增「指数 / 全市场热力图」Tab（支持成交额/股票数/等权切面积、点击行业块下钻成分股与展开大图）；自选工具栏新增「表格 / 热力图」一键切换，支持按行业 / 按自选分组 / 平铺三类切分与多周期涨跌幅着色。
- **标的详情页图表专业化升级**：
  - 新增 `MA10 / MA120 / MA250`、`BOLL(20,2)`、**对数坐标（Log Scale）**、`15分 / 30分 / 60分` 分钟 K 线、**标的对比叠加**（归一化收益曲线）以及持久化至 `workspace.user_asset_meta.price_levels`（Alembic `20261214_0003`）的**自定义水平支撑/压力参考线**；
  - 后端 `MetricRegistry` 新增 `amplitude_1d`（当日振幅）与 `drawdown_52w_high`（距 52 周高点回撤），`AssetSummaryDTO` 透出 `industry_name`。
- **K 线左键三态点击状态机与 Portal 透明可拖动浮卡容器**：
  - 支持「自由浏览（S0）→ 单击固定单柱（S1，翡翠绿锁定竖线 + 允许 Y 轴自由滑动量价）→ 再点另一天替换为区间统计（S2，蓝色双边抓手可拖拽微调区间）→ 再点任意柱复原」；
  - 浮卡容器升级为 `React Portal (fixed z-50)` 透明壳体并支持顶部把手自由拖动，K 柱详细数据卡片底部支持点击或按 `E` 键展开/收起当日副图指标（`VOL/MA5/MA10`、`MACD`、`RSI`、`KDJ`、`换手率`）。

### Changed

- **K 线工具栏减负与常驻副图右侧控件**：移除顶部工具栏全部副图按钮；主图底部常驻成交量区（含 `VOL-MA5/MA10` 与右侧量额刻度），下方常驻第二技术副图（默认 `MACD`，可切 `RSI / KDJ / 换手率` 或收起），控件统一归置于右侧 `140px` 对齐区；加长横纵坐标无级调节滚轮并细化阻尼步进。

---

## [0.1.0] - 2026-12-14

> **Slice 1（自选观测全栈闭环）** 首个里程碑版本。

### Added

- **基础 GitHub Actions CI 门禁（`.github/workflows/ci.yml`）**：覆盖后端（`ruff check` / `ruff format --check` / `pyright` / 离线 `pytest`）与前端（`prettier` / `eslint` / `tsc --noEmit` / `next build`）双 Job 并行自动化校验。
- **Windows 一键启停脚本（`start.bat` / `start-dev.bat` / `stop.bat`）**：支持自动清理历史残留进程树、非项目进程端口冲突自动顺延并联动代理地址、自动检测 Docker/PostgreSQL 与 Alembic 迁移状态，以及按源码变更指纹智能跳过重复 `next build`。
- **腾讯批量实时行情首包**：接入 `qt.gtimg.cn` 批量接口（单次最多 50 只标的，按 `SPOT:{asset_id}` 独立缓存），首包即返回当日实时现价、涨跌幅与沪深两市当日实时成交额。
- **全栈工程与主题底座**：搭建 `Next.js (App Router)` + `FastAPI` + `PostgreSQL`（双 Schema `market` / `workspace`）Monorepo 底座，落地 `studio-minimal` 双模式皮肤、字体与涨跌色配置引擎（[ui-ux-design.md](docs/ui-ux-design.md)）。
- **数据库模型与可观测性**：完成 7 张核心业务表 ORM 与 Alembic 迁移（含 `workspace.trade_records`、`tags JSONB`）；接入全链路 `X-Trace-Id` 追踪与 `.jsonl` 双流脱敏日志。
- **多通道数据同步与计算引擎**：落地 `AKShareProvider`（`sina` / `tx` / `em_datacenter` / `em_push2` / `csindex` / `legulegu` 6 域名三态熔断、L1/L2 重试回退与 `APScheduler` 调度）；实现等比前后复权、多周期先复权聚合引擎及可插拔 `MetricRegistry`（收益率、估值分位红绿灯、目标价与提醒求值）。
- **REST API 与前后端联调**：交付 6 组 **23 个**强类型 REST 端点与 OpenAPI TS 同步，完成自选页、标的详情页（双轴无级缩放 K 线、柱内夹紧定位、右键买卖点标注与三层未复权校验）及 `/data-ops` 任务水位/熔断重置/`.jsonl` 日志中心。
- **性能与交互体验**：落地全市场固定行高（`48px`）虚拟列表与无限滚动检索（覆盖 7,800+ 标的）；实现交易时段动态 TTL + 64 槽 K 线 LRU 与前端 4 级分级缓存，以及 `Studio Minimal` 分层加载反馈与切股全状态重置。

### Changed

- **首屏三层并行化改造**：前端解除 `/health` 与 `liveDetail` 串行门控并缩短 `SYNCING` 轮询至 `max(1500ms, retry_after_sec×1000)`；后端 6 组路由改用同步 `def` 交由 AnyIO 线程池调度、消除 `DailyQuote` N+1 与全表扫描；`SingleflightCoordinator` 拆分为快池（8 线程）/ 重池（3 线程）并改用 `RLock` + 锁外回调防死锁；域名熔断器升级为差异化 `BoundedSemaphore`（`sina 4` / `tx 3` / `legulegu·em_dc·csindex 2` / `em_push2 1`）与令牌桶错峰（实测 `T=0` 并发首包 `3068.7ms`、`8862ms` 全量分时 `READY`）。
- **盘中虚拟当日行融合与二次补拉**：盘中以 `SPOT:{asset_id}` 优先（分时 bars 兜底）合成虚拟当日行并截取当日分时片段，新增每日 `16:45` 二次补拉任务（`daily_watched_pool_catchup`）兜底上游盘后延迟。
- **全局 `asset_id` 实盘口径**：统一采用 `<SYMBOL>.<EXCHANGE>`（如 `600519.SSE`、`000001.SSE`、`399001.SZSE`、`515220.SSE`），联合 `(market, asset_type, symbol)` 唯一约束隔离跨类型同码冲突。
- **大盘全市场概览源**：由局部自选库聚合升级为乐咕全市场涨平跌（`stock_market_activity_legu`）与腾讯源两市总成交额（`qt.gtimg.cn` 批量快照为主、`stock_zh_a_hist_tx` / `em_push2` 备选）实时快照。

### Fixed

- **新交易日同步与实时成交额修复**：修复新交易日后端未主动探测拉取当日数据的问题（增加 `000001.SSE` 近 15 日双重加锁探测），并将大盘两市总成交额升级为当日实时口径。
- **涨跌幅与昨收修复**：针对 Sina 日线不返回 `prev_close` / `change_pct` 导致的 `0.00%` 问题，新增入库前与读取层除权安全推导（`prev.close × prev.adj_factor / curr.adj_factor`），并完成 PostgreSQL **50,931** 行存量历史数据回填。
- **上游兼容性与防阻塞**：适配 `AKShare 1.20.44~1.20.76` 接口更名，修正空行情标的误触估值接口、接口契约异常直接归入 `INVALID_TARGET`、`Singleflight` 微秒级瞬时完成重入死锁及懒加载 `akshare` 后误跳过批量实时行情的缺陷。
