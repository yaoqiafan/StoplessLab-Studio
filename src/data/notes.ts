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
 * 无限实验室 · 纯静态实验笔记与发版日志（0 数据库，直接编译进静态站点）
 */
export const labNotes: LabNoteItem[] = [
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
];
