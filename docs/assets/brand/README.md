# MeowFin Brand Asset Pack (Piano 03 · 数学渐粗定稿版)

纯数学生成的瑞士现代主义（Piano 光学条纹风格）Logo 完整素材包：
- **主视觉参数**：11 道 45° 恒定中心距平行条纹，宽度按幂函数 $w(t) = 2.8 + 4.1 \cdot t^{1.5}$ 由左上到右下平滑渐粗，并针对左耳尖做了相位锁定校准，确保双猫耳清晰对称。
- **极小尺寸优化**：配套同公式 7 道粗条纹 Favicon 变体，避免 16×16 / 32×32 标签页下细缝糊掉。

## 目录结构

- `svg/` — 纯路径无遮罩矢量源码（可直接导入 Figma / Illustrator 或内联前端）
  - `meowfin-mark.svg`：`currentColor` 自适应 11 道主标
  - `meowfin-mark-black.svg` / `meowfin-mark-white.svg`：纯黑 / 纯白透明底主标
  - `meowfin-mark-favicon.svg`：面向 16×16 ~ 32×32 优化的 7 道粗条纹版
  - `meowfin-app-icon-light.svg` / `meowfin-app-icon-dark.svg`：大圆角 Squircle 应用图标
  - `meowfin-lockup-light.svg` / `meowfin-lockup-dark.svg`：图标 + `MeowFin` 横版组合
- `png/` — 高清 4× 超采样透明底 PNG 位图（512px / 1024px / 1200w）
- `favicon/` — 网页与 PWA 图标全套（可直接复制到 `public/`）
  - `favicon.svg`：支持 `prefers-color-scheme: dark` 自动黑白反色
  - `favicon.ico`：内含 16×16 / 32×32 / 48×48 三档尺寸
  - `favicon-16x16.png` / `favicon-32x32.png`
  - `apple-touch-icon.png`（180×180）
  - `icon-192.png` / `icon-512.png`
- `react/MeowFinLogo.tsx` — 零依赖 TypeScript React 组件（`size <= 20` 时自动切换 7 道优化路径）
- `preview.html` — 双击在浏览器中本地查看深浅色与多尺寸效果
