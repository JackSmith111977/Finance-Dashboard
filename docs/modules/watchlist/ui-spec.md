# 自选观测 — 前端交互与视图规范（UI Spec）

> **更新日期**：2026-12-24 ｜ **状态**：已落地（含 `v0.1.1`~`v0.1.4` 看盘增强与 `v0.2.1` 全站统一标的检索）
> **所属模块**：[自选观测总览](README.md) ｜ **关联规范**：[ui-ux-design.md](../../ui-ux-design.md)、[api-contract.md](api-contract.md)、[engineering-rules.md](../../engineering-rules.md)

---

## 一、 全局页面拓扑与导航外壳

| 路由 | 页面角色 | 核心职责 |
|---|---|---|
| `/watchlist` | 自选观测页（页面 1） | 固定 5 槽位大盘概览 + 自选分组/条件筛选 + 拖拽优先级自适应列表 |
| `/asset/[assetId]` | 标的详细页（页面 2） | 标的行情主图（分时/K 线/买卖点）+ 个人买卖流水 + 估值分位带 + 跨切片研究 Tab |
| `/data-ops` | 数据中心运维页（页面 3） | 同步水位、9 域名熔断与重置、定时排程、运行/失败任务监控与结构化日志检索 |

- **左侧导航栏**：固定视口高度、支持展开/折叠切换（折叠触发键置于导航栏纵向居中箭头，不占用页头）；子页面独立滚动时导航栏固定不动。
- **去页头与浮动毛玻璃胶囊体系**：取消传统顶栏页头；**右上角**统一收纳全局控件（搜标的胶囊 + 亮/暗主题圆钮），搜索栏初始为长胶囊，随页面下滚向右平滑收缩为圆形 `[🔍]` 按钮；**左上角**作为动态上下文毛玻璃胶囊区（`floating-context-store.ts`），在标的详情页向下滚过顶部大抬头时平滑渐显「标的名称 · 代码 · 现价 · 涨跌幅」毛玻璃胶囊（点击平滑回顶，滚回顶部无缝收起）。
- **全站统一标的搜索弹窗（`asset-search/{asset-search-picker-modal.tsx, use-asset-search-list.ts, watchlist-group-picker-bar.tsx}` + `global-search-modal.tsx`）**：
  - 匹配本地代码 / 简称 / 拼音；支持空搜索词浏览全部分类（`ALL / STOCK / ETF / INDEX`）全量 A 股/ETF/指数清单；
  - 列表采用**固定行高（`48px`）虚拟列表 + 无限滚动加载**（`useInfiniteAssetSearchQuery`，每页 `60` 条按 `offset` 拉取，在线模式零 Mock 回退），并供顶栏 `Ctrl+K` 与 K 线叠加对比弹窗统一复用；
  - 顶部类型筛选切换与滚到底部前无缝衔接；顶栏加自选遵循**「先选分组再加入」**契约，底部常驻吸底外置分组选择栏（`WatchlistGroupPickerBar`），支持 **`+ 新建分组`** 内联输入并自动勾选与跨组批量同步。

---

## 二、 自选观测页（`/watchlist`）交互契约

### 1. 大盘概览卡、市场温度条与全市场行业热力图（`market-overview-card.tsx`、`market-breadth-bar.tsx`、`market-industry-heatmap.tsx`）
- **固定结构与双视图切换**：首行独立展示大盘市场温度条与两市总成交额，以及右侧**「指数 / 全市场热力图」**切换胶囊与编辑按钮。
- **市场温度条（`market-breadth-bar.tsx`）**：直观展示全市场「涨 / 平 / 跌」家数、涨停/跌停家数与市场活跃度标签，配 **5 档涨跌分布进度条**（涨停 / 上涨 / 平盘 / 下跌 / 跌停），并在两市总成交额旁展示较昨日成交额的放缩量差额与百分比对比。
- **指数视图（5 槽位无边框卡片）**：下方横向固定 5 个指标槽位，支持编辑态关闭清空与 `+ 添加指数` 空槽占位；在线实时模式下缩略分时（`MiniSparkline`）按 A 股 `241` 分钟槽位预留全交易日横轴、盘中右侧留白并附带进展圆点（离线 Demo 保持全宽）。
- **全市场行业热力图视图**：基于 `Apache ECharts` Treemap 渲染全市场一级行业板块热力图（面积支持切换成交额 / 股票数 / 等权，支持展开大图）；点击任意行业方块下钻查看板块成分股热力图，点击个股方块直达 `/asset/[assetId]` 详情页。

### 2. 工具栏、筛选、自选热力图与列优先级管理
- **顶部工具栏（`watchlist-toolbar.tsx`）**：承载分组切换、**「表格 / 热力图」**视图切换、筛选触发、列配置弹窗与手动刷新。
- **自选分组热力图（`watchlist-heatmap.tsx`）**：零新增上游请求复用当前分组与筛选结果，支持 **3 类切分（按所属行业 / 按自选分组 / 平铺）**、**3 种面积维度（总市值 / 成交额 / 等权）**、**4 种着色周期（当日 / 5日 / 20日 / 年初至今）**，点击方块直达标的详情。
- **分组与多条件筛选（`watchlist-filter-bar.tsx`）**：支持全部分组并集与单分组切换、资产类型筛选、自定义标签筛选、触发提醒筛选及动态指标条件组合。
- **列拖拽优先级（`watchlist-column-menu.tsx`）**：支持拖拽调整列优先级，已纳入 `52周位置条`、`当日振幅`、`距52周高点` 等指标列，标的代码行旁附带轻量行业徽标。

### 3. 响应式自选表单（`watchlist-table.tsx`）
- **零横向滚动自适应与自动加载状态**：表格禁止内部横向滚动条；窗口收窄时，依据列优先级配置从低到高自动省略次要列；进入自选页自动触发滞后行情与缺失分时预热，未获取到最新数据的单元格与缩略分时槽展示轻量动态圆圈（`InlineSpinner`）；在线实时模式下「当日分时」缩略图（`MiniSparkline`）同样按 `241` 分钟槽位预留全交易日横轴、盘中右侧自然留白并展示进展圆点（离线 Demo 保持全宽）。
- **多行身份区与单行标签条（`asset-tag-strip.tsx`）**：
  - 标的自定义标签置于标的代码下方新开一行，**强制单行展示 + 拖拽横向滚动**，左右两侧带指示箭头（有溢出时高亮，点击直接滑至最左/最右）；
  - 支持预设色板与调色盘自定义色值 + 文字标签，跨分组共享。
- **防误触跳转与常显操作**：
  - 仅点击标的名称/代码进入 `/asset/[assetId]` 详情页，避免整行点击误触；
  - 操作栏两个功能按钮（编辑观测锚点、移出/管理分组）常显不隐藏；
  - 点击标的行铃铛图标弹出 `triggered-alerts-popover.tsx`，展示该标的所有命中规则及实测值与阈值对比。

---

## 三、 标的详细页（`/asset/[assetId]`）交互契约

### 1. 顶部身份抬头与状态重置隔离（`app/asset/[assetId]/page.tsx`、`asset-detail-header.tsx`）
- **切股零残留隔离**：路由容器使用 `<AssetDetailWorkspace key={decodedAssetId} />`，确保每次切换标的完整重置图表缩放/平移/浮卡、估值分位带及局部编辑状态，且在线模式下严禁图表或估值带回退渲染 Demo 假数据。
- **加载反馈**：顶部使用双轨丝滑进度条（`TopLoadingBar`），主图（`interactive-market-chart.tsx`）与历史估值分位带（`valuation-band-chart.tsx`）在异步拉取或后台历史估值同步期间（`include_valuation=true` 返回 `sync_status = "SYNCING"` 且自动 3 秒轮询，不误缓存 `READY`）保留基础框架/骨架并在中央展示轻量动态环形圆圈（`LoadingSpinnerRing`），待历史估值样本落库后自动无缝绘制；已有曲线盘中刷新仅在卡片顶部展示 `TopLoadingBar`。
- **三段式紧凑抬头布局（`asset-detail-header.tsx`）**：
  - **顶行（身份与快捷操作）**：左侧为返回自选链接、**自选快捷巡检切换条**（`asset-watchlist-switcher.tsx`，展示当前序号，支持 `‹ 上一只 / 下一只 ›`、下拉切分组/快速选股以及 `[` / `Alt+↑`、`]` / `Alt+↓` 快捷键秒切；所选分组通过 `use-watchlist-demo-store.ts` 的 `detailSwitcherGroupId` 跨路由持久化并与 `/watchlist` 分组联动）、标的名称 / 交易所代码 / 类型 / 行业 / 财报模板标签；右上角集中排列快捷操作按钮（分组归属下拉菜单、观测锚点与提醒抽屉入口、`记一笔买卖 (N)`（`STOCK / ETF` 可见，`INDEX` 隐藏）、在线模式下的「盘中实时 / 自动已停 / 休市待机」自动刷新开关、手动强制刷新按钮）。
  - **中行（现价与 5 列指标矩阵，`asset-header-metrics.tsx`）**：左侧展示大号现价、涨跌额、涨跌幅徽章及按 A 股交易时段动态区分的最新交易日/币种口径（盘中显示 `盘中实时 · 交易日 YYYY-MM-DD · 更新于 HH:mm`，休市显示 `已收盘 · 交易日 YYYY-MM-DD`）；右侧自适应 5 列网格按 `asset_type` 自适应——**`STOCK / INDEX`** 呈现今开、最高、最低、成交额、总市值、流通市值、量比、振幅、涨/跌停价（指数隐藏）及 PE-TTM（含历史分位红绿灯标签）；**`ETF`** 优先展示 **IOPV 实时估值**、**折溢价率**（正红负绿）、**基金规模**、**基金总份额**、**官方单位净值**（含净值日涨跌）、今开/最高/最低、成交额、量比、振幅与 **申购 / 赎回** 状态。
  - **底行（AssetType 适配 Tab 与成分股穿透卡片，`asset-constituents-card.tsx`）**：`STOCK` 展示「行情与估值 / 财报分析 / 经营与分红 / 研究与复盘」；`ETF` 与 `INDEX` 自动隐藏「财报分析」Tab；**`ETF` 下方左侧（`lg:col-span-7`）直接以固定高度内滚的「ETF 成分股穿透分析」卡片替换原占位卡位，并与右侧「区间表现与观测锚点」卡片精准等高对齐**；**`INDEX` 在估值分位与观测锚点双栏下方独立挂载固定 `480px` 高度的「指数成分股权重分析」卡片**。卡片内部支持数据源/截止日/CR10 摘要、Top 6 行业权重彩条、关键词过滤、按「权重 / 拉动贡献」排序及点击成分股直达个股详情。

### 2. 主交互行情图表（`interactive-market-chart.tsx` + `market-chart/*`）
- **周期、复权、坐标与跨品种对比（`chart-compare-popover.tsx`、`chart-compare-hud.tsx`）**：
  - 支持 `分时 / 5日 / 15分 / 30分 / 60分 / 日K / 周K / 月K`（`1D` 分时严格单日过滤并按日期重置均价 VWAP）；基于 `intraday-schedule.ts` 落地 **A 股标准 `241` 槽全交易日时间轴**（剔除 `11:30–13:00` 午休 90 分钟）：`1D` 默认铺开 `241` 槽并固定展示 `09:30 / 10:30 / 11:30/13:00 / 14:00 / 15:00` 刻度，盘中右侧自然留白、成交量柱宽恒定并在末点展示实时指示圆点，鼠标悬停空白区自动吸附至最后有效分钟点；`5D` 按实际交易日等宽分段（默认 `1205` 槽）且末日按盘中进度留白，同时保留横轴滚轮局部放大与双击复位能力；在线模式下盘中前台默认每 `30s` 自动轮询同步刷新分时/K 线、顶部盘面、五档盘口与跨品种对比曲线（切后台或休市自动停止，静默轮询不闪烁顶部加载条且保持当前缩放/悬停状态不重置）；日/周/月 K 且非指数支持 `前复权 / 后复权 / 不复权`；K 线支持**线性 / 对数坐标轴（Log Scale）**切换；
  - 支持在**分时 / 5日 / K 线**原图最多叠加 2 个对比标的或行业板块：对比弹窗按「宽基锚点 / 所属行业板块与同行 / 风格与避险对冲 ETF」三组预设，并复用全站统一 `AssetSearchPickerModal` 全市场检索；K 线模式切为窗口起点归一化 `%` 收益曲线，分时/5日模式保留**左内侧主标价格 + 右侧统一昨收 `0.00%` 百分比刻度 + 主实线与均价黄线**；顶部 `ChartCompareHud` 实时展示悬停处的涨跌幅、强弱差 `Alpha` 与当前窗口皮尔逊相关系数 $r$。
- **精简顶部工具栏、主图右侧多 Tab 边栏（含 CYQ 筹码分布）与双副图严格对齐（`chart-toolbar.tsx`、`chart-right-sidebar.tsx`、`order-book-panel.tsx`、`cyq-panel.tsx`、`cyq-svg-overlay.tsx`、`chart-subpane-canvas.tsx`）**：
  - 顶部工具栏仅保留周期、复权、线性/对数、区间统计、对比叠加、买卖点与复位；
  - 主图右侧升级为固定 `164px` 宽度的 `ChartRightSidebar`：**`STOCK` 提供「图例 / 盘口 / 筹码」3 Tab**，**`ETF` 提供「技术图例 / 五档盘口」2 Tab**，**`INDEX` 保持仅「图例」**；分时默认聚焦「五档盘口」（`order-book-panel.tsx` 展示卖五~卖一 / 买一~买五价格量条、委比/委差与外盘/内盘），K 线默认聚焦「图例」；
  - **个股日 K 估算筹码分布（CYQ，`cyq-calculator.ts` / `cyq-panel.tsx` / `cyq-svg-overlay.tsx`）**：基于近 300 个交易日日 K 线价格区间（三角分布）与真实 `turnover_rate` 衰减递推，随鼠标悬停/锁定任意历史日 K 实时计算当日筹码峰、获利比例、平均成本、主筹码峰与 70%/90% 成本区间及集中度，并支持一键在 K 线主图右侧半透明叠加（位于蜡烛图下方、像素对齐 `priceToY`）；
  - 主图底部常驻成交量区（红绿量柱 + `VOL-MA5/MA10` 均量线 + 右侧量额刻度），下方常驻第二技术副图（默认 `MACD`，可切换 `RSI / KDJ / 换手率` 或收起为细条）；副图左侧采用与主图左侧纵轴滚轮同构的 `w-10 shrink-0` + `gap-2 sm:gap-3` 占位轨道确保全断点垂直对齐，右侧控件栏同步为 `164px` 集中放置 `VOL` 开关与副图切换控件。
- **加长双轴无级调节与 2D 平移（`axis-density-wheel.tsx`、`use-chart-viewport.ts`）**：
  - 纵轴滚轮加长至 `240px`、横轴加长至 `288px~384px` 并细化阻尼步进，支持滚轮与拖拽精细微调；长按左键拖动（位移 `> 5px`）实现 2D 平移，双击复位居中。
- **K 线左键三态点击状态机与 Portal 透明可拖动浮卡容器（`chart-floating-stack.tsx`、`kline-cursor-tooltip.tsx`、`range-measure-card.tsx`）**：

  ![K 线左键三态点击交互与浮卡流转状态机](diagrams/kline-interaction-fsm.png)

  > 可编辑源文件：[kline-interaction-fsm.drawio](diagrams/kline-interaction-fsm.drawio)

  - **S0 自由浏览态**：鼠标移动时详细价格卡片经 `React Portal (fixed z-50)` 在透明容器内随鼠标右侧平滑展示（`pointer-events-none`，零闪烁、突破图表边界不被裁切）；
  - **S1 单柱固定态（单击第 A 天）**：第 A 天 K 柱绘制翡翠绿锁定竖线 + 锚点，右侧浮卡固定并开启交互（顶部出现「拖动位置」把手可自由拖放），**画布内仍允许 Y 轴上下滑动精细量取当天 `[low, high]` 任意价位**；详细卡片底部支持点击或按 **`E`** 键展开/收起当日副图指标（`VOL/MA5/MA10`、`MACD`、`RSI`、`KDJ`、`换手率`）；再次单击同一天（A）解锁回 S0；
  - **S2 区间统计态（固定 A 时单击另一天 B）**：详细价格卡片**直接替换为区间统计卡片**（展示起止日期、交易日数、涨跌幅/额、高低价、振幅、最大回撤、成交均价、成交额与累计换手），蓝色选区**左右边界带抓手可直接鼠标左右拖拽微调区间**；再次点击任意 K 线柱或按 `Esc` 复原 S0；
  - **右键快捷买卖与水平参考线**：右键 K 线柱或点击 `B/S` 徽章在统一浮卡容器内钉住展开同柱买卖明细、快捷记一笔及「加参考线」；右侧纵向图例栏分区展示 `技术线`（`MA5/10/20/60/120/250`、`BOLL(20)`）、`目标价线` 与持久化至 `user_asset_meta.price_levels` 的自定义 `参考线`（支持显隐切换与一键删除）。

### 3. 个人买卖流水与观测抽屉
- **个人买卖流水卡（`asset-trade-records-card.tsx`、`trade-record-modal.tsx`、`trade-validation.ts`）**：
  - 展示买入/卖出汇总、含数量买入均价参考与方向筛选，增删改实时同步刷新上方 K 线 `B/S` 标记；价格按原始未复权成交价存储，数量与手续费选填。
  - **三层录入约束（方案 1）**：禁止选择未来日期；选中交易日实时展示当日未复权 `[low, high]` 与开/收/均价快捷填入；价格落于 `[low, high]` 外但在 `[low×0.5, high×2.0]` 内时给出琥珀色警告并需勾选特殊成交价二次确认；`< low×0.5` 或 `> high×2.0` 极端异常直接红色硬拦截；无行情日降级仅校验 `price > 0`；`STOCK / ETF` 买入非 100 整数倍数量给温和提示。
- **观测设定抽屉（`asset-meta-drawer.tsx`）**：统一编辑多色标签、关注备忘、目标买/卖价及扩展 `alert_rules` 规则列表。

---

## 四、 数据中心运维页（`/data-ops`，`features/data-ops/`）

- **同步总览与触发（`data-ops/page.tsx`）**：展示全市场最新交易日水位、一键触发全关注池/全市场代码表增量同步（支持可选 `force` 强制重拉）。
- **9 域名熔断与排程监控（`sync-tasks-card.tsx`）**：实时监控 `sina` / `em_datacenter` / `tx` / `em_push2` / `csindex` / `legulegu` / `em_f10` / `ths` / `cninfo` 状态与一键恢复重置；分区呈现进行中任务（含运行时长/空闲态）、近期失败任务（含 L2 冷却倒计时与报错摘要）、近期完成水位及 APScheduler 下次自动触发排程。
- **结构化日志观测（`ops-logs-card.tsx`）**：支持 `app.jsonl` / `error.jsonl` 双流切换、级别/模块分类筛选、默认屏蔽常规 HTTP 探活噪声开关与关键字/`trace_id` 检索。

---

## 五、 前端目录分工与工程红线

- 目录锚点：`apps/finance-dashboard/web/src/features/watchlist/` 与 `features/data-ops/`；在线模式通过 `TanStack Query` 与 `lib/api/cache-policy.ts`（4 级 `staleTime` + 显式刷新失效）全量接入 FastAPI REST API，`use-watchlist-demo-store.ts` 仅保留离线回退与个人视图偏好。
- **通用加载反馈底座**：`web/src/components/ui/loading-feedback.tsx`（`TopLoadingBar`、`LoadingSpinnerRing`、`InlineSpinner`、`SyncStatusPill`、`ShimmerBlock`、`useDelayedLoading`）。
- **V1 个人视图偏好边界**：大盘 5 槽位指数配置（`overviewSlots`）与自选表格拖拽列顺序 / 显隐配置（`watchlistColumnOrder`、`enabledWatchlistColumns`）在 `workspace.app_settings` 专项建表前暂存浏览器 `localStorage`，后续随全局配置中心一并上收服务端持久化。
- **体积约束**：严格遵守 [engineering-rules.md](../../engineering-rules.md)（组件 `.tsx <= 400` 行，Hook/纯逻辑 `.ts <= 300` 行），禁止重新出现千行单体组件。
