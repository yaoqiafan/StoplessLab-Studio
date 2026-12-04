/**
 * 首次初始化 SQLite 数据库时写入的默认站点内容
 * 使 server/ 保持 100% 自包含，可直接单独部署至轻量云服务器
 */
export const DEFAULT_PROFILE = {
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
  icpNumber: '苏ICP备2024123968号',
  icpUrl: 'https://beian.miit.gov.cn/',
  ecosystemBanner: 'PF.UI 组件底座 ──▶ PF.AutoFramework 工控框架 · AI.Cockpit 工具中枢',
  ecosystemBannerEn: 'PF.UI Design Base ──▶ PF.AutoFramework Core · AI.Cockpit Hub',
};

export const DEFAULT_TIMELINE = [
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
];

export const DEFAULT_PROJECTS = [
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
      '你正在浏览的这座个人实验室：融合 Three.js 光线追踪黑洞与折射 3D 主视觉、暗黑聚光灯 Bento 网格、WebAudio 合成音景与轻量云服务器一键部署。',
    descriptionEn:
      'The live digital lab you are exploring right now—blending a raymarched WebGL black hole & optical glass hero, spotlight Bento UI, procedural WebAudio, and automated lightweight VPS deployment.',
    highlights: [
      '5 款可实时切换的半透明光学折射 3D 模型，0 外部大型 .glb 模型下载负担',
      'React 19 + Tailwind v4 + Framer Motion 3D 视差卡片与全局 ⌘K 命令面板',
      '内置每日实用工具箱与轻量 SQLite 后台管理系统，随时发帖更新作品',
    ],
    highlightsEn: [
      '5 switchable translucent optical-refraction 3D hero models with zero external .glb assets',
      'React 19, Tailwind v4, Framer Motion 3D tilt cards, bilingual ZH/EN switcher & ⌘K launcher',
      'Built-in Daily Toolkit and lightweight SQLite CMS admin portal',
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
      '支持后台随时上传 WebP 高清封面图并实时更新',
    ],
    highlightsEn: [
      'Precision CAD-inspired structural visualization with cinema-grade dark studio lighting',
      'Supports hover-to-play muted MP4 previews optimized for low-bandwidth cloud servers',
      'Instant cover replacement from the built-in admin media library',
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
];

export const DEFAULT_NOTES = [
  {
    id: 'pf-autofw-v1-0-22-architecture',
    status: 'published',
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
  {
    id: 'ai-cockpit-multi-agent-hub',
    status: 'published',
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
    id: 'stoplesslab-3mbps-webgl-behind-the-scenes',
    status: 'published',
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
          '首页光学折射 3D 模型全部由代码与 GLSL 实时生成，连背景氛围音景也是纯 Web Audio API 实时合成的 Dm9 和弦，整站 Gzip 体积不到 300 KB。',
        ],
        paragraphsEn: [
          'On a 2C2G / 3Mbps cloud VPS, bandwidth (~375 KB/s) is the true bottleneck—not CPU, since WebGL runs entirely on the visitor GPU. So we eliminated external HDRIs, .glb meshes, and MP3 files altogether.',
          'All optical-refraction 3D hero models are generated procedurally in Three.js + GLSL, and even the ambient soundtrack is synthesized live via Web Audio API—keeping total gzipped transfer under 300 KB.',
        ],
        bullets: [
          'Three.js 与 3D 场景组件通过 React.lazy 独立拆包，页面文字壳体毫秒级首屏渲染',
          'IntersectionObserver 监测首屏可见性：一旦滚到下方 Bento 与作品区，WebGL 渲染循环自动休眠（GPU 0% 占用）',
          '纯静态 dist/ 由 Caddy / Nginx 托管，后端仅单进程 Node + SQLite（约 30 MB 内存）',
        ],
        bulletsEn: [
          'Three.js and the 3D canvas are lazy-split so typography and layout paint instantaneously',
          'IntersectionObserver pauses the WebGL animation loop as soon as you scroll past the Hero (0% idle GPU)',
          'Static dist/ served via Caddy or Nginx with a lightweight single-process Node + SQLite CMS (~30 MB RAM)',
        ],
      },
    ],
  },
];
