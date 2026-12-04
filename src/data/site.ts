export type ProjectCategory =
  | 'Industrial & Vision'
  | 'AI Tooling'
  | 'Design System'
  | 'Visual & 3D';

export type VisualPreset =
  | 'pf-autofw'
  | 'ai-cockpit'
  | 'pf-ui'
  | 'liquid-chrome'
  | 'cinema-noir'
  | 'neural-prism';

export interface ProjectMetric {
  label: string;
  labelEn: string;
  value: string;
  valueEn?: string;
}

export interface ProjectItem {
  id: string;
  title: string;
  subtitle: string;
  subtitleEn: string;
  category: ProjectCategory;
  year: string;
  role: string;
  durationOrMetric: string;
  description: string;
  descriptionEn: string;
  highlights: string[];
  highlightsEn: string[];
  tools: string[];
  visualPreset: VisualPreset;
  /** GitHub 仓库标识（如 'yaoqiafan/PF.AutoFramework'），自动拉取实时 Stars / Forks */
  githubRepo?: string;
  version?: string;
  language?: string;
  langColor?: string;
  stars?: number;
  forks?: number;
  /** 工程级弹窗内的一键复制命令（如 git clone / dotnet add package） */
  cloneCmd?: string;
  /** 生态定位关联说明 */
  ecosystemNote?: string;
  ecosystemNoteEn?: string;
  /** 旗舰卡与弹窗展示的量化指标条 */
  metrics?: ProjectMetric[];
  /** 是否进入 B 方案 7:5 开源生态旗舰矩阵（flagship 主卡 + secondary 双副卡） */
  ecosystemSlot?: 'flagship' | 'secondary';
  /** 可选：将自己的压缩图片放进 public/media/ 后填入，如 '/media/cover-1.webp' */
  coverImage?: string;
  /** 可选：将短视频或 CDN/COS 视频链接填入，悬停预览并在弹窗启用高清播放器 */
  videoUrl?: string;
  link?: string;
  featuredInHero?: boolean;
  featuredInBento?: boolean;
}

export interface CapabilityItem {
  id: string;
  label: string;
  labelEn: string;
  shortDesc: string;
  shortDescEn: string;
  icon:
    | 'film'
    | 'box'
    | 'sparkles'
    | 'code'
    | 'layers'
    | 'aperture'
    | 'cpu'
    | 'music'
    | 'compass';
}

export interface TimelineItem {
  period: string;
  title: string;
  titleEn: string;
  org: string;
  summary: string;
  summaryEn: string;
}

/**
 * 无限实验室 · StoplessLab Studio 全站内容配置文件
 * ----------------------------------------------------
 * 修改这一个文件即可更新整站品牌文案、中英双语、ICP 备案号、GitHub 开源项目与联系方式。
 */
export const siteConfig = {
  brand: 'StoplessLab',
  brandCn: '无限实验室',
  brandSuffix: 'Studio',
  heroEyebrow: '无限实验室 · STOPLESSLAB STUDIO',
  heroEyebrowEn: 'STOPLESSLAB STUDIO · INFINITE LAB',
  heroWordmark: 'STOPLESSLAB',
  heroSubtitle: '无限实验室 · 工业上位机架构 · 企业级 UI 系统 · AI 工具链与 3D 视觉',
  heroSubtitleEn: 'Industrial Systems · Enterprise WPF UI · AI Agent Tooling · 3D WebGL',
  heroDescription:
    '无限实验室（StoplessLab Studio）是一个永不设限的个人技术与创意实验场。探索半导体工业自动化架构、现代化 WPF 设计系统、AI 编程工具驾驶舱与实时 WebGL 视觉。',
  heroDescriptionEn:
    'An unbounded personal engineering & creative lab exploring semiconductor automation architecture, enterprise WPF design systems, AI coding cockpits, and real-time WebGL craft.',
  ownerName: 'Ethen.Ge',
  ownerRole: 'Ethen.Ge · 无限实验室主理人 · System Architect & Builder',
  ownerRoleEn: 'Founder of StoplessLab · System Architect & Creative Builder',
  availability: 'Open Source & Projects',
  city: 'SHANGHAI',
  timezone: 'Asia/Shanghai',
  utcLabel: 'UTC+8',
  bio: '我是 Ethen.Ge，无限实验室（StoplessLab）主理人。深耕工业自动化上位机架构（.NET 8 / Prism 9 / Halcon / SECS-GEM）、企业级 WPF 组件库与 AI 编程工具链，同时热爱 3D 光学视觉与动态影像实验。',
  bioEn:
    "I'm Ethen.Ge, founder of StoplessLab. I architect enterprise .NET 8 / WPF industrial automation frameworks (Halcon Vision & SECS/GEM), design systems, and multi-agent AI tooling—paired with real-time WebGL and motion craft.",
  email: 'stoplesslab@gmail.com',
  githubUrl: 'https://github.com/yaoqiafan',
  /** 工信部备案号配置（如有子序号如 -1，修改此处即可同步更新页脚） */
  icpNumber: '苏ICP备2024123968号',
  icpUrl: 'https://beian.miit.gov.cn/',
  ecosystemBanner: 'PF.UI 组件底座 ──▶ PF.AutoFramework 工控框架 · AI.Cockpit 工具中枢',
  ecosystemBannerEn: 'PF.UI Design Base ──▶ PF.AutoFramework Core · AI.Cockpit Hub',
  socials: [
    { label: 'GitHub', href: 'https://github.com/yaoqiafan' },
    { label: 'PF.AutoFramework', href: 'https://github.com/yaoqiafan/PF.AutoFramework' },
    { label: 'AI.Cockpit', href: 'https://github.com/yaoqiafan/AI.Cockpit' },
    { label: 'PF.UI', href: 'https://github.com/yaoqiafan/PF.UI' },
    { label: 'Email', href: 'mailto:stoplesslab@gmail.com' },
  ],
  ambientTrack: {
    title: 'Midnight Obsidian',
    artist: '无限实验室 · Generative Synth',
    artistEn: 'StoplessLab · Generative Synth',
    bpm: '86 BPM · WebAudio',
  },
  metrics: [
    { value: '90+', label: '自研 WPF 控件', labelEn: 'Custom WPF Controls' },
    { value: '61', label: '工控核心契约接口', labelEn: 'Core Automation Contracts' },
    { value: '∞', label: '无限实验室精神', labelEn: 'Stopless Lab Spirit' },
  ],
  capabilities: [
    {
      id: 'dotnet',
      label: '.NET 8 / WPF',
      labelEn: '.NET 8 / WPF',
      shortDesc: '企业级桌面底层架构与 Prism 9 模块化',
      shortDescEn: 'Enterprise desktop foundations & Prism 9 modular MVVM',
      icon: 'cpu',
    },
    {
      id: 'vision',
      label: 'Halcon 视觉',
      labelEn: 'Halcon Vision',
      shortDesc: 'HDevEngine / 线扫相机 / .vpk 资产包',
      shortDescEn: 'HDevEngine, line-scan cameras & .vpk asset pipelines',
      icon: 'aperture',
    },
    {
      id: 'secs',
      label: 'SECS/GEM',
      labelEn: 'SECS/GEM',
      shortDesc: '半导体设备通讯 / Modbus / 多工站状态机',
      shortDescEn: 'Semiconductor host protocols, Modbus & multi-station FSM',
      icon: 'compass',
    },
    {
      id: 'ui',
      label: 'UI 设计系统',
      labelEn: 'Design System',
      shortDesc: '90+ 控件库 / 深浅主题 / NuGet 工程化',
      shortDescEn: '90+ custom controls, light/dark themes & NuGet packaging',
      icon: 'layers',
    },
    {
      id: 'ai',
      label: 'AI 工具链',
      labelEn: 'AI Tooling',
      shortDesc: '多 Agent 驾驶舱 / Skill 共享 / 模型路由',
      shortDescEn: 'Multi-agent local cockpit, Skill junctions & model routing',
      icon: 'sparkles',
    },
    {
      id: 'web',
      label: '全栈 Web',
      labelEn: 'Full-Stack Web',
      shortDesc: 'TypeScript / React / Vue 3 / Fastify',
      shortDescEn: 'TypeScript, React 19, Vue 3, Fastify & Tailwind v4',
      icon: 'code',
    },
    {
      id: '3d',
      label: 'WebGL / 3D',
      labelEn: 'WebGL / 3D',
      shortDesc: 'Three.js / 光学折射 Shader / 轻量部署',
      shortDescEn: 'Three.js, optical raymarching shaders & lightweight static ops',
      icon: 'box',
    },
    {
      id: 'video',
      label: '视觉与视频',
      labelEn: 'Motion & Video',
      shortDesc: '工业设备宣发片 / 动态包装 / 剪辑调色',
      shortDescEn: 'Industrial product films, motion direction & color grading',
      icon: 'film',
    },
    {
      id: 'sound',
      label: '声音与交互',
      labelEn: 'Audio & Motion',
      shortDesc: 'WebAudio 合成音景 / 丝滑动效体验',
      shortDescEn: 'Procedural WebAudio soundscapes & micro-interaction craft',
      icon: 'music',
    },
  ] as CapabilityItem[],
  projects: [
    {
      id: 'pf-autoframework',
      title: 'PF.AutoFramework',
      subtitle: '企业级工业自动化 & 半导体 SECS/GEM 上位机底层框架',
      subtitleEn: 'Enterprise Industrial Automation & Semiconductor SECS/GEM Framework',
      category: 'Industrial & Vision',
      year: '2026',
      role: 'Author · System Architecture',
      durationOrMetric: 'v1.0.22 · MIT',
      description:
        '基于 .NET 8、WPF 与 Prism 9 构建的企业级桌面自动化基础设施。打通 8 状态工控生命周期、三级硬件抽象、Halcon 机器视觉 & 线扫全链路以及独立 SECS/GEM 协议服务。',
      descriptionEn:
        'An enterprise desktop automation infrastructure built on .NET 8, WPF, and Prism 9—unifying an 8-state machine lifecycle, 3-tier hardware abstraction, Halcon machine vision & line-scan pipelines, and standalone SECS/GEM services.',
      highlights: [
        '硬件三级抽象 BaseDevice → BaseMechanism → StationBase<T>，支持运动控制卡与海康线阵相机/采集卡挂载',
        '内置 Halcon HDevEngine 视觉服务、.vpk 视觉资产包与 ROI 形状模板匹配调试台',
        '统一 ICommunication 通讯框架（TCP / 串口 / Modbus RTU-TCP / 多 Lane 高速文件传输）+ SECS/GEM 独立后台服务',
        'EF Core 9 + SQLite 按项目路径隔离配置，配套 PF.Application.Base 开箱即用应用骨架',
      ],
      highlightsEn: [
        '3-tier hardware abstraction (BaseDevice → BaseMechanism → StationBase<T>) supporting motion cards & Hikvision line-scan cameras',
        'Built-in Halcon HDevEngine service, versioned .vpk vision asset packs, and ROI shape matching workbench',
        'Unified ICommunication stack (TCP, Serial, Modbus RTU/TCP, multi-lane file transfer) + standalone SECS/GEM service',
        'EF Core 9 + SQLite with strict per-project config isolation and PFApplicationBase starter shell',
      ],
      tools: ['.NET 8', 'WPF / Prism 9', 'Halcon', 'SECS/GEM', 'EF Core 9', 'Modbus'],
      visualPreset: 'pf-autofw',
      githubRepo: 'yaoqiafan/PF.AutoFramework',
      version: 'v1.0.22',
      language: 'C#',
      langColor: '#38bdf8',
      stars: 17,
      forks: 8,
      cloneCmd: 'git clone https://github.com/yaoqiafan/PF.AutoFramework.git',
      ecosystemNote: 'UI 组件底座由自研 PF.UI NuGet 包独立驱动',
      ecosystemNoteEn: 'Powered by standalone PF.UI NuGet component packages',
      metrics: [
        { label: '分层架构', labelEn: 'Architecture', value: '9 大层级', valueEn: '9 Layers' },
        { label: '工控状态机', labelEn: 'State Machine', value: '8 状态 / 10 触发', valueEn: '8 States / 10 Triggers' },
        { label: '核心契约', labelEn: 'Core Contracts', value: '61 个接口', valueEn: '61 Interfaces' },
        { label: '发布版本', labelEn: 'Latest Meta', value: 'v1.0.22', valueEn: 'v1.0.22' },
      ],
      ecosystemSlot: 'flagship',
      link: 'https://github.com/yaoqiafan/PF.AutoFramework',
      featuredInHero: true,
      featuredInBento: true,
    },
    {
      id: 'ai-cockpit',
      title: 'AI.Cockpit',
      subtitle: 'AI 编程工具统一驾驶舱（aicockpit-go）',
      subtitleEn: 'Unified Local Web Cockpit for AI Coding Tools (aicockpit-go)',
      category: 'AI Tooling',
      year: '2026',
      role: 'Author · Full-Stack TypeScript',
      durationOrMetric: 'Fastify + Vue 3',
      description:
        '用一个本地 Web 界面统一管理 Claude Code、opencode、Antigravity CLI、Z Code 等多个 AI 编程工具的安装、多模型服务路由、自动代理分流与跨工具 Skill 共享。',
      descriptionEn:
        'A local web dashboard to unify installation, multi-provider model routing, smart proxy splitting, and cross-tool Skill sharing across Claude Code, opencode, Antigravity CLI, and Z Code.',
      highlights: [
        '「工具 × 模型服务 × 模型 × 代理」一键方案编排，支持国内外 API 智能直连/代理分流',
        '跨工具 Skills 目录联接（Junction）同步共享 + GitHub Skill 市场预览与联网安装',
        '仅监听 127.0.0.1 + 随机 Token 鉴权 + Windows DPAPI 加密 API Key + 原生配置自动备份',
      ],
      highlightsEn: [
        'Composable presets (Tool × Provider × Model × Proxy) with automatic domestic/global proxy routing',
        'Cross-tool Skill sharing via NTFS directory junctions + live GitHub Skill marketplace installer',
        'Loopback-only 127.0.0.1 server with random bearer tokens, Windows DPAPI key encryption & automatic config backups',
      ],
      tools: ['TypeScript', 'Fastify', 'Vue 3', 'Tailwind v4', 'AI Agents'],
      visualPreset: 'ai-cockpit',
      githubRepo: 'yaoqiafan/AI.Cockpit',
      version: 'Active',
      language: 'TypeScript',
      langColor: '#818cf8',
      stars: 0,
      forks: 0,
      cloneCmd: 'git clone https://github.com/yaoqiafan/AI.Cockpit.git',
      ecosystemNote: '日常驱动多 AI 编程 Agent 与 Skill 工作流的本地控制中枢',
      ecosystemNoteEn: 'Daily local command center orchestrating multi-agent coding & Skills',
      metrics: [
        { label: '内置纳管', labelEn: 'Built-in Tools', value: '6 大 AI 工具', valueEn: '6 AI Tools' },
        { label: '密钥安全', labelEn: 'Key Vault', value: 'DPAPI 加密', valueEn: 'DPAPI Encrypted' },
        { label: '技能复用', labelEn: 'Skill Sync', value: '目录联接共享', valueEn: 'Junction Share' },
        { label: '架构栈', labelEn: 'Stack', value: 'Fastify + Vue 3', valueEn: 'Fastify + Vue 3' },
      ],
      ecosystemSlot: 'secondary',
      link: 'https://github.com/yaoqiafan/AI.Cockpit',
      featuredInHero: true,
      featuredInBento: true,
    },
    {
      id: 'pf-ui',
      title: 'PF.UI',
      subtitle: '企业级 .NET 8 WPF 现代化 UI 组件库',
      subtitleEn: 'Enterprise .NET 8 Modern WPF UI Component Library',
      category: 'Design System',
      year: '2026',
      role: 'Author · UI Architecture',
      durationOrMetric: '90+ Controls · NuGet',
      description:
        '从 PF.AutoFramework 独立沉淀的现代化 WPF 组件库，提供 90+ 自定义控件、32 个原生控件样式重写、700+ Material 图标、思源黑体七字重与完整深浅双主题。',
      descriptionEn:
        'An enterprise WPF design system extracted from PF.AutoFramework, shipping 90+ custom controls, 32 native overrides, 700+ Material icons, 7-weight Source Han Sans, and complete Dark/Light themes.',
      highlights: [
        '严格 5 层单向依赖链，Release 自动打包 Controls / Resources / Shared 三个独立 NuGet 包',
        '支持页内遮罩 DialogOverlay 与 Prism IDialogService 独立窗口双对话框模式',
        '内置 PropertyGrid、FlipClock、WaveProgressBar、BlurWindow、GlowWindow 与 26 个完整演示页',
      ],
      highlightsEn: [
        'Strict 5-layer unidirectional architecture auto-packing Controls, Resources, and Shared NuGet packages',
        'Dual dialog system supporting inline DialogOverlay masks and Prism IDialogService windows',
        'Includes PropertyGrid, FlipClock, WaveProgressBar, BlurWindow, GlowWindow & 26 interactive demo pages',
      ],
      tools: ['.NET 8', 'WPF', 'Prism 9', 'XAMLTools', 'NuGet'],
      visualPreset: 'pf-ui',
      githubRepo: 'yaoqiafan/PF.UI',
      version: 'NuGet 2.x',
      language: 'C#',
      langColor: '#c084fc',
      stars: 1,
      forks: 0,
      cloneCmd: 'dotnet add package PF.UI.Controls',
      ecosystemNote: '为 PF.AutoFramework 提供独立 NuGet 主题与控件底座',
      ecosystemNoteEn: 'Standalone NuGet UI foundation powering PF.AutoFramework',
      metrics: [
        { label: '自定义控件', labelEn: 'Controls', value: '90+ 控件', valueEn: '90+ Controls' },
        { label: '矢量图标', labelEn: 'Vector Icons', value: '700+ Icons', valueEn: '700+ Icons' },
        { label: '工具集', labelEn: 'Converters', value: '33 转换器', valueEn: '33 Converters' },
        { label: '交互演示', labelEn: 'Demo App', value: '26 个演示页', valueEn: '26 Demo Views' },
      ],
      ecosystemSlot: 'secondary',
      link: 'https://github.com/yaoqiafan/PF.UI',
      featuredInHero: true,
    },
    {
      id: 'stoplesslab-studio-web',
      title: 'StoplessLab Studio',
      subtitle: '无限实验室 · 3D 光学折射与暗黑 Bento 个人空间',
      subtitleEn: '3D Optical Refraction & Dark Flagship Bento Personal Lab',
      category: 'Visual & 3D',
      year: '2026',
      role: 'Design · WebGL · DevOps',
      durationOrMetric: '<300KB · Static VPS',
      description:
        '你正在浏览的这座个人实验室：融合 Three.js 光线追踪黑洞与折射 3D 主视觉、暗黑聚光灯 Bento 网格、WebAudio 合成音景与纯静态轻量云服务器 CI/CD 自动部署。',
      descriptionEn:
        'The live digital lab you are exploring right now—blending a raymarched WebGL black hole & optical glass hero, spotlight Bento UI, procedural WebAudio, and automated lightweight VPS deployment.',
      highlights: [
        '4 款可实时切换的半透明光学折射 3D 模型，0 外部大型 .glb 模型下载负担',
        'React 19 + Tailwind v4 + Framer Motion 3D 视差卡片与全局 ⌘K 命令面板',
        '内置 GitHub Actions + Caddy/Nginx 轻量云服务器一键发版与 FFmpeg 压片工作流',
      ],
      highlightsEn: [
        '4 switchable translucent optical-refraction 3D hero models with zero external .glb assets',
        'React 19, Tailwind v4, Framer Motion 3D tilt cards, bilingual ZH/EN switcher & ⌘K launcher',
        'Built-in GitHub Actions CI/CD, Caddy/Nginx configs & FFmpeg media compression workflow',
      ],
      tools: ['Three.js', 'React 19', 'TypeScript', 'Tailwind v4'],
      visualPreset: 'liquid-chrome',
      githubRepo: 'yaoqiafan/StoplessLab-Studio',
      version: 'Live',
      language: 'TypeScript',
      langColor: '#38bdf8',
      cloneCmd: 'git clone https://github.com/yaoqiafan/StoplessLab-Studio.git',
      ecosystemNote: '无限实验室对外展示窗口与实时 3D 交互试验田',
      ecosystemNoteEn: 'Public showcase & real-time WebGL playground for StoplessLab',
      link: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    },
    {
      id: 'industrial-vision-film',
      title: 'PRECISION // SMART CABINET',
      subtitle: '智能工业设备三维展示与商业宣发影像',
      subtitleEn: '3D Visualization & Product Film for Smart Industrial Hardware',
      category: 'Visual & 3D',
      year: '2026',
      role: '3D Direction · Editing',
      durationOrMetric: 'Keynote Visuals',
      description:
        '面向智能氮气柜、智能醒料柜等工业自动化硬件打造的高端视觉影片，结合微距金属质感、结构拆解与冷光数据动效，呈现精密制造美学。',
      descriptionEn:
        'High-craft visual showcase for smart nitrogen & solder-paste conditioning cabinets, combining macro metallic shaders, exploded assemblies, and telemetry motion overlays.',
      highlights: [
        '工业硬件高精度结构可视化与电影级暗黑光影打磨',
        '支持在弹窗中挂载压缩 MP4 预览流，兼顾画质与轻量云带宽',
        '可一键使用 scripts/compress-media.ps1 替换为你本地最新成片',
      ],
      highlightsEn: [
        'Precision CAD-inspired structural visualization with cinema-grade dark studio lighting',
        'Supports hover-to-play muted MP4 previews optimized for low-bandwidth cloud servers',
        'One-command media compression via scripts/compress-media.ps1',
      ],
      tools: ['Blender', 'DaVinci Resolve', 'After Effects', 'Motion'],
      visualPreset: 'cinema-noir',
    },
    {
      id: 'mappingshift-lab',
      title: 'MAPPINGSHIFT // AIGC VISUAL',
      subtitle: '空间光影映射与多模态生成影像实验',
      subtitleEn: 'Spatial Light Mapping & Multimodal Generative Film Experiments',
      category: 'Visual & 3D',
      year: '2026',
      role: 'AIGC Pipeline · Compositing',
      durationOrMetric: 'Multimodal Lab',
      description:
        '探索多模态生成式视频与传统后期合成管线的融合，构建高一致性概念短片与空间动态视觉，加速创意从想法到动态成片的落地。',
      descriptionEn:
        'Exploring the intersection of multimodal generative video pipelines and traditional compositing to build coherent visual concepts and spatial motion pieces.',
      highlights: [
        '沉淀可复用的多模态生成分镜与风格一致工作流',
        '结合运动追踪与暗黑光影调色提升真实空间沉浸感',
        '支持随时替换为你的实拍 / AIGC 成片封面与循环预览',
      ],
      highlightsEn: [
        'Reusable storyboard and style-consistency pipelines for generative film workflows',
        'Motion tracking and dark atmospheric color grading for spatial visual integration',
        'Ready to swap in local WebP covers and looping MP4 reels anytime',
      ],
      tools: ['AIGC Pipeline', 'After Effects', 'Premiere Pro'],
      visualPreset: 'neural-prism',
    },
  ] as ProjectItem[],
  timeline: [
    {
      period: '2026 — NOW',
      title: '创立 无限实验室 · StoplessLab Studio',
      titleEn: 'Founded StoplessLab Studio',
      org: 'Independent Lab',
      summary:
        '推出 AI.Cockpit 多工具驾驶舱与 3D 光学折射个人站点，持续迭代 PF.AutoFramework v1.0.22 线扫视觉与 ROI 模板匹配体系。',
      summaryEn:
        'Launched AI.Cockpit multi-agent workstation and this 3D optical-refraction web lab while advancing PF.AutoFramework v1.0.22 line-scan vision & ROI matching.',
    },
    {
      period: '2026 MID',
      title: '独立开源 PF.UI 企业级 WPF 组件库',
      titleEn: 'Open-Sourced PF.UI Enterprise WPF Library',
      org: 'Design Engineering',
      summary:
        '将 90+ 自定义控件、700+ 图标与深浅双主题从工控框架彻底解耦，以 3 个独立 NuGet 包支撑全系桌面产品。',
      summaryEn:
        'Decoupled 90+ custom controls, 700+ icons, and Dark/Light themes from the automation framework into 3 clean NuGet packages.',
    },
    {
      period: '2026 EARLY',
      title: '架构 PF.AutoFramework 工控与半导体框架',
      titleEn: 'Architected PF.AutoFramework (.NET 8)',
      org: 'Industrial Automation',
      summary:
        '基于 .NET 8 + Prism 9 打造 9 层单向依赖上位机底层框架，打通 Halcon 视觉、运动控制与 SECS/GEM 协议栈。',
      summaryEn:
        'Designed a 9-layer unidirectional automation framework on .NET 8 + Prism 9 integrating Halcon vision, motion control, and SECS/GEM.',
    },
  ] as TimelineItem[],
};
