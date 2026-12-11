# StoplessLab Studio — ASCII 图形引擎四大方向演进规划与实施指南

> **文档用途**：面向 AI 编程助手（Claude 等）或开发者的高精度工程实施规格书。涵盖从 `NYLLON-SOFTWARE/ascii-engine` 提炼的图形学思路，结合 **无限实验室 | StoplessLab Studio** 现有架构落地的四个完整方向。每个方向均可独立分阶段实施与验收。

---

## 0. 参考背景与工程上下文（实施前必读）

### 0.1 参考项目与非商业用途说明
- 本站（**无限实验室 | StoplessLab Studio**）为**个人非商业学习、技术研究与创意实验项目**，不做任何商业化用途。
- 实施过程中可直接参考公开仓库 `https://github.com/NYLLON-SOFTWARE/ascii-engine.git`（Glyph Valley）的架构、算法与着色器实现细节（如 `src/actor-surface.frag.glsl`、`src/stream.frag.glsl`、`src/shaders.ts`、`src/converter.ts`、`src/renderer.ts`、`src/actors.ts` 等），结合本站现有代码直接适配与改造，在注释或鸣谢处标注灵感来源即可。

### 0.2 项目架构与技术栈速览
- **根目录**：`F:\视频制作\StoplessLab-Studio`
- **前端栈**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Three.js（已安装，用于首页 3D 光学雕塑与星图）+ Framer Motion + Lucide Icons。
- **核心约定**：
  1. **中英双语**：所有新增 UI 文案统一使用 `useLocale()` 的 `pick('中文', 'English')` 或独立 `i18n` 映射。
  2. **交互音效**：关键按钮切换/成功操作可调用 `src/utils/sfx.ts`（`sfx.tap()` / `sfx.switch()` / `sfx.success()`）。
  3. **Esc 分层栈**：任何全屏层、弹层、子面板必须通过 `src/utils/useEscapeLayer.ts` 注册，避免按 Esc 误关外层工具工作台弹窗。
  4. **首屏 3D 暂停联动**：当全屏弹窗/工具工作台打开时，系统通过 `src/utils/scenePause.ts` 暂停首页 WebGL；新增独立 WebGL 场景也需遵守 `IntersectionObserver` 离屏停帧与 `prefers-reduced-motion` 降级。
  5. **懒加载与 PWA 预缓存零污染**：
     - 所有工具必须在 `src/tools/registry.ts` 通过 `React.lazy` 注册，首页零首屏增量。
     - 绝不允许 `reader.html` 或 `src/tools/reader/*` 静态引入任何新增 ASCII/Three.js 模块。
     - 检查 `vite.config.ts` 中 `stoplessPwaPrecachePlugin` 的 `EXCLUDED_RE`，确保新模块与 Three.js chunk 不会进入 `dist/sw.js` 的阅读器预缓存清单。
  6. **Windows Vite 6 构建注意点**：在 Windows PowerShell 中执行构建时，必须确保当前路径使用**大写盘符** `F:`（如 `Set-Location 'F:\视频制作\StoplessLab-Studio'; npm run build`），小写 `f:` 会触发 `vite:html-inline-proxy` 报错。
  7. **工作区增量保护**：`src/tools/deepsea/*` 及 `src/tools/panels/DeepSeaTool.tsx` 已有 `3px–18px` 像素格调节与物种数量实时编辑器，修改时务必在其现有代码基础上增量演进，不得回退已有功能。
  8. **美学规范**：黑曜石深空实验室风格（背景 `#05060b` / `#0a0d18`，细边框 `border-white/10`，玻璃拟态 `backdrop-blur-xl`，主色 `indigo / sky / violet / emerald`，数值使用 `font-mono-tabular`）。

---

## 1. 公共基础设施：共享 GPU 字符图集 (`src/utils/asciiAtlas.ts`)

四个方向中有三个涉及 WebGL/GPU 字符采样（方向 1、方向 2B、方向 4），方向 3 也可复用同一套字符阶梯。建议**优先抽取一个轻量无副作用模块** `src/utils/asciiAtlas.ts`（约 80–120 行）：

### 1.1 字符集布局约定（8×8 = 64 槽，512×512 Canvas）
将字符按用途分段排入 64 格（每格 `64×64` px，居中绘制白色粗体等宽字符）：
- **槽位 `0..31`（32 阶灰度密度阶梯）**：按墨量由浅到深排列，例如：
  `' .,:;i1tfLCG08@#MW&%B$'` 补齐至 32 阶（确保槽位 `0` 为空格）。
  > **【审核修订】** 上述示例仅 22 个字符，且手排顺序与实际字体墨量不一定一致。实现要求：准备 ≥32 个候选字符，在 `buildAsciiAtlasCanvas()` 内逐个绘制到离屏格后**实测 Alpha 覆盖率（墨量）并自动升序排序**，取 32 个（墨量相近时去重），槽位 `0` 强制为空格。这样换字体或换预设时阶梯始终单调。
- **槽位 `32..35`（4 个方向边缘字符）**：`|`、`-`、`/`、`\`（供 Sobel 边缘梯度定向替换）。
- **槽位 `36..45`（10 个水流/波纹标点）**：`.`、`,`、`:`、`'`、`~`、`-`、`_`、`=`、`(`、`)`（供深海洋流与实验室溪流使用）。
- **槽位 `46..63`（保留扩展）**：区块字符或星尘/装饰符号（`·`、`+`、`*`、`x`、`o`、`░`、`▒`、`▓` 等）。

### 1.2 导出接口设计
```ts
export type AsciiCharsetPreset = 'classic' | 'fine' | 'blocks' | 'matrix';

export interface AsciiAtlasData {
  canvas: HTMLCanvasElement;
  gridCols: 8;
  gridRows: 8;
  rampStart: 0;
  rampLength: 32;
  edgeStart: 32;   // 0:'|', 1:'-', 2:'/', 3:'\'
  streamStart: 36; // 10 个水流标点
  glyphs: string;
}

/** 生成 512×512 字符图集离屏 Canvas（支持按预设缓存复用） */
export function buildAsciiAtlasCanvas(preset?: AsciiCharsetPreset): AsciiAtlasData;

/** 为 Three.js 创建带 Mipmap 的 CanvasTexture（调用方负责 dispose） */
export function createThreeAsciiAtlasTexture(
  THREE: typeof import('three'),
  preset?: AsciiCharsetPreset,
): { texture: import('three').CanvasTexture; meta: AsciiAtlasData };
```
> **抗闪烁要点**：生成 `CanvasTexture` 时设置 `magFilter = THREE.LinearFilter`、`minFilter = THREE.LinearMipmapLinearFilter`、`generateMipmaps = true`、`flipY = false`（或在着色器内显式翻转 Y），并约定在 GLSL 中使用 `textureGrad` 传入连续格坐标导数，避免字符格接缝处因 UV 跳变采到错误 Mipmap 级别。

---

## 2. 方向一：首页 Three.js 3D 光学雕塑 ——「实时 3D ASCII 着色器模式」

> **优先级**：P0（投入产出比最高，与首页现有 5 款 3D 光学雕塑无缝契合）

### 2.1 目标效果
在首页现有 5 款 3D 光学雕塑（`mobius` 无限莫比乌斯、`singularity` 引力黑洞、`liquid` 液态水晶、`gyroscope` 水晶星环、`prism` 神经棱镜）的基础上，新增一键切换 **「实时 3D ASCII 着色器模式」**：
- 开启后，3D 光学雕塑与折射背景在 60fps 下实时转为超精细彩色/主题色 ASCII 字符渲染；
- 保留**边缘方向字符（`| - / \`）**与**柔和轮廓底色留底**，即使星环、折射棱边极细也不会断成碎点；
- 支持实时调节字符格大小、色板、边缘锐化与音频脉冲联动，**热更新不重建 WebGL 上下文**；
- 点击现有「导出当前帧高清壁纸 PNG」时，自动导出无 UI 高清 ASCII 壁纸。

### 2.2 现有代码接入点
1. `src/components/LiquidSculptureCanvas.tsx`
   - 已集成 `EffectComposer`：`RenderPass` → `UnrealBloomPass` → `OutputPass`（见第 173–191 行）。
   - 已通过 `tuningRef` 在 `animate()` 中零重建热更新参数，并通过 `captureFnRef` 执行 `composer.render(0)` 导出 PNG。
2. `src/components/HeroSection.tsx`
   - 右上角光学调参按钮与浮层面板（第 220–295 行），以及 `handleExportWallpaper`（第 67–85 行）。
3. `src/utils/userPrefs.ts`
   - 持久化 `UserPrefs.heroTuning`（含 `DEFAULT_HERO_TUNING` 与 `sanitizePrefs`）。
4. `src/components/GeekTerminal.tsx`（可选增强）
   - 支持终端命令 `ascii on` / `ascii off` / `ascii <palette>` 联动切换。

### 2.3 核心技术实现

#### Step 1：扩展 `HeroOpticalTuning` 与持久化
在 `src/components/LiquidSculptureCanvas.tsx` 与 `src/utils/userPrefs.ts` 中向后兼容扩展字段（旧版缓存缺省时自动补默认值）。

> **【审核修订 · 必做】**
> 1. **`DEFAULT_HERO_TUNING` 当前存在两份定义**：`LiquidSculptureCanvas.tsx:30` 与 `userPrefs.ts:27`（`HeroSection.tsx` 引用的是 `userPrefs` 版）。扩展前先收敛为**单一来源**，避免新字段只加一处导致默认值不同步。**单一来源必须放在不依赖 Three.js 的轻量模块**（已实施：`src/utils/heroTuning.ts`）——`userPrefs.ts` 被 `sfx.ts`、`LocaleContext.tsx` 等阅读器链路静态引入，若从 `LiquidSculptureCanvas.tsx` 取值会把 Three.js 牵连进 reader 预缓存。
> 2. **`sanitizePrefs()`（`userPrefs.ts:97-113`）会重建只含 3 个字段的 `heroTuning` 对象**，未逐项校验的新字段会在保存/加载时被静默丢弃。必须为 5 个新字段逐一补齐校验：`asciiMode` → `typeof boolean`；`asciiCellSize` → `clamp(5, 16)` 取整；`asciiPalette` → 白名单校验，非法值回退 `'original'`；`asciiEdgeBoost` → `boolean`；`asciiSurfaceMix` → `clamp(0, 0.6)` 保留 2 位小数。
> 3. `saveUserPrefs()` 走 `sanitizePrefs(patch)` 后与 `current.heroTuning` 浅合并，因此第 2 点同时决定了「写入」与「读取」两条路径是否生效，验收时需刷新页面确认偏好恢复。
```ts
export type HeroAsciiPalette = 'original' | 'cyber' | 'amber' | 'matrix' | 'mono';

export interface HeroOpticalTuning {
  bloomBoost: number;
  exposure: number;
  orbitSpeed: number;
  // 新增 ASCII 渲染模式配置
  asciiMode: boolean;          // 默认 false
  asciiCellSize: number;       // 逻辑像素 5..16，默认 8
  asciiPalette: HeroAsciiPalette; // 默认 'original'
  asciiEdgeBoost: boolean;     // 默认 true（开启方向边缘字符）
  asciiSurfaceMix: number;     // 底色留底比例 0..0.6，默认 0.30
}
```

#### Step 2：实现 `src/components/hero3d/asciiPostPass.ts`
基于 `three/examples/jsm/postprocessing/ShaderPass.js` 封装自定义后处理 Pass：
- **挂接位置**：`composer.addPass(asciiPass)` 置于 `outputPass` 之后（确保输入 `tDiffuse` 已完成 ACES 色调映射与 sRGB 编码）。
- **零开销开关**：每帧根据 `tune.asciiMode` 设置 `asciiPass.enabled = tune.asciiMode`；关闭时 `EffectComposer` 直接跳过该 Pass，**原光学模式零性能损耗**。
- **关键 Uniforms**：
  - `tDiffuse`: 上一 Pass 输出
  - `uAtlas`: 512×512 字符图集纹理
  - `uResolution`: `vec2(width * dpr, height * dpr)`（在 `applySize()` 中同步更新）
    > **【审核修订】** `animate()` 内存在**动态降分辨率**（`LiquidSculptureCanvas.tsx:472-475`：持续掉帧时 `dpr -= 0.25` 后调用 `applySize()`）。`uResolution` 与 `uCellPx` 必须**都在 `applySize()` 内**按最新 `dpr` 重算，不能只在初始化时赋值，否则降档后字符格会错位/缩放。另外 `asciiCellSize` 变化时也要更新 `uCellPx`（每帧从 `tuningRef` 读取即可）。
  - `uCellPx`: `asciiCellSize * dpr`
  - `uPaletteMode`: `int`（0=original, 1=cyber, 2=amber, 3=matrix, 4=mono）
  - `uEdgeBoost`: `float`（0.0 或 1.0）
  - `uSurfaceMix`: `float`（默认 `0.30`）
  - `uAudioPulse`: `float`（绑定 `audioSmooth`，让声画联动时高光字符微微呼吸）
- **片元着色器核心算法**（可参考 `ascii-engine` 的 `actor-surface.frag.glsl` 思路适配）：
  1. **字符格划分**：
     ```glsl
     vec2 fragPx = vUv * uResolution;
     vec2 cellIdx = floor(fragPx / uCellPx);
     vec2 cellUv = fract(fragPx / uCellPx);
     vec2 sampleUv = (cellIdx + 0.5) * uCellPx / uResolution;
     ```
  2. **中心采样与邻域 Sobel 边缘梯度**：
     - 采样 `sampleUv` 得 `centerCol`，同时采样上下左右偏移 `uCellPx / uResolution` 的 4 个邻居计算亮度 `lL, lR, lT, lB`（以及可选 4 个对角邻居做完整 3×3 Sobel），得梯度 `(gx, gy)` 与梯度幅值 `mag = length(vec2(gx, gy))`。
  3. **字形索引决策**：
     - 极暗背景（`luma < 0.035` 且 `mag < 0.08`）直接走空格槽位 `0`，保证深空背景干净克制；
     - 若 `uEdgeBoost > 0.5 && mag > 0.18 && luma < 0.85`：按 `atan(gy, gx)` 将梯度法向划分为 4 个角度区间，分别选槽位 `32..35`（`|`、`-`、`/`、`\`）；
     - 否则按 `luma`（加轻微 `uAudioPulse * 0.08` 提亮）映射至 `0..31` 灰度字符槽位。
  4. **抗接缝图集采样**：
     - 计算连续格坐标 `vec2 contCell = fragPx / uCellPx;`
     - 使用 `textureGrad(uAtlas, (tile + cellUv) / 8.0, dFdx(contCell) / 8.0, dFdy(contCell) / 8.0).a`。
     - > **【审核修订】** 项目使用 Three.js `^0.173.0`，WebGL1 支持已在 r163 移除，`WebGLRenderer` 只会创建 WebGL2 上下文，`textureGrad` 恒可用。**删除原「非 WebGL2 退回 `texture2D`」分支**，无需检测 `isWebGL2`；WebGL 创建失败时已由现有 `setWebglFailed(true)` 兜底。
     - > **【审核修订 · 挂接说明】** Pass 挂在 `OutputPass` 之后可行：`EffectComposer` 会把 `renderToScreen` 自动交给**最后一个 `enabled` 的 Pass**，因此 `asciiPass.enabled = false` 时 `OutputPass` 仍直接上屏，零回退；开启时 `OutputPass` 输出到中间 HalfFloat 目标（已是 ACES + sRGB 编码值），ASCII Pass 在 gamma 空间计算亮度，再直接上屏，**不要**在 ASCII 着色器中再做一次色彩空间转换。
  5. **底色留底 + 色板映射**：
     - 先将 `centerCol` 按 `uPaletteMode` 映射为目标色调 `tinted`（如 `cyber` 在靛青 `#38bdf8` 与星紫 `#a78bfa` 间按亮度插值、`amber` 用暖琥珀 `#fbbf24`、`matrix` 用翡翠绿 `#34d399`、`mono` 用冷白灰）；
     - 结合当前像素原始颜色 `rawPixel = texture2D(tDiffuse, vUv).rgb` 的柔和底色留底：
       ```glsl
       vec3 underglow = mix(tinted, rawPixel, 0.35) * uSurfaceMix;
       vec3 glyphColor = tinted * (0.35 + 0.85 * ink);
       vec3 outCol = mix(underglow, glyphColor, ink);
       // 叠加极轻微的字符格暗隙增加终端质感（仅在 cellPx >= 7 时生效）
       ```
  6. **资源释放**：在 `LiquidSculptureCanvas` 的 `useEffect` cleanup 中 `asciiPass.dispose()` 且 `atlasTexture.dispose()`。

#### Step 3：UI 与交互集成
- 在 `HeroSection.tsx` 右上角「光学调参」按钮左侧增加一个紧凑快捷按钮：`ASCII`（激活时带青紫微光边框，点击直接切换 `tuning.asciiMode` 并播 `sfx.switch()`）。
- 在光学调参弹窗内新增「ASCII 字符着色器」分组（开启时展开）：
  - 字符精细度滑块（`5px–16px`）
  - 色板胶囊按钮（原色 / 极光 / 琥珀 / 矩阵 / 单色）
  - 方向边缘锐化开关（`Edge | / - \`）
  - 轮廓底色留底滑块（`0%–60%`）
- 修改 `handleExportWallpaper` 下载文件名：`stoplesslab-3d-${modelId}${tuning.asciiMode ? '-ascii' : ''}-wallpaper.png`。

### 2.4 验收标准
- [ ] 默认状态（`asciiMode: false`）下首页 3D 画面、FPS、内存占用与改动前完全一致。
- [ ] 开启后 5 款模型均可 60fps 实时切换，拖拽旋转、音频联动、壁纸导出全部正常。
- [ ] `5px` 精细模式下无字符接缝黑线、无强烈摩尔纹闪烁；刷新页面偏好正确恢复。

---

## 3. 方向二：ASCII 深海生态水族箱 (`#tool/deepsea`) ——「精细度跃升 + 探照灯 + 流线洋流 + GPU 加速」

> **优先级**：P1（分 **Phase 2A：Canvas 2D 立效升级** 与 **Phase 2B：WebGL2 GPU 字符后端** 两步推进）

### 3.1 现状分析
当前代码位于 `src/tools/deepsea/`（基于 MIT `ascii-deepsea` 深度二开）和 `src/tools/panels/DeepSeaTool.tsx`：
- 已支持 `3px–18px` 像素格实时调节 + 16 物种独立数量增删 + 鱼群滑块 + 昼夜切换 + 全屏屏保 + `FocusFlowTool` 禅意背景。
- **当前痛点**：
  1. 生物边缘（`F_EDGE`）仅随机画 `:;` 或 `.',\``，轮廓斜边略显锯齿；
  2. 夜晚模式虽然水母/灯笼鱼会发光，但缺少玩家主动“探索黑暗深海”的互动光源；
  3. 水体背景目前只有静态渐变+微弱泡泡/尾迹，缺少持续流动的洋流层次；
  4. Canvas 2D 在 `3–4px` 下 CPU `fillText` 压力大，目前被迫在 `cw < 5` 时退化为无字符微像素块（见 `renderer.ts` `drawGlyphs = cw >= 5`）。

### 3.2 Phase 2A：Canvas 2D 质感与交互跃升（优先落地）

#### A. 方向感知边缘字符（Directional Edge Glyphs）
- **位置**：`src/tools/deepsea/renderer.ts` 的 `stampCreature()` 与 `drawCreatures()`。
- **原理**：`stampCreature()` 目前对每个单元格已采样 4 个子采样点 `SUBSAMPLES = [0.25,0.3, 0.75,0.3, 0.25,0.72, 0.75,0.72]`（即左上 TL、右上 TR、左下 BL、右下 BR）。
- **实现**：
  - 将 4 个子采样点的命中结果编码为 4-bit 掩码 `mask`（存入新建 `cEdgeMask: Uint8Array`，长度与 `cFlag` 相同）；
  - 在 `drawCreatures()` 处理 `flag === F_EDGE` 时，根据 `mask` 决定边缘走向：
    - 竖边（`TL+BL` 或 `TR+BR`）→ `|`
    - 横边（`TL+TR` 或 `BL+BR`）→ `-`
    - 主对角斜边（`TL` 单独、`BR` 单独、或 `TL+TR+BL` / `TR+BL+BR`）→ `/`
    - 副对角斜边（`TR` 单独、`BL` 单独、或 `TL+TR+BR` / `TL+BL+BR`）→ `\`
  - 同时在边缘格保留柔和的轮廓底色（`kb` 系数平滑过渡），让鲨鱼背鳍、蝠鲼翼尖、座头鲸尾鳍的曲线明显更顺滑。
  > **【审核修订】**
  > 1. **掩码映射已核验正确**，但 16 种组合中还有以下情况未定义，须给出回退规则：
  >    - `TL+BR`、`TR+BL`（对角鞍点）→ 回退现有 `EDGE_LIGHT` / `EDGE_HEAVY` 随机字形（或按中心是否命中选 `x`）；
  >    - `mask = 0`（仅中心命中、4 个子采样全未命中）→ 回退 `EDGE_LIGHT`；
  >    - `mask = 15`（4 个全命中但中心未命中，凹形内缘）→ 回退 `EDGE_HEAVY`。
  > 2. **掩码零额外采样成本**：`stampCreature()`（`renderer.ts:420-424`）的子采样循环里已逐个调用 `sample()`，只需在循环中按 `k / 2` 位写入 `mask`，无需新增采样。`cEdgeMask` 须在 `resize`（`renderer.ts:164` 附近 `cFlag = new Uint8Array(n)` 处）同步分配，并在每帧 `cFlag.fill(0)`（`:344`）时一并清零。
  > 3. **遗漏分支**：带 `glowRgb` 的发光生物（水母、灯笼鱼等）的 `F_EDGE` 格在 `renderer.ts:695` 被发光分支提前处理并固定绘制 `"."`，**不会进入 `:716` 的普通边缘分支**。方向字形逻辑必须同时应用到该发光分支（`:704` 处的 `flag === F_EDGE ? "."` 改为按 `mask` 取方向字形）。
  > 4. `drawGlyphs = cw >= 5`（`:647`）时才绘制字形，`cw < 5` 下方向字形不可见，属预期行为，无需额外处理。

#### B. 鼠标随动「深海探照灯」（Underwater Spotlight）
- **位置**：`src/tools/deepsea/renderer.ts`、`engine.ts`、`AsciiDeepSeaCanvas.tsx`、`src/tools/panels/DeepSeaTool.tsx`。
- **交互**：
  - 工具栏新增探照灯模式切换按钮（快捷键 `T`）：`off`（关）/ `cyan`（冷青声呐探照灯）/ `amber`（暖光潜水手电），支持在深夜/黄昏预设下默认推荐或一键开启。
  - 在 `world.pointer.active` 为真时，以 `(world.pointer.x, world.pointer.y)` 为光源中心，半径取 `Math.min(width, height) * 0.26`：
    - **水体体积光晕**：在水底渐变层之后绘制一层径向柔光渐变（`globalCompositeOperation = 'lighter'`，极低透明度避免过曝）；
    - **实体动态打光**：在绘制海底地形、海草、鱼群与大型生物时，按单元格到鼠标的距离计算二次衰减因子 `spot = Math.pow(Math.max(0, 1 - dist / radius), 2)`；
    - **夜间增益**：`night` 越大，探照灯提亮权重越高（例如 `lightBoost = spot * (0.45 + 0.95 * night)`），把黑夜里的鲸鱼皮肤纹理、章鱼触手与海底沉岩瞬间照出立体感！
    - **鼠标悬停与拖拽兼容**：不影响现有「悬停看物种状态」与「点击惊散鱼群」交互。
  > **【审核修订】**
  > 1. **`T` 快捷键需从零实现**：`DeepSeaTool.tsx` 当前没有任何 `keydown` 监听。新增时须：`input / textarea / select / [contenteditable]` 聚焦时忽略；带 `Ctrl / Meta / Alt` 修饰键时忽略；仅在工具面板挂载且可见时生效（含全屏屏保状态），卸载时移除监听。
  > 2. **触屏设备**：`engine.ts:245` 中 `p.active = inside && e.pointerType !== 'touch'`，触屏下 `pointer.active` 恒为 `false`，探照灯不会显示。方案二选一并在 UI 说明：(a) 触屏时探照灯固定在画面中心偏上并缓慢漂移；(b) 触屏长按时临时点亮（须与点击惊散鱼群区分）。
  > 3. **`FocusFlowTool` 复用同一 `AsciiDeepSeaCanvas`**：探照灯与洋流须通过 props 显式控制，`FocusFlowTool` 禅意背景下探照灯**默认关闭**，避免背景跟随鼠标干扰专注。
  > **【实施记录】** 触屏采用方案 (a)：`matchMedia('(hover: none)')` 时探照灯沿缓慢轨迹自动巡游（不改写 `pointer.active`，避免影响鱼群避让逻辑）；`AsciiDeepSeaCanvas` 新增 `spotlight`（默认 `'off'`）与 `currents`（默认 `false`）props，`DeepSeaTool` 默认开启洋流，`FocusFlowTool` 不传参保持原样。
  > 4. `world.pointer.x / y` 为画布局部 CSS 像素坐标（见 `engine.ts:241-244` 的 `toLocal`），按单元格计算距离时用 `col * cw + cw / 2` 对齐，不要混用 `dpr` 后的物理像素。

#### C. 流线平流深海洋流（Advected Punctuation Currents）
- **位置**：`src/tools/deepsea/renderer.ts` 新增 `drawCurrents(world, t)`，置于海底背景之后、鱼群之前。
- **算法**（Canvas 2D 轻量化实现，每帧仅绘制 ~80–160 个字符，开销 < 0.3ms，思路参考 `stream.frag.glsl` 的泳道平流）：
  - 定义 4–6 条覆盖全屏宽度的水平洋流泳道（分布在水深 `18%..78%` 之间），每条泳道有固定流速 `speed`、波长 `freq`、振幅 `amp` 与相位 `phase`；
  - 沿泳道按等距相位生成标点粒子（`~`、`-`、`,`、`.`、`_`），每个粒子拥有确定性 ID（保持字形身份不变地向右或向左平稳漂移，出界取模回绕）；
  - 当鼠标指针靠近洋流粒子时，给粒子施加平滑的垂直绕流偏转（模拟水流绕过障碍物），在探照灯光圈内略微提亮。
  > **【审核修订】** `cw < 5` 时全局不绘制字形，洋流须同步退化为 `1×1`～`2×2` 的低透明度微点（`fillRect`），与现有微像素块风格一致；洋流粒子落在已被生物占据的格（`cFlag[i] !== 0`）时跳过绘制，避免盖住生物轮廓。`prefers-reduced-motion` 下洋流停止平流、仅保留静态淡纹理。

### 3.3 Phase 2B（进阶可选）：WebGL2 GPU 字符图集渲染后端

#### 为什么需要 Phase 2B
Canvas 2D 在 `1920×1080` + `3px` 像素格下总格子数高达 `640 × 240 ≈ 153,600` 格，逐格 `ctx.fillText` 会把单核 CPU 打满。升级为 GPU 字符后端后，`2px–4px` 也能稳跑 60fps 且渲染**真正的清晰字符**。

#### 架构设计（`src/tools/deepsea/glRenderer.ts`）
- 定义统一接口 `IOceanRenderer`（`resize / setCellSize / setLocale / setSpotlight / setShowHud / setShowHoverLabel / render / destroy`），现有 `AsciiRenderer`（Canvas 2D）与新 `WebGLAsciiRenderer` 均实现该接口。
- **双层叠加策略（最稳妥、工作量最小）**：
  - 底层 `<canvas>` 使用 WebGL2 绘制整片字符网格（背景水体、洋流、海底、海草、鱼群、生物、墨汁、探照灯光晕）；
  - 上层透明轻量化 2D HUD Canvas（或同一 React 容器内叠加 `pointer-events-none` `<canvas>`）仅负责绘制左上角双语状态栏与鼠标悬停浮窗（避免在 WebGL 里处理复杂中文字体排版！）。
- **每帧 GPU 数据传输**：
  - 维护两张 `cols × rows` 的 `RGBA8` `DataTexture`（`NearestFilter`）：
    - `uFgTex`：`R, G, B` = 字符墨色，`A` = 字符在 `asciiAtlas` 中的槽位索引（`0..63`，编码为 `idx / 255.0`）；
    - `uBgTex`：`R, G, B` = 单元格背景/水体/底色，`A` = 发光/探照灯强度；
  - 每帧 JS 仅向两个 `Uint8Array` 写入变更格，最后执行 2 次 `texSubImage2D` + 1 次全屏三角形 DrawCall！
  - 片元着色器从 `asciiAtlas` 采样字形 Alpha，与 `uBgTex`、`uFgTex` 混合，并可选叠加轻微 CRT 扫描线 / 水下暗角 / 生物荧光外发光。
- **优雅降级**：若浏览器不支持 WebGL2 或上下文丢失，自动无缝退回现有 Canvas 2D `AsciiRenderer`；`FocusFlowTool` 禅意背景继续正常工作。

### 3.4 验收标准
- [ ] Phase 2A：所有 16 种生物边缘呈现清晰的方向字形；`T` 键与按钮切换探照灯在深夜模式下效果惊艳；背景洋流标点自然漂移；动态增删物种与 `3px–18px` 调节无任何报错（可用 `npm run build` + 浏览器实测验证）。
- [ ] Phase 2A 补充：发光生物（水母/灯笼鱼）边缘同样呈现方向字形；触屏设备探照灯按所选方案可用；`FocusFlowTool` 背景下探照灯默认关闭且无报错；输入框聚焦时按 `T` 不触发。
- [ ] Phase 2B（若实施）：`≥ 4px` 像素格下字形清晰可辨；`3px` 下帧率 ≥ 55fps（3 CSS px 在 2× 屏仅 6 物理像素，不要求字形可读）；中文 HUD 与悬停物种标签显示完好；`FocusFlowTool` 深海背景零报错。
  > **【审核修订】** 原「`3px` 下仍渲染清晰真字符」不现实，已按上条放宽。

---

## 4. 方向三：工具箱独立新神器 ——「2.5D 动态光影 ASCII 字符画工坊 (`#tool/ascii-studio`)」

> **优先级**：P1（独立懒加载工具，零耦合风险，极大增强「图像配色」工具矩阵）

### 4.1 产品定位与核心卖点
区别于网上千篇一律的“灰度转静态文本”，本站打造一款 **100% 本地零上传、带 2.5D 实时动态打光的 ASCII 字符画工坊**：
1. **任意图片秒变 2.5D 立体字符画**：拖入/选择/粘贴剪贴板 PNG/JPG/WebP（支持透明背景 PNG），可选上传自定义 Normal Map；
2. **边缘锐化 + 自动伪法线**：根据原图亮度梯度自动用 `| - / \` 勾勒轮廓，并推导每格 3D 法向量；
3. **交互式实时打光**：鼠标在画布上移动即为 3D 光源（或开启「自动环绕光」演示），支持月光、暖火把、赛博霓虹、白光棚灯，无需重新解析图片即可 60fps 实时重光照！
4. **多格式一键交付**：复制纯文本 ASCII、导出 2×/4× 高清光影 PNG（可选透明底）、导出独立彩色 HTML / SVG；
5. **可选彩蛋模式**：支持拖入本地短视频（`<video>`）或开启本地摄像头（`getUserMedia`，仅用户手动点击后触发、本地处理零上传）实时渲染动态光影 ASCII！

### 4.2 模块与目录规划
```text
src/tools/asciiStudio/
  types.ts              // 转换配置、光影参数、调色板、Grid 数据结构
  converter.ts          // 亮度采样 + Sobel 方向边缘字形 + 伪法线计算（纯函数，可在 Worker 内调用）
  converter.worker.ts   // Web Worker 封装，避免高分辨率图片/滑块拖动卡顿主线程
  renderer.ts           // 60fps 实时 2.5D 重光照渲染器（Canvas 2D，含底色留底/原图对比滑杆/高分 PNG 导出）
  exporters.ts          // 纯文本 ASCII / 彩色 SVG / 独立 HTML / 高清 PNG 导出
src/tools/panels/
  AsciiStudioTool.tsx   // 主面板组件（default export，dense: true）
```

### 4.3 核心算法规格

#### A. 像素网格 → 方向字符 + 伪法线 (`converter.ts`)
输入：`ImageData`（已缩放到 `cols × rows`，其中 `rows = Math.round(cols * (imgH / imgW) * 0.52)` 以补偿等宽字符高宽比）、`density`（0.5–2.0）、`edgeSensitivity`（0.05–0.5）、`normalStrength`（0.0–5.0）、`invert`、`charset`。
对每格 `(x, y)`：
1. 计算加权亮度 `L(x, y) = (0.2126*R + 0.7152*G + 0.0722*B) / 255 * (A / 255)`；
2. 中心差分梯度 `dx = L(x+1, y) - L(x-1, y)`，`dy = L(x, y+1) - L(x, y-1)`，`grad = Math.hypot(dx, dy)`；
3. **字形选择**：
   - 透明度 `A < 25` 记为空格（`alpha = 0`）；
   - 若开启边缘锐化且 `grad > edgeSensitivity` 且 `L < 0.78`：根据 `|dx|, |dy|` 与符号选择 `|`、`-`、`/`、`\`；
   - 否则按 `clamp(L * density, 0, 1)` 映射至所选字符集索引；
4. **法线向量**：
   - 若提供自定义法线贴图，解包 `[nx, ny, nz] = normalize(r/127.5 - 1, 1 - g/127.5, b/127.5 - 1)`；
   - 否则计算伪法线 `[nx, ny, nz] = normalize(-dx * normalStrength, dy * normalStrength, 0.55)`；
5. 输出全部使用 `TypedArray`（`Uint8Array` / `Float32Array`），通过 `Transferable` 零拷贝传回主线程。

#### B. 60fps 实时 2.5D 重光照渲染 (`renderer.ts`)
- 在重光照阶段**完全不需要重新运行转换**，只遍历已生成的 `cols × rows` 网格：
  - 虚拟光源位置 `(lx, ly, lz)`（`lx, ly` 归一化到画布坐标，`lz` 默认 `0.35`，可调）；
  - 对每个非透明字符格计算光照向量 `Lvec = normalize(lx - ux, ly - uy, lz)`；
  - 漫反射 `diff = Math.max(0, nx * Lvec.x + ny * Lvec.y + nz * Lvec.z)`；
  - 距离衰减 `atten = 1 / (1 + dist2 * falloff)`；
  - Blinn-Phong 高光：观察方向 `V = (0, 0, 1)`，半角向量 `H = normalize(Lvec + V)`，`spec = Math.pow(Math.max(0, dot(N, H)), shininess) * specIntensity`（`shininess` 默认 `24`，可调 `8–64`）；
    > **【审核修订】** 原公式 `pow(nz * 0.7 + diff * 0.3, 12)` 并非 Blinn-Phong（未使用半角向量，高光不随光源位置移动），已替换为标准形式。
  - 最终色彩 = `baseColor * (ambient + diff * atten * lightIntensity) + lightColor * (diff * atten * 0.45 + spec * atten)`；
  - 可选叠加柔和底色留底（`surfaceMix`）提升识别度；
  - 支持「左右分屏对比滑杆（Split Compare）」直接拖拽对比原图与 2.5D ASCII 效果。
- > **【审核修订 · 性能】** 网格上限 `220 × ~115 ≈ 2.5 万格`，每帧逐格 `ctx.fillText` 难以稳定 60fps（`fillText` 含字体整形开销）。实现要求二选一：
  > 1. **Canvas 2D 精灵方案（推荐首版）**：复用 `asciiAtlas` 离屏图集，每格用 `drawImage(atlas, sx, sy, 64, 64, dx, dy, cw, ch)` 绘制白色字形，再用 `globalCompositeOperation = 'source-atop'` 或逐行分批着色；颜色按光照量化到 32 级做批次合并，减少 `fillStyle` 切换。
  > 2. **WebGL2 方案**：直接复用方向 1 的 ASCII 片元着色器思路，把字形索引/法线/底色写入 `DataTexture`，光照在 GPU 计算。
  > 重光照循环只在光源位置或参数变化时触发（静止光源模式下不重绘）。

### 4.4 工具注册与 UI 设计
1. **注册文件**：
   - `src/tools/types.ts`：`ToolIconId` 新增 `'ascii'`（或 `'terminal'` / `'sparkles'`）；
   - `src/tools/ToolIcon.tsx`：映射对应 Lucide 图标（如 `Terminal` 或 `Grid2x2`）；
   - `src/tools/registry.ts`：新增一项：
     ```ts
     {
       id: 'ascii-studio',
       category: 'design',
       icon: 'ascii',
       badge: '2.5D Lit · Local',
       name: '2.5D 光影 ASCII 字符画工坊',
       nameEn: '2.5D Lit ASCII Studio',
       shortDesc: '100% 本地零上传，自动提取方向边缘字符与伪法线，鼠标实时打光并一键导出纯文本 / 高清 PNG / SVG',
       shortDescEn: '100% local image-to-ASCII studio with directional edge glyphs, synthesized normals, live 2.5D cursor lighting & HD export',
       keywords: ['ascii', 'art', 'glyph', 'normal', 'lighting', 'image', 'svg', '字符画', '光影', '转字符', '法线'],
       dense: true,
       component: lazy(() => import('./panels/AsciiStudioTool')),
     }
     ```
2. **默认示例图**：内置 1–2 个纯程序化生成的演示图案（如“无限莫比乌斯环浮雕”或“立体几何球体与棱镜” Canvas 生成图），用户首次打开无需先找图片即可立刻移动鼠标体验 2.5D 打光震撼效果！
3. **布局结构**：
   - 左侧（约 70% 宽）：深空交互画布（支持拖拽图片进入、`Ctrl+V` 粘贴截图、滚轮缩放、对比原图滑杆开关、光源模式切换「鼠标跟随 / 自动环绕 / 静止」）；
   - 右侧（约 30% 宽，可滚动）：参数控制面板（网格宽度 `40–220`、字符集、色板、边缘锐化、法线立体度、光源颜色与强度、底色留底、透明背景开关）+ 导出动作组（复制纯文本 / 下载高清 PNG / 下载 SVG）。

### 4.5 验收标准
- [ ] 打开 `#tool/ascii-studio` 即刻展示内置 2.5D 示例，移动鼠标有丝滑 60fps 立体光影变化。
- [ ] 支持文件选择、拖拽、`Ctrl+V` 剪贴板粘贴透明 PNG 与普通照片，转换通过 Worker 不阻塞 UI。
- [ ] 复制纯文本、下载 2× 高清 PNG、下载彩色 SVG 均可用且效果准确。
- [ ] 构建后确认该工具为独立 lazy chunk，首页与 `reader.html` 预缓存零增量。

---

## 5. 方向四（远期彩蛋）：可漫游的「ASCII 实验室后花园 / 2.5D 交互展厅 (`#tool/lab-world`)」

> **【状态更新】** 已并入方向五「可探索世界」（6.5），不再单独立项；本节保留作设计参考。

> **优先级**：P2（体量最大、最具纪念意义的个人站彩蛋，建议在方向 1–3 完成后再实施）

### 5.1 产品愿景
将「无限实验室 StoplessLab Studio」变成一座**可以走进去漫游的 2.5D ASCII 赛博花园**：
- 俯视角 55° 正交相机下的静谧月光数据草地、蜿蜒流淌的标点数据溪流、星散的字符石碑与光塔；
- 访客用 `WASD` 操控一位极简的“实验室探索者”漫步（`Shift` 加速、`T` 提灯、`M` 打开全图小地图、`E` 与展台互动）；
- 靠近不同地标遗迹时弹出互动提示，按 `E` 即可直接预览站内的真实作品卡片、打开工具或阅读实验手记；
- 按 `F2` 进入轻量“造景模式”，可放置字符树/灯塔/数据石碑、刷草地颜色、调月光与雾气，配方保存在本地 `IndexedDB`（支持导出/导入 JSON）。

### 5.2 技术架构（轻量化程序化资源，可直接参考 `ascii-engine` 管线适配）

```text
src/tools/labWorld/
  types.ts              // WorldRecipe v1、Landmark、Prop、BrushStroke
  world.ts              // 确定性种子世界（128×128m）、碰撞、地标与默认实验室布局
  vegetation.worker.ts  // Web Worker 按 16m 分块确定性生成 Instanced 数据草叶 Float32Array
  explorer.ts           // 纯程序化 Three.js 极简探索者几何体（胶囊身体+披风/光环+双腿两段式简易步态）
  stream.ts             // 沿样条曲线生成的流线标点数据河（带自定义平流 GLSL 着色器）
  scenery.ts            // 复用方向 3 的 converter 将程序化 Canvas 图案生成 2.5D 字符景物（光塔/石碑/树/终端柱）
  renderer.ts           // Three.js WebGL2 渲染管线（正交相机 + 离屏探索者转 ASCII + gl_FragDepth 深度重建 + Instanced 草地/景物）
  minimap.ts            // Canvas 2D 字符风格实时小地图与可缩放全图
  storage.ts            // IndexedDB 本地保存 + JSON 配方导入导出
src/tools/panels/
  LabWorldTool.tsx      // 全屏沉浸式工作台壳 + 终端风 HUD + 互动弹窗桥接 + F2 简易编辑器
```

### 5.3 核心技术要点
1. **探索者离屏转 ASCII + 深度重建（核心亮点）**：
   - 可用纯程序化 Three.js 几何体构建探索者（约 1.8m 高，包体 < 8KB，首帧秒开；也支持按需扩展骨骼动画模型）；
   - 渲染到专用 `WebGLRenderTarget(384, 512)`（附带 `DepthTexture`）；
   - 在主场景放置面向相机的 Quad，片段着色器从 `uColor` 取色并映射公共 `asciiAtlas`（保留底色留底 + 缩放自适应网格），同时将 `uDepth` 反投影回世界空间再投影至主相机写入 `gl_FragDepth`，实现探索者穿过草丛与绕过石碑的真实前后遮挡！
2. **数据草地 GPU 实例化**：
   - `16m × 16m` 分块，在 `vegetation.worker.ts` 用全局整数格点哈希（避免块边界重复生成）生成约 3–8 万根细窄草叶（每根 8 floats：`x, z, height, angle, phase, r, g, b`）；
   - 顶点着色器实现 GPU 风吹波动 + 探索者脚下半径 `0.9m` 柔和排开弯折；
   - 使用 `worldEpoch` 与分块版本号避免异步竞态覆盖新编辑。
3. **流线标点数据溪流**：
   - 将河道控制点做圆角插值生成带状网格，UV 记录 `(横截面距离, 沿河累计里程)`；
   - 片元着色器分 2 层泳道沿下游平流 `asciiAtlas` 槽位 `36..45` 的标点（河心快、岸边慢），岸边使用噪声柔和羽化湿润边缘，草地在湿润带自然稀疏。
4. **与站内内容打通（实验室灵魂）**：
   - 通过 `useSiteContent()` 读取站内真实的 `projects`、`notes` 以及 `TOOL_REGISTRY`，在世界内自动生成 4–6 座主题地标（如「作品星碑」「阅读器工坊」「深海入口」「实验手记塔」）；
   - 探索者走近地标 `2.5m` 内，底部 HUD 浮现 `[E] 查看 <标题>`，按 `E` 弹出详情或通过 hash 跳转对应工具。
5. **入口与快捷键治理**：
   - 注册到工具箱（`#tool/lab-world`，`category: 'focus'`，`dense: true`）并在 `GeekTerminal.tsx` 添加彩蛋命令 `explore` / `garden`；
   - 所有快捷键（`W A S D`、`Shift`、`E`、`T`、`M`、`F2`）仅在无输入框聚焦时生效；`Esc` 通过 `useEscapeLayer` 逐级关闭全图 → 编辑器 → 互动卡片，绝不误关外层工作台。

### 5.4 验收标准
- [ ] 轻量化无重型外部资产阻塞，首帧加载快（< 1.5s），桌面端稳跑 60fps。
- [ ] `WASD` / `Shift` 移动流畅，探索者穿过草地时草叶自然弯折，绕到石碑后方能被正确深度遮挡。
- [ ] 河流标点沿河道平滑流动；`T` 键提灯照亮周围景物、草地与水流；`M` 键打开可缩放全图；`E` 键可触发至少 3 类站内地标联动。
- [ ] `F2` 编辑器支持放置景物、刷草、撤销/重做与 IndexedDB 保存恢复。
- [ ] 独立 lazy chunk，确认未进入 `dist/sw.js` 阅读器预缓存清单。

---

## 6. 方向五：多场景 ASCII 生态引擎 ——「运动真实感 + 场景包框架 + 可探索世界」

> **优先级**：P0（取代原 Stage 3–5 的顺序，见第 7 节路线表）。目标：把 `#tool/deepsea` 从「屏幕大小的鱼缸」演进为**可多场景切换、可探索、生物运动真实**的 ASCII 生态引擎；海洋是第一个场景包。

### 6.1 现状诊断：运动为什么不真实（基于 `creatures.ts` / `world.ts` 代码核验）
1. **平移而非游动**：`integrate()` 将速度线性插值到期望速度（`c.vx += (c.dvx - c.vx) * k`），朝向 `face` 只做独立翻面。动物可原地倒退、侧滑，掉头时像被反向拖拽，没有转弯弧线。
2. **惯性与体型无关**：大小生物响应差不多快，鲸缺乏「重量感」，小鱼缺乏「瞬发感」；速度恒定，没有随摆尾产生的推进脉动。
3. **所有生物同一种游法**：水母、乌贼、鲸、鲨共用同一套速度插值。
4. **身体僵直**：身体整体按 `pitch` 刚体旋转，仅鲸豚有 `bend` 上下摆尾；转弯时不会弯成 C 形，尾鳍张合与推力无关。
5. **逐帧白噪声抖动**：`cruise()` 的 `wander` 与鱼群 `jitter` 每帧取 `Math.random()`，表现为神经质抽动。

### 6.2 运动真实感升级（Stage 3）
按「先易后难、每步可见效果」顺序实施，并沉淀为通用模块 `src/tools/deepsea/locomotion.ts`（后续抽到场景引擎公共层）：

| 步骤 | 内容 | 要点 |
| :--- | :--- | :--- |
| **M1 平滑随机** | 用平滑噪声（每只动物独立相位的 1D 值噪声 / OU 过程）替代逐帧 `Math.random()` | `cruise()` 游荡方向、鱼群 `jitter` 全部替换；表现为「慢慢改主意」 |
| **M2 朝向驱动运动** | 引入航向角 `heading`，推力只沿身体前向；侧向阻力 ≫ 前向阻力；转向角速度上限 ∝ 速度 / 体长（最小转弯半径约 0.5–1 L） | 掉头画出 U 形弧；保留现有 `face` 翻面作为侧视下的「转身」表现，但位移由航向决定 |
| **M3 脊柱弯曲** | 由航向/俯仰角速度求曲率 κ，在采样坐标上按 `κ·(s - s₀)²` 弯曲身体（与现有 `bend` 同一机制，零额外采样）；尾鳍张开幅度与推力挂钩 | 转弯 C 形弯曲、尾部滞后头部 |
| **M4 推力-阻力物理** | 质量 ∝ L³，阻力 ∝ v²，推力按摆尾相位脉冲施加（摆尾频率已由 `beat` 驱动） | 大型生物加速慢、滑行远；小鱼起步/急停快；速度轻微脉动 |
| **M5 运动模型库** | 每种生物声明一种模型：摆尾巡游、冲刺-滑行、上下摆尾长滑行（鲸豚）、收缩-漂移（水母）、喷射推进（乌贼/章鱼）、爬行（海底） | 后续场景直接复用：扑翼-滑翔（鸟）、无惯性纤毛游动（微生物）、悬停漂移（萤火虫） |
| **M6 鱼群进阶** | 拓扑邻居（最近 6–7 个）替代纯距离半径；转向角速度上限；捕食者预判拦截 + 冲刺-疲劳-休息体力循环；洋流按体型反比作用于所有生物 | 冲散后整体恢复、波浪式伸缩 |
| **M7 调试叠加层** | 开发开关（如 `?debug=motion` 或快捷键）绘制速度、航向、转弯半径、脊线 | 用数据而非感觉调参 |

> **【实施记录 · 第一批（M1–M4、M7、M6 部分）】**
> - **侧视转身 = 深度平面偏航**：新增 `yaw`（0 向右 / π 向左 / π/2 正对观众），`face = cos(yaw)`，水平速度 `vx = u · cos(yaw)`；掉头时先刹车、转身中保留约 ⅓ 速度、经正对观众的透视缩短后再加速，不再侧滑或倒退。`faceLock` 与手绘精灵生物保留原直接模型。
> - **防转身抖动**：弱反向意图需持续 0.3s 才转身（强反向立即转）；小幅后方修正改为低速倒划（≤ 0.12L/s），抑制位置跟随类 P 控制器（如护航、跟随）因转身延迟产生的振荡；海豚伴游鲸鱼时锁定鲸鱼朝向；修复 `integrate()` 边界回推与 `dir` 不一致导致的屏外来回掉头。
> - **体型惯性**：响应速率按 √(体长/屏幕) 缩放（0.8–1.45×）；摆尾推进使位移按 2× 摆尾频率 ±7%/质量系数脉动（水母、乌贼、章鱼等自带节律的生物除外）。
> - **脊柱弯曲**：曲率 κL = 俯仰角速度 / max(速度, 0.5L/s) × L，平滑后以 `0.5·κL·(s−0.5)²` 弯曲采样坐标，上限 0.6。
> - **平滑随机**：`math.ts` 新增 `randn` / `ouStep`；生物 `wander` 4 处随机游走改为 OU 二阶平滑；鱼群逐帧白噪声 `jitter` 改为每条鱼独立的 OU 力（约 0.8s 记忆）。
> - **鱼群转向上限**：平静 3.2 rad/s，受惊最高 12.2 rad/s（C 形惊跳）。
> - **调试**：`?debug=motion` 显示速度（青）、期望速度（黄虚线）、身体轴（品红，长度示意透视缩短）、`u / yaw / κL` 与鱼群速度，并暴露 `window.__deepseaWorld` 供采样。
> - **实测（无头浏览器 10–20s 采样）**：非锁定生物倒退侧滑 0 次；屏内 1.2s 内连续掉头由乌贼 73 次 / 海豚 30 次降至海豚 6 次（均为驱赶鱼群等真实机动）；曲率不再饱和；25s × 6 倍昼夜循环无异常。
> **【实施记录 · 第二批（步态 / M5 部分）】**
> - **按物种的游动步态 `Def.gait`**：取代原先只给鲸豚的 `bend`。`lateral`（鲨鱼、硬骨鱼左右摆尾）：侧视下摆动主要朝向/背离观众，表现为沿身体向后传播的明暗波、尾鳍在摆动中段的透视缩短、以及略带俯视角的小幅上下波；`hinge` 越靠后越僵硬（旗鱼只摆尾柄，鲨鱼从体前 30% 起摆）。`fluke`（鲸豚上下摆尾鳍，完全可见）振幅约为旧值 3 倍（尾尖 ≈0.08L）。
> - **用力程度 `effort`**：由维持速度（∝ 体长/秒）与加速需求求得，平滑后同时控制摆尾振幅、摆尾频率与推进脉动：冲刺时大幅快摆，巡游时从容，滑行时几乎不摆。
> - **滑行 `glide`**：大白鲨、双髻鲨、抹香鲸在平缓下潜时停止摆尾靠惯性滑行（负浮力动物的省力策略）。
> - **配平 `trim`**：鲨鱼低速时抬头（负浮力需要攻角产生升力），双髻鲨略小。
> - **蝠鲼、海龟**：振翅/划鳍频率随用力程度变化，巡游时更慢、更舒展。
> - **调试入口**：`?debug=motion` 现在既可写在 `#` 前，也可写在 `#tool/deepsea?debug=motion` 之后（此前后一种会让工具路由匹配失败，表现为打不开）。
> **【实施记录 · 第三批（高清写实像素模式 + 模型重建）】**
> - **像素格 2–4px = 高清像素模式**（滑块下限 3 → 2px）：生物与鱼不再逐格 `fillRect`/`fillText`，而是逐像素写入一张位图（`ImageData`），再经高质量插值平滑放大；墨汁、咬食热度、尾流改为同样平滑放大的场图。尾流、墨汁、鱼群间距与精灵比例沿用经典 6×9 格，模式切换不改变生态行为。
> - **光照**：`lit()` 改为圆柱截面模型（上前方来光包裹背部、向腹部衰减、背脊顶缘略暗），经典 ASCII 模式同样受益；高清模式另加皮肤颗粒（随身体移动）、湿润高光、半透明鳍、发光生物的水中光晕（加色混合）。
> - **模型重建**：鮟鱇（大头、下颌外凸与针齿、背鳍竿与发光饵球及光晕）、海马（管状吻、头冠、骨环躯干、卷尾、快速颤动的背鳍）、螃蟹（拱形背甲、柄眼、交替下探的螯、四对交替迈步的关节足）在高清模式下改用参数化模型（`Def.hd`），经典模式仍用原字符画；鲨鱼/旗鱼的背鳍、胸鳍与新月形尾鳍改为后缘内凹的镰刀形（`fin()`），大白鲨与双髻鲨加 5 道鳃裂。
> - **海床与海草**：高清模式下岩石/沙地为多尺度噪声纹理并带顶缘受光，海草为连续茎干与交替叶片。
> - **性能（无头软件渲染，中位帧时）**：9px 经典 12ms、4px 6ms、2px 24ms；1px 为 85ms，故不开放。
> - **待重建**：蝠鲼（目前为平面三角翼）、海龟、鲸豚细节（腹褶、喷气孔）、水母伞缘。
> **【实施记录 · 第四批（屏幕平面弧线转身）】**
> - **问题**：第一批的「深度平面偏航」转身在画面上表现为身体缩成一团再镜像展开，观感诡异。
> - **改为屏幕平面航向 `heading`**：自由游动的生物沿身体方向推进，按物种转向速率旋转航向；掉头是一段穿过竖直方向的紧凑弧线（有空间或想上浮时抬头翻越，靠近水面或想下潜时低头绕下），转身中保持约 40% 速度，身体按转向速率/速度弯成 C 形；经过竖直时身体高度短暂压缩（翻滚保持背部朝上），朝向在越过竖直约 7° 后才翻转，避免近竖直时左右闪烁。巡游俯仰仍受 `maxPitch` 限制；鳍与浮力提供小幅竖直漂移（`heave`），悬停微调不必整体倾斜。行为摆姿（`pitchLock`：双髻鲨扫头、抹香鲸竖睡、旗鱼挥剑）与手绘精灵沿用原模型。
> - **像素格范围改为 2–9px**（自动 7–9px）。
> - **实测**：单次转身 ≤1.9s（座头鲸）、海豚约 1.4s，无卡在转身中的个体；无倒退滑行、无异常。
> - **待做**：M5 运动模型库（水母收缩-漂移、乌贼喷射、小型鱼冲刺-滑行）、M6 其余（拓扑邻居、捕食预判拦截与体力循环、洋流按体型作用于大型生物）。

**约束**：不得回退现有 16 物种行为状态机（`think()` 中的狩猎、气泡网、声呐、墨汁等），只替换「期望速度 → 实际运动」这一层；每步完成后用 `3px–18px`、16 物种全开、昼夜切换、暂停、全屏屏保回归验证。

### 6.3 场景包框架（Stage 4）
引擎共用、场景即数据：将深海代码中通用能力（字符格渲染、生物栅格化、探照灯、流场、昼夜、鱼群/群体算法、悬停标签、HUD）抽为公共层，场景差异收敛为一个 `ScenePack` 配置：

```ts
interface ScenePack {
  id: string;                 // 'ocean' | 'firefly-forest' | ...
  name: { zh: string; en: string };
  medium: { gravity: number; drag: number; buoyancy: number }; // 水 / 空气 / 微观流体
  light: LightModel;          // 深度分色衰减 / 月光+萤火 / 显微镜透射光
  terrain: TerrainGenerator;  // 海底 / 树林地面 / 冰面 / 洞壁
  flow: FlowField;            // 洋流 / 风 / 上升气流 / 布朗扰动
  particles: ParticleSpec[];  // 海洋雪、气泡 / 雨、孢子 / 雪
  species: SpeciesDef[];      // 生物定义 + 运动模型（6.2 M5）
  ambience?: AmbienceSpec;    // 环境音
  codex?: CodexEntry[];       // 图鉴
}
```
- 工具外壳变为场景切换器；每个场景包独立懒加载 chunk，互不牵连，仍满足阅读器预缓存零增量。
- **先把深海重构为第一个场景包**，行为与画面零回退后再做新场景。

### 6.4 场景候选（按复用度与效果排序）
1. **萤火虫夜森林（推荐第二个场景）**：黑暗 + 生物发光，与深海互补；探照灯→手提灯（飞蛾扑灯），洋流→风吹草浪；萤火虫**同步闪烁**用 Kuramoto 耦合振子模型（真实现象）。
2. **黄昏椋鸟群天空**：鸟群算法的真实原型（Murmuration），直接复用鱼群代码；云层字符密度、远方雷雨、猛禽冲入触发闪避波。
3. **显微镜下的一滴池水**：草履虫、轮虫、硅藻、布朗运动；**低雷诺数物理**（无惯性，停止划动立即停下），与海洋形成科学对比，契合实验室主题。
4. **极地冰原（冰上 / 冰下分屏）**：极光、企鹅入水由行走切换为游泳、海豹与磷虾。
5. **地下溶洞**：蝙蝠群、盲鱼、发光蕈蚊「星空」，复用黑暗 + 灯光玩法。
> 珊瑚礁浅海不单列场景，作为海洋场景 0–30m 浅水带（见 6.5 深度分层）。

### 6.5 可探索世界（Stage 6，框架级能力，每个场景通用）
1. **相机 / 视口**：世界坐标与画布解耦（当前 `world.ts` 世界尺寸 = 画布尺寸），世界可宽数千屏、深数十屏。
2. **区块确定性生成**：地形与景物由区块坐标哈希决定，重访一致、无需存地图；相机附近生物完整模拟，远处仅保留统计状态（模拟 LOD）。
3. **玩家载具**：海洋为极简 ASCII 潜水器（WASD、压载下潜/上浮、自带探照灯、主动声呐 ping 在黑暗中勾勒生物轮廓、深度/水温/压强（≈ 1 + 深度/10 atm）/光照仪表）；其他场景对应提灯旅人、飞行视角等。
4. **海洋深度分层**：透光层 0–200m（阳光、焦散、鱼群、鲸、海草林）→ 暮光层 200–1000m（灯笼鱼、乌贼）→ 午夜层 1000–4000m（仅生物发光与探照灯）→ 深渊带（热液喷口、管虫、鲸落）；生物按真实栖息深度分布；**RGB 分通道按深度指数衰减**（红光最先消失），探照灯照亮处恢复原色；海洋雪随深度增密；昼夜垂直迁移。
5. **图鉴与进度**：首次遭遇记录学名、栖息深度与一条真实科普；最大深度记录；本地持久化。
6. **声音（可选）**：低通水下环境音、声呐提示音、WebAudio 声像定位鲸歌。
7. **性能前提**：世界与图层规模扩大后 Canvas 2D 成为瓶颈，**原 Stage 2B（WebGL2 字符后端）在此阶段转为必选**。
> 原方向四（`#tool/lab-world` 实验室花园）的角色漫游、区块生成、提灯、小地图、本地存档与本节高度重合，**并入本节实现，不再单独立项**。

### 6.6 验收标准
- [ ] Stage 3：掉头有可见转弯弧，无原地倒退/侧滑；大型生物明显更「重」；转弯时身体弯曲；无逐帧抖动；调试叠加层可显示速度/航向/脊线；16 物种全部行为状态机正常。
- [ ] Stage 4：深海重构为场景包后画面与交互零回退；场景切换器可用；每个场景包为独立 lazy chunk，阅读器预缓存数量不变。
- [ ] Stage 5：萤火虫夜森林可用，同步闪烁从无序逐渐收敛。
- [ ] Stage 6：可在海洋中连续下潜至深渊带，光照/生物/仪表随深度变化；图鉴记录持久化。

---

## 7. 推荐分阶段实施路线与验证清单

建议按以下顺序逐步交付、每阶段独立自测并提交，控制单次改动风险：

| 阶段 | 内容 | 预估体量 | 独立验收重点 |
| :--- | :--- | :--- | :--- |
| **Stage 0** ✅ | 抽出 `src/utils/asciiAtlas.ts`（含墨量实测自动排序） | 小（~120 行） | 离屏预览页/控制台导出 dataURL 目测确认 64 槽位排布、阶梯单调、Mipmap 正常（项目当前无测试框架；如需单元测试须先引入 `vitest`） |
| **Stage 1** ✅ | **方向 1**：首页 3D 光学雕塑实时 ASCII 模式 | 中（~300 行） | 收敛 `DEFAULT_HERO_TUNING` 单一来源、`sanitizePrefs` 新字段校验、动态降 dpr 后字符格正确；5 款模型切换、关闭零回退、壁纸导出、偏好持久化 |
| **Stage 2** ✅ | **方向 2A**：DeepSea 方向边缘 + 探照灯 + 流线洋流 | 中（~400 行） | 16 物种（含发光生物）方向边缘、`T` 键（新建 keydown + 输入框防护）、触屏方案、`FocusFlowTool` 默认关闭、`3–18px` 切换顺畅 |
| **Stage 3** | **方向 5 · 运动真实感**（6.2 M1–M7） | 中大（~600 行） | 转弯弧线、体型惯性、脊柱弯曲、无抖动、调试叠加层；16 物种行为零回退 |
| **Stage 4** | **方向 5 · 场景包框架**（6.3）+ 深海重构为首个场景包 | 中大（~700 行） | 零回退、场景切换器、独立 lazy chunk |
| **Stage 5** | **方向 5 · 萤火虫夜森林**（6.4） | 中（~500 行） | Kuramoto 同步闪烁、风场、手提灯与飞蛾 |
| **Stage 6** | **方向 5 · 可探索世界**（6.5）+ **方向 2B** WebGL2 字符后端（转为必选） | 大（~1500 行） | 相机/区块/载具/深度分层/图鉴；`≥4px` 字形清晰、WebGL 失败降级 Canvas 2D |
| **Stage 7** | **方向 3**：`#tool/ascii-studio` 2.5D 光影 ASCII 工坊 | 中大（~750 行） | 内置示例秒开、精灵图集绘制稳 60fps、拖图/粘贴 Worker 无卡顿、PNG/SVG/文本导出 |
| ~~方向 4~~ | `#tool/lab-world` 已并入 Stage 6（见 6.5 末注） | — | — |

### 每阶段通用构建与验证命令
```powershell
# 1. 类型检查与生产构建（注意大写盘符 F:）
Set-Location 'F:\视频制作\StoplessLab-Studio'
npm run build   # 已包含 tsc -b 类型检查，无需再单独执行 npx tsc --noEmit

# 2. 检查构建日志中 PWA 阅读器预缓存清单数量（确认未混入 Three.js 或新工具 chunk）
# 期望输出类似：[stopless-pwa] Injected 37 reader precache assets (build xxxxxxxxxxxx)

# 3. 本地启动预览并用真实浏览器核验（0 console error / 0 pageerror / 0 404）
npm run start
```
