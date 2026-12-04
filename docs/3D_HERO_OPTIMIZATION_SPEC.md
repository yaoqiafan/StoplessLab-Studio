# StoplessLab Studio — 首页 3D 半透明折射模型电影级优化规范

> 本文档面向 AI 编程助手（如 Claude / Claude Code）或图形学开发者，用于将 `StoplessLab-Studio` 首页的 4 款 3D 半透明折射模型从「基础几何 Demo 质感」全面升级为 **Awwwards Site of the Year 电影级光学视觉质感**，同时严格保持轻量云服务器秒开性能。

---

## 一、项目现状与必须保留的接口契约

### 技术栈
- `Vite 6` + `React 19` + `TypeScript 5.7`（`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`）
- `Tailwind CSS v4` + `Framer Motion 12`
- `Three.js 0.173.0`（已内置 `three/examples/jsm/postprocessing/*`，支持 `MeshPhysicalMaterial.dispersion`、`EffectComposer`、`UnrealBloomPass`、`OutputPass`，**无需新增第三方 npm 依赖**）

### 相关文件
- `src/components/LiquidSculptureCanvas.tsx`：**本次核心重构文件**（被 `HeroSection.tsx` 通过 `React.lazy` 懒加载，**禁止从该文件导出任何运行时常量**，避免破坏 Three.js 拆包）
- `src/data/heroModels.ts`：模型类型与文案定义（`HeroModelId = 'liquid' | 'singularity' | 'gyroscope' | 'prism'`）
- `src/components/HeroSection.tsx`：首屏容器与 4 模型切换胶囊 UI
- `src/data/site.ts`：全站配置（含 `siteConfig.heroWordmark = 'STOPLESSLAB'`）

### 必须保持不变的组件 Props
```ts
interface LiquidSculptureCanvasProps {
  modelId: HeroModelId;
  autoRotate: boolean;
  onPointerHoverChange?: (hovering: boolean) => void;
}
```

---

## 二、当前版本显得「粗糙 / Demo 感」的根因诊断

1. **缺少 HDR 泛光后处理管线（Bloom）**
   - 直接 `renderer.render(scene, camera)` 导致光子环、金属高光边缘、神经光丝没有丝毫 HDR 柔光溢出，显得干瘪生硬。
2. **基础几何体过于单薄（Primitive 感强）**
   - 液态球目前仅在 CPU 端做简单 `sin/cos` 叠加，波纹呆板，缺少 **GPU 3D Simplex / Curl FBM 多倍频流体噪声** 的丝绸液态褶皱。
   - 星环仅用光秃秃的 `TorusGeometry`，缺乏真实工业设计的**阶梯倒角截面、切面反射、联轴销钉与精密数字刻度**。
   - 黑洞由普通圆环和球体硬拼而成，缺乏真实**引力透镜光线弯曲（Raymarching）**对背后文字与吸积盘的物理折弯效果。
3. **棚拍反射环境过粗**
   - 仅靠 6 个纯色方块构建 PMREM，反射高光宽大平庸，缺少苹果/汽车广告级的**高对比渐变条纹柔光箱（Lightstrip Softboxes）**与锐利边缘轮廓光。

---

## 三、全局电影级渲染架构要求（所有模型共用）

### 1. 引入 HDR 后处理管线（零新依赖）
使用 Three.js 内置后处理模块：
- `EffectComposer`（使用 `THREE.HalfFloatType` 的 `WebGLRenderTarget` + MSAA `samples: 4` 防止高光锯齿）
- `RenderPass`
- `UnrealBloomPass`（克制精准的参数，例如：`threshold: 0.78`, `strength: 0.48`, `radius: 0.55`，只激发高光边缘、光子环和发光节点的电影柔光，绝不让整个画面发灰发糊）
- `OutputPass`（正确执行 ACESFilmic ToneMapping 与 sRGB 输出）

> ⚠️ **注意 `transmission` 与 `EffectComposer` 的兼容性**：确认 `WebGLRenderer` 与 `HalfFloatType` composer 配合时 `MeshPhysicalMaterial.transmission` 正常折射场景背景；若特定着色器需要更极致的折射控制，可直接将场景内背景纹理（`backdropTex`）作为 `uniform sampler2D uBackdrop` 传入自定义 GLSL 片元着色器，实现**可控度 100%、甚至超越内置 `transmission` 的真实物理 Snell 折射 + RGB 三通道色散 + 焦散高光**！

### 2. 升级程序化棚拍高光环境（Studio Lightbox PMREM v2）
- 用 `CanvasTexture` 绘制带**柔和渐变边缘的细长白色/冰蓝/电光紫棚拍灯带**贴在环境球/曲面软箱上再经 `PMREMGenerator` 烘焙。
- 目标效果：在透明液态玻璃与倒角水晶表面拉出**细长、锐利、如丝绸般顺滑流转的高光带**。

### 3. 场景内高清可折射背景层（Refractable Optical Backdrop v2）
- 保持将巨幅 **`STOPLESSLAB`** 排版 + 极光星云 + 极细建筑网格绘入场景内不透明背景（或同步作为 `uBackdrop` 纹理供自定义折射 Shader 采样）。
- 边缘采用平滑径向暗角与 `#05060B` 页面底色无缝融合，避免任何矩形画布边界感。
- 随鼠标微弱反向视差移动，增强前景玻璃与背景文字的光学景深感。

---

## 四、4 款半透明折射模型的电影级重制细则

所有 4 款模型都必须满足：**整体呈高级半透明光学质感，能清晰、迷人地折射并扭曲背后的 `STOPLESSLAB` 字样与极光背景**，并支持鼠标拖拽惯性旋转。

---

### 模型 1：`liquid` — 液态水银/熔融水晶球（GPU FBM Fluid Glass）

**目标参考气质**：Apple / Awwwards 顶级流体雕塑——像一团悬浮在深空中的活体熔融水晶，表面有丝绸般连绵柔和的有机褶皱，折射出背后 `STOPLESSLAB` 的流畅曲线畸变与柔和 RGB 彩虹边。

**具体实现规范**：
1. **彻底移除 CPU 端 `for` 循环改顶点**，改用 **GPU GLSL 3D Simplex Noise FBM（3–4 层倍频叠加）** 驱动高细分索引球体（桌面端 `SphereGeometry(1.42, 128, 96)`，移动端 `64, 48`）。
2. **精确法线计算**：在顶点着色器中通过对切线方向（tangent / bitangent）做微小偏移采样（有限差分法）实时算出精确平滑法线，确保表面零棱角、高光极其圆润丝滑。
3. **高级光学材质方案（推荐二选一，优先方案 A）**：
   - **方案 A（自定义物理玻璃 GLSL Shader — 画质天花板）**：直接采样 `uBackdrop`（按屏幕 UV + 法线折射偏移量，分别对 R/G/B 三个通道使用略有差异的 IOR 如 `1.42 / 1.46 / 1.51` 实现超细腻真实棱镜色散），叠加精确的 Schlick Fresnel 虹彩薄膜干涉（薄荷青→电光紫→珍珠白）+ 多灯带环境镜面高光 + 内部次表面柔光。
   - **方案 B（`MeshPhysicalMaterial.onBeforeCompile`）**：注入 GPU 3D Simplex FBM 顶点位移与有限差分法线，配合 `transmission: 1`, `ior: 1.46`, `thickness: 2.6`, `dispersion: 4.5`, `roughness: 0.02`, `iridescence: 1.0`。
4. **鼠标流体交互**：把鼠标射线交点（或归一化坐标）作为 `uMouse` 传入 Shader，光标经过处产生柔和的液面引力波纹/隆起。
5. **环绕微透镜水滴**：5–7 颗大小错落的超光滑折射液滴沿倾斜椭圆轨道漂浮，每颗都带折射与亮白边缘高光。

---

### 模型 2：`singularity` — 真·引力透镜黑洞（Raymarched Gargantua Black Hole）

**目标参考气质**：《星际穿越》卡冈图雅 × 未来极简奢侈视觉——中心深邃半透光学黑镜，外圈被强引力弯曲成上下双面折弯的发光蓝白紫吸积盘，并且**真实把背后的 `STOPLESSLAB` 文字沿事件视界边缘拉弯成弧形爱因斯坦环**！

**具体实现规范**：
1. **核心使用自定义 GLSL 引力弯曲 Raymarching Shader**（绘制在一个正对相机或可拖拽旋转的透明代理平面/球体上）：
   - 对每个像素发射光线，在黑洞引力势场中按步进积分使光线向奇点中心偏折（`accel ~ -1.5 * h^2 * r / |r|^5` 或平滑近似引力偏折公式）。
   - **真实背景引力透镜**：当光线逃逸到远方背景平面时，用**偏折后的方向**去采样 `uBackdrop`（即 `STOPLESSLAB` + 极光背景）！这会产生极其震撼的物理级引力透镜——文字在黑洞边缘被拉长、弯成圆弧、甚至出现爱因斯坦双像！
   - **半透明深邃奇点核**：落入事件视界的光线不做成死黑贴纸，而是保留微弱深靛蓝半透明光学折射透底（~12–18% 暗色透光 + 极锐利白蓝光子环），贴合「全部半透明折射背景」需求。
   - **3D 螺旋流光吸积盘**：光线穿过吸积盘赤道面时累加旋转 FBM 噪声等离子体亮度，加入**多普勒 beaming 效应**（朝向相机旋转的一侧更耀眼偏冰白青，远离一侧偏深紫蓝），由于光线弯曲，吸积盘背面会自动在黑洞上方和下方折弯浮现！
2. **与 3D 拖拽无缝联动**：将用户的拖拽旋转矩阵（`uInvRotation` / 相机轨道角）传入 Shader，拖动时能 360° 自由切换黑洞吸积盘俯仰角与倾角。
3. **前景 3D 悬浮星尘粒子**：在 Shader 外部再叠加少量精致的 3D `Points` 轨道星尘穿过盘面，强化真实体积感，再经 `UnrealBloomPass` 激发电影级柔光溢出。

---

### 模型 3：`gyroscope` — 精密机械倒角水晶星环陀螺仪（Precision Crystal Astrolabe）

**目标参考气质**：顶级瑞士精密陀螺仪 × 航天光学镜头 × 切割钻石——彻底告别光秃圆环，每一道环都有锋利的机械切面、阶梯凹槽、拉丝钛金边与激光发光刻度，同时主体材质为**半透明烟熏蓝宝石水晶**，透过环身能清晰折射背后的 `STOPLESSLAB`。

**具体实现规范**：
1. **用 `LatheGeometry` 自定义精密截面雕琢星环（禁止使用基础 `TorusGeometry`）**：
   - 设计 8–12 个顶点的复合机械截面（带 45° 外倒角、中间微凹刻度槽、阶梯内沿、双唇高光棱边），绕圆周旋转生成 3 层不同宽度与厚度的精密星环（外环宽厚稳重、中环锐利双槽、内环纤细敏捷）。
2. **多材质复合工艺**：
   - **主体环身**：半透明烟熏光学水晶（`transmission: 0.92`, `ior: 1.56`, `thickness: 1.1`, `dispersion: 3.5`, `roughness: 0.05`, `clearcoat: 1.0`），清晰折射背景文字。
   - **机械嵌边 & 联轴销钉（Gimbal Pins）**：在两环正交转轴处增加真实的小圆柱轴承与微螺丝装饰（拉丝暗钛金属 `metalness: 0.95, roughness: 0.22`），让三层环看起来是真正精密咬合运转的机械结构！
   - **激光蚀刻高清刻度**：2048px 精度程序化刻度贴图（含长短刻度线、微弱 `00° / 90° / 180° / 270°` 科技数字标记与点状指示灯），配合 Bloom 发出克制的冰蓝微光。
3. **中心双层切割钻石核心**：
   - 外层：高精密多面体宝石切割（如 `DodecahedronGeometry` / 精雕多面晶簇，`flatShading: true`, `transmission: 0.99`, `ior: 2.15`, `dispersion: 7.5`, `iridescence: 1.0`），每一片切面像真实钻石一样把 `STOPLESSLAB` 拆解出万花筒色散。
   - 内层：一颗微小的半透明发光蓝紫能量核（触发轻微 Bloom 内部辉光）。

---

### 模型 4：`prism` — 全息折射棱镜神经网络（Layered Refractive Neural Prism）

**目标参考气质**：高端 AIGC 科研实验室核心装置——锋利干净的切割黑曜石水晶棱镜悬浮于精密发光神经测地线球体中，电流光点沿着测地线边高速流动脉冲，棱镜每一面都把背后字样折射出极锐利的色散偏移。

**具体实现规范**：
1. **双层嵌套切割玻璃棱镜**：
   - 外层：比例优雅的拉长双锥八面体水晶棱镜（`OctahedronGeometry` 拉长 Y 轴 `scale(1, 1.32, 1)`，加精致细微倒角或棱线高光，`flatShading: true`, `transmission: 0.98`, `ior: 1.82`, `dispersion: 6.5`, `roughness: 0.02`）。
   - 内层：一颗反向缓慢旋转的半透明深青紫内棱镜（`scale: 0.52`），形成「镜中镜」双层光学景深折射。
   - 棱边光纤：沿外棱镜边缘叠加极细高亮冰白发光线，配合 `UnrealBloomPass` 产生锋利发光折边。
2. **动态信号脉冲神经网络壳（替代静态死板线框）**：
   - 外层测地线网使用自定义 `ShaderMaterial` 绘制 `LineSegments`：在每条边上添加沿线段方向高速流动的**能量脉冲光点（Traveling Signal Pulses）**，亮度超过 Bloom 阈值时产生高级的微弱光晕拖尾。
   - 顶点节点用 Instanced 发光微球（或柔和光晕精灵）随信号脉冲交替明暗呼吸。
3. **悬浮精雕折面水晶碎片**：
   - 6–8 块错落分布的长条六棱晶簇碎片（带高色散折射材质与极细亮边），绕棱镜做缓慢引力漂浮与自转。

---

## 五、性能与工程红线（不可违反）

1. **轻量云服务器零额外带宽负担**：
   - 不引入外部 `.glb` / `.hdr` / `.png` 图片下载；全部几何、贴图与 Shader 纯代码生成。
   - `LiquidSculptureCanvas` 懒加载 chunk 打包后建议 `< 30 KB gzip`。
2. **流畅度与功耗保护**：
   - 桌面端 `dpr <= 1.75`，移动端 `dpr <= 1.3` 并自动降低 Raymarching 步数与网格细分。
   - 保留 `IntersectionObserver`：滚出首屏时立即暂停渲染循环（GPU 占用归零）。
   - 保留 `prefers-reduced-motion` 适配与 WebGL 不可用时的纯 CSS 降级兜底。
3. **严格的资源释放（Zero Memory Leak）**：
   - 每次切换 `modelId` 以及组件卸载时，必须遍历并 `dispose()` 旧模型的所有 `BufferGeometry`、`Material`、`Texture`；卸载时必须 `dispose()` `EffectComposer`、所有 Pass、`PMREM`、`WebGLRenderer`。
4. **编译与视觉验收标准**：
   - `npm run build`（即 `tsc -b && vite build`）必须 **0 TypeScript 错误、0 构建警告**。
   - 1440×900 视口下首屏无需滚动即可完整展示导航栏、3D 折射主视觉、4 模型切换胶囊与底部双 CTA 按钮。
   - 4 款模型切换流畅无黑屏闪烁，浏览器控制台 0 报错，拖拽惯性阻尼自然顺手。

---

## 六、给 Claude 的直接开场指令（可直接复制粘贴）

> 请先阅读项目中的 `docs/3D_HERO_OPTIMIZATION_SPEC.md`，以及 `src/components/LiquidSculptureCanvas.tsx`、`src/data/heroModels.ts`、`src/components/HeroSection.tsx`。
> 严格按照 `docs/3D_HERO_OPTIMIZATION_SPEC.md` 中的电影级渲染管线（`EffectComposer + UnrealBloomPass + OutputPass`、升级棚拍条纹柔光箱 PMREM、以及全部 4 款半透明光学折射模型的升级规范）重构 `src/components/LiquidSculptureCanvas.tsx`。
> 重点要求：
> 1. 4 款模型都必须有清晰惊艳的背景文字折射与色散质感，彻底消除基础几何体 Demo 感；
> 2. 液态水晶用 GPU 3D Simplex FBM + 解析法线；引力黑洞用真实引力弯曲 Raymarching Shader 折射背景文字与双面折弯吸积盘；水晶星环用 `LatheGeometry` 精密倒角机械截面与轴承销钉；神经棱镜用双层嵌套棱镜与动态信号脉冲光丝；
> 3. 完成后运行 `npm run build` 确保零错误并通过严格类型检查。
