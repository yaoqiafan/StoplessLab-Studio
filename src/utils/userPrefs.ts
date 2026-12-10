import { HERO_MODELS, type HeroModelId } from '../data/heroModels';
import {
  DEFAULT_HERO_TUNING,
  HERO_ASCII_CELL_RANGE,
  HERO_ASCII_SURFACE_RANGE,
  isHeroAsciiPalette,
  type HeroOpticalTuning,
} from './heroTuning';

// 单一来源在 heroTuning.ts（不依赖 Three.js），此处仅转出以兼容既有引用
export { DEFAULT_HERO_TUNING };

export interface VaultGraphPrefs {
  showConstellations: boolean;
  showTagLinks: boolean;
  showGhosts: boolean;
}

export interface UserPrefs {
  heroModel: HeroModelId;
  autoRotate: boolean;
  heroTuning: HeroOpticalTuning;
  toolkitExpanded: boolean;
  sidebarCollapsed: boolean;
  vaultGraph: VaultGraphPrefs;
  focusPresetMinutes: number;
  focusVolume: number;
  locale: 'zh' | 'en';
  sfxEnabled: boolean;
}

export const PREFS_STORAGE_KEY = 'stopless_user_prefs_v1';
export const PREFS_COOKIE_NAME = 'stopless_prefs_v1';
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60; // 1 年

export const DEFAULT_USER_PREFS: UserPrefs = {
  heroModel: 'mobius',
  autoRotate: true,
  heroTuning: { ...DEFAULT_HERO_TUNING },
  toolkitExpanded: true,
  sidebarCollapsed: false,
  vaultGraph: {
    showConstellations: true,
    showTagLinks: true,
    showGhosts: true,
  },
  focusPresetMinutes: 25,
  focusVolume: 32,
  locale: 'zh',
  sfxEnabled: false,
};

const VALID_MODELS = new Set<string>(HERO_MODELS.map((m) => m.id));
const VALID_FOCUS_MINUTES = new Set([5, 15, 25, 50]);

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function writeCookie(name: string, value: string, maxAge = COOKIE_MAX_AGE_SECONDS): void {
  if (typeof document === 'undefined') return;
  try {
    const secure =
      typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax${secure}`;
  } catch {
    // ignore cookie errors in restricted contexts
  }
}

function sanitizePrefs(raw: unknown): Partial<UserPrefs> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<UserPrefs> = {};

  if (typeof obj.heroModel === 'string' && VALID_MODELS.has(obj.heroModel)) {
    out.heroModel = obj.heroModel as HeroModelId;
  }
  if (typeof obj.autoRotate === 'boolean') {
    out.autoRotate = obj.autoRotate;
  }
  if (obj.heroTuning && typeof obj.heroTuning === 'object') {
    const t = obj.heroTuning as Record<string, unknown>;
    out.heroTuning = {
      bloomBoost:
        typeof t.bloomBoost === 'number'
          ? Number(clamp(t.bloomBoost, -0.35, 0.75).toFixed(2))
          : DEFAULT_HERO_TUNING.bloomBoost,
      exposure:
        typeof t.exposure === 'number'
          ? Number(clamp(t.exposure, 0.75, 1.6).toFixed(2))
          : DEFAULT_HERO_TUNING.exposure,
      orbitSpeed:
        typeof t.orbitSpeed === 'number'
          ? Number(clamp(t.orbitSpeed, 0.2, 3.0).toFixed(1))
          : DEFAULT_HERO_TUNING.orbitSpeed,
      asciiMode: typeof t.asciiMode === 'boolean' ? t.asciiMode : DEFAULT_HERO_TUNING.asciiMode,
      asciiCellSize:
        typeof t.asciiCellSize === 'number'
          ? Math.round(clamp(t.asciiCellSize, HERO_ASCII_CELL_RANGE.min, HERO_ASCII_CELL_RANGE.max))
          : DEFAULT_HERO_TUNING.asciiCellSize,
      asciiPalette: isHeroAsciiPalette(t.asciiPalette) ? t.asciiPalette : DEFAULT_HERO_TUNING.asciiPalette,
      asciiEdgeBoost:
        typeof t.asciiEdgeBoost === 'boolean' ? t.asciiEdgeBoost : DEFAULT_HERO_TUNING.asciiEdgeBoost,
      asciiSurfaceMix:
        typeof t.asciiSurfaceMix === 'number'
          ? Number(clamp(t.asciiSurfaceMix, HERO_ASCII_SURFACE_RANGE.min, HERO_ASCII_SURFACE_RANGE.max).toFixed(2))
          : DEFAULT_HERO_TUNING.asciiSurfaceMix,
    };
  }
  if (typeof obj.toolkitExpanded === 'boolean') {
    out.toolkitExpanded = obj.toolkitExpanded;
  }
  if (typeof obj.sidebarCollapsed === 'boolean') {
    out.sidebarCollapsed = obj.sidebarCollapsed;
  }
  if (obj.vaultGraph && typeof obj.vaultGraph === 'object') {
    const g = obj.vaultGraph as Record<string, unknown>;
    out.vaultGraph = {
      showConstellations:
        typeof g.showConstellations === 'boolean'
          ? g.showConstellations
          : DEFAULT_USER_PREFS.vaultGraph.showConstellations,
      showTagLinks:
        typeof g.showTagLinks === 'boolean'
          ? g.showTagLinks
          : DEFAULT_USER_PREFS.vaultGraph.showTagLinks,
      showGhosts:
        typeof g.showGhosts === 'boolean'
          ? g.showGhosts
          : DEFAULT_USER_PREFS.vaultGraph.showGhosts,
    };
  }
  if (typeof obj.focusPresetMinutes === 'number' && VALID_FOCUS_MINUTES.has(obj.focusPresetMinutes)) {
    out.focusPresetMinutes = obj.focusPresetMinutes;
  }
  if (typeof obj.focusVolume === 'number') {
    out.focusVolume = Math.round(clamp(obj.focusVolume, 0, 100));
  }
  if (obj.locale === 'zh' || obj.locale === 'en') {
    out.locale = obj.locale;
  }
  if (typeof obj.sfxEnabled === 'boolean') {
    out.sfxEnabled = obj.sfxEnabled;
  }

  return out;
}

let cachedPrefs: UserPrefs | null = null;

/**
 * 读取统一网页偏好（优先 localStorage，其次 Cookie，平滑兼容旧版零散键名）
 */
export function loadUserPrefs(): UserPrefs {
  if (cachedPrefs) return cachedPrefs;
  if (typeof window === 'undefined') return DEFAULT_USER_PREFS;

  let parsed: Partial<UserPrefs> = {};
  let rawJson: string | null = null;

  try {
    rawJson = window.localStorage.getItem(PREFS_STORAGE_KEY);
  } catch {
    rawJson = null;
  }
  if (!rawJson) {
    rawJson = readCookie(PREFS_COOKIE_NAME);
  }
  if (rawJson) {
    try {
      parsed = sanitizePrefs(JSON.parse(rawJson));
    } catch {
      parsed = {};
    }
  }

  // 平滑迁移旧版独立 localStorage 键
  try {
    if (parsed.locale === undefined) {
      const legacyLocale = window.localStorage.getItem('stoplesslab_locale_v1');
      if (legacyLocale === 'zh' || legacyLocale === 'en') parsed.locale = legacyLocale;
    }
    if (parsed.sfxEnabled === undefined) {
      const legacySfx = window.localStorage.getItem('stopless_sfx_enabled_v1');
      if (legacySfx === '1' || legacySfx === '0') parsed.sfxEnabled = legacySfx === '1';
    }
    if (parsed.sidebarCollapsed === undefined) {
      const legacySidebar = window.localStorage.getItem('stopless_toolkit_sidebar_collapsed_v1');
      if (legacySidebar === '1' || legacySidebar === '0') {
        parsed.sidebarCollapsed = legacySidebar === '1';
      }
    }
  } catch {
    // ignore
  }

  cachedPrefs = {
    ...DEFAULT_USER_PREFS,
    ...parsed,
    heroTuning: {
      ...DEFAULT_HERO_TUNING,
      ...(parsed.heroTuning ?? {}),
    },
    vaultGraph: {
      ...DEFAULT_USER_PREFS.vaultGraph,
      ...(parsed.vaultGraph ?? {}),
    },
  };
  return cachedPrefs;
}

/**
 * 局部更新并同时写入 localStorage 与轻量 SameSite=Lax Cookie
 */
export function saveUserPrefs(patch: Partial<UserPrefs>): UserPrefs {
  const current = loadUserPrefs();
  const cleanPatch = sanitizePrefs(patch);
  const next: UserPrefs = {
    ...current,
    ...cleanPatch,
    heroTuning: cleanPatch.heroTuning
      ? { ...current.heroTuning, ...cleanPatch.heroTuning }
      : current.heroTuning,
    vaultGraph: cleanPatch.vaultGraph
      ? { ...current.vaultGraph, ...cleanPatch.vaultGraph }
      : current.vaultGraph,
  };
  cachedPrefs = next;

  const serialized = JSON.stringify(next);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, serialized);
    } catch {
      // ignore quota errors
    }
  }
  writeCookie(PREFS_COOKIE_NAME, serialized);
  return next;
}
