/**
 * 共享 GPU 字符图集：8×8 = 64 槽，512×512 离屏 Canvas，白色字形绘制在透明底上（着色器读 Alpha）。
 *
 * 槽位布局：
 *   0..31  灰度密度阶梯（实测墨量升序，槽位 0 恒为空格）
 *   32..35 方向边缘字符 | - / \
 *   36..45 水流 / 波纹标点
 *   46..63 扩展装饰符号
 *
 * 无副作用、不依赖 Three.js 运行时（Three 命名空间由调用方传入），可被任何懒加载模块复用。
 */
import type * as ThreeNS from 'three';

export type AsciiCharsetPreset = 'classic' | 'fine' | 'blocks' | 'matrix';

export interface AsciiAtlasData {
  canvas: HTMLCanvasElement;
  gridCols: 8;
  gridRows: 8;
  rampStart: 0;
  rampLength: 32;
  /** 0:'|', 1:'-', 2:'/', 3:'\' */
  edgeStart: 32;
  /** 10 个水流标点 */
  streamStart: 36;
  extraStart: 46;
  /** 64 个槽位对应的字符（按槽位顺序） */
  glyphs: string;
  /** 阶梯 32 个槽位的归一化墨量（0 = 空格，最大值 = 1），单调不减 */
  rampInk: Float32Array;
}

const GRID = 8;
const TILE = 64;
const SIZE = GRID * TILE;
const RAMP_LEN = 32;

const EDGE_GLYPHS = ['|', '-', '/', '\\'];
const STREAM_GLYPHS = ['.', ',', ':', "'", '~', '-', '_', '=', '(', ')'];
const EXTRA_GLYPHS = ['·', '+', '*', 'x', 'o', '░', '▒', '▓', '█', '°', '^', '"', '<', '>', '[', ']', '{', '}'];

/** 阶梯候选字符（≥ 32 个）。最终顺序由实测墨量决定，这里的顺序无关紧要。 */
const RAMP_CANDIDATES: Record<AsciiCharsetPreset, string> = {
  classic: " .'`,:;-~_!i|l1rtjf+=*?vcxzJLuno7TCYsy2aeF3ZV5XS4hk%GUPEbdpqKO0A9H6&8$#MRDNBQW@",
  fine: " .`',:;~-_^\"!iIl|1()[]{}tfjr/+<>=*?vcxzunoJLCYTsaeyhkbdpqgmwZXUVOQ0#%&8BMW@$",
  blocks: ' ·.:-=+*%#░▒▓█' + "'`,;~_!i|lt1j?vcxzunoaeCJLYSZX0OQ8BMW@",
  matrix: " .:-=+*'`,;~_!|ilt1jrfvcxzunoJLCYT7sa2e5Z3XS0O9Q6&8%#$BMW@",
};

const FONT_STACK = '"JetBrains Mono", "Cascadia Mono", Consolas, ui-monospace, Menlo, monospace';

const cache = new Map<AsciiCharsetPreset, AsciiAtlasData>();

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** 在 TILE×TILE 格内居中绘制白色粗体字符，横向拉伸使等宽字形尽量撑满方形格。 */
function drawGlyph(ctx: CanvasRenderingContext2D, ch: string, ox: number, oy: number, scaleX: number) {
  if (ch === ' ') return;
  ctx.save();
  ctx.translate(ox + TILE / 2, oy + TILE / 2);
  ctx.scale(scaleX, 1);
  ctx.fillText(ch, 0, 2);
  ctx.restore();
}

function setupCtx(ctx: CanvasRenderingContext2D) {
  ctx.font = `bold 50px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
}

/** 横向拉伸系数：让 'M' 的字宽约占 0.8 格，四周留出 mipmap 防渗边距。 */
function measureScaleX(ctx: CanvasRenderingContext2D): number {
  const w = ctx.measureText('M').width || TILE * 0.6;
  return Math.min(1.6, Math.max(1, (TILE * 0.8) / w));
}

/** 实测每个候选字符的墨量（Alpha 覆盖总和） */
function measureInk(chars: string[], scaleX: number): number[] {
  const probe = makeCanvas(TILE, TILE);
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) return chars.map((_, i) => i);
  setupCtx(ctx);
  return chars.map((ch) => {
    ctx.clearRect(0, 0, TILE, TILE);
    drawGlyph(ctx, ch, 0, 0, scaleX);
    const data = ctx.getImageData(0, 0, TILE, TILE).data;
    let sum = 0;
    for (let i = 3; i < data.length; i += 4) sum += data[i];
    return sum;
  });
}

/**
 * 从候选字符中选出 32 阶单调阶梯：按墨量排序、去掉墨量几乎相同的重复项，
 * 再按目标墨量均匀取样（保证首阶是空格、末阶是最浓字符）。
 */
function buildRamp(preset: AsciiCharsetPreset, scaleX: number): { chars: string[]; ink: Float32Array } {
  const candidates = Array.from(new Set(Array.from(RAMP_CANDIDATES[preset]))).filter((c) => c !== ' ');
  const inks = measureInk(candidates, scaleX);
  const sorted = candidates
    .map((ch, i) => ({ ch, ink: inks[i] }))
    .filter((e) => e.ink > 0)
    .sort((a, b) => a.ink - b.ink);

  const maxInk = sorted.length ? sorted[sorted.length - 1].ink : 1;
  // 去重：与上一个保留字符墨量差 < 0.4% 视为同级
  const unique: Array<{ ch: string; ink: number }> = [];
  for (const e of sorted) {
    const prev = unique[unique.length - 1];
    if (!prev || (e.ink - prev.ink) / maxInk > 0.004) unique.push(e);
  }

  const chars: string[] = [' '];
  const ink = new Float32Array(RAMP_LEN);
  const slots = RAMP_LEN - 1;
  if (unique.length <= slots) {
    // 候选不足时按顺序填满，末尾重复最浓字符
    for (let i = 0; i < slots; i++) {
      const e = unique[Math.min(i, unique.length - 1)] ?? { ch: '#', ink: maxInk };
      chars.push(e.ch);
      ink[i + 1] = e.ink / maxInk;
    }
    return { chars, ink };
  }

  // 按目标墨量均匀取样：第 k 阶目标 = minInk + (maxInk - minInk) * k / (slots - 1)，单调选取最近的未用候选
  const minInk = unique[0].ink;
  let cursor = 0;
  for (let k = 0; k < slots; k++) {
    const target = minInk + ((maxInk - minInk) * k) / (slots - 1);
    const remaining = slots - k;
    const limit = unique.length - remaining; // 给后续阶留够候选
    let best = cursor;
    for (let j = cursor; j <= limit; j++) {
      if (Math.abs(unique[j].ink - target) < Math.abs(unique[best].ink - target)) best = j;
      if (unique[j].ink > target) break;
    }
    chars.push(unique[best].ch);
    ink[k + 1] = unique[best].ink / maxInk;
    cursor = best + 1;
  }
  return { chars, ink };
}

/** 生成 512×512 字符图集离屏 Canvas（按预设缓存复用） */
export function buildAsciiAtlasCanvas(preset: AsciiCharsetPreset = 'classic'): AsciiAtlasData {
  const cached = cache.get(preset);
  if (cached) return cached;

  const canvas = makeCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('asciiAtlas: 2D canvas unavailable');
  setupCtx(ctx);
  const scaleX = measureScaleX(ctx);

  const ramp = buildRamp(preset, scaleX);
  const slots: string[] = [...ramp.chars, ...EDGE_GLYPHS, ...STREAM_GLYPHS, ...EXTRA_GLYPHS];
  while (slots.length < GRID * GRID) slots.push(' ');
  slots.length = GRID * GRID;

  ctx.clearRect(0, 0, SIZE, SIZE);
  slots.forEach((ch, i) => {
    drawGlyph(ctx, ch, (i % GRID) * TILE, Math.floor(i / GRID) * TILE, scaleX);
  });

  const data: AsciiAtlasData = {
    canvas,
    gridCols: 8,
    gridRows: 8,
    rampStart: 0,
    rampLength: 32,
    edgeStart: 32,
    streamStart: 36,
    extraStart: 46,
    glyphs: slots.join(''),
    rampInk: ramp.ink,
  };
  cache.set(preset, data);
  return data;
}

/**
 * 为 Three.js 创建带 Mipmap 的 CanvasTexture（调用方负责 dispose）。
 * flipY = false：图集第 0 行位于 v = 0，着色器中需自行翻转格内 Y（见 asciiPostPass）。
 */
export function createThreeAsciiAtlasTexture(
  THREE: typeof ThreeNS,
  preset: AsciiCharsetPreset = 'classic',
): { texture: ThreeNS.CanvasTexture; meta: AsciiAtlasData } {
  const meta = buildAsciiAtlasCanvas(preset);
  const texture = new THREE.CanvasTexture(meta.canvas);
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return { texture, meta };
}
