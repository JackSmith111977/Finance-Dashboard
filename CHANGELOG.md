# 变更日志（Changelog）

本文件参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 风格并遵循 [语义化版本（SemVer）](docs/engineering-rules.md#二-版本管理规则) 维护。

> **维护原则**：仅按里程碑版本记录**面向使用者的核心能力、金融口径调整、重要修复与破坏性变更**，不逐条流水账抄录日常 Git Commit。

---

## [Unreleased]

---

## [0.2.2] - 2026-12-28

> **全站指标百科、同步提速与复权/除权校准加固（`v0.2.2`）**：落地 5 领域 66 条全站金融指标百科（Portal `?` 浮卡 + 侧栏速查弹窗 + `/settings` 开关）与左上角动态标的毛玻璃胶囊；将全市场广度升级为 `cls -> em_push2 ulist -> legulegu` 三级极速降级与 24h 保底快照（10 桶域名熔断）；全面提速财报/分红同步并根治空结果 `SYNCING` 死循环；修复 ETF 累计分红差分、盘中除权虚拟因子、送转稀释股息率、前复权振幅与复权区间 VWAP 共 5 项计算口径，并在 `/data-ops` 提供按需 `full_refresh` 原地校准。

### Added

- **全站金融与统计指标百科系统（新手友好工程）**：
  - 建立 5 大投研领域（行情盘面与盘口 / 估值与统计分位 / ETF 与成分穿透 / 技术指标与筹码 / 财报五维与分红）共 66 条结构化百科词典（[web/src/lib/glossary/](web/src/lib/glossary/index.ts)），每条包含「一句话大白话 + 计算公式 + MeowFin 实测口径与误区提示」，并统一替换财报模块原纯 CSS 提示为单一事实来源；
  - 新增基于 React Portal 自动避让视口边界的 `<GlossaryTip />` 浮卡（悬停 180ms 预览、点击固定/取消固定、点外部或 `Esc` 关闭，点击自动阻断冒泡不影响表头排序）与左侧导航栏「指标百科」总览检索弹窗（[glossary-browser-modal.tsx](web/src/components/ui/glossary-browser-modal.tsx)）；
  - 在 `/settings` 新增「投研辅助 · 指标百科提示」全局开关（`showGlossaryTips`，默认开启，进阶用户可一键隐藏全站行内 `?` 图标）；遵循视觉克制原则，在自选表列头、市场温度条、个股/ETF 抬头指标、成分股穿透、K 线复权/对数/对比 HUD/盘口/筹码/副图、估值分位带、财报五维与经营分红页面精准挂载非自解释指标提示。
- **右上角全局搜索收口与左上角动态标的毛玻璃胶囊**：将全局搜标的胶囊移至右上角与亮/暗主题圆钮并列（下滚向右平滑缩圆）；左上角升级为动态上下文毛玻璃胶囊（[floating-context-store.ts](web/src/components/layout/floating-context-store.ts)），在标的详情页滚过顶部大抬头后平滑渐显「标的名称 · 代码 · 现价 · 涨跌幅」（点击一键平滑回顶，滚回顶部自动收起）。

### Fixed

- **修复 ETF 复权因子「累计分红误当单次分红」及 4 项除权/统计计算口径缺陷**：
  - `compute_etf_adj_factors`（[normalizers.py](api/app/plugins/providers/normalizers.py)）严格区分单次分红与新浪 `累计分红` 字段，对累计序列按日期升序相邻差分后再反推复权因子，彻底消除有分红 ETF（如上证 50ETF `510050`）在除权日出现假暴涨与复权因子滚雪球失真；`sync_asset_daily_quotes` 与 `POST /api/v1/sync/trigger` 新增通用 `full_refresh` 参数并在 `/data-ops` 提供按需全量历史重刷（支持关注池与指定单标的原地校准复权因子与送转股息率，不删旧行）；
  - 盘中虚拟当日行 `synthesize_virtual_today_from_spot`（[helpers.py](api/app/modules/market/helpers.py)）改为优先使用交易所权威除权昨收 `spot.prev_close` 并自动推导除权日临时复权因子，修复除权日盘中假暴跌与市值/估值错缩；
  - `compute_ttm_dividend_yield_series`（[operations_sync.py](api/app/modules/financials/operations_sync.py)）增加送转股累计股本稀释折算，消除跨 10 送/转 10 窗口 TTM 股息率翻倍失真；`compute_amplitude_1d` 改为前复权除权安全口径；
  - 前端复权 K 线区间测距 `calcRangeMeasureStats`（[technical-indicators.ts](web/src/features/watchlist/components/market-chart/technical-indicators.ts)）在前/后复权模式下改用复权典型价成交量加权均价，确保均价与复权 K 线处于同一坐标系。
- **修复无分红 ETF 与空财报同步永久卡「加载中」死循环**：调整 `evaluate_operations_sync_need` 与 `evaluate_financial_sync_need` 判定顺序，优先检查 `SyncState.status == "SUCCESS"` 冷却窗（空结果采用 24h 复检冷却），杜绝无分红 ETF / 次新股反复触发 3 秒 `SYNCING` 轮询死循环。
- **修复首页市场温度条显示「涨 0 平 0 跌 0」并升级三级极速通道**：针对乐咕接口改版失效，将全市场涨平跌升级为 **`cls` 财联社（0.26s 主源，含涨跌停）→ `em_push2 ulist`（0.27s 备源）→ `legulegu`（兜底）** 三级降级链，新增最近 24h 有效快照保底与异常态「暂不可用 · 重试」提示，并纳入开机补偿与盘后定时预热调度。
- **显著提升财报与分红接口同步及响应速度**：财报首次增量窗口调整为近 20 期（5 年完整年报+季报）并改为 `bs / is / cf` 三表并发抓取（同步优化 `em_f10` 并发度与单次超时，首次同步从 25–35s 压至 ~4–5s）；`backfill_ttm_dividend_yield` 改为 PostgreSQL 单条批量 `UPDATE ... FROM (VALUES ...)` 消除数千次逐日 DB 往返；后台重同步池扩充至 `heavy_workers = 6`；前端财报看板移除冗余 `/summary` 首屏并发查询并将同步轮询间隔缩短至 `1.5s`。
- **修复历史估值分位带首次加载误显「暂无有效样本」**：后端 `get_asset_kline(include_valuation=true)` 感知 `DAILY_QUOTE`/`VALUATION` 后台同步状态并按需触发估值补采，在估值落库前返回 `sync_status = "SYNCING"` 且不污染 LRU 缓存；前端同步联动 3 秒自动轮询并在缺少历史序列时展示居中加载环，同步完成后自动无缝绘制分位带。

---

## [0.2.1] - 2026-12-24

> **Slice 2 经营与分红、TTM 股息率反哺与全站统一检索（`v0.2.1`）**：落地 `market.revenue_breakdowns`、`market.dividends` 两表及多源主营/分红同步，实现近 365 天除权滑窗按列反哺 `daily_quotes.dividend_yield`，交付详情页「经营与分红 / 分红与跟踪」Tab 与全站统一标的搜索弹窗（支持就地 `+ 新建分组` 加自选），并预置 `/financials/peers` 对比底座供下一独立对比工作台 Slice 复用。

### Added

- **Slice 2（`v0.2.1`）主营业务构成、历史分红送配与 TTM 股息率反哺**：
  - 落地 `market.revenue_breakdowns`、`market.dividends` 表与 Alembic 迁移 `20261223_0006`（`UNIQUE NULLS NOT DISTINCT` 约束与索引），接入东财主营构成（`em_f10`）、巨潮→东财个股分红降级链（`cninfo -> em_f10`）与新浪 ETF 累计分红升序差分（`sina`）；
  - 实现 `backfill_ttm_dividend_yield` 双指针 `(T - 365天, T]` 滑窗计算引擎，分红落库后按列反哺 `market.daily_quotes.dividend_yield`，点亮详情页、自选表与同业对比中的真实 TTM 股息率；
  - 新增 4 个 REST 端点（`revenue-breakdown` / `dividends` / `operations/sync` / `financials/peers`，全站增至 8 组 39 端点）并同步 `api/openapi.json` 与 `web/src/lib/api/schema.d.ts`；后端预置 `/financials/peers` 对比接口（融合腾讯批量实时估值快照与近 365 天分红兜底），为下一独立「多标的横向对比工作台」Slice 奠定底座；
  - 前端新增 `web/src/features/operations/` 接入 `/asset/[assetId]`「经营与分红 / 分红与跟踪」Tab，聚焦主营构成多期 100% 堆叠图与分部毛利率表、年度派现柱图与分红时间轴（各业务卡片内聚独立数据水位与刷新按钮，ETF 未分红场景提供明确金融口径说明）；
- **全站统一标的搜索弹窗与就地新建自选分组**：
  - 抽离通用 [asset-search-picker-modal.tsx](web/src/features/watchlist/components/asset-search/asset-search-picker-modal.tsx)（虚拟滚动、无限分页、键盘导航、全市场拼音/代码检索），供顶栏 `Ctrl+K` 与 K 线叠加对比统一复用（并预留给后续独立对比工作台），同步将 `global-search-modal.tsx` 拆瘦至 196 行；
  - 顶栏搜索弹窗底部分组选择条新增 **`+ 新建分组`** 内联输入，支持搜索标的时一步创建新分组并自动勾选加入自选。

### Fixed

- **防御 `pandas.NaT` 泄漏至 PostgreSQL 日期列**：在 `parse_report_date` 与 `parse_cninfo_report_period` 中拦截 `NaTType` 并校验 `1900..2100` 年份范围，彻底避免巨潮分红空日期触发 `psycopg.DataError: date too large`。

---

## [0.2.0] - 2026-12-23

> **Slice 2 财报分析全栈底座与客观五维全景看板（`v0.2.0`）**：落地三表双库模型（`financial_statements` / `financial_metrics`）、`em_f10 -> sina -> ths` 三源降级抓取与 `FORMULA_VERSION = 2` 量化校准计算引擎，交付客观五维财报全景看板与三表钻取，并同步修复估值红绿灯口径、资产双环一致性与利润桑基图截断问题。

### Added

- **Slice 2（`v0.2.0`）财报分析全栈模块与交互式体检看板**：
  - 落地 `market.financial_statements`、`market.financial_metrics` PostgreSQL 表与 Alembic 迁移 `20261218_0005`（同步扩展 `market.sync_states.data_type`），实现 `em_f10 -> sina -> ths` 三通道自适应降级抓取、`em_f10`/`ths`/`cninfo` 域名熔断限流桶、保护性分表 `UPSERT` 与全链路 `Decimal` 多口径引擎（`FY` / `SINGLE_Q` / `TTM` / `CUMULATIVE`）；
  - 交付 4 个核心 REST 端点（`summary` / `metrics` / `statements` / `sync`）并刷新 OpenAPI TS 契约；前端新增 `web/src/features/financials/` 接入 `/asset/[assetId]`「财报分析」Tab，覆盖 30 秒体检雷达与排雷红绿灯、趋势与利润流向桑基图、资产负债双环结构与偿债安全垫、现金流与杜邦 ROE 环比归因、原始三表钻取及整页零请求年份联动。
- **工作区 Agent 全景索引规范**：新增 [AGENTS.md](AGENTS.md) 作为独立开源仓库最小全景索引，固化文档索引、已有底座指针与工程红线。

### Changed

- **财报计算引擎升级至 `FORMULA_VERSION = 2` 并补齐客观五维指标**：
  - 修复 7 项数据科学/会计口径缺陷（净现金企业 `ROIC` 改用含现金稳健口径、杜邦三因子改用 `parent_net_margin` 严格闭合、`TTM` 期初存量改取上年同期、`CUMULATIVE` 周转天数按 `Q1=90/H1=180/Q3=270/FY=365` 动态匹配、跨零归母净资产 `ROE` 硬守卫置空、金融模板利息净收入/管理费自动回退、`financial_investments` 新金融工具准则科目求和聚合及权益双向反推）；
  - 零迁移补齐 `roa`、四费细分率、`revenue_cagr_3y`/`profit_cagr_3y`、`sloan_accrual_ratio`、`capex_to_ocf`、`investing/financing_cash_flow`、`net_cash`、`payable_turnover_days`（DPO）、`cash_conversion_cycle`（CCC）、`contract_liab_to_revenue`、`receivable_yoy`、`inventory_yoy`。
- **财报前端升级为「客观五维全景看板」**：移除主观 `0~100` 总分、等级裁决与打分雷达，重构为「顶部 6 格客观核心快照（近 5 期中位参照）+ 会计事实勾稽核查 + `①~⑤` 五维锚点导航」（盈利与回报 / 成长动能 / 现金流与盈利质量 / 资产结构与偿债安全 / 营运效率与产业链地位），全部文案改为客观事实归因。

### Fixed

- **统一详情页抬头与历史估值分位带 `PE-TTM` / 红绿灯口径**：将后端 `_resolve_valuation_zone` 红绿灯阈值与文档/前端对齐至 `0.20 / 0.80`；详情估值 K 线开启盘中实时缩放并与抬头共享最新截面，修复亏损股（负 PE）取历史旧正值导致抬头与下方分位带不一致的问题。
- **修复资产负债双环饼图与资产负债表科目一致性**：在非银行与银行模板全面拆出表内独立叶子资产科目（含金融资产投资、预付款项、长期股权投资等），修复缺失 `parent_equity` 时优先以 `total_equity - minority_equity` 反推，在原始资产负债表补全派生负债行并为双环切片透出 `composition` 表内科目说明。
- **修复利润流向桑基图顶部与右侧文字截断**：后端过滤 0 值未连线孤立节点，前端取消 `top` 位置并预留 `right: 132px` 安全槽位及 `moveOverlap: "shiftY"` 防重叠排版。

---

## [0.1.4] - 2026-12-18

> **MeowFin 品牌焕新与看盘体验收官（`v0.1.4`）**：正式启用 MeowFin 品牌标识与 README 视觉改版，落地 A 股 241 槽全交易日分时轴、个股详情盘中 30s 自动刷新、详情页自选快捷巡检切换条与个股日 K CYQ 筹码分布，并彻底修复 OHLC 盘面对齐、自选表 `SYNCING` 死循环、主副图左端错位与 Windows 启动产物污染。

### Added

- **MeowFin 品牌视觉资产与 README 全新改版**：引入 [brand/](docs/assets/brand/) 自适应明暗 Lockup Logo、应用图标、动态 CI/版本徽章与真机界面画廊（[screenshots/](docs/assets/screenshots/)），全面重构 [README.md](README.md) 视觉导览。
- **标的详情页自选快捷巡检切换条（跨路由分组持久化）**：
  - 新增 [asset-watchlist-switcher.tsx](web/src/features/watchlist/components/asset-detail/asset-watchlist-switcher.tsx) 挂载至 [asset-detail-header.tsx](web/src/features/watchlist/components/asset-detail-header.tsx) 顶部导航区，替代会压缩主图画布的冗余分屏；支持当前序号展示、`‹ 上一只 / 下一只 ›` 循环切换、下拉分组切换与快速选股，以及全局快捷键 `[` / `Alt+↑`（上一只）、`]` / `Alt+↓`（下一只）；
  - 在 [use-watchlist-demo-store.ts](web/src/features/watchlist/use-watchlist-demo-store.ts) 新增跨路由持久化状态 `detailSwitcherGroupId` 并与 [watchlist-workspace.tsx](web/src/features/watchlist/components/watchlist-workspace.tsx) 分组切换联动，避免动态路由跳转后回退默认分组。
- **个股日 K 估算筹码分布（CYQ）与主图叠加层**：
  - 新增纯前端三角分布 + 换手率衰减算法 [cyq-calculator.ts](web/src/features/watchlist/components/market-chart/cyq-calculator.ts)（基于近 300 交易日全量日 K 与 `turnover_rate`，零新增爬虫与数据库迁移），并在 [kline-generators.ts](web/src/features/watchlist/mock/kline-generators.ts) 为离线 Demo 个股补全确定性换手率；
  - 新增 [cyq-panel.tsx](web/src/features/watchlist/components/market-chart/cyq-panel.tsx) 与 [cyq-svg-overlay.tsx](web/src/features/watchlist/components/market-chart/cyq-svg-overlay.tsx)，扩展 [chart-right-sidebar.tsx](web/src/features/watchlist/components/market-chart/chart-right-sidebar.tsx) 为个股 3 Tab（「图例 / 盘口 / 筹码」），随鼠标悬停/锁定任意历史日 K 实时计算当日获利比例、平均成本、主筹码峰及 70%/90% 成本区间与集中度，并支持一键半透明叠加至 K 线主图右侧。
- **个股详情页盘中自动刷新（30 秒轮询 + 后端 25 秒盘中 TTL 防错峰）**：
  - 后端 `compute_cn_market_intraday_ttl`（[intraday_cache.py](api/app/plugins/providers/intraday_cache.py)）将 A 股盘中连续竞价窗口（`09:15–11:35`、`12:55–15:05`）的缓存 TTL 调整为 `25s`（严格小于前端 `30s` 轮询周期，消除缓存错峰双倍延迟）；
  - 前端新增 SSR 安全的交易时段感知 Hook [use-trading-session.ts](web/src/features/watchlist/api/use-trading-session.ts)，`useAssetDetailQuery`、`useAssetKlineQuery`、`useAssetIntradayQuery` 与对比叠加板块/标的查询支持盘中前台 `30s` 自动轮询（切后台或休市自动停止，静默轮询不闪烁顶部进度条且不重置视口与悬停状态）；
  - 标的详情抬头（[asset-detail-header.tsx](web/src/features/watchlist/components/asset-detail-header.tsx)）新增「盘中实时 / 自动已停 / 休市待机」一键切换开关，并修复交易时段状态文案（盘中显示 `盘中实时 · 交易日 ... · 更新于 HH:mm`，休市显示 `已收盘`）。
- **A 股分时全交易日时间轴预留（`1D` / `5D` 主图与首页缩略分时）**：
  - 新增 [intraday-schedule.ts](web/src/features/watchlist/components/market-chart/intraday-schedule.ts)，按 A 股标准 `241` 分钟槽位（`09:30–11:30` 为 `0..120` 槽，剔除 90 分钟午休，`13:01–15:00` 为 `121..240` 槽）映射横轴坐标；
  - `1D` 分时默认固定铺开全天 `241` 槽（刻度固定展示 `09:30 / 10:30 / 11:30/13:00 / 14:00 / 15:00`），盘中右侧未开盘时段自然留白，保持成交量柱宽恒定并在末点展示实时指示圆点；`5D` 分时按实际交易日等宽分段（默认 `1205` 槽）且末日按盘中进度留白；光标悬停右侧空白区时自动吸附至最后有效分钟点，同时完整保留横轴滚轮局部放大与双击复位能力；
  - `/watchlist` 顶部大盘指数卡与自选表 `MiniSparkline` 在线实时模式下同步按 `241` 槽全天预留绘制，修正渐变面积右边界至末点 `lastX` 并附带盘中进展圆点（离线 Demo 全宽不变）。

### Fixed

- **修复个股详情主副图左端未对齐错位**：将 [chart-subpane-canvas.tsx](web/src/features/watchlist/components/market-chart/chart-subpane-canvas.tsx) 左侧硬编码 `lg:pl-[34px]` 替换为与主图同构的 `w-10 shrink-0` + `gap-2 sm:gap-3` 占位轨道，消除全断点下的横轴与十字准星偏移。
- **修复自选表因滞后日线与僵尸运行态陷入 `SYNCING` 无限加载死循环**：
  - 在 [executor.py](api/app/modules/sync/executor.py) 的 `SingleflightCoordinator` 中新增 `is_in_flight` 内存运行态探测，并新增统一评估函数 `evaluate_daily_sync_need`：对已成功同步（`SUCCESS`）但上游数据仍滞后于市场最新交易日（如盘后新浪 ETF 日线更新延迟或个股停牌）的标的施加 `300s`（5 分钟）重检冷却，避免反复拉起同步导致自选表长期停留 `SYNCING` 并触发上游域名熔断；对内存中无执行任务的超时 `RUNNING` 记录（`> 180s`）自动判定为僵尸态并恢复调度；
  - 将 [watchlist/service.py](api/app/modules/watchlist/service.py)（`query_watchlist`）、[assets/service.py](api/app/modules/assets/service.py)（`get_asset_detail`）与 [market/service.py](api/app/modules/market/service.py)（`get_market_overview`）三处日线滞后判定逻辑统一收敛至 `evaluate_daily_sync_need`，补充冷却与僵尸态自愈单元测试。
- **标的详情抬头「今开 / 最高 / 最低」真实 OHLC 对齐**：
  - 后端 `DailyQuoteDTO`（`daily_quote_orm_to_dto` / `daily_quote_record_to_dto`）新增并透传 `open`、`high`、`low` 可选定点数字段，同步刷新 [openapi.json](api/openapi.json) 与 [schema.d.ts](web/src/lib/api/schema.d.ts)；
  - 修复前端 `adaptDailyQuote` 原先将 `open` / `high` / `low` 硬编码为 `close` 的缺陷（改为优先取后端字段，缺失时再回退 `close`），并统一 `get_asset_kline` 与 `get_asset_detail` 优先预热 `SPOT:{asset_id}` 实时快照，确保抬头盘面、日 K 与分时三者同源一致。
- **Windows 一键启动脚本 `.next` 产物污染自愈**：
  - 在 [common.ps1](scripts/common.ps1) 新增 `Test-NextProdBuildValid` 校验 `.next/routes-manifest.json` 生产完整性（防止混用 `next dev` 覆写 manifest 后误跳过构建引发 `TypeError: routesManifest.dataRoutes is not iterable` 崩溃），并扩展 `Get-WebSourceVersionStamp` 覆盖 `public/`、`postcss.config.mjs` 与 `pnpm-lock.yaml`；
  - 在 [start.ps1](scripts/start.ps1) 重编前自动删除陈旧/被污染 `.next/` 目录，并在 `dev` 模式启动前主动使 `web-build.json` 生产缓存失效。

---

## [0.1.3] - 2026-12-16

> **ETF 实时指标增强与 ETF / 指数成分股穿透分析（`v0.1.3`）**：实时 IOPV/折溢价/份额规模透出、每日 PCF 与中证/国证成分股落表穿透、行业暴露条及固定高度等高滚动成分列表。

### Added

- **ETF 实时估值与官方净值档案透出**：
  - 扩展 `parse_tx_realtime_quotes` 解析腾讯快照中的 ETF 专属字段（`iopv` 实时估值、`premium_rate` 折溢价率、`fund_shares` 总份额与推算 `fund_scale` 基金规模），仅对 `ETF` 标的生效；
  - 新增 `fetch_etf_profile_map`（同花顺 `fund_etf_spot_ths`，进程内 30 分钟缓存）封装单位净值、累计净值、净值日增长率与申购/赎回状态，随 `GET /api/v1/assets/{asset_id}` 返回 `etf_profile`（`EtfProfileDTO`）；
  - 前端新增 [asset-header-metrics.tsx](web/src/features/watchlist/components/asset-detail/asset-header-metrics.tsx)，ETF 详情页抬头优先呈现 IOPV、折溢价率、基金规模、总份额、官方净值与申赎状态。
- **`market.asset_constituents` 落表与成分股穿透接口**：
  - 新增 PostgreSQL 表 `market.asset_constituents`（Alembic 迁移 `20261216_0004`）与对应 ORM `AssetConstituent`；
  - 新增 `GET /api/v1/assets/{asset_id}/constituents`：ETF 优先拉取当日 `fund_etf_pcf` 申赎清单（并基于本地成分股批量快照与 `creation_unit_nav` 核算精确权重），缺失时自动降级 `fund_portfolio_hold_em` 季报重仓；指数按代码/交易所路由至中证（`index_stock_cons_weight_csindex`）或国证（`index_detail_cni`）双向回退，同步匹配本地 `constituent_asset_id` 供点击下钻、计算前十大集中度（CR10）、聚合 Top 8 行业暴露并实时计算当日拉动贡献（`weight × change_pct`）。
- **成分股穿透分析卡片（卡片摘要 + 固定高度内滚列表）**：
  - 新增 [asset-constituents-card.tsx](web/src/features/watchlist/components/asset-detail/asset-constituents-card.tsx)，集成数据源徽标、截止日期、CR10、Top 6 行业权重彩条、关键词过滤、按「权重 / 拉动贡献」排序及一键强刷；列表采用固定外框与吸顶表头内部滚动，点击个股直达 `/asset/[assetId]`。

### Changed

- **ETF 与指数详情页下栏布局升级**：ETF 详情页以「ETF 成分股穿透分析」卡片直接替换原占位说明卡位，并通过 CSS Grid 锚定与右侧「区间表现与观测锚点」卡片精准等高对齐；指数（`INDEX`）详情页在估值/锚点双栏下方复用同一固定高度滚动成分股卡片。

---

## [0.1.2] - 2026-12-16

> **盘口快照、市场温度与跨品种联动对比（`v0.1.2`）**：五档盘口深度、大盘 5 档市场温度结构与分时/K 线原图同 `%` 轴跨品种联动对比。

### Added

- **腾讯五档盘口快照与主图右侧双 Tab**：
  - 后端解析 `qt.gtimg.cn` 五档买卖盘、委比/委差、外盘/内盘、量比、振幅、涨跌停价与流通市值，经 `AssetDetailResponse.realtime_snapshot`（`RealtimeSnapshotDTO`）透出；
  - 前端新增 `OrderBookPanel` 与主图右侧 `ChartRightSidebar`（「技术图例 / 五档盘口」双 Tab，分时模式自动切至五档盘口，K 线自动切至技术图例，指数自动隐藏盘口）。
- **大盘 5 档市场温度与昨日成交额对比**：
  - 后端扩展 `MarketOverviewResponse` 透出 `limit_up_count`、`limit_down_count`、`activity_pct` 及 `prev_total_amount / amount_delta / amount_delta_pct`（基于本地 `000001.SSE + 399001.SZSE` 上一交易日成交额之和推导）；
  - 前端新增 `MarketBreadthBar`，展示 5 档涨跌结构分布条、涨跌停家数、赚钱效应活跃度及较昨日放/缩量徽标。
- **同行推荐、行业板块行情接口与分时/K 线跨品种原图对比**：
  - 后端新增 `GET /api/v1/assets/{asset_id}/peers` 与 `GET /api/v1/market/boards/{board_name}/{kline,intraday}`；
  - 前端分时（1D / 5D）与日/周/月 K 线全面开放「对比」，支持「宽基锚点」「所属行业板块与同行龙头」「风格与避险对冲 ETF（红利/黄金/国债/银行）」三组预设与全市场搜索；分时叠加保留左侧主标价格刻度、主实线与均价黄线并在右侧对齐统一 `%` 刻度，顶部 `ChartCompareHud` 实时计算同分钟涨跌幅、超额强弱差 `Alpha` 与窗口皮尔逊相关系数 $r$。

### Changed

- **个股详情页头部三段式重构与主副图宽度对齐**：重构 `web/src/features/watchlist/components/asset-detail-header.tsx` 为「左身份+右操作 / 左现价+右 5 列指标矩阵 / 底部 Tab」紧凑布局；同步主图与副图右侧边栏宽度为 `164px`；当日分时默认完整展示 `242` 点（09:30–15:00）。

### Fixed

- **分时跨日残留与 VWAP 失真修复**：修复 `range=1D` 个股及行业板块分时接口混入前一日分钟点位的问题，并在 `compute_intraday_vwap` 中按日期前缀重置累计成交额与成交量，消除跨日均价黄线污染。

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
