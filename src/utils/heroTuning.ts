/**
 * 首页 3D 光学调参的类型与默认值（单一来源）。
 * 刻意不依赖 Three.js / React：userPrefs.ts 会被阅读器等入口静态引入，
 * 放在这里可避免把 3D 模块牵连进 reader 预缓存。
 */

export type HeroAsciiPalette = 'original' | 'cyber' | 'amber' | 'matrix' | 'mono';

export const HERO_ASCII_PALETTES: readonly HeroAsciiPalette[] = [
  'original',
  'cyber',
  'amber',
  'matrix',
  'mono',
];

export interface HeroOpticalTuning {
  bloomBoost: number;
  exposure: number;
  orbitSpeed: number;
  /** 实时 3D ASCII 着色器模式开关 */
  asciiMode: boolean;
  /** 字符格逻辑像素 5..16 */
  asciiCellSize: number;
  asciiPalette: HeroAsciiPalette;
  /** 方向边缘字符 | - / \ */
  asciiEdgeBoost: boolean;
  /** 轮廓底色留底比例 0..0.6 */
  asciiSurfaceMix: number;
}

export const HERO_ASCII_CELL_RANGE = { min: 5, max: 16 } as const;
export const HERO_ASCII_SURFACE_RANGE = { min: 0, max: 0.6 } as const;

export const DEFAULT_HERO_TUNING: HeroOpticalTuning = {
  bloomBoost: 0,
  exposure: 1.1,
  orbitSpeed: 1,
  asciiMode: false,
  asciiCellSize: 8,
  asciiPalette: 'original',
  asciiEdgeBoost: true,
  asciiSurfaceMix: 0.3,
};

export function isHeroAsciiPalette(v: unknown): v is HeroAsciiPalette {
  return typeof v === 'string' && (HERO_ASCII_PALETTES as readonly string[]).includes(v);
}
