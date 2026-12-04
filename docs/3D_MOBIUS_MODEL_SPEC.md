# StoplessLab Studio — 第 5 款首页 3D 模型开发规范：无限莫比乌斯（Stopless Möbius）

> 本规范用于为 **无限实验室（StoplessLab Studio）** 新增第 5 款首页 3D 半透明光学折射模型——直接延展自网站主视觉标志（`public/avatar.svg` 的 **-45° 3D 液态铬金无限莫比乌斯丝带**），实现「网站名称（无限实验室）× 头像徽标 × 导航图标 × 首屏 3D 主视觉」的完全品牌闭环。

---

## 一、精确接入位置与现有架构契约

项目已完成 `src/components/hero3d/` 模块化重构，本次扩展严格遵循现有规范，**零新增 npm 依赖**。

### 需新增 / 修改的文件（仅 3 处）
1. **新建** `src/components/hero3d/mobiusModel.ts`
   - 导出：`export function buildMobiusRig(ctx: RigBuildContext): ActiveModelRig`
   - 必须使用 `createTracker()` 统一登记全部 `BufferGeometry` / `Material` / `Texture`，在 `dispose()` 中一次性彻底释放，零内存泄漏。
2. **修改** `src/data/heroModels.ts`
   - 扩展类型：`export type HeroModelId = 'liquid' | 'singularity' | 'gyroscope' | 'prism' | 'mobius';`
   - 在 `HERO_MODELS` 数组中新增第 5 项（**必须包含中英文双语字段**，以兼容全站 ZH/EN 切换）：
     ```ts
     {
       id: 'mobius',
       label: '无限莫比乌斯',
       enLabel: 'Stopless Möbius',
       desc: '源自无限实验室标志的斜 45° 立体莫比乌斯光学玻璃丝带 + 永动穿梭流光脊线',
       enDesc: 'Signature 45° sculpted optical-glass Möbius infinity ribbon with perpetual luminous pulse',
     }
     ```
   - （提示：保持 `singularity` 作为默认首屏或按需排列顺序，切勿破坏现有 4 款模型的 `id`。）
3. **修改** `src/components/LiquidSculptureCanvas.tsx`
   - 引入 `buildMobiusRig` 并在 `buildHeroModelRig` 的 `switch (id)` 中增加：
     ```ts
     case 'mobius':
       return buildMobiusRig(ctx);
     ```

### 必须遵守的现有管线参数
- 取景盒边界：`FRAME = { radiusV: 1.85, radiusH: 2.7 }`（详见 `LiquidSculptureCanvas.tsx`），模型主体斜 45° 摆放后的包围半径应控制在 **`radiusV ≈ 1.65–1.85`** 之间，既饱满有张力又不裁切。
- HDR 泛光阈值：`BLOOM = { strength: 0.48, radius: 0.55, threshold: 1.1 }`，发光部件使用 `shared.ts` 的 `hdr(hex, intensity)`（`intensity > 1.1` 才会溢出电影级柔光），也可在返回的 `ActiveModelRig.bloom` 中微调本模型专属强度（建议 `{ strength: 0.46, radius: 0.52 }`）。
- 完整兼容 `RigFrame`（`t`, `reducedMotion`, `pixelRatio`, `camera`, `pointerRay`），开启 `reducedMotion` 时保持静态优雅姿态。

---

## 二、视觉设计理念：从 `avatar.svg` 升维成电影级 3D 光学雕塑

参考 `public/avatar.svg` 的品牌基因：
- **核心廓形**：标志性的 **斜 45° 左下→右上上扬** 的三维立体 `∞` 莫比乌斯丝带（无任何文字/字母，纯粹雕塑形态）。
- **品牌色带**：珍珠白 `#ffffff` → 冰青 `#38bdf8` → 电光靛 `#6366f1` → 幻紫 `#a855f7` → 极光粉 `#f0abfc`。
- **核心视觉爆点**：
  1. **双重光学折射**：丝带在中心交叉处前后分层，透过前景半透明丝带看后层丝带与背景 `STOPLESSLAB` 字样时，产生惊艳的**双层折射扭曲 + 棱镜 RGB 色散**；
  2. **永动穿梭能量脊线（Stopless Pulse）**：丝带表面嵌有细长的 HDR 流光脉冲彗星，沿莫比乌斯单侧闭环永不停歇地追逐穿梭，诠释「无限（Stopless）」精神！

---

## 三、几何、材质与动效详细技术规范

### 1. 参数化三维莫比乌斯丝带几何（`createMobiusRibbonGeometry`）

**禁止使用普通 `TorusKnotGeometry` 或简单圆管**，请用自定义参数扫掠生成高精度无缝闭合三维莫比乌斯丝带：

1. **三维空间 `∞` 中心脊线 `C(u)`**（`u ∈ [0, 2π]`）：
   ```ts
   // 推荐比例：保证斜 45° 旋转后完美填满 FRAME.radiusV ≈ 1.80
   const A = 1.92; // 横向半跨度
   const B = 1.48; // 双环饱满高度
   const D = 0.52; // Z 轴穿插景深（确保交叉点前后拉开清晰空间，绝不自交穿模！）

   x(u) = A * Math.sin(u);
   y(u) = B * Math.sin(u) * Math.cos(u);
   z(u) = D * Math.cos(u);
   ```
   - 核验交叉点：`u = 0` 时 `(0, 0, +0.52)`，`u = π` 时 `(0, 0, -0.52)`，中心前后净距 `1.04` 单位，立体穿插感极强且在任意 360° 拖拽视角下均不穿模！
2. **平行传输标架（Rotation Minimizing Frame / Bishop Frame）**：
   - 使用平行传输（Parallel Transport）沿闭合曲线递推 `(T, N, B)`，再在首尾闭合处将累计扭转误差线性均分消除，**避免 Frenet 标架在拐点处法线突变翻转**。
3. **带柔化倒角的扁平光学丝带截面 + 莫比乌斯扭转**：
   - 截面采用圆润超椭圆 / 倒角矩形（`superellipse`，半宽 `w = 0.31`，半厚 `h = 0.145`，指数 `n ≈ 2.6`），既保留宽扁丝带的优雅刀锋高光面，又有厚实玻璃折射体量。
   - **纯正单侧莫比乌斯扭转**：沿 `u ∈ [0, 2π]` 绕切线额外线性扭转 **`π`（180°）**！因为超椭圆截面具有 `180°` 旋转对称性，绕行一周翻转 180° 后截面轮廓完美无缝重合，同时在拓扑上形成真正的单侧莫比乌斯带！
   - 细分精度：桌面端 `uSteps = 220, vSteps = 32`；移动端 `uSteps = 128, vSteps = 20`。
   - **UV 映射**：`uv.x = u / (2π)`（沿丝带走向），`uv.y = v / (2π)`（绕截面一圈），方便 Shader 沿丝带做流畅的脉冲动画。
   - **法线无缝闭合**：使用索引缓冲（`setIndex`）并确保首尾闭合环法线连续平滑，无接缝暗线。
4. **标志性斜 45° 构图方向（务必核对！）**：
   - Three.js 右手坐标系中，`ribbonHolder.rotation.z = Math.PI / 4`（逆时针 +45°）会让水平 `∞` 从**左下角向右上角上扬**，与 `public/avatar.svg` 的 `rotate(-45)` 视觉角度 **100% 一致**！（切勿写成 `-Math.PI / 4` 导致向下坠落。）
   - 再辅以轻微自然倾角（如 `rotation.x = 0.16`），开屏瞬间就能一眼看到立体穿插景深。

---

### 2. 主体光学玻璃材质（Physical Transmission + 细微流体呼吸）

使用与 `liquidModel.ts` 一致的高级 `MeshPhysicalMaterial` 参数体系，确保完美接入现有 Studio Lightbox PMREM 条纹高光环境与 `STOPLESSLAB` 背景折射：
- `color: '#ffffff'`
- `metalness: 0.02`, `roughness: 0.025`
- `transmission: 1`, `thickness: 1.9`, `ior: 1.52`, `dispersion: 5.2`
- `iridescence: 1.0`, `iridescenceIOR: 1.38`, `iridescenceThicknessRange: [160, 680]`
- `clearcoat: 1.0`, `clearcoatRoughness: 0.02`, `specularIntensity: 1.0`
- `attenuationColor: '#a5b4fc'`, `attenuationDistance: 4.2`
- `envMapIntensity: 1.95`
- **可选加分细节（`onBeforeCompile`）**：
  - 沿 `uv.x` 注入极轻微的平滑丝绸波纹呼吸（幅度 `<= 0.018`，切勿破坏光滑表面与优雅轮廓），让丝带仿佛在缓慢流动。

---

### 3. 标志性「永动流光脊线」（Stopless Traveling Energy Ribbon）

呼应 `avatar.svg` 上那道灵魂级白青高光脊线，并升维为动态 HDR 电影效果：
1. **双沿脊线发光微管（2 条，分别贴合丝带宽面的正反两脊或上下双缘）**：
   - 沿同一条莫比乌斯中心曲线 + 截面宽边偏移（如 `±0.92 * w` 处）构建极细的闭合管线几何（半径 `0.015`），因单侧莫比乌斯扭转 `π`，一条从 `+w` 出发的脊线绕行一周后会自然衔接到 `-w`，再绕一圈回到起点（`u ∈ [0, 4π]` 单根连续大闭环！非常酷的真实拓扑细节！）。
2. **自定义 HDR 脉冲 `ShaderMaterial`（`AdditiveBlending`, `depthWrite: false`）**：
   - 基底保留极细微柔和的品牌渐变微光（冰青 `#38bdf8` → 靛紫 `#818cf8` → 极光粉 `#f0abfc`，亮度约 `0.45`，不触发过曝 Bloom）。
   - **2–3 束高速穿梭的「永动流光彗星」**沿 `u` 持续绕莫比乌斯单侧轨道循环奔跑，彗星头部使用 `hdr` 线性亮度 `2.2–2.8`（高于 `BLOOM.threshold = 1.1`），激发电影级克制柔光拖尾！
3. **内置发丝折射骨架（可选，极克制）**：
   - 在丝带中心轴 `C(u)` 内部放置一根极细的淡银白核心丝线（`opacity: 0.25`），透过高 `ior` 玻璃观察时会产生精致的光学放大与弯曲畸变。

---

### 4. 交互响应与氛围细节

1. **鼠标射线交互（复用 `frame.pointerRay`）**：
   - 将 `pointerRay` 转换到模型局部空间，计算与中心平面/丝带的接近度 `hoverBoost`（平滑插值 `lerp`）。
   - 光标贴近丝带时，永动流光脉冲的穿梭速度平滑提升约 `1.6x`、彗星高亮轻微增强，同时鼠标拖拽旋转惯性由外层 `LiquidSculptureCanvas` 自动提供。
2. **环绕微光星尘轨**：
   - 生成 `60–110` 颗柔和微粒子（复用 `ctx.particleTex`，`AdditiveBlending`），沿莫比乌斯曲线外扩偏移分布并缓慢漂移，增强 3D 纵深而不抢主体风头。
3. **轻柔悬浮与呼吸**：
   - `reducedMotion === false` 时，外层随时间缓慢自转，丝带自身附加极微弱的俯仰呼吸（`±0.08 rad`），保持优雅克制。

---

## 四、移动端与验收红线

1. **5 按钮切换胶囊适配 390px 手机端**：
   - 新增第 5 个模型后，检查 `HeroSection.tsx` 底部切换胶囊在 `390×844` 手机竖屏下能否自动居中、无横向滚动条且不把 CTA 按钮挤出首屏（必要时微调胶囊圆角为 `rounded-2xl sm:rounded-full`）。
2. **严格构建与资源检查**：
   - 运行 `npm run build`（`tsc -b && vite build`）必须 **0 TypeScript 错误、0 警告**。
   - `LiquidSculptureCanvas` chunk 压缩后保持在 `< 26 KB gzip`。
   - 切换 5 个模型来回测试 10 次，无闪烁黑屏、无控制台 WebGL 错误、无内存持续上涨。
3. **视觉验收标准**：
   - 开屏一眼即可看出与 `public/avatar.svg` 同源的 **斜 +45° 上扬立体莫比乌斯 `∞` 轮廓**；
   - 背后 `STOPLESSLAB` 字母透过前后双层交叉透明玻璃呈现出清晰迷人的折射扭曲与 RGB 色散；
   - 永动流光彗星沿莫比乌斯单侧表面丝滑穿梭并触发克制的 HDR 柔光，拖拽 360° 任意角度均光滑无缝、不穿模。

---

## 五、给 Claude 的直接开场指令（可直接复制粘贴）

> 请阅读 `docs/3D_MOBIUS_MODEL_SPEC.md`，并参考现有的 `src/components/hero3d/shared.ts`、`src/components/hero3d/liquidModel.ts`、`src/components/LiquidSculptureCanvas.tsx` 和 `src/data/heroModels.ts`。
> 请按规范新增第 5 款首页 3D 模型 **`mobius`（无限莫比乌斯 / Stopless Möbius）**：
> 1. 新建 `src/components/hero3d/mobiusModel.ts`，基于平行传输标架（Rotation Minimizing Frame）构造带 180° 单侧莫比乌斯扭转、圆角扁平超椭圆截面且 Z 轴清晰穿插的斜 +45° 立体 `∞` 光学玻璃丝带；
> 2. 沿真实单侧莫比乌斯 4π 闭合边缘构建 HDR 永动流光脉冲脊线（配合现有 `UnrealBloomPass` 柔光与 `frame.pointerRay` 鼠标加速交互）+ 环绕微星尘；
> 3. 更新 `src/data/heroModels.ts`（含中英文双语字段）与 `src/components/LiquidSculptureCanvas.tsx` 完成接入，检查 5 个切换按钮在 390px 手机端的居中排版；
> 4. 最后运行 `npm run build` 确保零报错通过严格类型检查。
