import { lazy } from 'react';
import type { ToolCategory, ToolDefinition } from './types';

export const TOOL_CATEGORIES: Array<{ id: 'all' | ToolCategory; label: string; labelEn: string }> = [
  { id: 'all', label: '全部工具', labelEn: 'All Tools' },
  { id: 'industrial', label: '工控硬件', labelEn: 'Industrial' },
  { id: 'dev', label: '开发效率', labelEn: 'Dev' },
  { id: 'design', label: '图像配色', labelEn: 'Media & UI' },
  { id: 'focus', label: '专注心流', labelEn: 'Focus' },
];

/**
 * 无限工具箱插件注册表
 * ----------------------------------------------------
 * 后续新增工具只需：
 * 1. 在 src/tools/panels/ 下创建独立组件（default export）
 * 2. 在此数组追加一项，首页入口 / 工作台侧边栏 / ⌘K 搜索 / #tool/<id> 书签直达全部自动生效
 */
export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    id: 'vault',
    category: 'focus',
    icon: 'book',
    badge: 'Local .md · E2EE COS',
    name: '本地项目笔记本 & 汇总台',
    nameEn: 'Local Project Vault & Rollup',
    shortDesc: '直连硬盘真实项目目录 + 日/周报多维汇总 + 跨项目待办回写 + 腾讯云 COS 端到端加密同步',
    shortDescEn: 'Local disk .md project folders, period/task rollups & AES-256-GCM Tencent COS sync',
    keywords: ['vault', 'note', 'notebook', 'project', 'summary', 'cos', 'sync', '笔记本', '项目', '汇总', '周报', '同步'],
    component: lazy(() => import('./panels/ProjectVaultTool')),
  },
  {
    id: 'sketch',
    category: 'design',
    icon: 'pen',
    badge: 'Whiteboard · → Vault',
    name: '深空架构手绘草图板',
    nameEn: 'Architecture Sketchboard',
    shortDesc: '极简黑曜石矢量白板（框图/菱形/箭头/自由笔迹/标注），支持高清导出或一键插图写入项目笔记',
    shortDescEn: 'Obsidian vector diagramming board with HD PNG export & 1-click insert into Project Vault notes',
    keywords: ['sketch', 'whiteboard', 'draw', 'diagram', 'architecture', 'flow', '白板', '画板', '草图', '架构图', '流程图'],
    component: lazy(() => import('./panels/SketchboardTool')),
  },
  {
    id: 'modbus',
    category: 'industrial',
    icon: 'cpu',
    badge: 'CRC16 · ByteOrder',
    name: '工控报文 & 字节序计算器',
    nameEn: 'Modbus CRC & Byte Order',
    shortDesc: '秒算 Modbus RTU CRC-16 / 拼帧、HEX 进制互转与 IEEE-754 大小端解析',
    shortDescEn: 'Instant Modbus RTU CRC-16 framing, HEX/DEC/BIN & IEEE-754 Endian decoder',
    keywords: ['modbus', 'crc', 'crc16', 'hex', 'float', 'endian', '工控', '字节序', '校验'],
    component: lazy(() => import('./panels/ModbusByteTool')),
  },
  {
    id: 'json',
    category: 'dev',
    icon: 'braces',
    badge: 'JSON → C# / TS',
    name: 'JSON 格式化 & 代码生成',
    nameEn: 'JSON Format & Codegen',
    shortDesc: '实时校验美化/压缩/转义，并一键生成 .NET C# Record 或 TypeScript 接口',
    shortDescEn: 'Validate, format, minify JSON and generate C# records or TypeScript interfaces',
    keywords: ['json', 'format', 'csharp', 'c#', 'typescript', 'interface', '格式化'],
    component: lazy(() => import('./panels/JsonCodegenTool')),
  },
  {
    id: 'image',
    category: 'design',
    icon: 'image',
    badge: 'Local WebP / PNG',
    name: '本地隐私图片压缩转换',
    nameEn: 'Local Image Compressor',
    shortDesc: '100% 浏览器本地 Canvas 压缩与缩放，零上传秒转 WebP / JPEG / PNG',
    shortDescEn: '100% client-side image compression & WebP/JPEG/PNG conversion—zero upload',
    keywords: ['image', 'webp', 'png', 'compress', '图片', '压缩', '格式转换'],
    component: lazy(() => import('./panels/ImageCompressTool')),
  },
  {
    id: 'color',
    category: 'design',
    icon: 'palette',
    badge: 'WPF XAML · WCAG',
    name: 'WPF / CSS 配色与对比度',
    nameEn: 'WPF / CSS Color Studio',
    shortDesc: 'HEX / RGB / HSL / WPF #AARRGGBB 与 SolidColorBrush 互转 + 对比度检测',
    shortDescEn: 'Convert HEX, RGB, HSL, WPF #AARRGGBB XAML brushes with live WCAG contrast',
    keywords: ['color', 'hex', 'rgb', 'wpf', 'xaml', 'brush', 'wcag', '颜色', '配色'],
    component: lazy(() => import('./panels/ColorXamlTool')),
  },
  {
    id: 'timestamp',
    category: 'dev',
    icon: 'clock',
    badge: 'Epoch · UUID · Key',
    name: '时间戳 & UUID / 密钥生成',
    nameEn: 'Timestamp, UUID & Keys',
    shortDesc: 'Unix 秒/毫秒时间戳双向互转 + WebCrypto 真随机 UUID v4 / 强密码批量生成',
    shortDescEn: 'Unix epoch converter plus WebCrypto UUID v4, secret tokens & strong passwords',
    keywords: ['timestamp', 'epoch', 'unix', 'uuid', 'password', 'token', '时间戳', '密码'],
    component: lazy(() => import('./panels/TimestampUuidTool')),
  },
  {
    id: 'focus',
    category: 'focus',
    icon: 'timer',
    badge: 'Pomodoro · Todo',
    name: '深空番茄钟 & 每日待办',
    nameEn: 'Focus Timer & Daily Todo',
    shortDesc: '极简心流倒计时 + WebAudio 零带宽白噪音（雨声/深空）+ 本地持久化待办',
    shortDescEn: 'Minimal Pomodoro timer, procedural WebAudio ambient noise & local daily tasks',
    keywords: ['pomodoro', 'timer', 'todo', 'focus', 'noise', '番茄钟', '待办', '白噪音'],
    component: lazy(() => import('./panels/FocusFlowTool')),
  },
];
