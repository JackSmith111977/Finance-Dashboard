# 自选观测 — 前端交互与视图规范（UI Spec）

> **更新日期**：2026-12-16 ｜ **状态**：已落地（含 `v0.1.1`~`v0.1.2` 看盘增强）
> **所属模块**：[自选观测总览](README.md) ｜ **关联规范**：[ui-ux-design.md](../../ui-ux-design.md)、[api-contract.md](api-contract.md)、[engineering-rules.md](../../engineering-rules.md)

---

## 一、 全局页面拓扑与导航外壳

| 路由 | 页面角色 | 核心职责 |
|---|---|---|
| `/watchlist` | 自选观测页（页面 1） | 固定 5 槽位大盘概览 + 自选分组/条件筛选 + 拖拽优先级自适应列表 |
| `/asset/[assetId]` | 标的详细页（页面 2） | 标的行情主图（分时/K 线/买卖点）+ 个人买卖流水 + 估值分位带 + 跨切片研究 Tab |
| `/data-ops` | 数据中心运维页（页面 3） | 同步水位、6 域名熔断与重置、定时排程、运行/失败任务监控与结构化日志检索 |

- **左侧导航栏**：固定视口高度、支持展开/折叠切换（折叠触发键置于导航栏纵向居中箭头，不占用页头）；子页面独立滚动时导航栏固定不动。
- **去页头与浮动搜索胶囊**：取消传统顶栏页头，顶部以轻量悬浮胶囊替代；搜索栏初始为长胶囊，随页面向下滚动平滑收缩为左上角圆形触发键。
- **全局搜索与全市场虚拟滚动列表（`global-search-modal.tsx`）**：
  - 匹配本地代码 / 简称 / 拼音；支持空搜索词浏览全部分类（`ALL / STOCK / ETF / INDEX`）全量 A 股/ETF/指数清单；
  - 列表采用**固定行高（`48px`）虚拟列表 + 无限滚动加载**（`useInfiniteAssetSearchQuery`，每页 `60` 条按 `offset` 拉取，在线模式零 Mock 回退）；
  - 顶部类型筛选切换与滚到底部前无缝衔接；加入自选遵循**「先选分组再加入」**契约，底部常驻吸底外置分组选择栏（含快捷新建分组与跨组批量同步）。

---

## 二、 自选观测页（`/watchlist`）交互契约

### 1. 大盘概览卡、市场温度条与全市场行业热力图（`market-overview-card.tsx`、`market-breadth-bar.tsx`、`market-industry-heatmap.tsx`）
- **固定结构与双视图切换**：首行独立展示大盘市场温度条与两市总成交额，以及右侧**「指数 / 全市场热力图」**切换胶囊与编辑按钮。
- **市场温度条（`market-breadth-bar.tsx`）**：直观展示全市场「涨 / 平 / 跌」家数、涨停/跌停家数与市场活跃度标签，配 **5 档涨跌分布进度条**（涨停 / 上涨 / 平盘 / 下跌 / 跌停），并在两市总成交额旁展示较昨日成交额的放缩量差额与百分比对比。
- **指数视图（5 槽位无边框卡片）**：下方横向固定 5 个指标槽位，支持编辑态关闭清空与 `+ 添加指数` 空槽占位。
- **全市场行业热力图视图**：基于 `Apache ECharts` Treemap 渲染全市场一级行业板块热力图（面积支持切换成交额 / 股票数 / 等权，支持展开大图）；点击任意行业方块下钻查看板块成分股热力图，点击个股方块直达 `/asset/[assetId]` 详情页。

### 2. 工具栏、筛选、自选热力图与列优先级管理
- **顶部工具栏（`watchlist-toolbar.tsx`）**：承载分组切换、**「表格 / 热力图」**视图切换、筛选触发、列配置弹窗与手动刷新。
- **自选分组热力图（`watchlist-heatmap.tsx`）**：零新增上游请求复用当前分组与筛选结果，支持 **3 类切分（按所属行业 / 按自选分组 / 平铺）**、**3 种面积维度（总市值 / 成交额 / 等权）**、**4 种着色周期（当日 / 5日 / 20日 / 年初至今）**，点击方块直达标的详情。
- **分组与多条件筛选（`watchlist-filter-bar.tsx`）**：支持全部分组并集与单分组切换、资产类型筛选、自定义标签筛选、触发提醒筛选及动态指标条件组合。
- **列拖拽优先级（`watchlist-column-menu.tsx`）**：支持拖拽调整列优先级，已纳入 `52周位置条`、`当日振幅`、`距52周高点` 等指标列，标的代码行旁附带轻量行业徽标。

### 3. 响应式自选表单（`watchlist-table.tsx`）
- **零横向滚动自适应与自动加载状态**：表格禁止内部横向滚动条；窗口收窄时，依据列优先级配置从低到高自动省略次要列；进入自选页自动触发滞后行情与缺失分时预热，未获取到最新数据的单元格与缩略分时槽展示轻量动态圆圈（`InlineSpinner`）。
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
- **加载反馈**：顶部使用双轨丝滑进度条（`TopLoadingBar`），主图（`interactive-market-chart.tsx`）与历史估值分位带（`valuation-band-chart.tsx`）在异步拉取期间保留基础框架/骨架并在中央展示轻量动态环形圆圈（`LoadingSpinnerRing`）。
- **三段式紧凑抬头布局（`asset-detail-header.tsx`）**：
  - **顶行（身份与快捷操作）**：左侧为返回自选链接、标的名称 / 交易所代码 / 类型 / 行业 / 财报模板标签；右上角集中排列 4 个快捷操作按钮（分组归属下拉菜单、观测锚点与提醒抽屉入口、`记一笔买卖 (N)`（`STOCK / ETF` 可见，`INDEX` 隐藏）、手动强制刷新按钮）。
  - **中行（现价与 5 列指标矩阵）**：左侧展示大号现价、涨跌额、涨跌幅徽章及最新交易日/币种口径；右侧自适应 5 列网格呈现今开、最高、最低、成交额、总市值、流通市值、量比、振幅、涨/跌停价（指数隐藏）及 PE-TTM（含历史分位红绿灯标签）。
  - **底行（AssetType 适配 Tab）**：`STOCK` 展示「行情与估值 / 财报分析 / 经营与分红 / 研究与复盘」；`ETF` 与 `INDEX` 自动隐藏「财报分析」Tab；ETF 下方估值带区域自适应替换为「资产类型适配说明 + 关联宽基估值锚跳转」。

### 2. 主交互行情图表（`interactive-market-chart.tsx` + `market-chart/*`）
- **周期、复权、坐标与跨品种对比（`chart-compare-popover.tsx`、`chart-compare-hud.tsx`）**：
  - 支持 `分时 / 5日 / 15分 / 30分 / 60分 / 日K / 周K / 月K`（`1D` 分时严格单日过滤、默认 `242` 点，并按日期重置均价 VWAP）；日/周/月 K 且非指数支持 `前复权 / 后复权 / 不复权`；K 线支持**线性 / 对数坐标轴（Log Scale）**切换；
  - 支持在**分时 / 5日 / K 线**原图最多叠加 2 个对比标的或行业板块：对比弹窗按「宽基锚点 / 所属行业板块与同行 / 风格与避险对冲 ETF」三组预设并支持全市场搜索；K 线模式切为窗口起点归一化 `%` 收益曲线，分时/5日模式保留**左内侧主标价格 + 右侧统一昨收 `0.00%` 百分比刻度 + 主实线与均价黄线**；顶部 `ChartCompareHud` 实时展示悬停处的涨跌幅、强弱差 `Alpha` 与当前窗口皮尔逊相关系数 $r$。
- **精简顶部工具栏、主图右侧双 Tab 边栏与双副图严格对齐（`chart-toolbar.tsx`、`chart-right-sidebar.tsx`、`order-book-panel.tsx`、`chart-subpane-canvas.tsx`）**：
  - 顶部工具栏仅保留周期、复权、线性/对数、区间统计、对比叠加、买卖点与复位；
  - 主图右侧升级为固定 `164px` 宽度的 `ChartRightSidebar`（「技术图例 / 五档盘口」双 Tab）：分时默认聚焦「五档盘口」（`order-book-panel.tsx` 展示卖五~卖一 / 买一~买五价格量条、委比/委差与外盘/内盘），K 线默认聚焦「技术图例」，指数自动隐藏盘口 Tab；
  - 主图底部常驻成交量区（红绿量柱 + `VOL-MA5/MA10` 均量线 + 右侧量额刻度），下方常驻第二技术副图（默认 `MACD`，可切换 `RSI / KDJ / 换手率` 或收起为细条）；副图右侧控件栏同步为 `164px` 与主图右侧边栏垂直严格对齐，集中放置 `VOL` 开关与副图切换控件。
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
- **6 域名熔断与排程监控（`sync-tasks-card.tsx`）**：实时监控 `sina` / `em_datacenter` / `tx` / `em_push2` / `csindex` / `legulegu` 状态与一键恢复重置；分区呈现进行中任务（含运行时长/空闲态）、近期失败任务（含 L2 冷却倒计时与报错摘要）、近期完成水位及 APScheduler 下次自动触发排程。
- **结构化日志观测（`ops-logs-card.tsx`）**：支持 `app.jsonl` / `error.jsonl` 双流切换、级别/模块分类筛选、默认屏蔽常规 HTTP 探活噪声开关与关键字/`trace_id` 检索。

---

## 五、 前端目录分工与工程红线

- 目录锚点：`apps/finance-dashboard/web/src/features/watchlist/` 与 `features/data-ops/`；在线模式通过 `TanStack Query` 与 `lib/api/cache-policy.ts`（4 级 `staleTime` + 显式刷新失效）全量接入 FastAPI REST API，`use-watchlist-demo-store.ts` 仅保留离线回退与个人视图偏好。
- **通用加载反馈底座**：`web/src/components/ui/loading-feedback.tsx`（`TopLoadingBar`、`LoadingSpinnerRing`、`InlineSpinner`、`SyncStatusPill`、`ShimmerBlock`、`useDelayedLoading`）。
- **V1 个人视图偏好边界**：大盘 5 槽位指数配置（`overviewSlots`）与自选表格拖拽列顺序 / 显隐配置（`watchlistColumnOrder`、`enabledWatchlistColumns`）在 `workspace.app_settings` 专项建表前暂存浏览器 `localStorage`，后续随全局配置中心一并上收服务端持久化。
- **体积约束**：严格遵守 [engineering-rules.md](../../engineering-rules.md)（组件 `.tsx <= 400` 行，Hook/纯逻辑 `.ts <= 300` 行），禁止重新出现千行单体组件。
