import * as THREE from 'three';

/**
 * 场景内可折射背景层的共享 uniform。
 * 背景纹理、平面位置与尺寸会随 resize / 鼠标视差更新，所有自定义折射 Shader 共用同一份引用。
 */
export interface BackdropUniforms {
  uBackdrop: { value: THREE.Texture };
  uBackdropZ: { value: number };
  uBackdropCenter: { value: THREE.Vector2 };
  uBackdropSize: { value: THREE.Vector2 };
  uExposure: { value: number };
}

export interface RigBuildContext {
  isMobile: boolean;
  particleTex: THREE.Texture;
  backdrop: BackdropUniforms;
}

export interface RigFrame {
  t: number;
  reducedMotion: boolean;
  pixelRatio: number;
  camera: THREE.PerspectiveCamera;
  /** 指针位于画布内时的世界空间射线 */
  pointerRay: THREE.Ray | null;
}

export interface ActiveModelRig {
  group: THREE.Group;
  update: (frame: RigFrame) => void;
  dispose: () => void;
  /** 可选的逐模型泛光覆盖（例如黑洞需要更收敛的光晕，避免溢入事件视界） */
  bloom?: { strength: number; radius: number };
  /** 可选的逐模型取景半径（默认 FRAME）：竖长 / 窄体模型可在竖屏上放得更大 */
  frame?: { radiusV: number; radiusH: number };
}

/** 统一收集模型创建的 GPU 资源，切换模型 / 卸载时一次性释放 */
export function createTracker() {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  return {
    geo<T extends THREE.BufferGeometry>(g: T): T {
      geometries.add(g);
      return g;
    },
    mat<T extends THREE.Material>(m: T): T {
      materials.add(m);
      return m;
    },
    tex<T extends THREE.Texture>(t: T): T {
      textures.add(t);
      return t;
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      geometries.clear();
      materials.clear();
      textures.clear();
    },
  };
}

export type Tracker = ReturnType<typeof createTracker>;

/** HDR 发光颜色（线性空间 × 强度，强度 > 1 时会被 Bloom 捕获） */
export function hdr(hex: string, intensity: number): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(intensity);
}

/**
 * 3D Simplex Noise（Ashima Arts / Stefan Gustavson，MIT License）
 */
export const SIMPLEX_GLSL = /* glsl */ `
vec3 sl_mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 sl_mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 sl_permute(vec4 x) { return sl_mod289(((x * 34.0) + 10.0) * x); }
vec4 sl_taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = sl_mod289(i);
  vec4 p = sl_permute(sl_permute(sl_permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = sl_taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

/**
 * 背景层采样 + ACES 色调预补偿。
 *
 * 整帧最终由 OutputPass 统一做 ACESFilmic 映射。背景若直接参与映射，暗部会被压成纯黑、
 * 与网页 #05060B 底色出现色差；因此这里对背景颜色做 ACES 的精确逆变换，
 * 使其经过 OutputPass 后恢复为画布上的原始颜色。输出上限钳制在 0.8，
 * 对应线性亮度 ≈ 1.0，低于 Bloom 阈值，保证巨幅 STOPLESSLAB 本身不发光。
 */
export const BACKDROP_GLSL = /* glsl */ `
uniform sampler2D uBackdrop;
uniform float uBackdropZ;
uniform vec2 uBackdropCenter;
uniform vec2 uBackdropSize;
uniform float uExposure;

vec3 sl_invRRTAndODTFit(vec3 y) {
  vec3 A = 1.0 - 0.983729 * y;
  vec3 B = 0.0245786 - 0.4329510 * y;
  vec3 C = -0.000090537 - 0.238081 * y;
  return (-B + sqrt(max(B * B - 4.0 * A * C, 0.0))) / (2.0 * A);
}

vec3 precompensateACES(vec3 c) {
  const mat3 ACESInputMatInv = mat3(
    vec3(1.764741, -0.147028, -0.036337),
    vec3(-0.675778, 1.160252, -0.162436),
    vec3(-0.088963, -0.013224, 1.198773)
  );
  const mat3 ACESOutputMatInv = mat3(
    vec3(0.643038, 0.059269, 0.005962),
    vec3(0.311187, 0.931436, 0.063929),
    vec3(0.045775, 0.009295, 0.930118)
  );
  vec3 v = ACESOutputMatInv * clamp(c, 0.0, 0.8);
  v = sl_invRRTAndODTFit(clamp(v, 0.0, 0.9));
  v = ACESInputMatInv * v;
  return max(v, 0.0) * 0.6 / uExposure;
}

// 页面底色 #05060B 的线性值
const vec3 SL_PAGE_BASE = vec3(0.00152, 0.00182, 0.00335);

// 背景原始显示色（未补偿），用于需要在显示空间内做明暗混合的场合
vec3 rawBackdropUV(vec2 uv) {
  // 背景平面比可视视锥大 14%：可见区域约为 uv ∈ [0.06, 0.94]，在其边缘平滑渐隐为页面底色，消除矩形画布边界
  vec2 e = min(uv, 1.0 - uv);
  float fade = smoothstep(0.06, 0.13, e.x) * smoothstep(0.06, 0.2, e.y);
  return mix(SL_PAGE_BASE, texture2D(uBackdrop, clamp(uv, 0.0, 1.0)).rgb, fade);
}

vec3 sampleBackdropUV(vec2 uv) {
  return precompensateACES(rawBackdropUV(uv));
}

// 世界空间射线与背景平面求交（正确处理相机视差与折射偏折）
vec3 rawBackdropWorld(vec3 ro, vec3 rd) {
  if (rd.z > -1e-4) return SL_PAGE_BASE;
  float t = (uBackdropZ - ro.z) / rd.z;
  vec2 hit = ro.xy + rd.xy * t;
  return rawBackdropUV((hit - uBackdropCenter) / uBackdropSize + 0.5);
}

vec3 sampleBackdropWorld(vec3 ro, vec3 rd) {
  return precompensateACES(rawBackdropWorld(ro, rd));
}
`;
