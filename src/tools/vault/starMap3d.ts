/**
 * 星链笔记本 · 3D 星际星图引擎（Three.js）
 *
 * - 程序化银河天穹（噪声尘带 / 银心核球 / HII 区）+ 无穷远暗星层：随相机平移，只随视角旋转
 * - 真实体积中的中景恒星场：飞行与环绕时产生真正的视差
 * - 笔记恒星：实例化公告板 + 点扩散函数（PSF）着色器，统一朝向的衍射星芒
 * - 项目星系：多层发射星云公告板，可飞入穿越
 * - 星际尘埃：相机高速穿梭时拉伸为跃迁光痕
 * - 相机：拖拽环绕 / 滚轮向光标穿梭 / 右键或双指平移 / 点击飞向恒星
 */
import * as THREE from 'three';
import { SIMPLEX_GLSL } from '../../components/hero3d/shared';
import { getNebulaTexture, hashString, kelvinToRgb, seeded } from './starfield';

export type EdgeKind = 'wiki' | 'tag' | 'project';
type Vec3 = [number, number, number];

export interface StarNode {
  id: string;
  noteId?: string;
  label: string;
  projectId: string;
  projectName: string;
  color: string;
  /** 项目色（星云 / 归属光环） */
  rgb: Vec3;
  /** 黑体色温色（星体本身） */
  starRgb: Vec3;
  kelvin: number;
  tags: string[];
  pinned: boolean;
  ghost: boolean;
  wikiIn: number;
  wikiOut: number;
  degree: number;
  clusterX: number;
  clusterY: number;
  clusterZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  twinklePhase: number;
  twinkleSpeed: number;
}

export interface StarEdge {
  source: string;
  target: string;
  kind: EdgeKind;
  curveSign: number;
  curveBend: number;
  pulseOffset: number;
  pulseSpeed: number;
  tagLabel?: string;
}

export interface StarMapCallbacks {
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  onZoom: (zoom: number) => void;
}

export interface StarMap {
  /** refit=true 时强制重新取景（如切换项目筛选），否则仅在星集合大幅变化时取景 */
  setGraph: (
    nodes: StarNode[],
    edges: StarEdge[],
    neighborMap: Map<string, Set<string>>,
    opts?: { refit?: boolean },
  ) => void;
  setHighlight: (activeNoteId: string | null, matched: Set<string> | null) => void;
  select: (id: string | null) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  dispose: () => void;
}

const WIKI_SEGMENTS = 18;
const SPIKE_ANGLE = 0.08;

// ---------------------------------------------------------------------------
// GLSL
// ---------------------------------------------------------------------------

const FBM_GLSL = /* glsl */ `
${SIMPLEX_GLSL}
float fbm3(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * snoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s * 0.5 + 0.5;
}
`;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
${FBM_GLSL}
varying vec3 vDir;
uniform vec3 uPlaneN;
uniform vec3 uCore;
void main() {
  vec3 d = normalize(vDir);
  float lat = dot(d, uPlaneN);
  float warp = (fbm3(d * 1.6 + 4.0) - 0.5) * 0.16;
  float l = lat - warp;
  float prof = exp(-pow(l / 0.2, 2.0));
  float cloud = fbm3(d * 3.4);
  float fine = fbm3(d * 13.0 + 7.0);
  float lum = prof * (0.25 + 1.1 * cloud * cloud) * (0.7 + 0.6 * fine);
  // 银心核球
  float bulge = pow(max(dot(d, uCore), 0.0), 5.0);
  lum += bulge * exp(-pow(l / 0.13, 2.0)) * 1.1;
  // 暗尘带：沿银道面中线的不规则吸收裂隙
  float lane = fbm3(d * 5.5 + 2.0);
  float centre = exp(-pow(l / 0.065, 2.0));
  lum *= 1.0 - 0.9 * smoothstep(0.45, 0.66, lane) * centre;
  float warm = clamp(prof * 0.9 + bulge * 1.4, 0.0, 1.0);
  vec3 col = mix(vec3(0.58, 0.66, 0.95), vec3(1.0, 0.9, 0.74), warm);
  // 零星粉红 HII 发射区
  float hii = smoothstep(0.7, 0.84, fbm3(d * 8.0 + 11.0)) * prof;
  col = mix(col, vec3(1.0, 0.42, 0.55), hii * 0.7);
  vec3 base = vec3(0.004, 0.006, 0.014);
  gl_FragColor = vec4(base + col * lum * 0.26, 1.0);
}
`;

const POINTS_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;
uniform float uPR;
uniform float uTime;
uniform float uAttenuate;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float s = aSize;
  float fade = 1.0;
  if (uAttenuate > 0.5) {
    float px = aSize * uScale / max(1.0, -mv.z);
    s = clamp(px, 0.9, 7.0);
    fade = clamp(px / 0.9, 0.15, 1.0);
  }
  gl_PointSize = s * uPR;
  float tw = 0.9 + 0.1 * sin(uTime * (1.3 + aPhase * 2.0) + aPhase * 40.0);
  vColor = aColor;
  vAlpha = fade * tw;
}
`;

const POINTS_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = length(q) * 2.0;
  if (r > 1.0) discard;
  float I = exp(-r * r * 5.5);
  gl_FragColor = vec4(vColor, I * vAlpha);
}
`;

const STAR_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iColor;
attribute float iSize;
attribute vec4 iParams; // x 亮度, y 星芒, z 类型(0 恒星 1 原恒星 2 光子), w 透明度
attribute vec4 iExtra;  // x 光环(0 无 1 当前 2 悬停/选中), y 闪烁相位, z 闪烁速度
attribute vec3 iRing;
uniform float uViewportH;
uniform float uMinPx;
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vParams;
varying vec4 vExtra;
varying vec3 vRing;
varying float vPx;
varying float vFade;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float depth = max(0.001, -mv.z);
  float pxPerUnit = projectionMatrix[1][1] * uViewportH * 0.5 / depth;
  float size = iSize;
  float px = size * pxPerUnit;
  float minPx = uMinPx * (iParams.z > 1.5 ? 0.5 : 1.0);
  vFade = 1.0;
  if (px < minPx) {
    vFade = pow(px / minPx, 0.55);
    size = minPx / pxPerUnit;
    px = minPx;
  }
  float maxPx = uViewportH * 0.75;
  if (px > maxPx) {
    size = maxPx / pxPerUnit;
    px = maxPx;
  }
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy;
  vColor = iColor;
  vParams = iParams;
  vExtra = iExtra;
  vRing = iRing;
  vPx = px;
}
`;

const STAR_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec4 vParams;
varying vec4 vExtra;
varying vec3 vRing;
varying float vPx;
varying float vFade;
const float PI = 3.14159265;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float kind = vParams.z;
  float scint = 1.0 + 0.045 * sin(uTime * vExtra.z * 2.3 + vExtra.y)
                    + 0.03 * sin(uTime * vExtra.z * 3.7 + vExtra.y * 1.7);
  float coreW = kind > 0.5 && kind < 1.5 ? 0.06 : 0.085;
  float core = exp(-pow(r / coreW, 2.0));
  float halo = 0.24 * exp(-pow(r / 0.24, 2.0));
  float scatter = 0.07 * pow(1.0 - r, 3.0);
  float I = (core + halo + scatter) * scint;

  if (vParams.y > 0.5) {
    float c = cos(${SPIKE_ANGLE.toFixed(3)});
    float s = sin(${SPIKE_ANGLE.toFixed(3)});
    vec2 q = vec2(c * vUv.x - s * vUv.y, s * vUv.x + c * vUv.y);
    float w = max(0.006, 0.9 / vPx);
    float sx = exp(-abs(q.y) / w) * pow(max(0.0, 1.0 - abs(q.x)), 2.2);
    float sy = exp(-abs(q.x) / w) * pow(max(0.0, 1.0 - abs(q.y)), 2.2);
    I += (sx + sy) * 0.5 * scint;
  }

  vec3 col = mix(vColor, vec3(1.0), clamp(core * 1.15, 0.0, 1.0));
  float alpha = I * vParams.x;

  // 原恒星：虚线轨道环（交互提示）
  if (kind > 0.5 && kind < 1.5) {
    float ringR = 0.55;
    float lw = 1.1 / vPx;
    float band = 1.0 - smoothstep(lw, lw * 2.0, abs(r - ringR));
    float ang = atan(vUv.y, vUv.x) / (2.0 * PI);
    float dash = step(0.45, fract(ang * 16.0 + uTime * 0.04));
    col = mix(col, vec3(0.98, 0.76, 0.62), band * dash);
    alpha += band * dash * 0.55;
  }

  // 当前笔记 / 悬停 / 选中：三段旋转刻度环
  if (vExtra.x > 0.5) {
    // 刻度环贴合星核（像素尺度），近看时不会随光晕无限放大
    float ringR = clamp(24.0 / vPx, 0.14, 0.42);
    float lw = 1.0 / vPx;
    float band = 1.0 - smoothstep(lw, lw * 2.2, abs(r - ringR));
    float spin = uTime * (vExtra.x > 1.5 ? 0.07 : 0.03);
    float ang = fract(atan(vUv.y, vUv.x) / (2.0 * PI) + spin);
    float seg = step(0.06, fract(ang * 3.0)) * step(fract(ang * 3.0), 0.94);
    vec3 rc = vExtra.x > 1.5 ? vec3(1.0) : vRing;
    col = mix(col, rc, band * seg);
    alpha += band * seg * 0.75;
  }

  gl_FragColor = vec4(col, alpha * vParams.w * vFade);
}
`;

const NEBULA_VERT = /* glsl */ `
attribute vec3 iOffset;
attribute float iScale;
attribute float iRot;
attribute float iAlpha;
uniform vec3 uCenter;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(uCenter + iOffset, 1.0);
  float depth = -mv.z;
  // 相机穿入星云时渐隐，避免整屏糊满
  float near = smoothstep(iScale * 0.15, iScale * 0.9, depth);
  vAlpha = iAlpha * near;
  float c = cos(iRot);
  float s = sin(iRot);
  vec2 p = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
  mv.xy += p * iScale;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy * 0.5 + 0.5;
}
`;

const NEBULA_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform float uDim;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vec4 t = texture2D(uTex, vUv);
  gl_FragColor = vec4(t.rgb, t.a * vAlpha * uDim);
}
`;

const LINE_VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aDist;
attribute float aDash;
varying vec4 vColor;
varying float vDist;
varying float vDash;
void main() {
  vColor = aColor;
  vDist = aDist;
  vDash = aDash;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LINE_FRAG = /* glsl */ `
varying vec4 vColor;
varying float vDist;
varying float vDash;
void main() {
  if (vDash > 0.5 && mod(vDist, 9.0) > 4.0) discard;
  gl_FragColor = vColor;
}
`;

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

function sampleFieldKelvin(r: number): number {
  if (r < 0.06) return 11000 + r * 120000;
  if (r < 0.2) return 7600 + (r - 0.06) * 14000;
  if (r < 0.45) return 5600 + (r - 0.2) * 7000;
  if (r < 0.8) return 4200 + (r - 0.45) * 4000;
  return 3200 + (r - 0.8) * 5000;
}

/** 色温 → 着色器用 0..1 颜色（与卡片 / 图例同一套黑体公式） */
function kelvinToLinear(kelvin: number): Vec3 {
  const [r, g, b] = kelvinToRgb(kelvin);
  return [r / 255, g / 255, b / 255];
}

function quadPoint(a: Vec3, c: Vec3, b: Vec3, t: number, out: Vec3): Vec3 {
  const mt = 1 - t;
  out[0] = mt * mt * a[0] + 2 * mt * t * c[0] + t * t * b[0];
  out[1] = mt * mt * a[1] + 2 * mt * t * c[1] + t * t * b[1];
  out[2] = mt * mt * a[2] + 2 * mt * t * c[2] + t * t * b[2];
  return out;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

// ---------------------------------------------------------------------------
// 引擎
// ---------------------------------------------------------------------------

export function createStarMap(container: HTMLElement, callbacks: StarMapCallbacks): StarMap {
  const isMobile = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768;
  const reducedMotion = prefersReducedMotion();

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  const pr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);
  renderer.setPixelRatio(pr);
  renderer.setClearColor(0x010207, 1);
  // 所有着色器直接输出显示值，不做 sRGB 二次编码
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const labelCanvas = document.createElement('canvas');
  labelCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
  container.appendChild(labelCanvas);
  const lctx = labelCanvas.getContext('2d')!;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 30000);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // ---- 1. 银河天穹（跟随相机位置，仅随视角旋转 → 无穷远） ----
  const skyGroup = new THREE.Group();
  scene.add(skyGroup);
  // 银道面斜穿默认视角，银心核球正对初始视线方向
  const planeN = new THREE.Vector3(0.35, 0.8, -0.48).normalize();
  const coreDir = new THREE.Vector3(-0.44, -0.41, -0.8).normalize();
  coreDir.sub(planeN.clone().multiplyScalar(coreDir.dot(planeN))).normalize();
  const skyMat = track(
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { uPlaneN: { value: planeN }, uCore: { value: coreDir } },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
    }),
  );
  // 程序化银河只烘焙一次到立方体贴图，之后每帧零噪声开销（手机友好）
  const skyScene = new THREE.Scene();
  skyScene.add(new THREE.Mesh(track(new THREE.SphereGeometry(20000, 64, 32)), skyMat));
  const canRenderHalfFloat =
    renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.extensions.has('EXT_color_buffer_half_float');
  const cubeRT = track(
    new THREE.WebGLCubeRenderTarget(isMobile ? 512 : 1024, {
      type: canRenderHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    }),
  );
  const cubeCam = new THREE.CubeCamera(1, 50000, cubeRT);
  const bakeSky = () => cubeCam.update(renderer, skyScene);
  bakeSky();
  scene.background = cubeRT.texture;

  // 无穷远暗星：沿银道面更密，亮度服从幂律
  const farCount = isMobile ? 3200 : 7000;
  {
    const pos = new Float32Array(farCount * 3);
    const col = new Float32Array(farCount * 3);
    const size = new Float32Array(farCount);
    const phase = new Float32Array(farCount);
    const v = new THREE.Vector3();
    let placed = 0;
    let k = 0;
    while (placed < farCount && k < farCount * 6) {
      k++;
      v.set(seeded(k * 1.13) * 2 - 1, seeded(k * 2.71) * 2 - 1, seeded(k * 3.37) * 2 - 1);
      if (v.lengthSq() > 1 || v.lengthSq() < 0.01) continue;
      v.normalize();
      const lat = v.dot(planeN);
      const prof = Math.exp(-((lat / 0.22) ** 2));
      if (seeded(k * 5.91) > 0.3 + 0.7 * prof) continue;
      const m = Math.pow(seeded(k * 7.77), 5);
      v.multiplyScalar(18000);
      pos.set([v.x, v.y, v.z], placed * 3);
      const c = kelvinToLinear(sampleFieldKelvin(seeded(k * 9.19)));
      const a = 0.35 + m * 0.65;
      col.set([c[0] * a, c[1] * a, c[2] * a], placed * 3);
      size[placed] = 1.1 + m * 4.2;
      phase[placed] = seeded(k * 11.3);
      placed++;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, placed * 3), 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col.subarray(0, placed * 3), 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size.subarray(0, placed), 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase.subarray(0, placed), 1));
    const mat = track(
      new THREE.ShaderMaterial({
        vertexShader: POINTS_VERT,
        fragmentShader: POINTS_FRAG,
        uniforms: { uPR: { value: pr }, uTime: { value: 0 }, uAttenuate: { value: 0 }, uScale: { value: 1 } },
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = -9;
    pts.frustumCulled = false;
    skyGroup.add(pts);
  }

  // ---- 2. 中景恒星场（真实体积 → 飞行视差） ----
  const midCount = isMobile ? 1400 : 3000;
  const midMat = track(
    new THREE.ShaderMaterial({
      vertexShader: POINTS_VERT,
      fragmentShader: POINTS_FRAG,
      uniforms: { uPR: { value: pr }, uTime: { value: 0 }, uAttenuate: { value: 1 }, uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  {
    const pos = new Float32Array(midCount * 3);
    const col = new Float32Array(midCount * 3);
    const size = new Float32Array(midCount);
    const phase = new Float32Array(midCount);
    for (let i = 0; i < midCount; i++) {
      const u = seeded(i * 3.3 + 1) * 2 - 1;
      const th = seeded(i * 4.4 + 2) * Math.PI * 2;
      const rr = 500 + Math.pow(seeded(i * 5.5 + 3), 0.6) * 5500;
      const s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(th) * s * rr, u * rr * 0.75, Math.sin(th) * s * rr], i * 3);
      const c = kelvinToLinear(sampleFieldKelvin(seeded(i * 6.6 + 4)));
      const m = Math.pow(seeded(i * 7.7 + 5), 3);
      const a = 0.45 + m * 0.55;
      col.set([c[0] * a, c[1] * a, c[2] * a], i * 3);
      size[i] = 2 + m * 9;
      phase[i] = seeded(i * 8.8 + 6);
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const pts = new THREE.Points(geo, midMat);
    pts.renderOrder = -8;
    pts.frustumCulled = false;
    scene.add(pts);
  }

  // ---- 3. 星际尘埃 / 跃迁光痕 ----
  const dustCount = isMobile ? 260 : 520;
  const dustBase = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustBase.set([seeded(i * 9.1 + 7), seeded(i * 10.3 + 8), seeded(i * 11.7 + 9)], i * 3);
  }
  const dustPos = new Float32Array(dustCount * 6);
  const dustCol = new Float32Array(dustCount * 8);
  const dustGeo = track(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustCol, 4).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('aDist', new THREE.BufferAttribute(new Float32Array(dustCount * 2), 1));
  dustGeo.setAttribute('aDash', new THREE.BufferAttribute(new Float32Array(dustCount * 2), 1));
  const lineMat = track(
    new THREE.ShaderMaterial({
      vertexShader: LINE_VERT,
      fragmentShader: LINE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const dust = new THREE.LineSegments(dustGeo, lineMat);
  dust.frustumCulled = false;
  scene.add(dust);

  // ---- 4. 星链线段 ----
  let edgeGeo = track(new THREE.BufferGeometry());
  const edgeLines = new THREE.LineSegments(edgeGeo, lineMat);
  edgeLines.frustumCulled = false;
  scene.add(edgeLines);

  // ---- 5. 恒星实例化公告板 ----
  const starMat = track(
    new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      uniforms: { uViewportH: { value: 600 }, uMinPx: { value: 9 }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const quad = new THREE.PlaneGeometry(2, 2);
  disposables.push(quad);
  let starGeo: THREE.InstancedBufferGeometry | null = null;
  let starMesh: THREE.Mesh | null = null;

  // ---- 6. 星系星云 ----
  interface NebulaGroup {
    projectId: string;
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    geo: THREE.InstancedBufferGeometry;
    tex: THREE.Texture;
  }
  let nebulae: NebulaGroup[] = [];
  const disposeNebulae = () => {
    nebulae.forEach((n) => {
      scene.remove(n.mesh);
      n.geo.dispose();
      n.mat.dispose();
      n.tex.dispose();
    });
    nebulae = [];
  };

  // ---- 运行时状态 ----
  let nodes: StarNode[] = [];
  let edges: StarEdge[] = [];
  let nodeById = new Map<string, StarNode>();
  let neighborMap = new Map<string, Set<string>>();
  let wikiEdges: StarEdge[] = [];
  /** 节点 id → 着色器颜色（setGraph 时计算一次，避免每帧重复换算） */
  let linColor = new Map<string, Vec3>();
  const colorOf = (n: StarNode): Vec3 => linColor.get(n.id) ?? kelvinToLinear(n.kelvin);
  let energy = 1;
  let activeNoteId: string | null = null;
  let matched: Set<string> | null = null;
  let hoverId: string | null = null;
  let selectedId: string | null = null;

  const cam = {
    target: new THREE.Vector3(),
    targetGoal: new THREE.Vector3(),
    radius: 2400,
    radiusGoal: 900,
    theta: 0.5,
    thetaGoal: 0.5,
    phi: 1.2,
    phiGoal: 1.15,
    fitRadius: 900,
    follow: null as string | null,
    userTouched: false,
    lastInteract: performance.now(),
    autoFitFrames: 0,
  };
  const prevCamPos = new THREE.Vector3();
  const camVel = new THREE.Vector3();

  let width = 1;
  let height = 1;
  const resize = () => {
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    labelCanvas.width = Math.round(width * pr);
    labelCanvas.height = Math.round(height * pr);
    starMat.uniforms.uViewportH.value = height * pr;
    starMat.uniforms.uMinPx.value = (isMobile ? 10 : 9) * pr;
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  // ---------------------------------------------------------------------
  // 图数据
  // ---------------------------------------------------------------------

  const rebuildStarGeometry = () => {
    if (starMesh) {
      scene.remove(starMesh);
      starGeo?.dispose();
    }
    const count = nodes.length + wikiEdges.length;
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.instanceCount = count;
    const mk = (n: number) =>
      new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * n), n).setUsage(
        THREE.DynamicDrawUsage,
      );
    g.setAttribute('iPos', mk(3));
    g.setAttribute('iColor', mk(3));
    g.setAttribute('iSize', mk(1));
    g.setAttribute('iParams', mk(4));
    g.setAttribute('iExtra', mk(4));
    g.setAttribute('iRing', mk(3));
    starGeo = g;
    starMesh = new THREE.Mesh(g, starMat);
    starMesh.frustumCulled = false;
    starMesh.renderOrder = 5;
    scene.add(starMesh);
    writeStarStatic();
  };

  /** 非位置类实例属性：仅在图或高亮变化时更新 */
  const writeStarStatic = () => {
    if (!starGeo) return;
    const color = starGeo.getAttribute('iColor') as THREE.InstancedBufferAttribute;
    const size = starGeo.getAttribute('iSize') as THREE.InstancedBufferAttribute;
    const params = starGeo.getAttribute('iParams') as THREE.InstancedBufferAttribute;
    const extra = starGeo.getAttribute('iExtra') as THREE.InstancedBufferAttribute;
    const ring = starGeo.getAttribute('iRing') as THREE.InstancedBufferAttribute;
    const focusId = hoverId ?? selectedId;
    const focusNeighbors = focusId ? neighborMap.get(focusId) : null;

    nodes.forEach((n, i) => {
      const isFocus = n.id === hoverId || n.id === selectedId;
      const isCurrent = Boolean(n.noteId && n.noteId === activeNoteId);
      const dim = (focusNeighbors && !focusNeighbors.has(n.id)) || (matched && !matched.has(n.id));
      const c = colorOf(n);
      color.setXYZ(i, c[0], c[1], c[2]);
      const lum = n.ghost ? 0.6 : Math.min(1, 0.62 + n.degree * 0.06 + (n.pinned ? 0.15 : 0));
      const bright = !n.ghost && (isFocus || isCurrent || n.pinned || n.degree >= 3);
      const scale = isFocus ? 1.25 : isCurrent ? 1.12 : 1;
      size.setX(i, (n.ghost ? 15 : n.radius * 6.4) * scale);
      params.setXYZW(i, lum * (isFocus ? 1.15 : 1), bright ? 1 : 0, n.ghost ? 1 : 0, dim ? 0.16 : 1);
      extra.setXYZW(i, isFocus ? 2 : isCurrent ? 1 : 0, n.twinklePhase, n.twinkleSpeed, 0);
      ring.setXYZ(i, n.rgb[0] / 255, n.rgb[1] / 255, n.rgb[2] / 255);
    });
    wikiEdges.forEach((e, j) => {
      const i = nodes.length + j;
      const b = nodeById.get(e.target);
      const c = b ? colorOf(b) : ([1, 1, 1] as Vec3);
      color.setXYZ(i, c[0], c[1], c[2]);
      size.setX(i, 6);
      const lit = !focusId || e.source === focusId || e.target === focusId;
      const dim = matched && !matched.has(e.source) && !matched.has(e.target);
      params.setXYZW(i, 0.8, 0, 2, dim || !lit ? 0 : 1);
      extra.setXYZW(i, 0, 0, 0, 0);
    });
    [color, size, params, extra, ring].forEach((a) => (a.needsUpdate = true));
  };

  const rebuildEdgeGeometry = () => {
    scene.remove(edgeLines);
    edgeGeo.dispose();
    let verts = 0;
    edges.forEach((e) => (verts += (e.kind === 'wiki' ? WIKI_SEGMENTS : 1) * 2));
    const g = new THREE.BufferGeometry();
    const n = Math.max(2, verts);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aDist', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aDash', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, verts);
    edgeGeo = g;
    edgeLines.geometry = g;
    scene.add(edgeLines);
  };

  const rebuildNebulae = () => {
    disposeNebulae();
    const byProj = new Map<string, StarNode>();
    nodes.forEach((n) => {
      if (!n.ghost && !byProj.has(n.projectId)) byProj.set(n.projectId, n);
    });
    byProj.forEach((n, pid) => {
      const seed = hashString(pid);
      const count = 8;
      const g = new THREE.InstancedBufferGeometry();
      g.index = quad.index;
      g.setAttribute('position', quad.getAttribute('position'));
      g.instanceCount = count;
      const off = new Float32Array(count * 3);
      const sc = new Float32Array(count);
      const rot = new Float32Array(count);
      const al = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const a = seeded(seed + i * 3.1) * Math.PI * 2;
        const b = Math.acos(seeded(seed + i * 4.7) * 2 - 1);
        const d = 40 + seeded(seed + i * 5.9) * 170;
        off.set([Math.sin(b) * Math.cos(a) * d, Math.cos(b) * d * 0.6, Math.sin(b) * Math.sin(a) * d], i * 3);
        sc[i] = 150 + seeded(seed + i * 6.3) * 220;
        rot[i] = seeded(seed + i * 7.1) * Math.PI * 2;
        al[i] = 0.16 + seeded(seed + i * 8.9) * 0.16;
      }
      g.setAttribute('iOffset', new THREE.InstancedBufferAttribute(off, 3));
      g.setAttribute('iScale', new THREE.InstancedBufferAttribute(sc, 1));
      g.setAttribute('iRot', new THREE.InstancedBufferAttribute(rot, 1));
      g.setAttribute('iAlpha', new THREE.InstancedBufferAttribute(al, 1));
      const tex = new THREE.CanvasTexture(getNebulaTexture(n.rgb, seed));
      const mat = new THREE.ShaderMaterial({
        vertexShader: NEBULA_VERT,
        fragmentShader: NEBULA_FRAG,
        uniforms: { uTex: { value: tex }, uCenter: { value: new THREE.Vector3() }, uDim: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      nebulae.push({ projectId: pid, mesh, mat, geo: g, tex });
    });
  };

  const computeFit = () => {
    if (nodes.length === 0) return { center: new THREE.Vector3(), radius: 600 };
    const c = new THREE.Vector3();
    nodes.forEach((n) => c.add(new THREE.Vector3(n.x, n.y, n.z)));
    c.multiplyScalar(1 / nodes.length);
    let R = 0;
    nodes.forEach((n) => {
      R = Math.max(R, Math.hypot(n.x - c.x, n.y - c.y, n.z - c.z));
    });
    const halfV = (camera.fov * Math.PI) / 360;
    const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
    const half = Math.min(halfV, halfH);
    return { center: c, radius: Math.max(260, (R + 60) / Math.sin(half)) };
  };

  const applyFit = (instant: boolean) => {
    const fit = computeFit();
    cam.fitRadius = fit.radius;
    cam.targetGoal.copy(fit.center);
    cam.radiusGoal = fit.radius;
    cam.follow = null;
    if (instant) {
      cam.target.copy(fit.center);
    }
  };

  // ---------------------------------------------------------------------
  // 交互
  // ---------------------------------------------------------------------

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const tmpV = new THREE.Vector3();
  const pointers = new Map<number, { x: number; y: number }>();
  let dragNodeId: string | null = null;
  let dragPlane: THREE.Plane | null = null;
  let downPos: { x: number; y: number } | null = null;
  let moved = false;
  let panMode = false;
  let pinchDist = 0;
  let lastPointer = { x: 0, y: 0 };

  const localXY = (e: PointerEvent | WheelEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const pxPerUnitAt = (depth: number) =>
    (camera.projectionMatrix.elements[5] * height * 0.5) / Math.max(0.001, depth);

  const hitTest = (sx: number, sy: number): StarNode | null => {
    let best: StarNode | null = null;
    let bestScore = Infinity;
    const view = camera.matrixWorldInverse;
    nodes.forEach((n) => {
      tmpV.set(n.x, n.y, n.z).applyMatrix4(view);
      const depth = -tmpV.z;
      if (depth <= 1) return;
      tmpV.set(n.x, n.y, n.z).project(camera);
      const px = (tmpV.x * 0.5 + 0.5) * width;
      const py = (-tmpV.y * 0.5 + 0.5) * height;
      const d = Math.hypot(px - sx, py - sy);
      const starPx = (n.ghost ? 15 : n.radius * 6.4) * pxPerUnitAt(depth) * 0.35;
      const hitR = Math.max(isMobile ? 22 : 15, starPx);
      if (d <= hitR) {
        const score = d / hitR + depth * 1e-5;
        if (score < bestScore) {
          bestScore = score;
          best = n;
        }
      }
    });
    return best;
  };

  const markInteract = () => {
    cam.lastInteract = performance.now();
    cam.userTouched = true;
  };

  /** 以屏幕点为锚的穿梭缩放：光标下的星域保持在光标下 */
  const zoomAt = (sx: number, sy: number, factor: number) => {
    const oldR = cam.radiusGoal;
    const newR = Math.max(18, Math.min(9000, oldR * factor));
    ndc.set((sx / width) * 2 - 1, -(sy / height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const anchor = raycaster.ray.at(camera.position.distanceTo(cam.targetGoal), new THREE.Vector3());
    const ratio = newR / oldR;
    cam.targetGoal.sub(anchor).multiplyScalar(ratio).add(anchor);
    cam.radiusGoal = newR;
    cam.follow = null;
    markInteract();
  };

  const pan = (dx: number, dy: number) => {
    const scale = (cam.radius * 2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    cam.targetGoal.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
    cam.follow = null;
  };

  const flyTo = (id: string) => {
    const n = nodeById.get(id);
    if (!n) return;
    cam.follow = id;
    cam.targetGoal.set(n.x, n.y, n.z);
    cam.radiusGoal = Math.max(70, Math.min(260, (n.ghost ? 6 : n.radius) * 26));
    markInteract();
  };

  const setHover = (id: string | null) => {
    if (hoverId === id) return;
    hoverId = id;
    writeStarStatic();
    callbacks.onHover(id);
  };

  const setSelected = (id: string | null) => {
    if (selectedId === id) return;
    selectedId = id;
    writeStarStatic();
    callbacks.onSelect(id);
  };

  const canvasEl = renderer.domElement;

  let mouseInside: { x: number; y: number } | null = null;
  let downAt = 0;
  let downIsTouch = false;

  const onPointerDown = (e: PointerEvent) => {
    if (e.button === 1) e.preventDefault();
    const p = localXY(e);
    pointers.set(e.pointerId, p);
    canvasEl.setPointerCapture(e.pointerId);
    markInteract();
    if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values());
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      lastPointer = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      dragNodeId = null;
      moved = true;
      return;
    }
    downPos = p;
    lastPointer = p;
    moved = false;
    downAt = performance.now();
    downIsTouch = e.pointerType !== 'mouse';
    panMode = e.button === 2 || e.shiftKey || e.button === 1;
    const hit = panMode ? null : hitTest(p.x, p.y);
    if (hit) {
      dragNodeId = hit.id;
      const normal = camera.getWorldDirection(new THREE.Vector3());
      dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(hit.x, hit.y, hit.z));
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = localXY(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);

    if (pointers.size >= 2) {
      const [a, b] = Array.from(pointers.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (pinchDist > 0 && dist > 0) zoomAt(mid.x, mid.y, pinchDist / dist);
      pan(mid.x - lastPointer.x, mid.y - lastPointer.y);
      pinchDist = dist;
      lastPointer = mid;
      return;
    }

    if (e.pointerType === 'mouse') mouseInside = p;
    if (!pointers.has(e.pointerId)) {
      const hit = hitTest(p.x, p.y);
      setHover(hit?.id ?? null);
      canvasEl.style.cursor = hit ? 'pointer' : 'grab';
      return;
    }

    const dx = p.x - lastPointer.x;
    const dy = p.y - lastPointer.y;
    lastPointer = p;
    if (downPos && Math.hypot(p.x - downPos.x, p.y - downPos.y) > 5) moved = true;
    if (!moved) return;
    markInteract();

    // 触屏：星星命中范围大，普通滑动一律视为环绕；长按约 0.35s 后再拖才移动恒星
    if (dragNodeId && downIsTouch && performance.now() - downAt < 350) {
      dragNodeId = null;
      dragPlane = null;
    }

    if (dragNodeId && dragPlane) {
      const n = nodeById.get(dragNodeId);
      ndc.set((p.x / width) * 2 - 1, -(p.y / height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      if (n && raycaster.ray.intersectPlane(dragPlane, tmpV)) {
        n.x = tmpV.x;
        n.y = tmpV.y;
        n.z = tmpV.z;
        n.vx = n.vy = n.vz = 0;
        energy = Math.max(energy, 0.6);
      }
      canvasEl.style.cursor = 'grabbing';
      return;
    }
    if (panMode) {
      pan(dx, dy);
    } else {
      cam.thetaGoal -= dx * 0.0055;
      cam.phiGoal = Math.max(0.12, Math.min(Math.PI - 0.12, cam.phiGoal - dy * 0.0055));
    }
    canvasEl.style.cursor = 'grabbing';
  };

  const onPointerUp = (e: PointerEvent) => {
    const p = localXY(e);
    const wasMulti = pointers.size >= 2;
    pointers.delete(e.pointerId);
    if (canvasEl.hasPointerCapture(e.pointerId)) canvasEl.releasePointerCapture(e.pointerId);
    if (pointers.size === 1) {
      lastPointer = Array.from(pointers.values())[0];
      pinchDist = 0;
      return;
    }
    const wasClick = !moved && !wasMulti && e.type === 'pointerup';
    dragNodeId = null;
    dragPlane = null;
    downPos = null;
    canvasEl.style.cursor = 'grab';
    if (!wasClick) return;
    const hit = hitTest(p.x, p.y);
    if (hit) {
      if (selectedId === hit.id) {
        callbacks.onOpen(hit.id);
      } else {
        setSelected(hit.id);
        flyTo(hit.id);
      }
    } else {
      setSelected(null);
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = localXY(e);
    const delta = Math.max(-120, Math.min(120, e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY));
    zoomAt(p.x, p.y, Math.exp(delta * 0.0016));
  };

  const onLeave = () => {
    mouseInside = null;
    setHover(null);
  };
  const onContext = (e: Event) => e.preventDefault();

  canvasEl.addEventListener('pointerdown', onPointerDown);
  canvasEl.addEventListener('pointermove', onPointerMove);
  canvasEl.addEventListener('pointerup', onPointerUp);
  canvasEl.addEventListener('pointercancel', onPointerUp);
  canvasEl.addEventListener('pointerleave', onLeave);
  canvasEl.addEventListener('wheel', onWheel, { passive: false });
  canvasEl.addEventListener('contextmenu', onContext);
  canvasEl.style.cursor = 'grab';

  // ---------------------------------------------------------------------
  // 每帧
  // ---------------------------------------------------------------------

  const stepPhysics = () => {
    if (energy <= 0.003 || nodes.length === 0) return;
    const repulsion = 7200;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const d2 = dx * dx + dy * dy + dz * dz + 140;
        const d = Math.sqrt(d2);
        const f = repulsion / d2;
        a.vx -= (dx / d) * f;
        a.vy -= (dy / d) * f;
        a.vz -= (dz / d) * f;
        b.vx += (dx / d) * f;
        b.vy += (dy / d) * f;
        b.vz += (dz / d) * f;
      }
    }
    edges.forEach((e) => {
      const a = nodeById.get(e.source);
      const b = nodeById.get(e.target);
      if (!a || !b) return;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const d = Math.max(1, Math.hypot(dx, dy, dz));
      const rest = e.kind === 'wiki' ? 170 : e.kind === 'tag' ? 200 : 160;
      const k = e.kind === 'wiki' ? 0.02 : e.kind === 'tag' ? 0.01 : 0.012;
      const f = (d - rest) * k;
      a.vx += (dx / d) * f;
      a.vy += (dy / d) * f;
      a.vz += (dz / d) * f;
      b.vx -= (dx / d) * f;
      b.vy -= (dy / d) * f;
      b.vz -= (dz / d) * f;
    });
    const step = Math.min(1, energy * 1.35);
    nodes.forEach((n) => {
      if (n.id === dragNodeId) return;
      n.vx += (n.clusterX - n.x) * 0.0045;
      n.vy += (n.clusterY - n.y) * 0.0065;
      n.vz += (n.clusterZ - n.z) * 0.0045;
      n.vx *= 0.84;
      n.vy *= 0.84;
      n.vz *= 0.84;
      n.x += n.vx * step;
      n.y += n.vy * step;
      n.z += n.vz * step;
    });
    if (!dragNodeId) energy *= 0.982;
  };

  const a3: Vec3 = [0, 0, 0];
  const b3: Vec3 = [0, 0, 0];
  const c3: Vec3 = [0, 0, 0];
  const p3: Vec3 = [0, 0, 0];
  const prev3: Vec3 = [0, 0, 0];
  const centroids = new Map<string, { x: number; y: number; z: number; c: number }>();

  const curveControl = (e: StarEdge, a: StarNode, b: StarNode) => {
    a3[0] = a.x;
    a3[1] = a.y;
    a3[2] = a.z;
    b3[0] = b.x;
    b3[1] = b.y;
    b3[2] = b.z;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const d = Math.max(1, Math.hypot(dx, dy, dz));
    // 弯曲方向：与连线和世界“上”方向都垂直
    let nx = -dz;
    let ny = 0;
    let nz = dx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-3) {
      nx = 1;
      ny = 0;
      nz = 0;
    } else {
      nx /= nl;
      nz /= nl;
    }
    const bend = e.curveBend * 0.6 * d * e.curveSign;
    c3[0] = (a.x + b.x) / 2 + nx * bend;
    c3[1] = (a.y + b.y) / 2 + ny * bend;
    c3[2] = (a.z + b.z) / 2 + nz * bend;
    return d;
  };

  const writeDynamic = (t: number) => {
    if (!starGeo) return;
    const pos = starGeo.getAttribute('iPos') as THREE.InstancedBufferAttribute;
    nodes.forEach((n, i) => pos.setXYZ(i, n.x, n.y, n.z));

    const focusId = hoverId ?? selectedId;
    const lp = edgeGeo.getAttribute('position') as THREE.BufferAttribute;
    const lc = edgeGeo.getAttribute('aColor') as THREE.BufferAttribute;
    const ld = edgeGeo.getAttribute('aDist') as THREE.BufferAttribute;
    const ldash = edgeGeo.getAttribute('aDash') as THREE.BufferAttribute;
    let v = 0;
    let w = 0;
    const gapOf = (n: StarNode) => (n.ghost ? 7 : n.radius * 1.5);

    edges.forEach((e) => {
      const a = nodeById.get(e.source);
      const b = nodeById.get(e.target);
      const segs = e.kind === 'wiki' ? WIKI_SEGMENTS : 1;
      if (!a || !b) {
        for (let s = 0; s < segs * 2; s++) lc.setXYZW(v++, 0, 0, 0, 0);
        if (e.kind === 'wiki') w++;
        return;
      }
      const lit = !focusId || e.source === focusId || e.target === focusId;
      const focusLit = Boolean(focusId) && lit;
      const sDim = matched && !matched.has(e.source) && !matched.has(e.target);
      const dimF = sDim ? 0.14 : lit ? 1 : 0.15;
      const d = curveControl(e, a, b);
      const t0 = Math.min(0.4, gapOf(a) / d);
      const t1 = 1 - Math.min(0.4, gapOf(b) / d);

      if (e.kind === 'wiki') {
        const ca = colorOf(a);
        const cb = colorOf(b);
        const alpha = (focusLit ? 0.9 : 0.42) * dimF;
        const prev = quadPoint(a3, c3, b3, t0, prev3);
        for (let s = 0; s < segs; s++) {
          const ta = t0 + ((t1 - t0) * s) / segs;
          const tb = t0 + ((t1 - t0) * (s + 1)) / segs;
          quadPoint(a3, c3, b3, tb, p3);
          const fa = (ta - t0) / (t1 - t0);
          const fb = (tb - t0) / (t1 - t0);
          lp.setXYZ(v, prev[0], prev[1], prev[2]);
          lc.setXYZW(v, ca[0] + (cb[0] - ca[0]) * fa, ca[1] + (cb[1] - ca[1]) * fa, ca[2] + (cb[2] - ca[2]) * fa, alpha);
          ld.setX(v, 0);
          ldash.setX(v, 0);
          v++;
          lp.setXYZ(v, p3[0], p3[1], p3[2]);
          lc.setXYZW(v, ca[0] + (cb[0] - ca[0]) * fb, ca[1] + (cb[1] - ca[1]) * fb, ca[2] + (cb[2] - ca[2]) * fb, alpha);
          ld.setX(v, 0);
          ldash.setX(v, 0);
          v++;
          prev[0] = p3[0];
          prev[1] = p3[1];
          prev[2] = p3[2];
        }
        // 光子：沿链路从源流向目标
        const pi = nodes.length + w++;
        const prog = t0 + ((t * e.pulseSpeed * 0.7 + e.pulseOffset) % 1) * (t1 - t0);
        quadPoint(a3, c3, b3, prog, p3);
        pos.setXYZ(pi, p3[0], p3[1], p3[2]);
      } else {
        const ax = a.x + (b.x - a.x) * t0;
        const ay = a.y + (b.y - a.y) * t0;
        const az = a.z + (b.z - a.z) * t0;
        const bx = a.x + (b.x - a.x) * t1;
        const by = a.y + (b.y - a.y) * t1;
        const bz = a.z + (b.z - a.z) * t1;
        const isTag = e.kind === 'tag';
        const alpha = (focusLit ? 0.45 : 0.15) * dimF;
        const col: Vec3 = isTag ? [0.77, 0.71, 0.99] : [0.69, 0.77, 0.94];
        lp.setXYZ(v, ax, ay, az);
        lc.setXYZW(v, col[0], col[1], col[2], alpha);
        ld.setX(v, 0);
        ldash.setX(v, isTag ? 1 : 0);
        v++;
        lp.setXYZ(v, bx, by, bz);
        lc.setXYZW(v, col[0], col[1], col[2], alpha);
        ld.setX(v, Math.hypot(bx - ax, by - ay, bz - az));
        ldash.setX(v, isTag ? 1 : 0);
        v++;
      }
    });
    pos.needsUpdate = true;
    lp.needsUpdate = true;
    lc.needsUpdate = true;
    ld.needsUpdate = true;
    ldash.needsUpdate = true;

    // 星云跟随星系质心
    centroids.forEach((c) => {
      c.x = 0;
      c.y = 0;
      c.z = 0;
      c.c = 0;
    });
    nodes.forEach((n) => {
      if (n.ghost) return;
      let c = centroids.get(n.projectId);
      if (!c) {
        c = { x: 0, y: 0, z: 0, c: 0 };
        centroids.set(n.projectId, c);
      }
      c.x += n.x;
      c.y += n.y;
      c.z += n.z;
      c.c++;
    });
    nebulae.forEach((nb) => {
      const c = centroids.get(nb.projectId);
      const s = c && c.c > 0 ? c : null;
      if (s) (nb.mat.uniforms.uCenter.value as THREE.Vector3).set(s.x / s.c, s.y / s.c, s.z / s.c);
      nb.mat.uniforms.uDim.value = matched ? 0.35 : 1;
    });
  };

  const writeDust = () => {
    const speed = camVel.length();
    const visible = reducedMotion ? 0 : Math.min(1, Math.max(0, (speed - 0.6) / 10));
    dust.visible = visible > 0.01;
    if (!dust.visible) return;
    const box = Math.max(160, Math.min(1800, cam.radius * 1.1));
    const half = box / 2;
    const cp = camera.position;
    const streak = 7;
    for (let i = 0; i < dustCount; i++) {
      const rx = ((((dustBase[i * 3] * box - cp.x) % box) + box) % box) - half;
      const ry = ((((dustBase[i * 3 + 1] * box - cp.y) % box) + box) % box) - half;
      const rz = ((((dustBase[i * 3 + 2] * box - cp.z) % box) + box) % box) - half;
      const hx = cp.x + rx;
      const hy = cp.y + ry;
      const hz = cp.z + rz;
      dustPos.set([hx, hy, hz, hx - camVel.x * streak, hy - camVel.y * streak, hz - camVel.z * streak], i * 6);
      const dn = Math.hypot(rx, ry, rz) / half;
      const a = visible * 0.55 * Math.max(0, 1 - dn);
      dustCol.set([0.75, 0.85, 1, a * 0.2, 0.85, 0.92, 1, a], i * 8);
    }
    dustGeo.getAttribute('position').needsUpdate = true;
    dustGeo.getAttribute('aColor').needsUpdate = true;
  };

  const labelFont = '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const drawLabels = () => {
    lctx.setTransform(pr, 0, 0, pr, 0, 0);
    lctx.clearRect(0, 0, width, height);
    if (nodes.length === 0) return;
    const focusId = hoverId ?? selectedId;
    const focusNeighbors = focusId ? neighborMap.get(focusId) : null;
    const view = camera.matrixWorldInverse;
    const items: Array<{ n: StarNode; x: number; y: number; px: number; strong: boolean; a: number }> = [];
    nodes.forEach((n) => {
      tmpV.set(n.x, n.y, n.z).applyMatrix4(view);
      const depth = -tmpV.z;
      if (depth <= 2) return;
      tmpV.set(n.x, n.y, n.z).project(camera);
      if (tmpV.z > 1) return;
      const x = (tmpV.x * 0.5 + 0.5) * width;
      const y = (-tmpV.y * 0.5 + 0.5) * height;
      if (x < -80 || x > width + 80 || y < -40 || y > height + 40) return;
      const px = (n.ghost ? 6 : n.radius) * pxPerUnitAt(depth);
      const strong = n.id === focusId || Boolean(n.noteId && n.noteId === activeNoteId);
      const dim = (focusNeighbors && !focusNeighbors.has(n.id)) || (matched && !matched.has(n.id));
      let a = strong ? 1 : Math.min(1, Math.max(0, (px - 2.2) / 3));
      if (dim) a *= 0.2;
      if (a < 0.04) return;
      items.push({ n, x, y, px, strong, a });
    });
    items.sort((p, q) => Number(q.strong) - Number(p.strong) || q.px - p.px);
    const placed: Array<[number, number, number, number]> = [];
    lctx.textAlign = 'center';
    lctx.textBaseline = 'top';
    let count = 0;
    for (const it of items) {
      if (count > 90) break;
      const label = it.n.label.length > 20 ? `${it.n.label.slice(0, 20)}…` : it.n.label;
      const fs = it.strong ? 12.5 : 11.5;
      lctx.font = `${it.strong ? 600 : 500} ${fs}px ${labelFont}`;
      const tw = lctx.measureText(label).width;
      const ly = it.y + Math.max(9, Math.min(40, it.px * 1.4)) + 4;
      const box: [number, number, number, number] = [it.x - tw / 2 - 6, ly - 3, tw + 12, fs + 6];
      if (!it.strong && placed.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1])) {
        continue;
      }
      placed.push(box);
      count++;
      lctx.globalAlpha = it.a;
      if (it.strong) {
        lctx.fillStyle = 'rgba(5, 8, 18, 0.82)';
        lctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
        lctx.lineWidth = 0.9;
        lctx.beginPath();
        if (typeof lctx.roundRect === 'function') lctx.roundRect(box[0], box[1], box[2], box[3], 6);
        else lctx.rect(box[0], box[1], box[2], box[3]);
        lctx.fill();
        lctx.stroke();
        lctx.fillStyle = '#FFFFFF';
      } else {
        lctx.shadowColor = 'rgba(2, 4, 12, 0.95)';
        lctx.shadowBlur = 6;
        lctx.fillStyle = it.n.ghost ? 'rgba(214, 180, 160, 0.85)' : 'rgba(226, 232, 240, 0.88)';
      }
      lctx.fillText(label, it.x, ly);
      lctx.shadowBlur = 0;
    }
    lctx.globalAlpha = 1;
  };

  const sph = new THREE.Spherical();
  let lastZoomReported = 0;
  let frame = 0;
  let rafId = 0;
  let lastT = performance.now();
  const startT = lastT;

  // 开场：从深空远处向星系跃迁
  cam.radius = 5200;

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const t = (now - startT) / 1000;
    frame++;

    stepPhysics();

    // 镜头在动（巡航 / 飞行 / 物理）而鼠标静止时，每 6 帧重算一次悬停目标
    if (mouseInside && pointers.size === 0 && frame % 6 === 0) {
      const hit = hitTest(mouseInside.x, mouseInside.y);
      if ((hit?.id ?? null) !== hoverId) {
        setHover(hit?.id ?? null);
        canvasEl.style.cursor = hit ? 'pointer' : 'grab';
      }
    }

    if (!cam.userTouched && cam.autoFitFrames > 0) {
      cam.autoFitFrames--;
      if (cam.autoFitFrames % 20 === 0) applyFit(false);
    }

    if (cam.follow) {
      const n = nodeById.get(cam.follow);
      if (n) cam.targetGoal.set(n.x, n.y, n.z);
    }

    // 闲置时缓慢环绕巡航
    if (!reducedMotion && !selectedId && pointers.size === 0 && now - cam.lastInteract > 6000) {
      cam.thetaGoal += dt * 0.022;
    }

    const kT = 1 - Math.exp(-dt * 4.2);
    const kR = 1 - Math.exp(-dt * (cam.radius > cam.radiusGoal * 2 ? 1.6 : 3.6));
    const kA = 1 - Math.exp(-dt * 8);
    cam.target.lerp(cam.targetGoal, kT);
    cam.radius += (cam.radiusGoal - cam.radius) * kR;
    cam.theta += (cam.thetaGoal - cam.theta) * kA;
    cam.phi += (cam.phiGoal - cam.phi) * kA;
    sph.set(cam.radius, cam.phi, cam.theta);
    camera.position.setFromSpherical(sph).add(cam.target);
    camera.lookAt(cam.target);
    camera.updateMatrixWorld();
    camVel.subVectors(camera.position, prevCamPos);
    if (frame < 3) camVel.set(0, 0, 0);
    prevCamPos.copy(camera.position);

    skyGroup.position.copy(camera.position);

    const zoom = cam.fitRadius / cam.radius;
    if (Math.abs(zoom - lastZoomReported) / Math.max(0.01, lastZoomReported) > 0.02) {
      lastZoomReported = zoom;
      callbacks.onZoom(zoom);
    }

    starMat.uniforms.uTime.value = t;
    midMat.uniforms.uTime.value = t;

    writeDynamic(t);
    writeDust();
    renderer.render(scene, camera);
    drawLabels();
  };
  rafId = requestAnimationFrame(tick);

  const onContextLost = (e: Event) => e.preventDefault();
  const onContextRestored = () => bakeSky();
  canvasEl.addEventListener('webglcontextlost', onContextLost);
  canvasEl.addEventListener('webglcontextrestored', onContextRestored);

  return {
    setGraph(nextNodes, nextEdges, nextNeighbors, opts) {
      const prev = new Map(nodes.map((n) => [n.id, n]));
      const firstLoad = nodes.length === 0;
      // 可见星集合变化较大（如切换项目筛选）时重新取景，否则保持用户当前视角
      const added = nextNodes.reduce((acc, n) => acc + (prev.has(n.id) ? 0 : 1), 0);
      const removed = nodes.length - (nextNodes.length - added);
      const changed = added + Math.max(0, removed);
      const bigChange =
        !!opts?.refit || changed > Math.max(4, Math.max(nodes.length, nextNodes.length) * 0.3);
      nodes = nextNodes.map((n) => {
        const old = prev.get(n.id);
        return old ? { ...n, x: old.x, y: old.y, z: old.z } : { ...n };
      });
      edges = nextEdges;
      wikiEdges = edges.filter((e) => e.kind === 'wiki');
      nodeById = new Map(nodes.map((n) => [n.id, n]));
      linColor = new Map(nodes.map((n) => [n.id, kelvinToLinear(n.kelvin)]));
      neighborMap = nextNeighbors;
      if (hoverId && !nodeById.has(hoverId)) setHover(null);
      if (selectedId && !nodeById.has(selectedId)) setSelected(null);
      energy = 1;
      rebuildStarGeometry();
      rebuildEdgeGeometry();
      rebuildNebulae();
      if (!cam.userTouched || firstLoad || bigChange) {
        if (bigChange) cam.userTouched = false;
        applyFit(false);
        cam.autoFitFrames = 120;
      }
    },
    setHighlight(active, m) {
      activeNoteId = active;
      matched = m;
      writeStarStatic();
    },
    select(id) {
      setSelected(id);
      if (id) flyTo(id);
    },
    zoomBy(factor) {
      zoomAt(width / 2, height / 2, 1 / factor);
    },
    resetView() {
      setSelected(null);
      cam.userTouched = false;
      applyFit(false);
      cam.phiGoal = 1.15;
      cam.lastInteract = performance.now();
    },
    dispose() {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      canvasEl.removeEventListener('webglcontextrestored', onContextRestored);
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      canvasEl.removeEventListener('pointermove', onPointerMove);
      canvasEl.removeEventListener('pointerup', onPointerUp);
      canvasEl.removeEventListener('pointercancel', onPointerUp);
      canvasEl.removeEventListener('pointerleave', onLeave);
      canvasEl.removeEventListener('wheel', onWheel);
      canvasEl.removeEventListener('contextmenu', onContext);
      disposeNebulae();
      starGeo?.dispose();
      edgeGeo.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvasEl.remove();
      labelCanvas.remove();
    },
  };
}
