import * as THREE from 'three';
import { createTracker, hdr, type ActiveModelRig, type RigBuildContext, type RigFrame } from './shared';

/* ---------- ∞ 中心脊线（Gerono 双纽线 + Z 轴前后穿插） ---------- */
const A = 1.92; // 横向半跨度
const B = 1.9; // 双环饱满度
const D = 0.56; // 交叉点前后景深：u=0 在前 (+D)，u=π 在后 (-D)

/* ---------- 超椭圆扁平截面 ---------- */
const HALF_W = 0.31;
const HALF_H = 0.145;
const SE_N = 2.6;

/** 标志性斜置角：+75°（逆时针，左下 → 右上近乎竖直上扬） */
const TILT_Z = (75 * Math.PI) / 180;
const TILT_X = 0.16;
/** 斜置后的目标包围半径（略大于 FRAME.radiusV 1.85，尽量饱满） */
const TARGET_V = 1.9;
const TARGET_H = 2.5;

const RIDGE_OFFSET = HALF_W + 0.018;
const TAU = Math.PI * 2;

function curvePoint(u: number, out: THREE.Vector3): THREE.Vector3 {
  const s = Math.sin(u);
  return out.set(A * s, B * s * Math.cos(u), D * Math.cos(u));
}

function curveTangent(u: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(A * Math.cos(u), B * Math.cos(2 * u), -D * Math.sin(u)).normalize();
}

const spow = (x: number, p: number) => Math.sign(x) * Math.pow(Math.abs(x), p);

interface RibbonFrames {
  /** n + 1 个采样（末尾与首个重合，用于无缝闭合） */
  P: THREE.Vector3[];
  T: THREE.Vector3[];
  /** 已叠加 180° 莫比乌斯扭转与闭合误差修正的宽边方向 */
  N: THREE.Vector3[];
  Bn: THREE.Vector3[];
  /** 归一化弧长 0–1 */
  S: number[];
}

/**
 * 平行传输（Rotation Minimizing Frame）沿闭合曲线递推标架，
 * 将绕行一周累积的扭转误差 φ 与 π 莫比乌斯扭转一起线性均分。
 */
function buildFrames(n: number): RibbonFrames {
  const P: THREE.Vector3[] = [];
  const T: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const u = (TAU * i) / n;
    P.push(curvePoint(u, new THREE.Vector3()));
    T.push(curveTangent(u, new THREE.Vector3()));
  }

  // 初始宽边方向：位于 ∞ 平面内（与 avatar.svg 平铺的丝带一致）
  const N: THREE.Vector3[] = [new THREE.Vector3(0, 0, 1).cross(T[0]).normalize()];
  const axis = new THREE.Vector3();
  for (let i = 1; i <= n; i++) {
    const nv = N[i - 1].clone();
    axis.crossVectors(T[i - 1], T[i]);
    const len = axis.length();
    if (len > 1e-9) {
      const ang = Math.acos(THREE.MathUtils.clamp(T[i - 1].dot(T[i]), -1, 1));
      nv.applyAxisAngle(axis.divideScalar(len), ang);
    }
    nv.addScaledVector(T[i], -nv.dot(T[i])).normalize();
    N.push(nv);
  }

  // 闭合误差：N[n] 相对 N[0] 绕 T[0] 的有向角
  const cr = new THREE.Vector3().crossVectors(N[0], N[n]);
  const phi = Math.atan2(cr.dot(T[0]), N[0].dot(N[n]));
  const totalTwist = Math.PI - phi;

  const Bn: THREE.Vector3[] = [];
  const tmp = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const th = (totalTwist * i) / n;
    tmp.crossVectors(T[i], N[i]);
    N[i].multiplyScalar(Math.cos(th)).addScaledVector(tmp, Math.sin(th)).normalize();
    Bn.push(new THREE.Vector3().crossVectors(T[i], N[i]));
  }
  // 精确闭合：末帧截面 = 首帧截面旋转 180°
  P[n].copy(P[0]);
  T[n].copy(T[0]);
  N[n].copy(N[0]).negate();
  Bn[n].copy(Bn[0]).negate();

  const S = [0];
  for (let i = 1; i <= n; i++) S.push(S[i - 1] + P[i].distanceTo(P[i - 1]));
  const L = S[n];
  for (let i = 0; i <= n; i++) S[i] /= L;
  return { P, T, N, Bn, S };
}

/** 扫掠超椭圆截面：末圈顶点与首圈错开半圈后位置 / 法线完全重合，复制一圈以保证 uv.x 连续 */
function createMobiusRibbonGeometry(f: RibbonFrames, n: number, m: number): THREE.BufferGeometry {
  const verts = (n + 1) * (m + 1);
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);
  const along = new Float32Array(verts);
  const p = new THREE.Vector3();
  const nv = new THREE.Vector3();
  const e = 2 / SE_N;
  const ne = 2 - 2 / SE_N;

  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const v = (TAU * j) / m;
      const c = Math.cos(v);
      const s = Math.sin(v);
      const x = HALF_W * spow(c, e);
      const y = HALF_H * spow(s, e);
      p.copy(f.P[i]).addScaledVector(f.N[i], x).addScaledVector(f.Bn[i], y);
      nv.set(0, 0, 0)
        .addScaledVector(f.N[i], spow(c, ne) / HALF_W)
        .addScaledVector(f.Bn[i], spow(s, ne) / HALF_H)
        .normalize();
      const k = i * (m + 1) + j;
      p.toArray(pos, k * 3);
      nv.toArray(nor, k * 3);
      uvs[k * 2] = f.S[i];
      uvs[k * 2 + 1] = j / m;
      along[k] = f.S[i];
    }
  }

  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * (m + 1) + j;
      const b = a + m + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('aRibbon', new THREE.BufferAttribute(along, 1));
  g.setIndex(index);
  return g;
}

/**
 * 沿给定中心点与截面基向量扫掠圆管（复用丝带的平行传输标架，无需 TubeGeometry / 样条依赖）。
 * uv.x 为归一化弧长。
 */
function sweepTube(
  centers: THREE.Vector3[],
  e1: THREE.Vector3[],
  e2: THREE.Vector3[],
  radius: number,
  radial: number,
): THREE.BufferGeometry {
  const rings = centers.length;
  const verts = rings * (radial + 1);
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);
  const nv = new THREE.Vector3();
  let len = 0;
  const S: number[] = [0];
  for (let i = 1; i < rings; i++) S.push((len += centers[i].distanceTo(centers[i - 1])));
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j <= radial; j++) {
      const a = (TAU * j) / radial;
      nv.set(0, 0, 0).addScaledVector(e1[i], Math.cos(a)).addScaledVector(e2[i], Math.sin(a));
      const k = i * (radial + 1) + j;
      nv.toArray(nor, k * 3);
      pos[k * 3] = centers[i].x + nv.x * radius;
      pos[k * 3 + 1] = centers[i].y + nv.y * radius;
      pos[k * 3 + 2] = centers[i].z + nv.z * radius;
      uvs[k * 2] = S[i] / len;
      uvs[k * 2 + 1] = j / radial;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(index);
  return g;
}

/**
 * 无限莫比乌斯（Stopless Möbius）：源自站点标志的斜置立体 ∞ 光学玻璃丝带，
 * 沿真实单侧 4π 闭合边缘奔跑的 HDR 永动流光彗星 + 内置不透明发丝骨架（被玻璃真实折射放大）。
 */
export function buildMobiusRig(ctx: RigBuildContext): ActiveModelRig {
  const tr = createTracker();
  const group = new THREE.Group();
  const holder = new THREE.Group();
  holder.rotation.set(TILT_X, 0, TILT_Z);
  group.add(holder);

  const uSteps = ctx.isMobile ? 128 : 220;
  const vSteps = ctx.isMobile ? 20 : 32;
  const frames = buildFrames(uSteps);

  /* ---------- 主体光学玻璃丝带 ---------- */
  const silk = { uTime: { value: 0 } };
  const ribbonGeo = tr.geo(createMobiusRibbonGeometry(frames, uSteps, vSteps));
  const ribbonMat = tr.mat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      metalness: 0.02,
      roughness: 0.025,
      transmission: 1,
      thickness: 1.9,
      ior: 1.52,
      dispersion: 5.2,
      iridescence: 1,
      iridescenceIOR: 1.38,
      iridescenceThicknessRange: [160, 680],
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      specularIntensity: 1,
      attenuationColor: new THREE.Color('#a5b4fc'),
      attenuationDistance: 4.2,
      envMapIntensity: 1.95,
      // 双面：后层丝带背面进入透射缓冲，前层可透视到后层
      side: THREE.DoubleSide,
    }),
  );
  ribbonMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, silk);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute float aRibbon;
        uniform float uTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `vec3 transformed = vec3(position);
        // 沿丝带走向的极轻微丝绸呼吸波纹（整数周期，首尾无缝）
        float mbWave = sin(aRibbon * 6.2831853 * 5.0 - uTime * 1.1) * cos(aRibbon * 6.2831853 * 2.0 + uTime * 0.4);
        transformed += objectNormal * mbWave * 0.012;`,
      );
  };
  ribbonMat.customProgramCacheKey = () => 'sl-mobius-silk';
  const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbon.frustumCulled = false;
  holder.add(ribbon);

  /* ---------- 内置发丝骨架：不透明，才能被透射材质真实折射 ---------- */
  const coreGeo = tr.geo(sweepTube(frames.P, frames.N, frames.Bn, 0.011, 5));
  const coreMat = tr.mat(new THREE.MeshBasicMaterial({ color: hdr('#e2e8f0', 0.55) }));
  holder.add(new THREE.Mesh(coreGeo, coreMat));

  /* ---------- 4π 单侧闭环流光脊线：+w 出发，绕一周衔接到 -w，再一周回到起点 ---------- */
  // 第一圈 side=+1（i: 0→n），第二圈 side=-1（i: 1→n）；N[n] = -N[0] 使两圈首尾位置与截面基完全衔接
  const ridgePts: THREE.Vector3[] = [];
  const ridgeE1: THREE.Vector3[] = [];
  const ridgeE2: THREE.Vector3[] = [];
  for (let k = 0; k <= uSteps * 2; k++) {
    const side = k <= uSteps ? 1 : -1;
    const i = k <= uSteps ? k : k - uSteps;
    ridgePts.push(frames.P[i].clone().addScaledVector(frames.N[i], side * RIDGE_OFFSET));
    ridgeE1.push(frames.N[i].clone().multiplyScalar(side));
    ridgeE2.push(frames.Bn[i].clone().multiplyScalar(side));
  }
  const ridgeGeo = tr.geo(sweepTube(ridgePts, ridgeE1, ridgeE2, 0.018, 6));
  const pulse = { uPhase: { value: 0.18 }, uBoost: { value: 0 } };
  const ridgeMat = tr.mat(
    new THREE.ShaderMaterial({
      uniforms: pulse,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying float vS;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vS = uv.x;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPhase;
        uniform float uBoost;
        varying float vS;
        varying vec3 vN;
        varying vec3 vV;
        vec3 brand(float s) {
          float a = fract(s) * 3.0;
          vec3 c0 = vec3(0.22, 0.74, 0.97);
          vec3 c1 = vec3(0.51, 0.55, 0.97);
          vec3 c2 = vec3(0.94, 0.67, 0.99);
          if (a < 1.0) return mix(c0, c1, smoothstep(0.0, 1.0, a));
          if (a < 2.0) return mix(c1, c2, smoothstep(0.0, 1.0, a - 1.0));
          return mix(c2, c0, smoothstep(0.0, 1.0, a - 2.0));
        }
        void main() {
          float facing = pow(abs(dot(normalize(vN), normalize(vV))), 0.6);
          vec3 tint = brand(vS * 2.0);
          float comet = 0.0;
          for (int k = 0; k < 3; k++) {
            float head = fract(uPhase + float(k) / 3.0);
            float d = fract(head - vS); // 彗星头部后方的拖尾距离
            comet += exp(-d * 24.0) * 0.9 + exp(-d * 360.0) * 2.0;
          }
          vec3 col = tint * 0.42 * facing;
          col += mix(tint, vec3(1.0), 0.55) * comet * 2.5 * (1.0 + 0.35 * uBoost) * (0.35 + 0.65 * facing);
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  const ridge = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridge.frustumCulled = false;
  holder.add(ridge);

  /* ---------- 环绕微光星尘 ---------- */
  const dustCount = ctx.isMobile ? 60 : 100;
  const dustU = new Float32Array(dustCount);
  const dustSpeed = new Float32Array(dustCount);
  const dustOff: THREE.Vector3[] = [];
  for (let i = 0; i < dustCount; i++) {
    dustU[i] = Math.random() * TAU;
    dustSpeed[i] = (0.025 + Math.random() * 0.05) * (Math.random() < 0.5 ? -1 : 1);
    const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    dustOff.push(dir.multiplyScalar(0.42 + Math.random() * 0.5));
  }
  const dustPos = new Float32Array(dustCount * 3);
  const dustGeo = tr.geo(new THREE.BufferGeometry());
  const dustAttr = new THREE.BufferAttribute(dustPos, 3);
  dustAttr.setUsage(THREE.DynamicDrawUsage);
  dustGeo.setAttribute('position', dustAttr);
  const dustMat = tr.mat(
    new THREE.PointsMaterial({
      map: ctx.particleTex,
      color: new THREE.Color('#c7d2fe'),
      size: 0.075,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  holder.add(dust);
  const cp = new THREE.Vector3();
  const placeDust = (t: number) => {
    for (let i = 0; i < dustCount; i++) {
      curvePoint(dustU[i] + t * dustSpeed[i], cp).add(dustOff[i]);
      cp.toArray(dustPos, i * 3);
    }
    dustAttr.needsUpdate = true;
  };
  placeDust(0);

  /* ---------- 斜置后自动适配取景：尽量饱满且不越界 ---------- */
  const rot = new THREE.Matrix4().makeRotationFromEuler(holder.rotation);
  const pv = new THREE.Vector3();
  let maxY = 0;
  let maxX = 0;
  let maxR = 0;
  const rp = ribbonGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let k = 0; k < rp.count; k++) {
    pv.fromBufferAttribute(rp, k).applyMatrix4(rot);
    maxY = Math.max(maxY, Math.abs(pv.y));
    maxX = Math.max(maxX, Math.abs(pv.x));
    maxR = Math.max(maxR, Math.hypot(pv.x, pv.z));
  }
  const fit = Math.min(TARGET_V / (maxY + 0.02), TARGET_H / (maxX + 0.02));
  holder.scale.setScalar(fit);
  // 自转时的最大横向半径（绕 Y 轴旋转扫过的圆柱半径），用于竖屏取景
  const frameRadiusH = Math.min(2.7, maxR * fit + 0.06);

  /* ---------- 鼠标接近度采样点 ---------- */
  const probe: THREE.Vector3[] = [];
  for (let i = 0; i < 64; i++) probe.push(curvePoint((TAU * i) / 64, new THREE.Vector3()));
  const inv = new THREE.Matrix4();
  const localRay = new THREE.Ray();
  let hover = 0;
  let lastT = -1;

  const update = (frame: RigFrame) => {
    let hoverTarget = 0;
    if (frame.pointerRay) {
      inv.copy(holder.matrixWorld).invert();
      localRay.copy(frame.pointerRay).applyMatrix4(inv);
      let minD = Infinity;
      for (const q of probe) minD = Math.min(minD, localRay.distanceSqToPoint(q));
      hoverTarget = 1 - THREE.MathUtils.smoothstep(Math.sqrt(minD), 0.25, 0.95);
    }
    hover += (hoverTarget - hover) * 0.08;
    pulse.uBoost.value = hover;

    const dt = lastT < 0 ? 0 : THREE.MathUtils.clamp(frame.t - lastT, 0, 0.05);
    lastT = frame.t;
    if (frame.reducedMotion) return;

    pulse.uPhase.value = (pulse.uPhase.value + dt * 0.085 * (1 + 0.6 * hover)) % 1;
    silk.uTime.value = frame.t;
    holder.rotation.x = TILT_X + Math.sin(frame.t * 0.6) * 0.08;
    placeDust(frame.t);
  };

  return {
    group,
    update,
    dispose: tr.dispose,
    bloom: { strength: 0.46, radius: 0.52 },
    // 竖屏下舞台更窄更高，竖向多留余量避免底部环压到切换胶囊
    frame: { radiusV: ctx.isMobile ? 2.0 : 1.85, radiusH: frameRadiusH },
  };
}
