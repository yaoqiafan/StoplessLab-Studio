export type NoteCategory = 'Architecture' | 'AI Tooling' | 'WebGL & Lab' | 'Lab Log';

export interface NoteSectionBlock {
  heading: string;
  headingEn: string;
  paragraphs: string[];
  paragraphsEn: string[];
  bullets?: string[];
  bulletsEn?: string[];
  code?: {
    lang: string;
    snippet: string;
  };
}

export interface LabNoteItem {
  id: string;
  status?: 'published' | 'draft';
  date: string;
  readTime: string;
  readTimeEn: string;
  category: NoteCategory;
  tag: string;
  title: string;
  titleEn: string;
  excerpt: string;
  excerptEn: string;
  coverImage?: string;
  repoUrl?: string;
  repoLabel?: string;
  /** 后台 Markdown 编辑器正文（优先于 sections 渲染） */
  contentMd?: string;
  contentMdEn?: string;
  updatedAt?: string;
  sections?: NoteSectionBlock[];
}

/**
 * 无限实验室 · 工程开发帖子、架构复盘与发版日志（静态回退与默认种子源）
 */
export const labNotes: LabNoteItem[] = [
  {
    id: 'vault-3d-optical-starmap-devlog',
    date: '2026-12-06',
    readTime: '7 分钟阅读',
    readTimeEn: '7 min read',
    category: 'WebGL & Lab',
    tag: 'Dev Post · Three.js',
    title: '从 2D 节点到 3D 深空光学：星链笔记本 Three.js 星图重构实录',
    titleEn: 'From 2D Nodes to 3D Deep Space: Rebuilding the Vault Star Map in Three.js',
    excerpt:
      '旧版 2D Canvas 星链图谱缺少真实纵深与光学质感。记录如何用 Three.js 重写 3D 星域引擎：程序化银河天穹、黑体色温星色、PSF 十字衍射星芒，以及实机测试打磨出的 16 项边界修复。',
    excerptEn:
      'Replacing a flat 2D canvas graph with a volumetric Three.js star map: procedural Milky Way dust rifts, blackbody Kelvin star colors, PSF cross diffraction spikes, and 16 edge-case fixes verified end-to-end.',
    repoUrl: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    repoLabel: 'StoplessLab-Studio',
    sections: [
      {
        heading: '让知识图谱拥有真实天文纵深：天穹、星云与黑体色温',
        headingEn: 'Astronomical Depth: Skybox, Volumetric Nebulae & Blackbody Kelvin',
        paragraphs: [
          '传统的力导向节点图往往只是黑底上的圆点和直线。在重构星链笔记本的「星空双链图谱」时，我们把整个画布升级为三层立体空间：无穷远处的程序化银河天穹（带暖黄银心核球与 fbm3 暗色尘埃裂隙，随相机平移但随视角旋转）、真实体积分布的中景背景星，以及围绕项目星系聚合的发射星云。',
          '每篇笔记不再随机上色，而是按编辑活跃度映射到真实的恒星黑体色温光谱（O / B / A / F / G / K / M）：刚编辑过的笔记呈现 11000K+ 蓝白光，久未触碰的归档笔记逐渐冷却为 3300K 橙红光；高连接枢纽星通过实例化公告板 PSF 着色器叠加统一朝向（SPIKE_ANGLE = 0.08）的十字衍射星芒。',
        ],
        paragraphsEn: [
          'Traditional force-directed graphs often look like flat dots on black. We rebuilt the Project Vault graph in Three.js across three depth layers: an infinite procedural Milky Way dome (warm galactic bulge + fbm3 dark dust rifts), volumetric mid-field parallax stars, and multi-layer emission nebulae wrapping each project cluster.',
          'Instead of arbitrary colors, each note maps its edit recency onto a real blackbody Kelvin spectrum (O through M): freshly edited notes glow blue-white above 11,000K while older archives cool to warm amber-red (~3,300K). High-degree hub notes gain uniform cross diffraction spikes via an instanced PSF billboard shader.',
        ],
        bullets: [
          '双链光丝分级渲染：显式 [[wikilink]] 绘为微弯细光丝并带定向流动光子；星座骨架用 MST 细直线；标签共振为柔和虚线',
          '未创建的目标笔记渲染为暗红色「原恒星」与旋转虚线环，点击即可一键点亮并创建真实 Markdown 笔记',
          '全组件通过 React.lazy 独立拆包（48 kB / 18 kB gzip），未进入星图标签时 0 网络加载开销',
        ],
        bulletsEn: [
          'Tiered filament visuals: curved [[wikilink]] streams with flowing photons, MST constellation spines, and dashed tag links',
          'Unresolved links appear as dim red protostars with spinning dashed rings—click to ignite into real Markdown notes',
          'Code-split via React.lazy (48 kB / 18 kB gzip) so opening the Vault pays zero Three.js cost until switching to the graph',
        ],
      },
      {
        heading: '真机与多轮实测踩出来的 16 项边界打磨',
        headingEn: '16 Edge Cases Hardened Through Live Verification',
        paragraphs: [
          '3D 交互最容易在细节上露馅。经过桌面、移动端竖屏与横屏多轮实测，我们逐一清掉了 16 处隐蔽坑：包括去掉重复 dblclick 并增加 700ms 防抖避免原恒星被连点建出两篇重复笔记、移动端增加 0.35s 长按阈值区分「旋转视角」与「拖拽恒星」、在捕获阶段分层处理 Esc 键（先取消选星，不直接关工作台），以及半浮点纹理不支持时自动降级 8 位并监听 webglcontextrestored 重新烘焙银河。',
        ],
        paragraphsEn: [
          '3D UIs break down in subtle interaction edges. Across desktop, portrait, and landscape testing we fixed 16 real issues: 700ms open debouncing to prevent duplicate protostar creation on rapid taps, a 0.35s touch long-press threshold so dragging from a star orbits instead of displacing it, capture-phase Escape layering, half-float RT fallback + webglcontextrestored sky re-baking, and explicit project-filter refit.',
        ],
        code: {
          lang: 'typescript',
          snippet: `// 1) 切换项目筛选时，即使小笔记库变化量 ≤ 4 也强制重新取景
const bigChange =
  !!opts?.refit ||
  changed > Math.max(4, Math.max(nodes.length, nextNodes.length) * 0.3);

// 2) 矮视口横屏下限制画布最小高度，避免撑破 390px 视口
<div className="relative h-[60vh] min-h-[min(430px,85dvh)] sm:h-[calc(100dvh-230px)] sm:min-h-[min(540px,85dvh)]" />

// 3) 手机切后台 / WebGL 上下文恢复后自动重新烘焙银河天穹
canvasEl.addEventListener('webglcontextrestored', () => bakeSky());`,
        },
      },
    ],
  },
  {
    id: 'stoplesslab-devlog-interactive-toys',
    date: '2026-12-05',
    readTime: '5 分钟阅读',
    readTimeEn: '5 min read',
    category: 'Lab Log',
    tag: 'Lab Log #04',
    title: '开发日志 #04：给个人网站装上 Quake 终端、状态机沙盒与深空电台',
    titleEn: 'DevLog #04: Adding a Quake Terminal, FSM Sandbox, 3D Tuner & Deep-Space Radio',
    excerpt:
      '个人网站不该只是静态简历。记录这一波给无限实验室塞进的 6 个「可玩工程装置」：反引号下拉极客终端、工控 8 状态机交互沙盒、PF.UI 实时调色台、手绘白板与访客深空电台。',
    excerptEn:
      'A personal studio should feel like a living workshop, not a static PDF. A tour of 6 interactive engineering modules added in v2.4: Quake CLI, 8-state FSM sandbox, PF.UI XAML playground, sketchboard, 3D wallpaper exporter, and SQLite Radio Wall.',
    repoUrl: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    repoLabel: 'StoplessLab-Studio',
    sections: [
      {
        heading: '把代表作从「截图介绍」升级为「网页里直接把玩」',
        headingEn: 'Turning Static Project Descriptions Into Live Sandboxes',
        paragraphs: [
          '展示开源框架最直观的方式，是让访客打开弹窗就能动手点一遍。我们在 PF.AutoFramework 详情页内嵌了真实的 8 状态 / 10 触发器工控状态机交互沙盒，可以直接模拟初始化、运行报警（RunAlarm）、急停与复位流转；在 PF.UI 详情页内置了实时深浅主题 + 强调色 XAML Playground，改完色板即可一键复制对应的 ResourceDictionary 代码。',
          '与此同时，首页任意位置按下键盘反引号（`）即可滑出 Quake 风格的深空极客终端，支持 neofetch、ls、open vault、open sketch、model blackhole、audio 等指令，并打通了全站状态联动。',
        ],
        paragraphsEn: [
          'The best way to showcase engineering frameworks is to let visitors poke them live. PF.AutoFramework now ships an interactive 8-state / 10-trigger industrial FSM sandbox right inside its detail modal, while PF.UI features a live Dark/Light + accent theme Playground with copyable XAML ResourceDictionary snippets.',
          'Pressing the backtick key (`) anywhere slides down a Quake-style geek terminal wired directly into site state—supporting neofetch, ls, open sketch, model, and audio commands.',
        ],
        bullets: [
          'Hero 3D 光学调色台 & 2K 壁纸导出：实时微调折射率、色散与光照，一键渲染导出高清桌面壁纸',
          '深空架构手绘草图板（#tool/sketch）：支持画笔、方框、箭头与文字节点，一键导出 WebP 直接插入本地项目笔记',
          'FocusFlow 禅意全屏屏保 & 深空访客电台（/api/signals）：SQLite 持久化存储访客短电波并限流防刷',
        ],
        bulletsEn: [
          'Hero 3D Optical Tuner & 2K Wallpaper Export: tweak refraction and lighting live and export crisp PNG wallpapers',
          'Deep-Space Architecture Sketchboard (#tool/sketch): draw diagrams and insert directly into Vault notes as WebP',
          'FocusFlow Zen fullscreen screensaver & SQLite-backed Deep-Space Visitor Radio Wall (/api/signals)',
        ],
      },
      {
        heading: '彩蛋指令速查',
        headingEn: 'Quick Terminal Command Reference',
        paragraphs: [
          '随时按 ` 呼出终端，或通过页脚电台右侧的快捷按钮打开，所有命令都在本地零延迟执行。',
        ],
        paragraphsEn: [
          'Hit ` anytime (or use the footer terminal button) to launch the zero-latency local command shell.',
        ],
        code: {
          lang: 'bash',
          snippet: `# 在任意页面按 \` 呼出极客终端后可尝试：
neofetch              # 查看实验室硬件/渲染栈信息
open vault            # 直达本地优先星链笔记本
open sketch           # 打开深空架构手绘草图板
model blackhole       # 切换首屏 3D 引力黑洞模型
audio                 # 开启 / 关闭 WebAudio 程序化音景`,
        },
      },
    ],
  },
  {
    id: 'stoplesslab-3mbps-webgl-behind-the-scenes',
    date: '2026-12-04',
    readTime: '4 分钟阅读',
    readTimeEn: '4 min read',
    category: 'WebGL & Lab',
    tag: 'Behind the Scenes',
    title: '无限实验室幕后：如何在 3Mbps 轻量云上跑起 60fps 光线追踪黑洞',
    titleEn: 'Behind StoplessLab: Running a 60fps Raymarched Black Hole on a 3Mbps Server',
    excerpt:
      '没有昂贵 GPU 服务器，也没有几十 MB 的外部 3D 模型——拆解本站如何用纯程序化 GLSL Raymarching、UnrealBloom HDR 泛光与 <300 KB 静态拆包实现低带宽秒开。',
    excerptEn:
      'No GPU server and zero multi-megabyte .glb downloads—a breakdown of how procedural GLSL raymarching, HDR UnrealBloom, and sub-300 KB static code-splitting make this site load in under a second on a 3Mbps VPS.',
    repoUrl: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    repoLabel: 'StoplessLab-Studio',
    sections: [
      {
        heading: '把「算力」还给访客 GPU，把「带宽」压到极致',
        headingEn: 'Zero Heavy Assets: Procedural Shaders Over Static Files',
        paragraphs: [
          '2C2G / 3Mbps 轻量云服务器真正的瓶颈不是 CPU（WebGL 全在浏览器客户端渲染），而是出口带宽（约 375 KB/s）。因此我们彻底放弃外链 HDRI、.glb 雕塑模型和 MP3 背景音乐。',
          '首页 4 款光学折射 3D 模型（引力黑洞、液态水晶、水晶星环、神经棱镜）全部由代码与 GLSL 实时生成，连背景氛围音景也是纯 Web Audio API 实时合成的 Dm9 和弦，整站 Gzip 体积不到 300 KB。',
        ],
        paragraphsEn: [
          'On a 2C2G / 3Mbps cloud VPS, bandwidth (~375 KB/s) is the true bottleneck—not CPU, since WebGL runs entirely on the visitor GPU. So we eliminated external HDRIs, .glb meshes, and MP3 files altogether.',
          'All 4 optical-refraction 3D hero models are generated procedurally in Three.js + GLSL, and even the ambient soundtrack is synthesized live via Web Audio API—keeping total gzipped transfer under 300 KB.',
        ],
        bullets: [
          'Three.js 与 3D 场景组件通过 React.lazy 独立拆包，页面文字壳体毫秒级首屏渲染',
          'IntersectionObserver 监测首屏可见性：一旦滚到下方 Bento 与作品区，WebGL 渲染循环自动休眠（GPU 0% 占用）',
          '纯静态 dist/ 由 Caddy / Nginx 托管，服务器常驻内存 < 50 MB，开启 Zstd/Gzip + 1 年哈希强缓存',
        ],
        bulletsEn: [
          'Three.js and the 3D canvas are lazy-split so typography and layout paint instantaneously',
          'IntersectionObserver pauses the WebGL animation loop as soon as you scroll past the Hero (0% idle GPU)',
          'Pure static dist/ served via Caddy or Nginx uses < 50 MB RAM with immutable 1-year hashed asset caching',
        ],
      },
      {
        heading: 'Caddy 自动 HTTPS 极简部署配置',
        headingEn: 'Minimal Automatic-HTTPS Caddy Config',
        paragraphs: [
          '配合 GitHub Actions，以后每次本地写完新笔记或更新作品，只需 git push，不到 1 分钟线上就会自动构建并零停机同步。',
        ],
        paragraphsEn: [
          'Paired with GitHub Actions rsync deployment, publishing a new Lab Note or project takes a single git push.',
        ],
        code: {
          lang: 'caddyfile',
          snippet: `your-domain.com {
    root * /var/www/stoplesslab
    encode zstd gzip
    @assets path /assets/*
    header @assets Cache-Control "public, max-age=31536000, immutable"
    file_server
    try_files {path} /index.html
}`,
        },
      },
    ],
  },
  {
    id: 'tactile-motion-and-procedural-sfx',
    date: '2026-12-03',
    readTime: '5 分钟阅读',
    readTimeEn: '5 min read',
    category: 'WebGL & Lab',
    tag: 'Dev Post · Motion',
    title: '交互质感拆解：6 组物理微动效、多层视差与零音频文件的陶瓷微声效',
    titleEn: 'Crafting Tactile UI: 6 Physics Micro-Interactions, Multi-Depth Parallax & Procedural SFX',
    excerpt:
      '暗黑界面最怕「精致但冰冷」。拆解我们如何用 Conic Glow 流光边框、3D 镜面反光卡片、阻尼抽屉、GPU 视差背景以及 0 KB 的 WebAudio 陶瓷微声效赋予页面实体手感。',
    excerptEn:
      'Dark UIs easily feel sterile without physical feedback. Here is how we combined Conic Glow borders, 3D specular tilt cards, spring bottom sheets, GPU parallax layers, and 0 KB procedural ceramic WebAudio SFX.',
    repoUrl: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    repoLabel: 'StoplessLab-Studio',
    sections: [
      {
        heading: '克制的物理反馈：只做 GPU 合成属性，不做卡顿动画',
        headingEn: 'Restrained Physics: Strictly GPU-Composited Motion',
        paragraphs: [
          '全站交互升级挑选了 6 组最贴合暗黑工程实验室气质的微动效：卡片悬停时追踪指针的 3D Tilt Glare 镜面反光、Conic Glow 旋转流光边、数字更新时的 OdometerText 滚轮跳动、导航与筛选标签的 Fluid Morph 弹簧胶囊（layoutId），以及手机端支持手势下拉阻尼关闭的 DampedBottomSheet。',
          '所有滚动视差层（ParallaxBackdrop 与区块数字水印）全部绑定 Framer Motion 的 useScroll + transform 矩阵，仅触发 GPU 合成不触发布局重排，并尊重系统的 prefers-reduced-motion 设定。',
        ],
        paragraphsEn: [
          'We selected 6 restrained motion patterns tailored for a dark engineering lab: pointer-tracking 3D Tilt Glare, Conic Glow borders, rolling OdometerText counters, spring layoutId Fluid Morph pills, and drag-to-dismiss DampedBottomSheet modals on mobile.',
          'Every scroll parallax backdrop and section watermark animates strictly via GPU-composited transforms driven by Framer Motion useScroll, honoring prefers-reduced-motion automatically.',
        ],
        bullets: [
          '零外部 .mp3 / .wav 音频资源：src/utils/sfx.ts 用带通滤波噪声 + 短包络正弦谐振实时合成「陶瓷轻叩」触感音',
          '首页环境音接入 24 频段 FFT 分析器，驱动 Bento 实时频谱柱与 Hero 3D 光学雕塑的声画呼吸联动',
          '顶部悬浮导航提供一键静音开关，所有微声效默认克制音量并仅在用户交互后激活 AudioContext',
        ],
        bulletsEn: [
          'Zero external audio files: src/utils/sfx.ts synthesizes crisp ceramic tap/pop/success clicks via Web Audio API',
          'Ambient audio feeds a 24-band FFT analyzer driving both the Bento spectrum bars and Hero 3D sculpture modulation',
          'Floating nav includes an instant mute toggle and respects browser autoplay policies cleanly',
        ],
      },
      {
        heading: 'Web Audio API 陶瓷微声效核心合成片段',
        headingEn: 'Procedural Ceramic Micro-SFX Synthesis Snippet',
        paragraphs: [
          '一段不到 30 行的振荡器包络即可模拟出类似机械轴体或磨砂陶瓷按钮的清脆手感，且完全不增加网络传输体积。',
        ],
        paragraphsEn: [
          'Under 30 lines of Web Audio oscillator shaping produces crisp ceramic button clicks at zero network cost.',
        ],
        code: {
          lang: 'typescript',
          snippet: `// 极简陶瓷轻叩微声效（0 KB 外部音频）
function playCeramicTap(ctx: AudioContext) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1180, now);
  osc.frequency.exponentialRampToValueAtTime(340, now + 0.032);
  gain.gain.setValueAtTime(0.06, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.04);
}`,
        },
      },
    ],
  },
  {
    id: 'local-first-project-vault-e2ee-cos',
    date: '2026-12-02',
    readTime: '6 分钟阅读',
    readTimeEn: '6 min read',
    category: 'AI Tooling',
    tag: 'Dev Post · Local-First',
    title: '本地优先星链笔记本：File System Access、无损 Markdown 与端到端加密同步',
    titleEn: 'Local-First Project Vault: File System Access, Lossless Markdown & AES-GCM E2EE',
    excerpt:
      '如何在纯浏览器工具箱里做出接近 Obsidian 的本地工程笔记体验？拆解直连硬盘真实目录、TipTap 所见即所得无损护栏、WebP 资产垃圾回收，以及零信任 AES-256-GCM 云端同步。',
    excerptEn:
      'How we engineered an Obsidian-grade local-first project notebook right in the browser: File System Access directory binding, TipTap lossless Markdown guards, WebP asset GC, and zero-trust AES-256-GCM COS sync.',
    repoUrl: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    repoLabel: 'StoplessLab-Studio',
    sections: [
      {
        heading: '数据 100% 留在你自己的硬盘，同时兼得富文本与纯文本',
        headingEn: '100% Local Disk Ownership With Both WYSIWYG and Pure Markdown',
        paragraphs: [
          '工程师最抗拒把项目架构文档锁死在封闭云端数据库里。工具箱内置的 Project Vault 优先通过浏览器 File System Access API 直接挂载本机项目目录读写原始 .md 与 _assets 图片（不支持的浏览器自动降级到 IndexedDB），所有笔记随时可以用 VS Code 或 Git 直接管理。',
          '为了兼顾排版效率与源码洁癖，我们同时提供 Markdown 源码与 TipTap 所见即所得双视图，并加入「无损解析护栏」：当检测到复杂自定义 HTML、复杂嵌套表格或特殊 Mermaid 语法时自动提示只读保护，绝不静默破坏原文档结构。',
        ],
        paragraphsEn: [
          'Engineers dislike locking architecture docs inside proprietary cloud silos. Project Vault binds directly to a real local folder via the File System Access API (falling back to IndexedDB where unavailable), keeping every note as plain .md + _assets files friendly to Git and VS Code.',
          'To combine WYSIWYG speed with Markdown fidelity, we added a lossless round-trip guard: documents containing custom HTML or tricky syntax are protected from destructive serialization automatically.',
        ],
        bullets: [
          '图片粘贴自动压缩为 WebP 并落盘 _assets/，配合回收站快照与一键孤儿资源垃圾回收（GC）',
          '原生支持 [[双链]] 跳转、Mermaid 架构图、跨项目日/周报汇总与待办双向回写、以及 Ctrl+K 全局快搜',
          '端到端加密（E2EE）腾讯云 COS 同步：先在浏览器本地用 PBKDF2 + AES-256-GCM 加密密文，再通过后端短期 STS 凭证直传对象存储，服务器永远看不到明文',
        ],
        bulletsEn: [
          'Pasted screenshots auto-compress to WebP inside _assets/, backed by trash snapshots and orphan asset GC',
          'Built-in [[wikilinks]], Mermaid diagrams, cross-project daily/weekly rollups, live task write-back, and Ctrl+K search',
          'Zero-trust E2EE Tencent COS sync: notes & assets are encrypted locally with PBKDF2 + AES-256-GCM before upload via short-lived STS credentials',
        ],
      },
      {
        heading: '零信任客户端加密管线示意',
        headingEn: 'Zero-Trust Client-Side E2EE Pipeline',
        paragraphs: [
          '即使云端对象存储桶或中转服务器完全暴露，没有你的本地口令也无法解密任何一篇笔记或图片附件。',
        ],
        paragraphsEn: [
          'Even if cloud object storage or the relay server were compromised, no note or image can be decrypted without your local passphrase.',
        ],
        code: {
          lang: 'typescript',
          snippet: `// 浏览器本地派生密钥并执行 AES-256-GCM 加密（明文永不出本机）
const iv = crypto.getRandomValues(new Uint8Array(12));
const cipherBuffer = await crypto.subtle.encrypt(
  { name: 'AES-GCM', iv },
  derivedAesKey, // PBKDF2(passphrase, salt, 120_000 iterations, SHA-256)
  new TextEncoder().encode(JSON.stringify(vaultSnapshot)),
);
// 仅将 { salt, iv, ciphertext } 上传至 COS 私有路径`,
        },
      },
    ],
  },
  {
    id: 'ai-cockpit-multi-agent-hub',
    date: '2026-12-01',
    readTime: '5 分钟阅读',
    readTimeEn: '5 min read',
    category: 'AI Tooling',
    tag: 'Engineering Note',
    title: '为什么我写了 AI.Cockpit：用一个本地驾驶舱统管 Claude Code 与多 Agent',
    titleEn: 'Building AI.Cockpit: One Local Cockpit for Claude Code & Multi-Agent Tools',
    excerpt:
      '当同时使用 Claude Code、opencode、Antigravity CLI 与 Z Code 时，密钥、代理分流和 Skill 目录很快陷入混乱。记录如何用 Fastify + Vue 3 + Windows DPAPI 打造零侵扰的本地统一驾驶舱。',
    excerptEn:
      'Juggling Claude Code, opencode, Antigravity CLI, and Z Code quickly fragments API keys, proxies, and skill directories. Here is how Fastify, Vue 3, and Windows DPAPI unify them safely on localhost.',
    repoUrl: 'https://github.com/yaoqiafan/AI.Cockpit',
    repoLabel: 'AI.Cockpit',
    sections: [
      {
        heading: '核心设计原则：不破坏原生配置，进程级精准注入',
        headingEn: 'Core Principle: Non-Destructive Runtime Injection',
        paragraphs: [
          '每个 AI 编程 CLI 都有自己的配置位置和环境变量习惯。AI.Cockpit 把「工具 × 模型服务 × 模型 × 代理」抽象成可复用方案（Preset），启动 Claude Code 时通过临时 --settings 与子进程环境变量注入，绝不污染用户原生的 ~/.claude/settings.json。',
          '对于必须改写本地配置文件的工具（如 opencode.jsonc），修改前自动执行版本化快照备份（保留 30 份），并用 jsonc-parser 完整保留注释。',
        ],
        paragraphsEn: [
          'Each AI coding CLI handles config and auth differently. AI.Cockpit models reusable presets as Tool × Provider × Model × Proxy, passing runtime --settings and scoped environment variables to Claude Code without mutating ~/.claude/settings.json.',
          'When a tool requires editing its native JSONC file, AI.Cockpit creates rolling backups (up to 30 snapshots) and preserves comments via jsonc-parser.',
        ],
        bullets: [
          '跨工具 Skills 共享：基于 Windows 目录联接（Junction），修改一处 SKILL.md，四大工具实时同步生效',
          '零暴露本地安全模型：仅绑定 127.0.0.1 + 校验 Host 头防 DNS Rebinding + 启动随机 Token 鉴权',
          '所有 API Key 经 Windows DPAPI（CurrentUser）加密存储，前端界面只展示脱敏提示',
        ],
        bulletsEn: [
          'Cross-tool Skill sharing via NTFS directory junctions—edit a SKILL.md once, sync across all agents',
          'Strict local security: 127.0.0.1 loopback only, Host-header DNS rebinding guard, per-boot bearer token',
          'Windows DPAPI (CurrentUser) encryption for all API keys with masked UI display',
        ],
      },
      {
        heading: '一行命令直启组合方案',
        headingEn: 'Launch Any Combination in One Command',
        paragraphs: [
          '除了在 Vue 3 Web 驾驶舱可视化管理服务、开机自启与 Skill 市场，也支持直接在终端按方案名启动工作区，让日常切换模型服务和国内/海外代理变成肌肉记忆。',
        ],
        paragraphsEn: [
          'Beyond the Vue 3 web dashboard for service lifecycle, autostart, and Skill marketplace installs, you can launch any preset straight from your terminal.',
        ],
        code: {
          lang: 'bash',
          snippet: `# 启动后台管理服务并打开本地驾驶舱
aicockpit-go

# 不开界面，直接在目标工作区按组合方案拉起终端
aicockpit-go run "Claude + DeepSeek" --cwd D:\\proj`,
        },
      },
    ],
  },
  {
    id: 'zero-dep-node-sqlite-cms-devlog',
    date: '2026-11-30',
    readTime: '5 分钟阅读',
    readTimeEn: '5 min read',
    category: 'Lab Log',
    tag: 'Lab Log #03',
    title: '开发日志 #03：零外部依赖！用 Node.js 22 内置 SQLite 打造轻量暗黑 CMS',
    titleEn: 'DevLog #03: Zero Dependencies — Building a Dark CMS on Node.js 22 Built-in SQLite',
    excerpt:
      '为了在 2C2G 小鸡上同时拥有后台管理、邀请码注册、能量脉冲点赞与访客电台，却不引入 Express / Prisma / 原生 C++ 编译噩梦——记录我们纯原生 Node 后端的设计取舍。',
    excerptEn:
      'How we added an admin CMS, invite-code accounts, reaction pulses, and a visitor radio wall to a 2C2G VPS with zero runtime npm dependencies—powered by Node.js 22 native node:sqlite and WAL mode.',
    repoUrl: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    repoLabel: 'StoplessLab-Studio',
    sections: [
      {
        heading: '告别 node-gyp 与百兆依赖：全栈后端仅靠 Node 标准库',
        headingEn: 'No node-gyp, No Heavy ORM: Standard Library Only',
        paragraphs: [
          '轻量云服务器最怕装个 better-sqlite3 触发漫长的 C++ 编译，或者跑个重型 ORM 吃掉几百 MB 内存。本站的 server/ 目录完全基于 Node.js 原生 http、crypto 与 22.5+ 内置的 node:sqlite 构建，启动常驻内存仅约 30 MB，单文件 WAL 模式同时支撑内容管理、媒体上传、能量点赞与访客电台。',
          '为了兼容老版本 Node 环境，storage.mjs 在启动时动态 import("node:sqlite")，不可用时自动平滑降级到原子重命名（write-tmp + rename）的 JSON 文件存储，保证任何机器都能一键拉起。',
        ],
        paragraphsEn: [
          'Deploying on a tiny VPS shouldn’t require compiling native C++ addons or dedicating 400 MB RAM to an ORM. Our server/ runs purely on Node built-ins (node:http, node:crypto, and node:sqlite in WAL mode) at ~30 MB RSS.',
          'For environments running Node < 22.5, storage.mjs dynamically probes node:sqlite and falls back transparently to atomic temp-file + rename JSON persistence.',
        ],
        bullets: [
          'PBKDF2-SHA512 加盐密码哈希 + HMAC-SHA256 签名 HttpOnly Cookie，杜绝明文凭证与 XSS 盗取',
          '邀请码制多用户注册（SLAB-XXXX-XXXX），支持有效期、次数上限与单事务原子核销，彻底阻断并发超发',
          '后台管理界面通过 React.lazy 独立分包（#admin），普通访客浏览首页零加载负担',
        ],
        bulletsEn: [
          'PBKDF2-SHA512 salted password hashes + HMAC-SHA256 signed HttpOnly session cookies',
          'Invite-only registration (SLAB-XXXX-XXXX) with expiry, max-use caps, and atomic transaction redemption',
          'Admin portal is lazy-loaded only on #admin—zero extra JavaScript for regular site visitors',
        ],
      },
      {
        heading: '动态探测内置 SQLite 与平滑回退实现',
        headingEn: 'Dynamic node:sqlite Probing With Graceful Fallback',
        paragraphs: [
          '短短十行启动探测代码，让同一份服务端代码既能享受原厂 C 级 SQLite 性能，又永远不会因为宿主机版本差异而启动失败。',
        ],
        paragraphsEn: [
          'A tiny dynamic probe gives us native SQLite WAL performance whenever available without ever crashing on older runtimes.',
        ],
        code: {
          lang: 'javascript',
          snippet: `export async function createStorage(dataDir) {
  let DatabaseSync = null;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    DatabaseSync = null;
  }
  return DatabaseSync
    ? createSqliteStorage(DatabaseSync, path.join(dataDir, 'stoplesslab.db'))
    : createJsonFallbackStorage(path.join(dataDir, 'stoplesslab-fallback.json'));
}`,
        },
      },
    ],
  },
  {
    id: 'pf-ui-wpf-design-system-architecture',
    date: '2026-11-18',
    readTime: '6 分钟阅读',
    readTimeEn: '6 min read',
    category: 'Architecture',
    tag: 'Dev Post · WPF / NuGet',
    title: 'PF.UI 架构手记：90+ 现代 WPF 控件库如何做到 5 层单向依赖与三包解耦',
    titleEn: 'PF.UI Engineering Notes: 90+ Modern WPF Controls With a 5-Layer Dependency Chain',
    excerpt:
      '工控桌面软件未必只能长成灰底 Win98。复盘从 PF.AutoFramework 独立抽离 PF.UI 组件库的工程实践：3 个独立 NuGet 包、32 个原生样式重写、双模态对话框与无闪烁深浅换肤。',
    excerptEn:
      'Industrial desktop apps don’t have to look stuck in 1998. A deep dive into extracting PF.UI from PF.AutoFramework: 3 decoupled NuGet packages, 32 native style overrides, dual dialog modes, and flicker-free Dark/Light theming.',
    repoUrl: 'https://github.com/yaoqiafan/PF.UI',
    repoLabel: 'PF.UI',
    sections: [
      {
        heading: '为什么要拆成 Controls / Resources / Shared 三个独立 NuGet 包？',
        headingEn: 'Why Split Into Controls, Resources, and Shared NuGet Packages?',
        paragraphs: [
          '在多条产线共用一套 WPF UI 库时，最常见的问题是「图标资源、样式字典和业务控件全部糊在一个巨型 DLL 里」，导致只需要引用几个转换器或图标的子模块被迫背上整个 UI 依赖。',
          'PF.UI 严格遵循 5 层单向依赖链，在 Release 构建时自动打包 PF.UI.Shared（公共契约与 33 个值转换器）、PF.UI.Resources（700+ Material 矢量图标、思源黑体七字重与深浅色语义 Token）与 PF.UI.Controls（90+ 自定义控件与 32 套原生控件重写）。',
        ],
        paragraphsEn: [
          'When multiple machine lines share a WPF UI kit, bundling icons, brushes, and heavy controls into one monolithic DLL forces lightweight modules to pull in the entire presentation stack.',
          'PF.UI enforces a strict 5-layer unidirectional graph that auto-packs PF.UI.Shared (33 converters & helpers), PF.UI.Resources (700+ Material vector icons, 7-weight Source Han Sans, semantic Dark/Light tokens), and PF.UI.Controls (90+ custom controls & 32 native overrides).',
        ],
        bullets: [
          '双模式对话框体系：轻量确认用页内遮罩 DialogOverlay（零窗口闪烁），复杂向导走 Prism IDialogService 独立窗口',
          '全量语义画刷 Token（DynamicResource）：运行期一键切换 Dark / Light 主题与工业强调色，无需重启界面',
          '内建 PropertyGrid、FlipClock、WaveProgressBar、BlurWindow 与 26 个可交互演示页，兼顾产线监控与现代质感',
        ],
        bulletsEn: [
          'Dual dialog system: flicker-free inline DialogOverlay masks for quick confirmations + Prism IDialogService windows for complex wizards',
          'Semantic DynamicResource brush tokens enable instant runtime Dark/Light and accent switching without restarting',
          'Ships PropertyGrid, FlipClock, WaveProgressBar, BlurWindow, and 26 interactive showcase views out of the box',
        ],
      },
      {
        heading: '三行 XAML 接入深浅双主题资源字典',
        headingEn: 'Three Lines of XAML to Wire Dark/Light Themes',
        paragraphs: [
          '宿主项目只需在 App.xaml 合并主题与控件资源字典，即可让原生 Button、DataGrid 与 PF.UI 专属控件自动统一视觉语言。',
        ],
        paragraphsEn: [
          'Merge two resource dictionaries in App.xaml to unify both native WPF controls and all 90+ PF.UI components automatically.',
        ],
        code: {
          lang: 'xml',
          snippet: `<Application.Resources>
  <ResourceDictionary>
    <ResourceDictionary.MergedDictionaries>
      <ResourceDictionary Source="pack://application:,,,/PF.UI.Resources;component/Themes/Dark.xaml" />
      <ResourceDictionary Source="pack://application:,,,/PF.UI.Controls;component/Themes/Generic.xaml" />
    </ResourceDictionary.MergedDictionaries>
  </ResourceDictionary>
</Application.Resources>`,
        },
      },
    ],
  },
  {
    id: 'pf-autofw-v1-0-22-architecture',
    date: '2026-08-27',
    readTime: '6 分钟阅读',
    readTimeEn: '6 min read',
    category: 'Architecture',
    tag: 'v1.0.22 Release',
    title: 'PF.AutoFramework 架构复盘：9 层解耦、8 状态机与线扫视觉全链路',
    titleEn: 'PF.AutoFramework Architecture: 9-Layer Modularity, 8-State FSM & Line-Scan Vision',
    excerpt:
      '如何在 .NET 8 + WPF + Prism 9 之上构建一套能稳定跑在半导体与工业自动化现场的上位机底座？分享三级硬件抽象、.vpk 视觉资产包与配置路径按项目隔离的实战演进。',
    excerptEn:
      'How we engineered a modular .NET 8 + WPF + Prism 9 automation foundation for semiconductor & industrial machines—covering 3-tier hardware abstraction, .vpk vision asset packs, and per-project config isolation.',
    repoUrl: 'https://github.com/yaoqiafan/PF.AutoFramework',
    repoLabel: 'PF.AutoFramework',
    sections: [
      {
        heading: '为什么坚持严格单向 9 层架构？',
        headingEn: 'Why a Strictly Unidirectional 9-Layer Architecture?',
        paragraphs: [
          '工控上位机最容易在交付两三个机台后腐化成「界面直接操作轴卡、视觉代码硬编码路径」的巨型泥球。在 PF.AutoFramework 中，核心契约层 PF.Core（61 个接口、27+ 枚举）保持零外部依赖，把硬件、通讯、视觉、报警和 UI 彻底解耦。',
          '同时将 PF.UI 抽离成独立的 3 个 NuGet 包（Controls / Resources / Shared），新机台只需继承 PFApplicationBase 即可自动获得 Splash、DI 容器、权限、报警中心与 SECS/GEM 服务骨架。',
        ],
        paragraphsEn: [
          'Industrial desktop software easily degrades into tightly coupled monoliths after a few machine deliveries. In PF.AutoFramework, PF.Core (61 interfaces, 27+ enums) maintains zero external dependencies to decouple hardware, communication, vision, alarms, and UI.',
          'By extracting PF.UI into 3 standalone NuGet packages (Controls, Resources, Shared), any new machine app simply subclasses PFApplicationBase to inherit splash boot, DI wiring, permissions, alarms, and optional SECS/GEM services.',
        ],
        bullets: [
          '硬件三级抽象：BaseDevice（设备）→ BaseMechanism（模组）→ StationBase<T>（工站），子类只写业务钩子',
          '8 状态工控状态机将 InitAlarm 与 RunAlarm 分离，避免初始化报错与运行期报警状态混淆',
          'v1.0.15 起配置路径按 ProjectName 严格隔离，彻底解决同机多项目互相清空参数库的现场痛点',
        ],
        bulletsEn: [
          '3-tier hardware hierarchy: BaseDevice → BaseMechanism → StationBase<T> using template method hooks',
          '8-state machine separates InitAlarm and RunAlarm for unambiguous machine recovery',
          'Per-project config isolation (v1.0.15+) prevents multi-project parameter collisions on shared hosts',
        ],
      },
      {
        heading: 'v1.0.16–v1.0.22：线扫视觉链路与 .vpk 视觉资产包',
        headingEn: 'v1.0.16–v1.0.22: Line-Scan Pipeline & .vpk Vision Asset Packs',
        paragraphs: [
          '为了摆脱传统视觉工程散落大量脚本与模板文件的维护噩梦，我们在 PF.Vision.Halcon 中设计了 .vpk 视觉资产包与 Halcon 无关的 IVisionService 抽象（支持生产 / 调试 / 离线三模式），并直调 HALCON SDK 完成 ROI 形状模板匹配。',
        ],
        paragraphsEn: [
          'To eliminate scattered scripts and model files on factory floors, PF.Vision.Halcon introduces versioned .vpk vision asset packs behind a Halcon-agnostic IVisionService (Production / Debug / Offline modes), calling the HALCON SDK directly for ROI shape matching.',
        ],
        code: {
          lang: 'csharp',
          snippet: `// 硬件层级挂载与视觉资产管线概览
public sealed class LineScanStation : StationBase<LineScanContext>
{
    private readonly ILineScanCamera _camera;     // 挂载于 IFrameGrabberCard
    private readonly IVisionService _vision;      // Production / Debug / Offline

    protected override async Task ExecuteCycleAsync(CancellationToken ct)
    {
        var frame = await _camera.GrabAsync(ct);
        var result = await _vision.RunPipelineAsync("wafer-inspect.vpk", frame, ct);
        PublishInspectionResult(result);
    }
}`,
        },
      },
    ],
  },
];
