/**
 * 首页 3D 光学雕塑「实时 ASCII 着色器模式」后处理 Pass。
 *
 * 挂在 OutputPass 之后：输入 tDiffuse 已完成 ACES 色调映射与 sRGB 编码，本 Pass 在 gamma 空间
 * 计算亮度并直接上屏，不再做色彩空间转换。enabled = false 时 EffectComposer 跳过本 Pass，
 * OutputPass 重新成为最后一个启用的 Pass 直接上屏，原光学模式零开销。
 *
 * 每个字符格：4 点平均取色 → 3×3 邻格 Sobel 求梯度 → 强边缘选方向字符 | - / \，
 * 其余按亮度映射 32 阶密度字符；字形用 textureGrad 传入连续格坐标导数，避免格边界 UV 跳变
 * 采到错误 mipmap 层而出现接缝黑线。
 */
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createThreeAsciiAtlasTexture } from '../../utils/asciiAtlas';
import type { HeroAsciiPalette } from '../../utils/heroTuning';

const PALETTE_INDEX: Record<HeroAsciiPalette, number> = {
  original: 0,
  cyber: 1,
  amber: 2,
  matrix: 3,
  mono: 4,
};

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D uAtlas;
  uniform vec2 uResolution;
  uniform float uCellPx;
  uniform float uDpr;
  uniform int uPaletteMode;
  uniform float uEdgeBoost;
  uniform float uSurfaceMix;
  uniform float uAudioPulse;
  varying vec2 vUv;

  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  float cellLuma(vec2 cellIdx, vec2 off) {
    vec2 uv = (cellIdx + off + 0.5) * uCellPx / uResolution;
    return luma(texture2D(tDiffuse, clamp(uv, vec2(0.0), vec2(1.0))).rgb);
  }

  vec3 tintFor(vec3 c, float l) {
    float level = 0.42 + 0.78 * sqrt(clamp(l, 0.0, 1.0));
    if (uPaletteMode == 1) {
      // 极光：靛青 #38bdf8 → 星紫 #a78bfa
      return mix(vec3(0.220, 0.741, 0.973), vec3(0.655, 0.545, 0.980), smoothstep(0.15, 0.85, l)) * level;
    }
    if (uPaletteMode == 2) return vec3(0.984, 0.749, 0.141) * level; // 琥珀 #fbbf24
    if (uPaletteMode == 3) return vec3(0.204, 0.827, 0.600) * level; // 矩阵 #34d399
    if (uPaletteMode == 4) return vec3(0.86, 0.90, 0.96) * level;    // 冷白灰
    // 原色：保留色相，提升明度保证字形可辨
    float m = max(max(c.r, c.g), c.b);
    vec3 hue = m > 1e-3 ? c / m : vec3(0.0);
    return mix(vec3(level), hue * level, 0.85);
  }

  void main() {
    vec2 fragPx = vUv * uResolution;
    vec2 contCell = fragPx / uCellPx;
    vec2 cellIdx = floor(contCell);
    vec2 cellUv = fract(contCell);
    vec2 cellSize = uCellPx / uResolution;
    vec2 base = cellIdx * cellSize;

    // 格内 4 点平均，降低细节闪烁
    vec3 centerCol = (
      texture2D(tDiffuse, base + cellSize * vec2(0.25, 0.25)).rgb +
      texture2D(tDiffuse, base + cellSize * vec2(0.75, 0.25)).rgb +
      texture2D(tDiffuse, base + cellSize * vec2(0.25, 0.75)).rgb +
      texture2D(tDiffuse, base + cellSize * vec2(0.75, 0.75)).rgb
    ) * 0.25;
    float l = luma(centerCol);

    // 3×3 邻格 Sobel（按 4 归一化：阶跃高度 h 的边缘幅值约为 h）
    float tl = cellLuma(cellIdx, vec2(-1.0,  1.0));
    float t  = cellLuma(cellIdx, vec2( 0.0,  1.0));
    float tr = cellLuma(cellIdx, vec2( 1.0,  1.0));
    float ml = cellLuma(cellIdx, vec2(-1.0,  0.0));
    float mr = cellLuma(cellIdx, vec2( 1.0,  0.0));
    float bl = cellLuma(cellIdx, vec2(-1.0, -1.0));
    float b  = cellLuma(cellIdx, vec2( 0.0, -1.0));
    float br = cellLuma(cellIdx, vec2( 1.0, -1.0));
    float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
    float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
    float mag = length(vec2(gx, gy)) * 0.25;

    float slot;
    if (l < 0.045 && mag < 0.08) {
      slot = 0.0; // 深空背景保持干净
    } else if (uEdgeBoost > 0.5 && mag > 0.18 && l < 0.85) {
      // 边缘走向与梯度垂直；角度折叠到 [0, π)（vUv 为 Y 向上）
      float a = mod(atan(gy, gx), 3.14159265);
      float s = a / 0.39269908; // 以 π/8 为单位，0..8
      // [0,1)∪[7,8) 梯度水平 → '|'；[1,3) 梯度右上 → '\'；[3,5) 梯度竖直 → '-'；[5,7) 梯度左上 → '/'
      float e;
      if (s < 1.0 || s >= 7.0) e = 0.0;
      else if (s < 3.0) e = 3.0;
      else if (s < 5.0) e = 1.0;
      else e = 2.0;
      slot = 32.0 + e;
    } else {
      float lum = clamp(l * 1.15 + uAudioPulse * 0.08, 0.0, 1.0);
      slot = min(31.0, floor(lum * 32.0));
    }

    // 图集 flipY = false：第 0 行在 v = 0，格内 Y 需翻转；导数同步取反
    vec2 tile = vec2(mod(slot, 8.0), floor(slot / 8.0));
    vec2 glyphUv = (tile + vec2(cellUv.x, 1.0 - cellUv.y)) / 8.0;
    vec2 gradSrc = vec2(contCell.x, -contCell.y) / 8.0;
    float ink = textureGrad(uAtlas, glyphUv, dFdx(gradSrc), dFdy(gradSrc)).a;
    // 小字符格时 mipmap 会把字形 Alpha 平均得很淡：按格尺寸逐步提升墨量对比（≥ 10px 不变）
    float smallCell = clamp((10.0 - uCellPx / uDpr) / 5.0, 0.0, 1.0);
    ink = mix(ink, smoothstep(0.02, 0.42, ink), smallCell);

    vec3 tinted = tintFor(centerCol, l);
    vec3 rawPixel = texture2D(tDiffuse, vUv).rgb;
    // 小字符格墨量天然偏低：给留底设置下限，保持整体亮度与轮廓可读
    float surface = mix(uSurfaceMix, max(uSurfaceMix, 0.6), smallCell);
    vec3 underglow = mix(tinted * l, rawPixel, 0.35) * surface;

    // 终端质感：大字符格之间留极轻微暗隙
    if (uCellPx >= 7.0 * uDpr) {
      float edgeDist = min(min(cellUv.x, 1.0 - cellUv.x), min(cellUv.y, 1.0 - cellUv.y)) * uCellPx;
      underglow *= mix(0.78, 1.0, clamp(edgeDist / uDpr, 0.0, 1.0));
    }

    vec3 glyphColor = tinted * (0.35 + 0.85 * ink) * (1.0 + uAudioPulse * 0.25);
    vec3 outCol = mix(underglow, glyphColor, ink);
    gl_FragColor = vec4(outCol, 1.0);
  }
`;

export interface AsciiPassParams {
  cellSize: number;
  dpr: number;
  palette: HeroAsciiPalette;
  edgeBoost: boolean;
  surfaceMix: number;
  audioPulse: number;
}

/** 自定义 ShaderPass：EffectComposer.setSize / setPixelRatio 时自动同步 uResolution */
export class AsciiPostPass extends ShaderPass {
  private atlasTexture: THREE.CanvasTexture;

  constructor() {
    const { texture } = createThreeAsciiAtlasTexture(THREE, 'classic');
    const material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uAtlas: { value: texture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uCellPx: { value: 8 },
        uDpr: { value: 1 },
        uPaletteMode: { value: 0 },
        uEdgeBoost: { value: 1 },
        uSurfaceMix: { value: 0.3 },
        uAudioPulse: { value: 0 },
      },
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    super(material);
    this.atlasTexture = texture;
    this.enabled = false;
  }

  /** EffectComposer 传入的是乘过 pixelRatio 的有效像素尺寸 */
  override setSize(width: number, height: number): void {
    (this.uniforms.uResolution.value as THREE.Vector2).set(Math.max(1, width), Math.max(1, height));
  }

  /** 每帧热更新（零重建）；dpr 随动态降分辨率变化，uCellPx 每帧重算 */
  update(p: AsciiPassParams): void {
    const u = this.uniforms;
    u.uCellPx.value = p.cellSize * p.dpr;
    u.uDpr.value = p.dpr;
    u.uPaletteMode.value = PALETTE_INDEX[p.palette] ?? 0;
    u.uEdgeBoost.value = p.edgeBoost ? 1 : 0;
    u.uSurfaceMix.value = p.surfaceMix;
    u.uAudioPulse.value = p.audioPulse;
  }

  override dispose(): void {
    super.dispose();
    this.atlasTexture.dispose();
  }
}
