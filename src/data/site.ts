export type ProjectCategory = 'Visual & Video' | '3D & Motion' | 'Interactive Web' | 'AIGC Lab';

export type VisualPreset =
  | 'liquid-chrome'
  | 'cinema-noir'
  | 'aurora-wave'
  | 'orbital-space'
  | 'neural-prism'
  | 'velvet-frame';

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
  /** 可选：将自己的压缩图片放进 public/media/ 后填入，如 '/media/cover-1.webp' */
  coverImage?: string;
  /** 可选：将短视频或 CDN/COS 视频链接填入，弹窗中会自动启用高清视频播放器 */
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
 * StoplessLab Studio 全站内容配置文件
 * ----------------------------------------------------
 * 你只需要修改这一个文件，就能更新整站昵称、简介、作品集、视频链接和联系方式。
 */
export const siteConfig = {
  brand: 'StoplessLab',
  brandSuffix: 'Studio',
  heroEyebrow: 'STOPLESSLAB · DIGITAL CRAFT & VISUAL LAB',
  heroWordmark: 'STOPLESSLAB',
  heroSubtitle: '视觉导演 · 3D 动效 · AIGC 实验 · 交互式网页',
  heroDescription:
    '一个永不设限的个人创意实验室。将电影级视觉叙事、实时 WebGL 交互与前沿生成式影像融为一体，打造让人一眼难忘的数字作品。',
  ownerName: 'StoplessLab',
  ownerRole: 'Creative Director & Indie Builder',
  availability: 'Available for Projects',
  city: 'SHANGHAI',
  timezone: 'Asia/Shanghai',
  utcLabel: 'UTC+8',
  bio: '游走于影像剪辑、三维视觉、AIGC 工作流与前端交互之间。痴迷于高质感暗黑美学、丝滑的物理动效与极致轻量化的技术表达。',
  email: 'hello@stoplesslab.studio',
  githubUrl: 'https://github.com/yaoqiafan/StoplessLab-Studio',
  socials: [
    { label: 'GitHub', href: 'https://github.com/yaoqiafan/StoplessLab-Studio' },
    { label: 'Bilibili', href: 'https://space.bilibili.com/' },
    { label: 'X / Twitter', href: 'https://x.com/' },
    { label: 'Email', href: 'mailto:hello@stoplesslab.studio' },
  ],
  ambientTrack: {
    title: 'Midnight Obsidian',
    artist: 'StoplessLab Generative Synth',
    bpm: '86 BPM · WebAudio',
  },
  metrics: [
    { value: '60fps', label: '丝滑渲染基准' },
    { value: '<300KB', label: '3D 轻量首屏' },
    { value: '∞', label: 'Stopless 实验精神' },
  ],
  capabilities: [
    { id: 'video', label: '视觉剪辑', shortDesc: '商业短片 / 混剪 / 节奏叙事', icon: 'film' },
    { id: '3d', label: '3D 动效', shortDesc: 'Blender / C4D / 产品视觉', icon: 'box' },
    { id: 'aigc', label: 'AIGC 影像', shortDesc: '文生视频 / 风格一致工作流', icon: 'sparkles' },
    { id: 'webgl', label: 'WebGL 3D', shortDesc: 'Three.js / Shader 交互空间', icon: 'cpu' },
    { id: 'web', label: '交互网页', shortDesc: 'React / Framer Motion / Bento', icon: 'code' },
    { id: 'ui', label: '视觉系统', shortDesc: '暗黑旗舰质感 / 品牌官网', icon: 'layers' },
    { id: 'color', label: '调色光影', shortDesc: 'DaVinci / 电影级质感打磨', icon: 'aperture' },
    { id: 'sound', label: '声音设计', shortDesc: '氛围铺底 / 交互微音效', icon: 'music' },
    { id: 'direction', label: '创意企划', shortDesc: '从概念分镜到最终交付', icon: 'compass' },
  ] as CapabilityItem[],
  projects: [
    {
      id: 'aetheria-showreel',
      title: 'AETHERIA // 2026 REEL',
      subtitle: '年度视觉导演与动态影像混剪',
      category: 'Visual & Video',
      year: '2026',
      role: 'Director · Editing · Color',
      durationOrMetric: '01:48 · 4K 60fps',
      description:
        '集合过去一年最具实验性的商业短片、工业设备可视化与高能节奏剪辑，探索极简暗黑空间中的光线张力与声画同步。',
      highlights: [
        '纯自定义节拍曲线驱动的声画踩点与无缝转场',
        '结合实拍质感与三维金属折射材质的统一调色方案',
        '针对轻量服务器优化了低码率静音预览流，秒级起播',
      ],
      tools: ['DaVinci Resolve', 'After Effects', 'Blender', 'Sound Design'],
      visualPreset: 'cinema-noir',
      featuredInHero: true,
      featuredInBento: true,
    },
    {
      id: 'liquid-chrome-lab',
      title: 'CHROMA // FLUID SCULPTURE',
      subtitle: '实时 WebGL 液态铬金交互艺术装置',
      category: '3D & Motion',
      year: '2026',
      role: 'Creative Coding · Shader',
      durationOrMetric: 'Three.js · 0MB 外部模型',
      description:
        '完全通过代码与程序化 PBR 光影盒实时生成的液态金属雕塑，具备虹彩薄膜干涉折射与鼠标拖拽惯性物理反馈，零大型模型下载负担。',
      highlights: [
        '使用 PMREMGenerator 动态烘焙暗黑工作室柔光箱环境贴图',
        '顶点谐波呼吸变形 + Iridescence 物理彩虹折射',
        '支持移动端降采样与 Offscreen 自动休眠，省电不发烫',
      ],
      tools: ['Three.js', 'GLSL', 'TypeScript', 'WebGL2'],
      visualPreset: 'liquid-chrome',
      featuredInHero: true,
      featuredInBento: true,
    },
    {
      id: 'mappingshift-visual',
      title: 'MAPPINGSHIFT // SPATIAL FX',
      subtitle: '空间光影映射与概念短片实验',
      category: 'AIGC Lab',
      year: '2026',
      role: 'AIGC Workflow · Compositing',
      durationOrMetric: '多模态生成 · 视觉统一',
      description:
        '融合多模态生成模型与传统后期合成管线，在真实工业与建筑空间中叠加超现实流体与未来感界面，实现低成本高电影感成片。',
      highlights: [
        '建立角色、光影与镜头语言高度一致的 AIGC 分镜流水线',
        '结合深度图与运动追踪完成真实空间贴合合成',
        '大幅缩短从创意提案到动态预演的交付周期',
      ],
      tools: ['AIGC Pipeline', 'ComfyUI', 'After Effects', 'Premiere Pro'],
      visualPreset: 'neural-prism',
      featuredInHero: true,
    },
    {
      id: 'industrial-vision-film',
      title: 'PRECISION // SMART HARDWARE',
      subtitle: '精密智能设备三维展示与商业宣发片',
      category: 'Visual & Video',
      year: '2025',
      role: '3D Visualization · Motion',
      durationOrMetric: '产品发布会级视觉',
      description:
        '面向精密制造与智能硬件设备打造的高端视觉影片，用微距镜头语言、内部结构拆解与柔和冷光突出工业美学与可靠性能。',
      highlights: [
        '高精度 CAD 资产轻量化重拓扑与电影级金属拉丝材质',
        '内部气流/控温/智能监测状态的动态 HUD 数据可视化',
        '兼顾官网背景循环、展会大屏与社交媒体竖屏多版本输出',
      ],
      tools: ['Blender', 'Octane / Cycles', 'After Effects', 'Figma'],
      visualPreset: 'orbital-space',
    },
    {
      id: 'stopless-os-web',
      title: 'OBSIDIAN // BENTO ENGINE',
      subtitle: '暗黑旗舰级个人主页与轻量部署架构',
      category: 'Interactive Web',
      year: '2026',
      role: 'Design · Frontend · DevOps',
      durationOrMetric: '<50MB RAM · 轻量云秒开',
      description:
        '专为独立创作者打造的暗黑旗舰风站点模板：聚光灯 Bento 网格、⌘K 命令面板、自定义动效光标与纯静态 Nginx/Caddy 轻量云一键部署方案。',
      highlights: [
        'React 19 + Tailwind v4 + Framer Motion 丝滑弹簧交互',
        'Web Audio API 原生合成环境音景，无需额外音频带宽',
        '极致拆包与懒加载，3Mbps 轻量云服务器依然飞快打开',
      ],
      tools: ['React 19', 'TypeScript', 'Tailwind CSS', 'Nginx'],
      visualPreset: 'aurora-wave',
      link: 'https://github.com/yaoqiafan/StoplessLab-Studio',
    },
    {
      id: 'velvet-motion-pack',
      title: 'NOCTURNE // TITLE SYSTEM',
      subtitle: '电影感动态字体与片头动效规范',
      category: '3D & Motion',
      year: '2025',
      role: 'Motion Design · Typography',
      durationOrMetric: '12 套模块化片头',
      description:
        '探索极具张力的超大号无衬线排版、玻璃折射遮罩与细腻胶片颗粒，为纪录片、科技发布会与个人频道构建高辨识度动态视觉识别系统。',
      highlights: [
        '克制而富有呼吸感的贝塞尔缓动曲线标准库',
        '适配横屏 16:9 与竖屏 9:16 的响应式动态字排版',
        '支持一键换色与参数化字幕节奏控制',
      ],
      tools: ['After Effects', 'Figma', 'Kinetic Type'],
      visualPreset: 'velvet-frame',
    },
  ] as ProjectItem[],
  timeline: [
    {
      period: '2026 — NOW',
      title: '创立 StoplessLab Studio',
      org: 'Independent Creative Lab',
      summary: '专注视觉导演、AIGC 影视工作流与 3D 交互式网页体验，持续输出高完成度的跨媒介作品。',
    },
    {
      period: '2024 — 2025',
      title: '商业视频制作 & 工业视觉可视化',
      org: 'Visual Production',
      summary: '主导多款智能硬件与科技产品的三维产品片、宣传短片与动效包装，打磨工业级光影质感。',
    },
    {
      period: '2022 — 2024',
      title: '动态影像 & 交互实验探索',
      org: 'Motion & Creative Coding',
      summary: '从剪辑后期延伸至三维渲染与前端交互编程，构建「设计 × 影像 × 代码」的复合能力栈。',
    },
  ] as TimelineItem[],
};
