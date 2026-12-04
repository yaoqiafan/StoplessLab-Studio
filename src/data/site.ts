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
  value: string;
}

export interface ProjectItem {
  id: string;
  title: string;
  subtitle: string;
  category: ProjectCategory;
  year: string;
  role: string;
  durationOrMetric: string;
  description: string;
  highlights: string[];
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
  shortDesc: string;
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
  org: string;
  summary: string;
}

/**
 * 无限实验室 · StoplessLab Studio 全站内容配置文件
 * ----------------------------------------------------
 * 修改这一个文件即可更新整站品牌文案、GitHub 开源项目、视频作品、封面与联系方式。
 */
export const siteConfig = {
  brand: 'StoplessLab',
  brandCn: '无限实验室',
  brandSuffix: 'Studio',
  heroEyebrow: '无限实验室 · STOPLESSLAB STUDIO',
  heroWordmark: 'STOPLESSLAB',
  heroSubtitle: '无限实验室 · 工业上位机架构 · 企业级 UI 系统 · AI 工具链与 3D 视觉',
  heroDescription:
    '无限实验室（StoplessLab Studio）是一个永不设限的个人技术与创意实验场。探索半导体工业自动化架构、现代化 WPF 设计系统、AI 编程工具驾驶舱与实时 WebGL 视觉。',
  ownerName: 'Ethen.Ge',
  ownerRole: 'Ethen.Ge · 无限实验室主理人 · System Architect & Builder',
  availability: 'Open Source & Projects',
  city: 'SHANGHAI',
  timezone: 'Asia/Shanghai',
  utcLabel: 'UTC+8',
  bio: '我是 Ethen.Ge，无限实验室（StoplessLab）主理人。深耕工业自动化上位机架构（.NET 8 / Prism 9 / Halcon / SECS-GEM）、企业级 WPF 组件库与 AI 编程工具链，同时热爱 3D 光学视觉与动态影像实验。',
  email: 'stoplesslab@gmail.com',
  githubUrl: 'https://github.com/yaoqiafan',
  ecosystemBanner: 'PF.UI 组件底座 ──▶ PF.AutoFramework 工控框架 · AI.Cockpit 工具中枢',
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
    bpm: '86 BPM · WebAudio',
  },
  metrics: [
    { value: '90+', label: '自研 WPF 控件' },
    { value: '61', label: '工控核心契约接口' },
    { value: '∞', label: '无限实验室精神' },
  ],
  capabilities: [
    { id: 'dotnet', label: '.NET 8 / WPF', shortDesc: '企业级桌面底层架构与 Prism 9 模块化', icon: 'cpu' },
    { id: 'vision', label: 'Halcon 视觉', shortDesc: 'HDevEngine / 线扫相机 / .vpk 资产包', icon: 'aperture' },
    { id: 'secs', label: 'SECS/GEM', shortDesc: '半导体设备通讯 / Modbus / 多工站状态机', icon: 'compass' },
    { id: 'ui', label: 'UI 设计系统', shortDesc: '90+ 控件库 / 深浅主题 / NuGet 工程化', icon: 'layers' },
    { id: 'ai', label: 'AI 工具链', shortDesc: '多 Agent 驾驶舱 / Skill 共享 / 模型路由', icon: 'sparkles' },
    { id: 'web', label: '全栈 Web', shortDesc: 'TypeScript / React / Vue 3 / Fastify', icon: 'code' },
    { id: '3d', label: 'WebGL / 3D', shortDesc: 'Three.js / 光学折射 Shader / 轻量部署', icon: 'box' },
    { id: 'video', label: '视觉与视频', shortDesc: '工业设备宣发片 / 动态包装 / 剪辑调色', icon: 'film' },
    { id: 'sound', label: '声音与交互', shortDesc: 'WebAudio 合成音景 / 丝滑动效体验', icon: 'music' },
  ] as CapabilityItem[],
  projects: [
    {
      id: 'pf-autoframework',
      title: 'PF.AutoFramework',
      subtitle: '企业级工业自动化 & 半导体 SECS/GEM 上位机底层框架',
      category: 'Industrial & Vision',
      year: '2026',
      role: 'Author · System Architecture',
      durationOrMetric: 'v1.0.22 · MIT',
      description:
        '基于 .NET 8、WPF 与 Prism 9 构建的企业级桌面自动化基础设施。打通 8 状态工控生命周期、三级硬件抽象、Halcon 机器视觉 & 线扫全链路以及独立 SECS/GEM 协议服务。',
      highlights: [
        '硬件三级抽象 BaseDevice → BaseMechanism → StationBase<T>，支持运动控制卡与海康线阵相机/采集卡挂载',
        '内置 Halcon HDevEngine 视觉服务、.vpk 视觉资产包与 ROI 形状模板匹配调试台',
        '统一 ICommunication 通讯框架（TCP / 串口 / Modbus RTU-TCP / 多 Lane 高速文件传输）+ SECS/GEM 独立后台服务',
        'EF Core 9 + SQLite 按项目路径隔离配置，配套 PF.Application.Base 开箱即用应用骨架',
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
      metrics: [
        { label: '分层架构', value: '9 大层级' },
        { label: '工控状态机', value: '8 状态 / 10 触发' },
        { label: '核心契约', value: '61 个接口' },
        { label: '发布版本', value: 'v1.0.22' },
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
      category: 'AI Tooling',
      year: '2026',
      role: 'Author · Full-Stack TypeScript',
      durationOrMetric: 'Fastify + Vue 3',
      description:
        '用一个本地 Web 界面统一管理 Claude Code、opencode、Antigravity CLI、Z Code 等多个 AI 编程工具的安装、多模型服务路由、自动代理分流与跨工具 Skill 共享。',
      highlights: [
        '「工具 × 模型服务 × 模型 × 代理」一键方案编排，支持国内外 API 智能直连/代理分流',
        '跨工具 Skills 目录联接（Junction）同步共享 + GitHub Skill 市场预览与联网安装',
        '仅监听 127.0.0.1 + 随机 Token 鉴权 + Windows DPAPI 加密 API Key + 原生配置自动备份',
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
      metrics: [
        { label: '内置纳管', value: '6 大 AI 工具' },
        { label: '密钥安全', value: 'DPAPI 加密' },
        { label: '技能复用', value: '目录联接共享' },
        { label: '架构栈', value: 'Fastify + Vue 3' },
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
      category: 'Design System',
      year: '2026',
      role: 'Author · UI Architecture',
      durationOrMetric: '90+ Controls · NuGet',
      description:
        '从 PF.AutoFramework 独立沉淀的现代化 WPF 组件库，提供 90+ 自定义控件、32 个原生控件样式重写、700+ Material 图标、思源黑体七字重与完整深浅双主题。',
      highlights: [
        '严格 5 层单向依赖链，Release 自动打包 Controls / Resources / Shared 三个独立 NuGet 包',
        '支持页内遮罩 DialogOverlay 与 Prism IDialogService 独立窗口双对话框模式',
        '内置 PropertyGrid、FlipClock、WaveProgressBar、BlurWindow、GlowWindow 与 26 个完整演示页',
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
      metrics: [
        { label: '自定义控件', value: '90+ 控件' },
        { label: '矢量图标', value: '700+ Icons' },
        { label: '工具集', value: '33 转换器' },
        { label: '交互演示', value: '26 个演示页' },
      ],
      ecosystemSlot: 'secondary',
      link: 'https://github.com/yaoqiafan/PF.UI',
      featuredInHero: true,
    },
    {
      id: 'stoplesslab-studio-web',
      title: 'StoplessLab Studio',
      subtitle: '无限实验室 · 3D 光学折射与暗黑 Bento 个人空间',
      category: 'Visual & 3D',
      year: '2026',
      role: 'Design · WebGL · DevOps',
      durationOrMetric: '<300KB · 轻量云秒开',
      description:
        '你正在浏览的这座个人实验室：融合 Three.js 光学折射 3D 主视觉、暗黑聚光灯 Bento 网格、WebAudio 合成音景与纯静态轻量云服务器 CI/CD 自动部署。',
      highlights: [
        '4 款可实时切换的半透明光学折射 3D 模型，0 外部大型 .glb 模型下载负担',
        'React 19 + Tailwind v4 + Framer Motion 3D 视差卡片与全局 ⌘K 命令面板',
        '内置 GitHub Actions + Caddy/Nginx 轻量云服务器一键发版与 FFmpeg 压片工作流',
      ],
      tools: ['Three.js', 'React 19', 'TypeScript', 'Tailwind v4'],
      visualPreset: 'liquid-chrome',
      githubRepo: 'yaoqiafan/StoplessLab-Studio',
      version: 'Live',
      language: 'TypeScript',
      langColor: '#38bdf8',
      cloneCmd: 'git clone https://github.com/yaoqiafan/StoplessLab-Studio.git',
      ecosystemNote: '无限实验室对外展示窗口与实时 3D 交互试验田',
      link: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    },
    {
      id: 'industrial-vision-film',
      title: 'PRECISION // SMART CABINET',
      subtitle: '智能工业设备三维展示与商业宣发影像',
      category: 'Visual & 3D',
      year: '2026',
      role: '3D Direction · Editing',
      durationOrMetric: '产品发布会级视觉',
      description:
        '面向智能氮气柜、智能醒料柜等工业自动化硬件打造的高端视觉影片，结合微距金属质感、结构拆解与冷光数据动效，呈现精密制造美学。',
      highlights: [
        '工业硬件高精度结构可视化与电影级暗黑光影打磨',
        '支持在弹窗中挂载压缩 MP4 预览流，兼顾画质与轻量云带宽',
        '可一键使用 scripts/compress-media.ps1 替换为你本地最新成片',
      ],
      tools: ['Blender', 'DaVinci Resolve', 'After Effects', 'Motion'],
      visualPreset: 'cinema-noir',
    },
    {
      id: 'mappingshift-lab',
      title: 'MAPPINGSHIFT // AIGC VISUAL',
      subtitle: '空间光影映射与多模态生成影像实验',
      category: 'Visual & 3D',
      year: '2026',
      role: 'AIGC Pipeline · Compositing',
      durationOrMetric: '多模态视觉实验',
      description:
        '探索多模态生成式视频与传统后期合成管线的融合，构建高一致性概念短片与空间动态视觉，加速创意从想法到动态成片的落地。',
      highlights: [
        '沉淀可复用的多模态生成分镜与风格一致工作流',
        '结合运动追踪与暗黑光影调色提升真实空间沉浸感',
        '支持随时替换为你的实拍 / AIGC 成片封面与循环预览',
      ],
      tools: ['AIGC Pipeline', 'After Effects', 'Premiere Pro'],
      visualPreset: 'neural-prism',
    },
  ] as ProjectItem[],
  timeline: [
    {
      period: '2026 — NOW',
      title: '创立 无限实验室 · StoplessLab Studio',
      org: 'Independent Lab',
      summary:
        '推出 AI.Cockpit 多工具驾驶舱与 3D 光学折射个人站点，持续迭代 PF.AutoFramework v1.0.22 线扫视觉与 ROI 模板匹配体系。',
    },
    {
      period: '2026 MID',
      title: '独立开源 PF.UI 企业级 WPF 组件库',
      org: 'Design Engineering',
      summary:
        '将 90+ 自定义控件、700+ 图标与深浅双主题从工控框架彻底解耦，以 3 个独立 NuGet 包支撑全系桌面产品。',
    },
    {
      period: '2026 EARLY',
      title: '架构 PF.AutoFramework 工控与半导体框架',
      org: 'Industrial Automation',
      summary:
        '基于 .NET 8 + Prism 9 打造 9 层单向依赖上位机底层框架，打通 Halcon 视觉、运动控制与 SECS/GEM 协议栈。',
    },
  ] as TimelineItem[],
};
