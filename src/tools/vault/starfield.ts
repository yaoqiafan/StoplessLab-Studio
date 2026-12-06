/**
 * 星图光学素材：黑体色温与发射星云纹理（离屏生成并缓存）。
 */

export type Rgb = [number, number, number];

/** 确定性伪随机 [0,1) */
export function seeded(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** 字符串 → 稳定整数种子 */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100000;
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** 分形布朗运动噪声，输出约 [0,1] */
export function fbm(x: number, y: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x, y, seed + o * 101) * amp;
    norm += amp;
    x *= 2.03;
    y *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const clamp255 = (v: number) => Math.max(0, Math.min(255, v));

/** 黑体辐射色温 → 人眼感知 RGB（Tanner Helland 近似 + 向白色收敛，避免卡通饱和度） */
export function kelvinToRgb(kelvin: number): Rgb {
  const t = Math.max(1000, Math.min(40000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const mix = 0.28; // 真实星光在暗背景上偏白，仅保留色调
  return [
    Math.round(clamp255(r) * (1 - mix) + 255 * mix),
    Math.round(clamp255(g) * (1 - mix) + 255 * mix),
    Math.round(clamp255(b) * (1 - mix) + 255 * mix),
  ];
}

export function spectralClass(kelvin: number): string {
  if (kelvin >= 30000) return 'O';
  if (kelvin >= 10000) return 'B';
  if (kelvin >= 7500) return 'A';
  if (kelvin >= 6000) return 'F';
  if (kelvin >= 5200) return 'G';
  if (kelvin >= 3700) return 'K';
  return 'M';
}

const nebulaCache = new Map<string, HTMLCanvasElement>();

/** 项目星系的发射星云纹理：不规则云絮 + 暗尘丝，按项目色调着色 */
export function getNebulaTexture(rgb: Rgb, seed: number): HTMLCanvasElement {
  const key = `${rgb.join(',')}|${seed}`;
  const hit = nebulaCache.get(key);
  if (hit) return hit;
  const S = 192;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  const d = img.data;
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const x = (i / S) * 2 - 1;
      const y = (j / S) * 2 - 1;
      const warpX = (fbm(x * 1.6, y * 1.6, seed + 3, 3) - 0.5) * 0.7;
      const warpY = (fbm(x * 1.6 + 9, y * 1.6, seed + 5, 3) - 0.5) * 0.7;
      const rr = Math.hypot(x + warpX * 0.5, y + warpY * 0.5);
      const fall = Math.pow(Math.max(0, 1 - rr), 1.6);
      if (fall <= 0) continue;
      const n = fbm(x * 2.4 + warpX, y * 2.4 + warpY, seed, 5);
      let density = fall * smoothstep(0.32, 0.78, n * 0.8 + fall * 0.35);
      const filament = fbm(x * 6, y * 6, seed + 41, 4);
      density *= 1 - 0.65 * smoothstep(0.55, 0.72, filament);
      const hot = Math.min(1, density * 1.6);
      const idx = (j * S + i) * 4;
      d[idx] = clamp255(rgb[0] * 0.85 + 60 * hot);
      d[idx + 1] = clamp255(rgb[1] * 0.85 + 50 * hot);
      d[idx + 2] = clamp255(rgb[2] * 0.85 + 50 * hot);
      d[idx + 3] = clamp255(density * 150);
    }
  }
  g.putImageData(img, 0, 0);
  nebulaCache.set(key, c);
  return c;
}
